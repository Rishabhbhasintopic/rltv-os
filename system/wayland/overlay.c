/* RLTV display layers for Cage 0.2.0. No window activation or client focus changes.
 * A private socketpair carries fixed-size premultiplied frames from overlay.py.
 * The compositor never waits for HTTP, fonts, network or audio operations. */
#define _GNU_SOURCE
#include <drm_fourcc.h>
#include <errno.h>
#include <fcntl.h>
#include <linux/input-event-codes.h>
#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/wait.h>
#include <unistd.h>
#include <xkbcommon/xkbcommon-keysyms.h>
#include <wlr/interfaces/wlr_buffer.h>
#include <wlr/types/wlr_keyboard.h>
#include <wlr/types/wlr_output_layout.h>
#include <wlr/types/wlr_scene.h>
#include <wlr/types/wlr_seat.h>
#include "server.h"
#include "seat.h"

struct frame {
    struct wlr_buffer base;
    unsigned char pixels[];
};

static struct {
    struct cg_server *server;
    struct wl_event_source *source, *hold;
    struct wlr_scene_tree *tree;
    struct wlr_scene_buffer *panel, *volume;
    int fd;
    pid_t helper;
    bool in_app;
    bool consumed[KEY_MAX+1];
    uint32_t pending_ok, pressed_at;
    struct wlr_surface *pressed_on;
} tv = {.fd = -1};

static void destroy(struct wlr_buffer *b) { free(b); }
static bool pixels(struct wlr_buffer *b, uint32_t flags, void **ptr, uint32_t *format, size_t *stride) {
    if (flags & WLR_BUFFER_DATA_PTR_ACCESS_WRITE) return false;
    *ptr = ((struct frame *)b)->pixels;
    *format = DRM_FORMAT_ARGB8888;
    *stride = b->width * 4;
    return true;
}
static void end_access(struct wlr_buffer *b) { (void)b; }
static const struct wlr_buffer_impl impl = {
    .destroy = destroy, .begin_data_ptr_access = pixels, .end_data_ptr_access = end_access
};

#include "pointer.inc"

static void clear(struct wlr_scene_buffer **layer) {
    if (*layer) wlr_scene_node_destroy(&(*layer)->node);
    *layer = NULL;
}

static bool no_input(struct wlr_scene_buffer *buffer, double *x, double *y) {
    (void)buffer; (void)x; (void)y;
    return false;
}

void tv_position(void) {
    if (!tv.panel && !tv.volume) return;
    struct wlr_box box;
    wlr_output_layout_get_box(tv.server->output_layout, NULL, &box);
    if (!box.width || !box.height) return;
    double scale = box.height / 1080.0;
    if (scale * 730 > box.width) scale = box.width / 730.0;
    int gap = 38 * scale;
    int right = box.x + box.width;
    if (tv.panel) {
        int w = 632 * scale, h = 1000 * scale;
        right -= w + gap;
        wlr_scene_buffer_set_dest_size(tv.panel, w, h);
        wlr_scene_node_set_position(&tv.panel->node, right, box.y + (box.height - h) / 2);
    }
    if (tv.volume) {
        int w = 492 * scale, h = 114 * scale;
        int width = right - box.x > w + gap ? right - box.x : box.width;
        wlr_scene_buffer_set_dest_size(tv.volume, w, h);
        wlr_scene_node_set_position(&tv.volume->node, box.x + (width - w) / 2, box.y + gap);
    }
    if (tv.tree->node.link.next != &tv.server->scene->tree.children)
        wlr_scene_node_raise_to_top(&tv.tree->node);
}

static void paint(char type, int fd) {
    int w = type == 'P' ? 632 : 492;
    int h = type == 'P' ? 1000 : 114;
    ssize_t size = w * h * 4;
    struct frame *frame = malloc(sizeof(*frame) + size);
    if (!frame) return;
    if (pread(fd, frame->pixels, size, 0) != size) { free(frame); return; }
    wlr_buffer_init(&frame->base, &impl, w, h);
    struct wlr_scene_buffer **layer = type == 'P' ? &tv.panel : &tv.volume;
    if (*layer) wlr_scene_buffer_set_buffer(*layer, &frame->base);
    else *layer = wlr_scene_buffer_create(tv.tree, &frame->base);
    wlr_buffer_drop(&frame->base);
    if (*layer) (*layer)->point_accepts_input = no_input;
    if (tv.volume) wlr_scene_node_raise_to_top(&tv.volume->node);
    tv_position();
}

