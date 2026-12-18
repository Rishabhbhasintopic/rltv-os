-- Initialize libmpv's video surface while the server screen is open. On a
-- fresh software-rendered profile the first video can otherwise stay black.
local warmup = "av://lavfi:color=black:size=320x180:rate=24:duration=0.4"
local renderer = os.getenv("RLTV_VIDEO_RENDERER")
mp.add_timeout(1.3, function()
    if mp.get_property("vo") == "libmpv" and mp.get_property_bool("idle-active") then
        mp.commandv("loadfile", warmup, "append-play")
    end
end)

mp.add_hook("on_load", 15, function()
    if mp.get_property("path") == warmup then return end
    if renderer == "software" then
        -- Avoid multiple expensive shader passes under llvmpipe. Keep color
        -- conversion, subtitles, audio sync and the original frame rate.
        for _, key in ipairs({"scale", "dscale", "cscale"}) do
            mp.set_property("file-local-options/" .. key, "bilinear")
        end
        mp.set_property("file-local-options/correct-downscaling", "no")
        mp.set_property("file-local-options/sigmoid-upscaling", "no")
    elseif renderer == "gpu" and mp.get_property("hwdec") == "auto-copy" then
        -- Let mpv try a supported direct decoder before copying frames back.
        -- A user's disabled or explicitly selected decoder stays untouched.
        mp.set_property("file-local-options/hwdec", "auto")
    end
end)

-- One volatile, user-private sample. Do not persist media URLs, server names,
-- titles, authentication details or browsing history. Never sample the warmup.
local runtime = os.getenv("XDG_RUNTIME_DIR")
if not runtime or runtime == "" then return end
local output = runtime .. "/rltv-jellyfin-playback.json"
local utils = require("mp.utils")
local fields = {
    "video-format", "width", "height", "container-fps", "estimated-vf-fps",
    "hwdec-current", "frame-drop-count", "decoder-frame-drop-count",
    "display-fps", "estimated-display-fps", "avsync", "paused-for-cache",
    "demuxer-cache-duration", "pause", "time-pos"
}
local function sample()
    if not mp.get_property_number("width") or mp.get_property("path") == warmup then return end
    local stats = {sampled = os.time(), render_policy = renderer}
    for _, key in ipairs(fields) do
        stats[key] = mp.get_property_native(key)
    end
    local json = utils.format_json(stats)
    if not json then return end
    local tmp = output .. ".tmp"
    local file = io.open(tmp, "w")
    if not file then return end
    local ok = file:write(json, "\n")
    if file:close() and ok then os.rename(tmp, output) end
end
local timer = mp.add_periodic_timer(2, sample)
timer:stop()
mp.register_event("file-loaded", function()
    if mp.get_property("path") ~= warmup then timer:resume() end
end)
mp.register_event("end-file", function() timer:stop() end)
