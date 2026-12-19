// Run with Playwright. Only local markup, fake TV and test fields are used.
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const {chromium, webkit} = require("playwright");
const base = path.resolve(__dirname, "../../system/app-adapter");
const remote = fs.readFileSync(path.join(base,"companion.html"), "utf8");
const ext = path.join(base,"chromium-tv-extension");
const timeout = {timeout:3000};

async function trackpad(browser, name) {
  const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  const errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  p.setDefaultTimeout(3500);
  await p.route("**/*", r=>r.fulfill({contentType:"text/html",body:remote}));
  await p.addInitScript(()=>{
    localStorage.setItem("rltv_device","test");
    window.events=[];
    window.WebSocket=class {
      constructor() {setTimeout(()=>this.onopen(),5)}
      send() {this.onmessage()}
      close() {}
    };
    window.fetch=async (_,options)=>{
      const body=JSON.parse(options.body);
      window.events.push(body);
      const ok=!(body.kind==="keyboard" && !window.fieldReady);
      return {status:ok?200:409,json:async()=>({ok,message:"Check the TV"})};
    };
  });
  await p.goto("http://tv.test/companion");
  await p.waitForSelector("body.ready");
  await p.click("#mouse");
  await p.click("#speedButton");
  await p.locator('#sensitivity').fill('1.4');
  assert.equal(await p.innerText("#speedBadge"),"1.4×");
  await p.reload();
  await p.waitForSelector("body.ready");
  assert.equal(await p.innerText("#speedBadge"),"1.4×");
  await p.click("#speedButton");
  await p.click("#resetSpeed");
  assert.equal(await p.innerText("#speedBadge"),"1.0×");
  await p.click(".close");
  const travel=await p.evaluate(()=>{
    function run(distance,time,count,scale=1) {
      const prev={x:0,y:0,t:0};
      let total=0;
      for(let n=1;n<=count;++n) {
        const [x,y]=acceleratedDelta(prev,{clientX:n*distance/count,clientY:0,timeStamp:n*time/count},scale);
        if(y) throw Error("y drift");
        total+=x;
      }
      return total;
    }
    return [run(180,300,18),run(180,300,36),run(180,300,72),run(180,90,9),run(180,1800,180),run(180,300,36,2),run(-180,300,36),run(10,500,100)];
  });
  const [s60,s120,s240,fast,slow,boosted,negative,micro]=travel;
  assert(Math.abs(s60-s120)<=1 && Math.abs(s120-s240)<=1);
  assert(fast>s60 && slow<s60 && Math.abs(boosted-2*s60)<=1 && negative===-s60);
  assert(micro>=8 && micro<=9);
  for(const [width,height] of [[320,568],[390,844],[844,390]]) {
    await p.setViewportSize({width,height});
    const size=await p.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.scrollHeight,document.getElementById("track").offsetHeight]);
    assert(size[0]<=width && size[2]>=95,String(size));
    if(process.env.PHONE_SCREEN)await p.screenshot({path:process.env.PHONE_SCREEN+"/"+name+width+".jpg",fullPage:true});
  }
  await p.setViewportSize({width:390,height:844});
  await p.evaluate(()=>{
    const pad=document.querySelector("#track");
    pad.setPointerCapture=()=>{};
    const emit=(type,id,x,y)=>pad.dispatchEvent(new PointerEvent("pointer"+type,{pointerId:id,clientX:x,clientY:y,button:0}));
    events.length=0;
    emit("down",1,5,3); emit("move",1,42,22); emit("up",1,42,22);
    emit("down",2,3,3); emit("up",2,3,3);
    emit("down",3,3,3); emit("down",4,3,3); emit("move",3,4,58);
    emit("up",3,4,58); emit("up",4,3,3);
    emit("down",5,3,3); emit("down",6,3,3); emit("up",5,3,3); emit("up",6,3,3);
  });
  await p.waitForFunction(()=>events.length>=4,undefined,timeout);
  assert.deepEqual(await p.evaluate(()=>events.map(e=>e.op)),["move","click","scroll","right"]);
  await p.click('[data-sheet="keyboard"]');
  await p.fill("#typing","My film");
  await p.click("#keyboard .primary");
  await p.waitForFunction(()=>document.querySelector("#status").textContent==="Check the TV");
  await p.click(".close");
  await p.click('[data-sheet="keyboard"]');
  assert.equal(await p.inputValue("#typing"),"My film");
  await p.evaluate(()=>window.fieldReady=true);
  await p.click("#keyboard .primary");
  await p.waitForFunction(()=>!document.querySelector("#typing").value);
  assert.deepEqual(errors,[]);
  console.log(name,"trackpad, keyboard and retry OK",travel.join(" "));
  await p.close();
}

async function typing(browser) {
  const p=await browser.newPage();
  const errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  await p.route("**/*",r=>r.fulfill({contentType:"text/html",body:'<input id="a" type="search"><input id="b" type="text"><input id="limited" maxlength="2"><div id="shadow"></div>'}));
  await p.goto("https://player.test/");
  await p.evaluate(()=>{
    window.chrome??={};
    chrome.runtime={sendMessage(){},onMessage:{addListener(fn){window.msg=fn}}};
    document.querySelector("#shadow").attachShadow({mode:"open"}).innerHTML="<input>";
  });
  for (const file of ["navigation.js","content_script.js"]) await p.addScriptTag({path:path.join(ext,file)});
  await p.focus("#a");
  await p.locator(".rltv-osk-key").first().click(timeout);
  assert(await p.evaluate(()=>document.activeElement.id==="a"));
  const res=await p.evaluate(()=>{
    const ask=type=>{let response; msg({type,ticket:"t",edit:{op:"insert",text:"🍿TV"}},null,r=>response=r);return response};
    const a=document.querySelector("#a"), b=document.querySelector("#b");
    a.value="xx";a.setSelectionRange(0,2);
    const ok=ask("PHONE_FOCUS").ready&&ask("PHONE_TYPE").applied;
    ask("PHONE_FOCUS");b.focus();
    const switched=ask("PHONE_TYPE").applied;
    const limited=document.querySelector("#limited");
    limited.focus();ask("PHONE_FOCUS");const overflow=ask("PHONE_TYPE").applied;
    document.querySelector("#shadow").shadowRoot.querySelector("input").focus();
    const shadow=ask("PHONE_FOCUS").ready&&ask("PHONE_TYPE").applied;
    return [ok,a.value,b.value,switched,overflow,limited.value,shadow];
  });
  assert.deepEqual(res,[true,"🍿TV","",false,false,"",true]);
  assert.deepEqual(errors,[]);
  console.log("TV extension focus, selection, field switch, length and shadow DOM OK");
  await p.close();
}
(async()=>{
  for(const [engine,opts,name] of [[chromium,{channel:"chrome"},"chromium"],[webkit,{},"webkit"]]){
    const browser=await engine.launch(opts);
    try {await trackpad(browser,name);if(name==="chromium")await typing(browser);}
    finally{await browser.close()}
  }
})().catch(e=>{console.error(e);process.exitCode=1});
