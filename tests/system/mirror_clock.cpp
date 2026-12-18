#include "../../scripts/mirror-clock.h"
#include <cassert>
#include <cstdio>

int main() {
    MirrorClock clock;
    const uint64_t ms = 1000000;
    const uint64_t start = 1700000000000000000ULL;
    const uint64_t epoch = 5000000000000000000ULL;
    const uint32_t rtp = UINT32_MAX - 2000;
    // AAC-ELD packets arrive in groups, with a provisional audio clock,
    // periodic network jitter, RTP wraparound and video clock jumps.
    uint64_t last = 0;
    for (uint64_t i = 0; i < 60000; ++i) {
        uint64_t elapsed = i * 480 * 1000000000 / 44100;
        uint64_t now = start + elapsed;
        uint64_t remote = epoch + elapsed;
        uint64_t video = clock.video(remote + ((i/800)%2)*9000*ms, now);
        assert(video >= now && video <= now + 170*ms);
        uint64_t burst = (i/4*4 + 3)*480*1000000000/44100;
        uint64_t pts = clock.audio(rtp+i*480, remote + (i<100 ? 200*ms : 0),
                                   start + burst + (i/4%4)*ms);
        if (i) assert(pts - last == 10884353 || pts - last == 10884354);
        last = pts;
    }
    uint64_t resume = start + 800000*ms;
    assert(clock.video(epoch, resume) == resume + 55*ms);
    assert(clock.audio(480, epoch, resume) == resume + 55*ms);
    clock.reset();
    assert(clock.video(0, resume) == resume + 55*ms);
    assert(clock.audio(0, 0, resume) == resume + 55*ms);
    puts("60,000 continuous audio packets through video jumps, NTP updates, RTP wrap and jitter");
}
