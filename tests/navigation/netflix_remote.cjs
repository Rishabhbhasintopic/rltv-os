// Offline Chromium exercise for the same companion scripts that ship on the TV.
const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const {install} = require("./chromium_remote.cjs");
const styles = `<style>
  body{margin:0} header{display:flex;gap:12px;padding:10px;position:sticky;top:0;background:#222;z-index:2}
  button,input,header a,.account-dropdown-button{display:block;width:150px;height:44px}
  .slider{display:flex;width:1010px;overflow:hidden}
  .slider-item{flex:none;width:200px;height:118px}
  .slider-refocus{display:block;width:190px;height:108px}
  .lolomoRow{position:relative;margin:14px 0}
  .handleNext,.handlePrev{position:absolute;top:0;left:1020px}
  .previewModal--wrapper,.account-drop-down,[role=listbox]{position:fixed;left:200px;top:65px;width:680px;height:560px;background:#333;z-index:4;padding:15px}
  .previewModal--wrapper div{display:flex;margin-bottom:20px}
  #trailer{position:fixed;inset:0;width:100vw;height:85vh;z-index:-1}
  [hidden]{display:none}
</style>`;
const tile = id => `<div class="slider-item"><div class="title-card-container">
  <a id="${id}" href="/title/${id}" class="slider-refocus">${id}</a>
</div></div>`;
const titles = (name,n) => Array.from({length:n},(_,i)=>tile(name+i)).join("");
const row = (name,n,control="") => `<section class="lolomoRow" id="row${name}">
  <div class="slider">${titles(name,n)}</div>${control}</section>`;
async function fixture(browser,markup,route="browse") {
  const p = await browser.newPage({viewport:{width:1280,height:720}});
  const errors = [];
  p.on("pageerror",e=>errors.push(e.message));
  await install(p,"https://www.netflix.com/"+route,styles+markup);
  const focus = async id => {
    try { await p.locator("#"+id+".rltv-spatial-focus").waitFor({state:"visible",timeout:1700}); }
    catch {
      const got = await p.locator(".rltv-spatial-focus").evaluateAll(es=>es.map(e=>e.id));
      assert.fail(`Expected ${id}, focused ${JSON.stringify(got)}. ${errors.join(" ")}`);
    }
    assert.equal(await p.locator(".rltv-spatial-focus").count(),1);
  };
  const press = async (action,id) => {
    await p.evaluate(action=>window.receive({type:"REMOTE_KEY",action}),action);
    if (id) await focus(id);
  };
  return {p,focus,press,async finish(){assert.deepEqual(errors,[]);await p.close();}};
}

async function signIn(browser) {
  const {p,focus,press,finish}=await fixture(browser,`<a href="/">Logo</a><form>
    <div id="frame"><input id="email" name="userLoginId" style="filter:opacity(0)"></div>
    <div style="overflow:hidden;height:0"><input type="password"></div>
    <button id="continue">Continue</button></form>`,"login");
  await focus("email");
  assert.equal(await p.locator("#frame").evaluate(el=>getComputedStyle(el).outlineStyle),"solid");
  await press("OK");
  assert.equal(await p.locator("#rltv-inline-osk.visible").count(),1);
  await press("BACK","email");
  await press("DOWN","continue");
  await press("UP","email");
  await finish();
}

async function browse(browser) {
  const {p,focus,press,finish} = await fixture(browser,`
    <header><a href="/browse" id="home">Home</a><button id="search" class="searchTab">Search</button>
      <div id="profiles" class="account-dropdown-button" tabindex="0">Profiles</div></header>
    <video id="trailer" autoplay muted></video><main>
    <div class="billboard-links" style="display:flex"><button id="play">Play</button><button id="info">Info</button></div>
    ${row("a",6,'<button class="handleNext">Next</button>')}${row("b",2)}${row("c",5)}</main>`);
  await p.evaluate(() => {
    const $=s=>document.querySelector(s);
    window.turns=0;
    $(".handleNext").onclick=()=>{
      window.turns++;
      setTimeout(()=>{
        $("#rowa .slider").innerHTML=window.nextTitles;
        $(".handleNext").className="handlePrev";
        $(".handlePrev").onclick=()=>{
          $("#rowa .slider").innerHTML=window.prevTitles;
          window.turns++;
        };
      },140);
    };
    $("#profiles").onmouseover = () => {
      if (!$(".account-drop-down")) document.body.insertAdjacentHTML("beforeend",
        '<div class="account-drop-down"><button id="switch">Switch</button><button id="manage">Manage</button></div>');
    };
    $("#profiles").onmouseout=()=>$(".account-drop-down")?.remove();
    $("#search").onclick=()=>setTimeout(()=>{
      $("#search").outerHTML='<div class="searchInput"><input id="query" type="search"></div>';
      $("#query").focus();
    },45);
  });
  await p.evaluate(([a,b])=>{window.prevTitles=a;window.nextTitles=b;},[titles("a",6),titles("d",5)]);
  await focus("play");
  await press("RIGHT","info");
  await press("LEFT","play");
  await press("DOWN","a0");
  for (let i=1;i<=4;i++) await press("RIGHT","a"+i);
  await press("DOWN","b1");
  await press("DOWN","c4");
  await press("UP","b1");
  await press("UP","a4");
  for(let i=0;i<6;i++) await press("RIGHT");
  await focus("d0");
  assert.equal(await p.evaluate(()=>window.turns),1);
  await press("LEFT","a4");
  assert.equal(await p.evaluate(()=>window.turns),2);
  await p.evaluate(()=>document.querySelector(".handlePrev").remove());
  for (let i=3;i>=0;i--) await press("LEFT","a"+i);
  await press("LEFT","search");
  await press("DOWN","a0");
  await press("LEFT","search");
  await press("RIGHT","profiles");
  await press("OK","switch");
  await press("DOWN","manage");
  await press("BACK","profiles");
  await press("LEFT","search");
  await press("OK","query");
  await p.locator("#rltv-inline-osk.visible").waitFor({timeout:1000});
  await press("OK");
  assert.equal(await p.inputValue("#query"),"q");
  await press("BACK","query");
  await press("DOWN","a0");
  await finish();
}

