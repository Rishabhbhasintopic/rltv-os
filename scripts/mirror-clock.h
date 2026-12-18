#pragma once
#include <cstdint>
#include <mutex>

// Audio and video use CLOCK_REALTIME locally. Keep offsets modulo 2^64
// because the remote epoch can precede or follow the receiver's epoch.
class MirrorClock {
    static constexpr uint64_t ms = 1000000;
    static constexpr uint64_t lead = 55 * ms;
    std::mutex lock;
    uint64_t offset = 0, lastAudio = 0, audioPts = 0;
    uint32_t lastRtp = 0, remainder = 0;
    bool haveVideo = false;

public:
    void reset() {
        std::lock_guard<std::mutex> guard(lock);
        haveVideo = false;
        lastAudio = 0;
    }

    // UxPlay AAC-ELD and AAC-LC use a 44.1 kHz RTP clock. Preserve exact
    // sample spacing through packet bursts, NTP corrections and RTP wrap.
    // Never retime a continuing audio stream because video stalled.
    uint64_t audio(uint32_t rtp, uint64_t remote, uint64_t now) {
        std::lock_guard<std::mutex> guard(lock);
        const uint32_t samples = rtp - lastRtp;
        const uint64_t ticks = uint64_t(samples) * 1000000000 + remainder;
        uint64_t pts = audioPts + ticks / 44100;
        if (!lastAudio || samples > 22050 || now - lastAudio > 500 * ms ||
            pts + 75 * ms < now || pts > now + 450 * ms) {
            pts = now + lead;
            remainder = 0;
            if (remote && haveVideo) {
                uint64_t mapped = remote + offset;
                if (mapped > pts && mapped <= pts + 220 * ms) pts = mapped;
            }
        } else {
            remainder = ticks % 44100;
        }
        lastRtp = rtp;
        lastAudio = now;
        audioPts = pts;
        // Steer pictures toward audio gradually as provisional sender sync
        // is replaced by measured sync. Ignore unrelated clock epochs.
        if (remote && haveVideo) {
            uint64_t mapped = remote + offset;
            if (mapped < pts + 350 * ms && mapped + 350 * ms > pts) {
                if (mapped + ms < pts) offset += ms / 2;
                if (mapped > pts + ms) offset -= ms / 2;
            }
        }
        return pts;
    }

    uint64_t video(uint64_t remote, uint64_t now) {
        std::lock_guard<std::mutex> guard(lock);
        const uint64_t target = now + lead;
        if (!remote) return target;
        const uint64_t pts = remote + offset;
        if (!haveVideo || pts > now + 170 * ms || pts + 90 * ms < now) {
            offset = target - remote;
            haveVideo = true;
            return target;
        }
        if (!lastAudio || now - lastAudio > 500 * ms) {
            if (pts > target + 8 * ms) offset -= ms / 10;
            if (pts + 8 * ms < target) offset += ms / 10;
        }
        return remote + offset;
    }
};