static void cancel_hold(void) {
    if (tv.hold) wl_event_source_timer_update(tv.hold, 0);
    tv.pending_ok = 0;
}

static void detach(void) {
    tv.in_app = false;
    cancel_hold();
    if (tv.hold) wl_event_source_remove(tv.hold);
    tv.hold = NULL;
    clear(&tv.panel);
    clear(&tv.volume);
    if (tv.source) wl_event_source_remove(tv.source);
    tv.source = NULL;
    if (tv.fd >= 0) close(tv.fd);
    tv.fd = -1;
}

static int receive(int socket_fd, uint32_t mask, void *unused) {
    (void)unused;
    if (mask & (WL_EVENT_HANGUP | WL_EVENT_ERROR)) { detach(); return 0; }
    char op = 0;
    struct iovec iov = { .iov_base = &op, .iov_len = 1 };
    union { struct cmsghdr align; char buf[CMSG_SPACE(sizeof(int))]; } control;
    struct msghdr msg = {.msg_iov=&iov, .msg_iovlen=1,
        .msg_control=control.buf, .msg_controllen=sizeof(control.buf)};
    ssize_t n = recvmsg(socket_fd, &msg, MSG_CMSG_CLOEXEC | MSG_DONTWAIT);
    if (n < 0 && (errno == EINTR || errno == EAGAIN)) return 0;
    if (n <= 0) { detach(); return 0; }
    struct cmsghdr *c = CMSG_FIRSTHDR(&msg);
    if (c && c->cmsg_level == SOL_SOCKET && c->cmsg_type == SCM_RIGHTS) {
        int fd;
        memcpy(&fd, CMSG_DATA(c), sizeof(fd));
        if (op == 'P' || op == 'V') paint(op, fd);
        close(fd);
    }
    if (op == 'p') clear(&tv.panel);
    if (op == 'v') clear(&tv.volume);
    if (op == 'A' || op == 'L') {
        tv.in_app = op == 'A';
        cancel_hold();
        clear(&tv.panel);
        clear(&tv.volume);
    }
    return 0;
}

static bool command(const char *key) {
    return tv.fd >= 0 && send(tv.fd, key, strlen(key), MSG_NOSIGNAL | MSG_DONTWAIT) > 0;
}

static int long_ok(void *unused) {
    (void)unused;
    if (tv.pending_ok && !tv.panel && tv.in_app && command("MENU")) tv.pending_ok = 0;
    return 0;
}

/* Never forward a release belonging to a consumed press, even after closing.
 * Defer bare OK until release so a long press does not also pause the video. */
