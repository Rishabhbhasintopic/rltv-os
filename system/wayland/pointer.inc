/* Included in overlay.c to share its read-only ARGB frame implementation.
 * Cursor buffers stay outside the scene graph and never take input focus. */
#include <wlr/types/wlr_cursor.h>
#include "cursor_art.h"

static struct {
    struct wlr_cursor *cursor;
    struct wl_event_source *idle, *pulse;
    struct frame *frames[PULSE_STEPS+1];
    int size, phase;
    unsigned buttons;
    bool visible;
} pointer;

static void drop_frames(void) {
    for (int i = 0; i <= PULSE_STEPS; ++i) {
        if (pointer.frames[i]) wlr_buffer_drop(&pointer.frames[i]->base);
        pointer.frames[i] = NULL;
    }
}

static void draw_pointer(int phase) {
    int size = pointer.size;
    struct frame *frame = pointer.frames[phase];
    if (!frame) {
        size_t bytes = size * size * 4;
        const unsigned char *art = size == 64 ? art_64 : size == 80 ? art_80 : art_144;
        frame = malloc(sizeof(*frame) + bytes);
        if (!frame) return;
        memcpy(frame->pixels, art + phase * bytes, bytes);
        wlr_buffer_init(&frame->base, &impl, size, size);
        pointer.frames[phase] = frame;
    }
    wlr_cursor_set_buffer(pointer.cursor, &frame->base, size/4, size/4, 1);
    pointer.visible = true;
    pointer.phase = phase;
}

static int next_phase(void *unused) {
    (void)unused;
    if (!pointer.visible) return 0;
    draw_pointer((pointer.phase + 1) % (PULSE_STEPS + 1));
    if (pointer.phase) wl_event_source_timer_update(pointer.pulse, 33);
    return 0;
}

static int hide_pointer(void *unused) {
    (void)unused;
    if (!pointer.visible || pointer.buttons) return 0;
    if (pointer.pulse) wl_event_source_timer_update(pointer.pulse, 0);
    wlr_cursor_unset_image(pointer.cursor);
    pointer.visible = false;
    return 0;
}

void tv_pointer_reset(void) {
    pointer.buttons = 0;
    hide_pointer(NULL);
}

void tv_pointer_motion(struct cg_seat *seat) {
    if (!pointer.idle) return;
    struct wlr_cursor *c = seat->cursor;
    struct wlr_output *out = wlr_output_layout_output_at(seat->server->output_layout, c->x, c->y);
    int w = 0, h = 0;
    if (out) wlr_output_effective_resolution(out, &w, &h);
    int size = h >= 1800 ? 144 : h >= 900 ? 80 : 64;
    if (size != pointer.size) {
        drop_frames();
        pointer.size = size;
        pointer.visible = false;
    }
    if (!pointer.visible) draw_pointer(0);
    wl_event_source_timer_update(pointer.idle, 2400);
}

void tv_pointer_button(struct cg_seat *seat, bool pressed) {
    if (pressed) pointer.buttons++;
    else if (pointer.buttons) pointer.buttons--;
    tv_pointer_motion(seat);
    if (pressed && pointer.pulse && pointer.visible) {
        draw_pointer(1);
        wl_event_source_timer_update(pointer.pulse, 33);
    }
}

static void start_pointer(struct cg_server *server) {
    struct wl_event_loop *loop = wl_display_get_event_loop(server->wl_display);
    pointer.cursor = server->seat->cursor;
    pointer.idle = wl_event_loop_add_timer(loop, hide_pointer, NULL);
    pointer.pulse = wl_event_loop_add_timer(loop, next_phase, NULL);
    if (pointer.idle) wlr_cursor_unset_image(pointer.cursor);
}

bool tv_pointer_enabled(void) {
    return pointer.idle != NULL;
}

static void stop_pointer(void) {
    if (pointer.pulse) wl_event_source_remove(pointer.pulse);
    if (pointer.idle) wl_event_source_remove(pointer.idle);
    pointer.idle = pointer.pulse = NULL;
    pointer.visible = false;
    drop_frames();
}