async function details(browser) {
  const {p,focus,press,finish} = await fixture(browser,`<main>${row("x",4)}</main>`);
  await p.evaluate(()=>{
    const $=s=>document.querySelector(s);
    $("#x2").onclick=e=>{
      e.preventDefault();
      setTimeout(()=>{
      history.pushState({}, "", "/browse?jbv=2");
      document.body.insertAdjacentHTML("beforeend",`<section class="previewModal--wrapper">
        <div><button id="resume" data-uia="play-button">Resume</button>
          <button id="list">My List</button><button data-uia="previewModal-closebtn" id="close">Close</button></div>
        <button id="seasons" aria-haspopup="listbox">Season</button>
        <div class="titleCardList--container"><button id="ep">Episode</button></div>
      </section>`);
      $("#list").onclick=()=>window.saved=true;
      $("#seasons").onclick=()=>{
        if ($("#seasonsMenu")) $("#seasonsMenu").remove();
        else document.body.insertAdjacentHTML("beforeend",
          '<section role="listbox" id="seasonsMenu"><button id="s1">One</button><button id="s2">Two</button></section>');
      };
      $("#close").onclick=()=>{
        history.replaceState({}, "", "/browse");
        $("#x2").replaceWith($("#x2").cloneNode(true));
        $(".previewModal--wrapper").remove();
      };
      },240);
    };
  });
  await focus("x0");
  await press("RIGHT","x1");
  await press("RIGHT","x2");
  await press("OK","resume");
  await press("RIGHT","list");
  await press("OK");
  assert(await p.evaluate(()=>window.saved));
  await press("LEFT","resume");
  await press("DOWN","seasons");
  await press("OK","s1");
  await press("DOWN","s2");
  await press("BACK","seasons");
  await press("DOWN","ep");
  await press("BACK","x2");
  await finish();
}

async function searchGrid(browser) {
  const {p,focus,press,finish}=await fixture(browser,`
    <main><div class="galleryLockups" style="display:grid;grid-template-columns:repeat(3,200px)">
      ${titles("hit",9)}</div></main>`,"search?q=example");
  await focus("hit0");
  await press("RIGHT","hit1");
  await press("DOWN","hit4");
  await p.evaluate(()=>{
    for(let i=0;i<16;i++) window.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowDown",repeat:true,cancelable:true}));
  });
  await focus("hit7");
  await press("UP","hit4");
  await press("LEFT","hit3");
  await finish();
}

async function explore(browser) {
  const {focus,press,finish}=await fixture(browser,`<main>${row("r",3)}
    <section class="lolomoRow"><a class="rowTitle" style="display:block;height:32px;width:200px" id="explore" href="/genre">Explore</a>
      <div class="slider">${titles("z",3)}</div></section></main>`);
  await focus("r0");
  await press("DOWN","z0");
  await press("UP","explore");
  await press("UP","r0");
  await finish();
}

async function stress(browser) {
  const rails = Array.from({length:60},(_,i)=>row("r"+i+"t",10)).join("");
  const {p,focus,finish} = await fixture(browser,"<main>"+rails+"</main>");
  await p.evaluate(()=>{
    if (!document.querySelector(".rltv-spatial-focus")) window.receive({type:"REMOTE_KEY",action:"DOWN"});
  });
  await focus("r0t0");
  const result = await p.evaluate(async()=>{
    const query=Document.prototype.querySelectorAll;
    const rect=Element.prototype.getBoundingClientRect;
    let scans=0,reads=0;
    const times=[];
    try{
      Document.prototype.querySelectorAll=function(s){if(s.includes("[role=gridcell]")) scans++;return query.call(this,s);};
      Element.prototype.getBoundingClientRect=function(){reads++;return rect.call(this);};
      for(let i=0;i<48;i++){
        await new Promise(requestAnimationFrame);
        // A changing inline style simulates concurrent page updates.
        document.body.style.setProperty("--progress",String(i));
        const start=performance.now();
        window.receive({type:"REMOTE_KEY",action:["RIGHT","DOWN","LEFT","DOWN"][i%4]});
        times.push(performance.now()-start);
      }
    }finally{
      Document.prototype.querySelectorAll=query;
      Element.prototype.getBoundingClientRect=rect;
    }
    return {scans,reads,medianMs:times.sort((a,b)=>a-b)[24]};
  });
  console.log("600 titles, 48 moves",result);
  await focus("r24t0");
  assert(result.scans<3 && result.reads<1600,"Avoid rebuilding the catalog during adjacent moves");
  await finish();
}
(async()=>{
  const browser=await chromium.launch();
  try{
    for(const check of [signIn,browse,details,searchGrid,explore,stress]) {
      await check(browser);
      console.log(check.name,"passed");
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
