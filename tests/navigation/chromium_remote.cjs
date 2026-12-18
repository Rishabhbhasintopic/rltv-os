// Run with Playwright and its Chromium binary installed. All pages are local fixtures.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const ext = path.resolve(__dirname, "../../system/app-adapter/chromium-tv-extension");
const manifest = require(path.join(ext, "manifest.json"));
const shared = manifest.content_scripts.find(s => s.matches.includes("<all_urls>"));

async function install(page, url, body) {
  await page.route("**/*", route => route.fulfill({contentType:"text/html", body}));
  await page.goto(url);
  await page.evaluate(() => {
    window.chrome ??= {};
    window.chrome.runtime = {
      onMessage:{addListener(listener){ window.receive = listener; }},
      sendMessage(){}
    };
  });
  for (const file of shared.css) await page.addStyleTag({path:path.join(ext,file)});
  for (const file of shared.js) await page.addScriptTag({path:path.join(ext,file)});
}

async function run(browser) {
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await install(page,"https://open.spotify.com/search/remote/tracks",`
    <style>
      body{margin:0} main{overflow:auto;height:760px}
      [data-testid=tracklist-row]{display:flex;height:56px;align-items:center;gap:16px}
      a{margin-right:auto}input,button{height:34px}
    </style>
    <header><input data-testid="search-input" id="search" type="search"></header>
    <main>${Array.from({length:300},(_,i)=>`
      <div data-testid="tracklist-row" id="song${i}">
        <div role="gridcell"><button id="play${i}" style="opacity:0">Play</button></div>
        <div role="gridcell"><a href="/track/${i}">Song ${i}</a><a href="/artist/${i}">Artist</a></div>
        <button>Like</button><button>More</button>
      </div>`).join("")}</main>
    <footer data-testid="now-playing-bar">
      <button id="prev" data-testid="control-button-skip-back">Previous</button>
      <button id="pause" data-testid="control-button-playpause">Pause</button>
      <button id="next" data-testid="control-button-skip-forward">Next</button>
    </footer>`);
  await page.evaluate(() => {
    window.clicked = [];
    document.addEventListener("click", e => window.clicked.push(e.target.id));
    window.remote = action => window.receive({type:"REMOTE_KEY",action,deviceName:"Phone Companion"});
  });
  const remote = action => page.evaluate(action=>window.remote(action),action);
  const toggles = await page.evaluate(() => {
    const requests = [];
    const send = chrome.runtime.sendMessage;
    chrome.runtime.sendMessage = msg => {
      if (msg.type === "RLTV_VOLUME_CMD") requests.push(msg.payload);
    };
    for (const [key, repeat] of [["AudioVolumeMute", false], ["VolumeMute", false],
                                 ["F10", false], ["F10", true]]) {
      window.dispatchEvent(new KeyboardEvent("keydown", {key, code:key, repeat, cancelable:true}));
    }
    chrome.runtime.sendMessage = send;
    return requests;
  });
  assert.deepEqual(toggles, [{toggleMute:true}]);
  const focus = () => page.locator(".rltv-spatial-focus").getAttribute("id",{timeout:1000});
  if (!await page.locator(".rltv-spatial-focus").count()) await remote("DOWN");
  assert.equal(await focus(),"song0");
  await remote("UP");
  assert.equal(await focus(),"search");
  assert.equal(await page.locator("#rltv-inline-osk.visible").count(),0);
  await remote("OK");
  const osk = page.locator("#rltv-inline-osk.visible");
  assert.equal(await osk.count(),1);
  await page.evaluate(() => {window.firstKey = document.querySelector(".rltv-osk-key");});
  await remote("RIGHT");
  await remote("OK");
  assert.equal(await page.inputValue("#search"),"w");
  assert(await page.evaluate(() => window.firstKey === document.querySelector(".rltv-osk-key")));
  await remote("BACK");
  assert.equal(await osk.count(),0);
  await remote("DOWN");
  assert.equal(await focus(),"song0");

  const metrics = await page.evaluate(async () => {
    const original = Document.prototype.querySelectorAll;
    let scans = 0;
    Document.prototype.querySelectorAll = function(selector) {
      if (selector.includes("[role=gridcell]")) scans++;
      return original.call(this,selector);
    };
    const times = [];
    try {
      for (let i=0;i<44;i++) {
        await new Promise(requestAnimationFrame);
        const start = performance.now();
        window.remote(i < 41 ? "DOWN":"UP");
        times.push(performance.now()-start);
      }
    } finally {
      Document.prototype.querySelectorAll = original;
    }
    return {scans,medianMs:times.sort((a,b)=>a-b)[22]};
  });
  assert.equal(await focus(),"song38");
  assert(metrics.scans < 5, "Excessive whole-page scans while scrolling");
  for (const action of ["OK","PLAY_PAUSE","PREV_TRACK","NEXT_TRACK"]) await remote(action);
  assert.deepEqual(await page.evaluate(()=>window.clicked),["play38","pause","prev","next"]);
  assert.equal(await focus(),"song38");
  console.log("300 tracks, 44 moves",metrics);
  const google = await browser.newPage();
  google.setDefaultTimeout(4000);
  for (const address of [false, true]) {
    await install(google, "https://www.google.com/", `
      <a href="/about">About</a><form><textarea name="q"></textarea></form>`);
    await google.locator("textarea.rltv-spatial-focus").waitFor();
    await google.keyboard.press("Enter");
    await google.locator("#rltv-inline-osk.visible").waitFor();
    if (address) {
      await google.locator("textarea").fill("example.org/guide");
      await google.getByText("ENTER", {exact:true}).click();
      await google.waitForURL("https://example.org/guide");
    } else {
      for (const key of ["Enter","ArrowRight","Enter","ArrowDown","ArrowDown","ArrowDown",
        "ArrowRight","ArrowRight","ArrowRight","ArrowRight","Enter"]) await google.keyboard.press(key);
      await google.waitForURL("https://www.google.com/search?q=qw");
    }
  }
  await install(google, "https://www.google.com/search?q=results",
    '<textarea name="q"></textarea><a href="https://example.org/"><h3>First result</h3></a>');
  await google.locator("a.rltv-spatial-focus").waitFor();
  await google.keyboard.press("Enter");
  await google.waitForURL("https://example.org/");
  await google.close();
  console.log("Google search, direct addresses and result activation passed");
  for (const url of ["https://www.youtube.com/tv","https://www.netflix.com/watch/1","https://www.sonyliv.com/live-tv/example"]) {
    const native = await browser.newPage();
    await install(native,url,"<main><video></video><button>Play</button></main>");
    const result = await native.evaluate(() => ["ArrowDown","ArrowRight","Enter","MediaPlayPause"]
      .every(key=>window.dispatchEvent(new KeyboardEvent("keydown",{key,bubbles:true,cancelable:true}))));
    assert(result,url);
    assert.equal(await native.locator(".rltv-spatial-focus").count(),0);
    await native.close();
  }
  assert.deepEqual(errors,[]);
  console.log("Remote, search, keyboard reuse, playback buttons and native controls passed");
}
module.exports = {install};
if (require.main === module) (async()=>{
  const browser = await chromium.launch();
  try {await run(browser);} finally {await browser.close();}
})().catch(error=>{ console.error(error);process.exitCode=1; });
