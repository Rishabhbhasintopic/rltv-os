/* Run with real GStreamer elements on the Debian build host. */
#include <gst/app/gstappsink.h>
#include <gst/app/gstappsrc.h>
#include <unistd.h>
#include <string.h>
#include "../../scripts/mirror-scale.h"

static GstElement *source, *sink;
static int sockets[2];
static void resize(const char *request) {
    g_assert_cmpint(send(sockets[0], request, strlen(request), 0), >, 0);
}

static void check(int width, int height, int bar_x, int bar_y, int ratio_w, int ratio_h) {
    GstCaps *caps = gst_caps_new_simple("video/x-raw", "format", G_TYPE_STRING, "BGRx",
        "width", G_TYPE_INT, width, "height", G_TYPE_INT, height,
        "framerate", GST_TYPE_FRACTION, 30, 1, NULL);
    gst_app_src_set_caps(GST_APP_SRC(source), caps);
    gst_caps_unref(caps);
    GstBuffer *frame = gst_buffer_new_allocate(NULL, width*height*4, NULL);
    gst_buffer_memset(frame, 0, 0, width*height*4);
    for (int y=bar_y; y<height-bar_y; ++y)
        gst_buffer_memset(frame, (y*width+bar_x)*4, 182, (width-2*bar_x)*4);
    int w=0,h=0;
    for(int n=0;n<3;++n) {
        g_assert_cmpint(gst_app_src_push_buffer(GST_APP_SRC(source), gst_buffer_ref(frame)), ==, GST_FLOW_OK);
        GstSample *sample = gst_app_sink_try_pull_sample(GST_APP_SINK(sink), 2*GST_SECOND);
        g_assert_nonnull(sample);
        GstVideoInfo info;
        g_assert_true(gst_video_info_from_caps(&info, gst_sample_get_caps(sample)));
        w = info.width; h = info.height;
        g_assert_cmpint(w, ==, width);
        g_assert_cmpint(h, ==, height);
        g_assert_cmpint((int64_t)w * info.par_n * ratio_h, ==, (int64_t)h * info.par_d * ratio_w);
        GstMapInfo data;
        gst_buffer_map(frame, &data, GST_MAP_READ);
        GstBuffer *out = gst_sample_get_buffer(sample);
        g_assert_cmpuint(gst_buffer_get_size(out), ==, data.size);
        g_assert_cmpint(gst_buffer_memcmp(out, 0, data.data, data.size), ==, 0);
        gst_buffer_unmap(frame, &data);
        gst_sample_unref(sample);
    }
    gst_buffer_unref(frame);
    g_print("%dx%d padding %d/%d -> %dx%d\n",width,height,bar_x,bar_y,w,h);
}

int main(int argc, char **argv) {
    gst_init(&argc, &argv);
    g_assert_cmpint(socketpair(AF_UNIX,SOCK_SEQPACKET,0,sockets),==,0);
    char fd[16];
    snprintf(fd,sizeof(fd),"%d",sockets[1]);
    setenv("RLTV_UI_FD",fd,1);
    setenv("RLTV_PICTURE","size 1920 1080 1",1);
    GError *error=NULL;
    GstElement *pipe = gst_parse_launch("appsrc name=source format=time ! videoconvert name=tv_convert ! "
        "video/x-raw,format=BGRx ! identity name=tv_scale ! videoscale ! appsink name=sink sync=false",&error);
    g_assert_no_error(error);
    source = gst_bin_get_by_name(GST_BIN(pipe),"source");
    sink = gst_bin_get_by_name(GST_BIN(pipe),"sink");
    tv_install_scaling(pipe);
    gst_element_set_state(pipe,GST_STATE_PLAYING);
    check(1024,768,0,0,16,9);
    resize("size 1920 1080 0");
    check(1024,768,0,0,4,3);
    resize("size 3840 2160 1");
    check(768,1024,0,0,16,9);
    check(406,720,0,0,16,9);
    check(720,406,0,0,16,9);
    check(1280,720,160,0,16,9);
    check(1024,768,0,96,16,9);
    resize("size 1024 768 1");
    check(1280,720,0,0,4,3);
    resize("size 3840 2160 0");
    check(768,1024,0,0,3,4);
    gst_element_set_state(pipe,GST_STATE_NULL);
    gst_object_unref(source); gst_object_unref(sink); gst_object_unref(pipe);
    close(sockets[0]); close(sockets[1]);
    return 0;
}
