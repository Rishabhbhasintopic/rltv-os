import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadNavigation } from "./testNavigation";

function key(key: string, repeat = false) {
  const event = new KeyboardEvent("keydown", {key, repeat, cancelable: true});
  window.dispatchEvent(event);
  return event.defaultPrevented;
}
const focus = () => document.querySelector(".rltv-spatial-focus")?.id;

function place(el: Element, left: number, top: number, width = 50, height = 40) {
  el.getBoundingClientRect = () => new DOMRect(left,top,width,height);
}

function playlist(count = 8) {
  document.body.innerHTML = `<header><input id="search" data-testid="search-input"></header>
    <main><div role="option" aria-selected="true" id="songs">Songs</div>
      ${Array.from({length:count}, (_,i) => `<div role="row">
        <div id="song${i}" role="presentation" data-testid="tracklist-row">
          <div role="gridcell"><button id="play${i}" style="opacity:0">Play</button></div>
          <div role="gridcell"><a href="/track/${i}">Track</a><a href="/artist/${i}">Artist</a></div>
          <button id="like${i}">Like</button><button id="more${i}" aria-haspopup="menu">More</button>
        </div></div>`).join("")}
    </main>`;
  place(document.querySelector("#search")!,100,10,400);
  place(document.querySelector("#songs")!,300,65,70);
  document.querySelectorAll("[data-testid=tracklist-row]").forEach((row,i) => {
    place(row,300,130+i*60,800,54);
    row.querySelectorAll("button,a").forEach((child,n) => place(child,310+150*n,135+i*60));
  });
}

describe("Spotify with the shared remote", () => {
  beforeEach(() => {
    document.body.replaceChildren();
    vi.useFakeTimers();
  });

  it("keeps one stop per song and invokes the intended control exactly once", () => {
    playlist();
    const play = vi.fn(), like = vi.fn();
    document.querySelector("#play1")!.addEventListener("click", play);
    document.querySelector("#like1")!.addEventListener("click", like);
    loadNavigation("https://open.spotify.com/playlist/demo");
    key("ArrowDown"); key("ArrowDown");
    expect(focus()).toBe("song1");
    key("Enter"); key("Enter",true);
    expect(play).toHaveBeenCalledTimes(1);
    key("ArrowRight"); key("Enter");
    expect(like).toHaveBeenCalledTimes(1);
    key("ArrowRight");
    expect(focus()).toBe("more1");
    key("ArrowDown");
    expect(focus()).toBe("song2");
    key("ArrowUp"); key("ArrowRight"); key("Escape");
    expect(focus()).toBe("song1");
  });

  it("returns to the search field via the selected tab, without typing until OK", () => {
    playlist();
    const keyboard = vi.fn();
    loadNavigation("https://open.spotify.com/search/example/tracks",keyboard);
    key("ArrowDown"); key("ArrowUp");
    expect(focus()).toBe("songs");
    key("ArrowUp");
    expect(focus()).toBe("search");
    expect(keyboard).not.toHaveBeenCalled();
    key("Enter");
    expect(keyboard).toHaveBeenCalledWith(document.querySelector("#search"));
    key("ArrowDown"); key("ArrowDown");
    expect(focus()).toBe("song0");
  });

  it("stays in a pop-up and restores the song when it closes", () => {
    playlist();
    loadNavigation("https://open.spotify.com/search/test");
    key("ArrowDown"); key("ArrowDown"); key("ArrowRight"); key("ArrowRight");
    const menu = document.createElement("div");
    menu.setAttribute("role","menu");
    menu.innerHTML = '<button id="action">Add</button><button id="close" aria-label="Close">Close</button>';
    document.body.appendChild(menu);
    place(menu,500,300,300,200);
    place(menu.children[0],520,340);
    place(menu.children[1],520,400);
    menu.children[1].addEventListener("click",()=>menu.remove());
    key("ArrowDown"); key("ArrowUp");
    expect(focus()).toBe("action");
    key("Escape"); vi.advanceTimersByTime(90);
    expect(focus()).toBe("song1");
  });

  it("avoids repeated whole-document scans while holding Down", () => {
    playlist(120);
    loadNavigation("https://open.spotify.com/playlist/long");
    const scan = vi.spyOn(document,"querySelectorAll");
    key("ArrowDown");
    for (let i=0;i<9;i++) {
      key("ArrowDown",true); key("ArrowDown",true);
      vi.advanceTimersByTime(18);
    }
    expect(focus()).toBe("song9");
    expect(scan.mock.calls.filter(([selector]) => selector.includes("[role=gridcell]")).length).toBe(1);
    scan.mockRestore();
  });

  it("routes play, pause, previous and next to the player without stealing focus", () => {
    playlist();
    loadNavigation("https://open.spotify.com/album/test");
    key("ArrowDown");
    for (const [name,id] of [["MediaPlayPause","playpause"],["MediaTrackNext","skip-forward"],["MediaTrackPrevious","skip-back"]]) {
      const button = document.createElement("button");
      button.dataset.testid = "control-button-" + id;
      const click = vi.fn();
      button.addEventListener("click",click);
      document.body.appendChild(button);
      expect(key(name)).toBe(true);
      key(name,true);
      expect(click).toHaveBeenCalledTimes(1);
      expect(focus()).toBe("song0");
    }
  });

  it("does not activate a different row if the selected song disappears", () => {
    playlist();
    loadNavigation("https://open.spotify.com/playlist/changed");
    key("ArrowDown");
    const click = vi.fn();
    document.querySelector("#play1")!.addEventListener("click",click);
    document.querySelector("#song0")!.remove();
    key("Enter");
    expect(click).not.toHaveBeenCalled();
    expect(focus()).toBe("song1");
  });

  it("holds the last search result until one more row arrives, without skipping it", async () => {
    playlist(2);
    const ad = document.createElement("button");
    ad.id = "signup";
    document.body.append(ad);
    place(ad,400,360);
    const row = document.querySelector("#song1")!.parentElement!;
    const append = () => {
      const wrap = document.createElement("div");
      wrap.setAttribute("role","row");
      wrap.innerHTML = '<div id="song2" data-testid="tracklist-row"></div>';
      place(wrap.children[0],300,242,800,54);
      row.after(wrap);
    };
    loadNavigation("https://open.spotify.com/search/test/tracks");
    key("ArrowDown"); key("ArrowDown"); key("ArrowDown"); key("ArrowDown");
    expect(focus()).toBe("song1");
    append();
    await Promise.resolve();
    expect(focus()).toBe("song2");
    key("ArrowDown"); key("ArrowUp");
    expect(focus()).toBe("song1");
    document.querySelector("#song2")!.parentElement!.remove();
    append();
    await Promise.resolve();
    expect(focus()).toBe("song1");
  });
});