bool tv_key(struct cg_seat *seat, struct wlr_keyboard *kb, void *data) {
    struct wlr_keyboard_key_event *e = data;
    if (e->state == WL_KEYBOARD_KEY_STATE_PRESSED) hide_pointer(NULL);
    unsigned k = e->keycode;
    if (k > KEY_MAX) return false;
    if (e->state == WL_KEYBOARD_KEY_STATE_RELEASED) {
        if (!tv.consumed[k]) return false;
        tv.consumed[k] = false;
        if (tv.pending_ok == k + 1) {
            cancel_hold();
            if (tv.panel || tv.pressed_on != seat->seat->keyboard_state.focused_surface) return true;
            wlr_seat_set_keyboard(seat->seat, kb);
            wlr_seat_keyboard_notify_key(seat->seat, tv.pressed_at, k, WL_KEYBOARD_KEY_STATE_PRESSED);
            return false;
        }
        return true;
    }
    if (!tv.in_app || tv.fd < 0) return false;
    const char *action = NULL;
    /* Virtual keyboards assign their own keycodes. Use the resolved symbol
     * for navigation, and keep the physical index for matching releases. */
    unsigned key = k;
    switch (xkb_state_key_get_one_sym(kb->xkb_state, k + 8)) {
        case XKB_KEY_F2: case XKB_KEY_Menu: case XKB_KEY_XF86ContextMenu: key = KEY_MENU; break;
        case XKB_KEY_F10: key = KEY_F10; break;
        case XKB_KEY_F11: key = KEY_F11; break;
        case XKB_KEY_F12: key = KEY_F12; break;
        case XKB_KEY_Return: case XKB_KEY_KP_Enter: case XKB_KEY_XF86Select: key = KEY_ENTER; break;
        case XKB_KEY_Escape: case XKB_KEY_BackSpace: case XKB_KEY_XF86Back: key = KEY_BACK; break;
        case XKB_KEY_Up: key = KEY_UP; break;
        case XKB_KEY_Down: key = KEY_DOWN; break;
        case XKB_KEY_Left: key = KEY_LEFT; break;
        case XKB_KEY_Right: key = KEY_RIGHT; break;
        default: break;
    }
    switch (key) {
        case KEY_F2: case KEY_MENU: case KEY_COMPOSE: case KEY_CONTEXT_MENU: action = "MENU"; break;
        case KEY_F10: action = "MUTE"; break;
        case KEY_F11: action = "VOL_DOWN"; break;
        case KEY_F12: action = "VOL_UP"; break;
        /* The system evdev daemon already applies these keys, exactly once. */
        case KEY_VOLUMEUP: case KEY_VOLUMEDOWN: case KEY_MUTE: return tv.consumed[k] = true;
        case KEY_OK: case KEY_ENTER: case KEY_SELECT: case KEY_KPENTER:
            if (tv.panel) { action = "OK"; break; }
            if (wlr_keyboard_get_modifiers(kb) & (WLR_MODIFIER_ALT|WLR_MODIFIER_CTRL|WLR_MODIFIER_LOGO)) return false;
            if (!tv.hold || wl_event_source_timer_update(tv.hold, 600) < 0) return false;
            tv.pending_ok = k + 1;
            tv.pressed_at = e->time_msec;
            tv.pressed_on = seat->seat->keyboard_state.focused_surface;
            return tv.consumed[k] = true;
        default: break;
    }
    if (tv.panel && !action) {
        switch (key) {
            case KEY_LEFT: action = "LEFT"; break;
            case KEY_RIGHT: action = "RIGHT"; break;
            case KEY_UP: action = "UP"; break;
            case KEY_DOWN: action = "DOWN"; break;
            case KEY_BACK: case KEY_ESC: case KEY_EXIT: case KEY_BACKSPACE: action = "BACK"; break;
            case KEY_F1: case KEY_HOME: case KEY_HOMEPAGE: action = "CLOSE"; break;
            default: return tv.consumed[k] = true;
        }
    }
    if (!action) return false;
    tv.consumed[k] = command(action);
    return tv.consumed[k];
}

void tv_start(struct cg_server *server) {
    start_pointer(server);
    int pair[2];
    tv.server = server;
    tv.tree = wlr_scene_tree_create(&server->scene->tree);
    if (!tv.tree || socketpair(AF_UNIX, SOCK_SEQPACKET | SOCK_CLOEXEC, 0, pair) < 0) return;
    tv.helper = fork();
    if (tv.helper == 0) {
        close(pair[0]);
        if (dup2(pair[1], 3) < 0 || fcntl(3, F_SETFD, 0) < 0) _exit(1);
        close_range(4, ~0U, 0);
        sigset_t empty;
        sigemptyset(&empty);
        sigprocmask(SIG_SETMASK, &empty, NULL);
        execl("/usr/bin/python3", "python3", "-I", "-B", "/opt/rltv/system/wayland/overlay.py", (char *)NULL);
        _exit(1);
    }
    close(pair[1]);
    tv.fd = pair[0];
    if (tv.helper < 0) { detach(); return; }
    struct wl_event_loop *loop = wl_display_get_event_loop(server->wl_display);
    tv.hold = wl_event_loop_add_timer(loop, long_ok, NULL);
    tv.source = wl_event_loop_add_fd(loop, tv.fd, WL_EVENT_READABLE, receive, NULL);
    if (!tv.source) detach();
}

void tv_stop(void) {
    stop_pointer();
    detach();
    if (tv.helper > 0) {
        kill(tv.helper, SIGTERM);
        waitpid(tv.helper, NULL, 0);
    }
}
