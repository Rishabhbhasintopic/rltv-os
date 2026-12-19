// Offline app fixtures. The extension receives the same two messages as a
// paired phone, including the gap between field selection and actual typing.
const {chromium} = require("playwright");
const path = require("node:path");
const assert = require("node:assert/strict");
const ext = path.resolve(__dirname, "../../system/app-adapter/chromium-tv-extension");

async function run(p) {
  let body;
  const query = "Café & 火 🍿";
  p.setDefaultTimeout(3000);
  await p.route("**/*", r => r.fulfill({contentType:"text/html",body}));
  async function open(url, markup, target) {
    body = markup;
    await p.goto("https://" + url);
    await p.evaluate(() => {
      window.chrome ??= {};
      chrome.runtime = {sendMessage(){}, onMessage:{addListener(fn){window.receive = fn}}};
    });
    for (const file of ["navigation.js","content_script.js"]) await p.addScriptTag({path:path.join(ext,file)});
    if (target) {
      await p.keyboard.press("ArrowUp");
      await p.waitForSelector(target + ".rltv-spatial-focus");
    }
  }
  const ask = (type,op="insert") => p.evaluate(msg =>
    new Promise(resolve => window.receive(msg, null, resolve)),
    {type,ticket:"fixture",edit:{op,text:op==="insert" ? query : ""}});
  const ready = async () => (await ask("PHONE_FOCUS")).ready;
  const apply = async op => (await ask("PHONE_TYPE",op)).applied;

  for (const [url,attrs] of [
    ["open.spotify.com/search",'data-testid="search-input" type="search"'],
    ["www.sonyliv.com/search",'placeholder="Search shows"'],
    ["www.google.com/",'name=q'],
    ["www.netflix.com/search",'data-uia="search-box-input"'],
    ["www.primevideo.com/search",'name=phrase']
  ]) {
    await open(url, '<main><input id=q '+attrs+' oninput="window.result=[this.value,event.data,event.inputType]"></main>', "#q");
    assert.equal(await p.evaluate(()=>document.activeElement.id),"");
    assert(await ready() && await apply(),url);
    assert.deepEqual(await p.evaluate(()=>window.result),[query,query,"insertText"]);
    assert.equal(await p.locator("#rltv-inline-osk.visible").count(),0);
    assert(await ready() && await apply("backspace"));
    assert.equal(await p.inputValue("#q"),"Café & 火 ");
    await p.keyboard.press("Enter");
    assert.equal(await p.locator("#rltv-inline-osk.visible").count(),1);
  }
  for (const prime of [true,false]) {
    const attrs = prime ? 'data-testid=pv-nav-search-dropdown-trigger' : 'class=searchTab';
    const panel = prime ? '<div data-testid=pv-nav-search-dropdown><input id=q name=phrase></div>' :
      '<div class=searchInput><input id=q type=search></div>';
    await open(prime ? "www.primevideo.com/store" : "www.netflix.com/browse",
      '<main><button '+attrs+' id=btn>Search</button></main><script>window.clicks=0;btn.onclick=()=>{clicks++;'+
      'setTimeout(()=>{btn.outerHTML="'+panel+'"},180)}</script>',"#btn");
    if (prime) await p.keyboard.press("Enter"); // Already opening when Send arrives.
    assert(await ready() && await apply());
    assert.equal(await p.inputValue("#q"),query);
    assert.equal(await p.evaluate(()=>window.clicks),1);
  }
  await open("www.youtube.com/tv#/search","<main>Search</main>");
  assert(await ready() && await apply());
  assert.equal(new URLSearchParams(p.url().split("?")[1]).get("q"),query);
  assert(await ready());
  await p.evaluate(()=>location.hash="/home");
  assert.equal(await apply(),false);
  assert.equal(await ready(),false);

  for (const attrs of ['type=password placeholder=Search','readonly type=search','type=text']) {
    await open("player.test/",'<input id=q '+attrs+'>', "#q");
    assert.equal(await ready(),false);
    assert.equal(await p.inputValue("#q"),"");
  }
  await open("player.test/",'<input id=q type=search onbeforeinput="event.preventDefault()">',"#q");
  assert(await ready());
  assert.equal(await apply(),false);
  assert.equal(await p.inputValue("#q"),"");
  await open("www.primevideo.com/store",'<input id=q type=search oninput="list.hidden=false"><div hidden id=list role=listbox>Suggestion</div>',"#q");
  assert(await ready() && await apply());
  assert.equal(await p.inputValue("#q"),query);
  await open("player.test/",'<input id=q type=search>',"#q");
  assert(await ready());
  await p.evaluate(()=>document.body.insertAdjacentHTML("beforeend",'<div role=dialog>Confirm</div>'));
  assert.equal(await apply(),false);
  assert.equal(await p.inputValue("#q"),"");
  console.log("Phone search, delayed panels, TV keyboard, Unicode, modal and unrelated fields passed");
}

(async()=>{
  const browser = await chromium.launch({channel:"chrome"});
  try {await run(await browser.newPage());}
  finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
