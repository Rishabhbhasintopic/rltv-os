/* Preserve the entire decoded image. Change its display aspect ratio so
 * Wayland stretches it to the output without a CPU copy or crop. */
#include <gst/video/video.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/socket.h>

typedef struct {
    int fd, width, height, stretch;
    GstCaps *source;
} TvPicture;

static gboolean tv_size(TvPicture *p, const char *value) {
    int w, h, stretch;
    if (!value || sscanf(value, "size %d %d %d", &w, &h, &stretch) != 3 ||
        w < 160 || h < 90 || w > 16384 || h > 16384 || (stretch != 0 && stretch != 1))
        return FALSE;
    if (p->width == w && p->height == h && p->stretch == stretch) return FALSE;
    p->width = w;
    p->height = h;
    p->stretch = stretch;
    return TRUE;
}

static void tv_free_picture(gpointer data) {
    TvPicture *p = data;
    gst_clear_caps(&p->source);
    g_free(p);
}

static GstPadProbeReturn tv_resize(GstPad *pad, GstPadProbeInfo *info, gpointer data) {
    TvPicture *p = data;
    if (GST_PAD_PROBE_INFO_TYPE(info) & GST_PAD_PROBE_TYPE_EVENT_DOWNSTREAM) {
        GstEvent *event = GST_PAD_PROBE_INFO_EVENT(info);
        if (GST_EVENT_TYPE(event) != GST_EVENT_CAPS) return GST_PAD_PROBE_OK;
        GstCaps *caps;
        gst_event_parse_caps(event, &caps);
        gst_caps_replace(&p->source, caps);
        GstVideoInfo video;
        if (p->stretch && gst_video_info_from_caps(&video, caps) &&
            video.width > 0 && video.height > 0 && video.width <= 16384 && video.height <= 16384) {
            GstCaps *display = gst_caps_copy(caps);
            gst_caps_set_simple(display, "pixel-aspect-ratio", GST_TYPE_FRACTION,
                                p->width * video.height, p->height * video.width, NULL);
            GstEvent *out = gst_event_new_caps(display);
            gst_event_set_seqnum(out, gst_event_get_seqnum(event));
            GST_PAD_PROBE_INFO_DATA(info) = out;
            gst_event_unref(event);
            gst_caps_unref(display);
        }
    } else {
        char msg[64];
        ssize_t n;
        gboolean changed = FALSE;
        while (p->fd >= 0 && (n = recv(p->fd, msg, sizeof(msg)-1, MSG_DONTWAIT)) > 0) {
            msg[n] = 0;
            changed |= tv_size(p, msg);
        }
        /* Replay the source caps through this probe on the streaming thread.
         * Fit restores the sender's original pixel aspect ratio. */
        if (changed && p->source)
            gst_pad_push_event(pad, gst_event_new_caps(p->source));
    }
    return GST_PAD_PROBE_OK;
}

static void tv_install_scaling(GstElement *pipeline) {
    GstElement *scale = gst_bin_get_by_name(GST_BIN(pipeline), "tv_scale");
    if (!scale) return;
    TvPicture *p = g_new0(TvPicture, 1);
    const char *fd = getenv("RLTV_UI_FD");
    p->fd = fd ? atoi(fd) : -1;
    tv_size(p, "size 1920 1080 1");
    tv_size(p, getenv("RLTV_PICTURE"));
    GstPad *pad = gst_element_get_static_pad(scale, "src");
    gst_pad_add_probe(pad, GST_PAD_PROBE_TYPE_EVENT_DOWNSTREAM | GST_PAD_PROBE_TYPE_BUFFER,
                      tv_resize, p, tv_free_picture);
    gst_object_unref(pad);
    gst_object_unref(scale);
}
