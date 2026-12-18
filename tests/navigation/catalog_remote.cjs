// Exercise both native scroll ports and translated rows in a real browser.
// This fixture is offline. Run with node tests/navigation/catalog_remote.cjs.
const assert = require("node:assert/strict");
const {chromium} = require("playwright");
const {install} = require("./chromium_remote.cjs");

const css = `<style>
  *{box-sizing:border-box} body{margin:0;min-height:1800px}
  button,a,input{display:block;width:140px;height:44px}
  header{display:flex;gap:12px;position:sticky;top:0;height:66px;z-index:3}
  a{background:#344;color:white} [hidden]{display:none}
  main{margin:0 6vw;overflow:hidden}
  [data-testid=card-container-list]{display:flex;scroll-snap-type:x mandatory;overflow-x:scroll;
    padding:0 40px;list-style:none;gap:12px}
  li{flex:none;scroll-snap-align:start}
  article a,.slick-slide a{width:176px;height:122px}
  .slick-slider{width:610px;position:relative}
  .slick-list{width:610px;overflow:hidden}
  .slick-track{display:flex;transition:transform 180ms ease}
  .slick-slide{flex:none;width:190px}
  .slick-arrow{position:absolute;top:0;opacity:0;width:28px}
  .slick-next{right:0}
  .sidebar{position:fixed;top:180px;left:0}
  .sidebar a{width:72px}
  [role=dialog],[data-testid=pv-nav-search-dropdown]{position:fixed;top:80px;left:100px;width:480px;
    height:320px;background:#222;z-index:10}
</style>`;
const primeTile = i => `<li><article data-testid="card"><div data-testid="packshot">
  <a href="/detail/${i}" id="p${i}" tabindex="-1">Title ${i}</a>
  <button hidden>Duplicate</button></div></article></li>`;

async function open(browser,host,markup,width=1280) {
  const p=await browser.newPage({viewport:{width,height:720}});
  const errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  await install(p,`https://www.${host}.com/`,css+markup);
  const focus=async id=>{
    try {
      await p.locator("#"+id+".rltv-spatial-focus").waitFor({state:"visible",timeout:1800});
    } catch {
      const got=await p.locator(".rltv-spatial-focus").evaluateAll(nodes=>nodes.map(el=>el.id||el.className));
      assert.fail("Expected "+id+" but focused "+JSON.stringify(got)+" "+errors.join(" "));
    }
    const bad=await p.evaluate(()=>{
      const nodes=document.querySelectorAll(".rltv-spatial-focus");
      if(nodes.length!==1) return "focus count "+nodes.length;
      const el=nodes[0],r=el.getBoundingClientRect();
      const port=el.closest(".slick-list,[data-testid=card-container-list]");
      const bounds=port?.getBoundingClientRect();
      if(r.top < -1 || r.bottom > innerHeight+1 || r.left < -1 || r.right > innerWidth+1 ||
        (bounds && (r.left < bounds.left-1 || r.right > bounds.right+1)))return el.id+" clipped at "+JSON.stringify(r);
      if(document.querySelector("main")?.scrollLeft || window.scrollX)return "outer page moved";
      return null;
    });
    assert.equal(bad,null);
  };
  const press=async(action,id)=>{
    await p.evaluate(action=>window.receive({type:"REMOTE_KEY",action}),action);
    if(id)await focus(id);
  };
  return {p,press,focus,finish:async()=>{assert.deepEqual(errors,[]); await p.close();}};
}

async function prime(browser,width) {
  const {p,press,focus,finish}=await open(browser,"primevideo",`
    <nav data-testid="pv-navigation-bar">
      <button id="search" data-testid="pv-nav-search-dropdown-trigger" aria-expanded="false">Search</button>
      <div data-testid="pv-nav-search-dropdown" aria-hidden="true" hidden><input id="query" name="phrase"></div>
    </nav>
    <main><div data-testid="top-hero" style="opacity:0"><video autoplay style="width:100vw;height:90vh;position:fixed"></video></div>
    <div data-testid="navigation-carousel-wrapper"><button data-testid="left-arrow">Prev</button>
      <ul data-testid="card-container-list">${Array.from({length:36},(_,i)=>primeTile(i)).join("")}</ul>
      <button data-testid="right-arrow">Next</button>
    </div></main>`,width);
  await p.evaluate(()=>{
    const trigger=document.querySelector("#search"),panel=trigger.nextElementSibling;
    trigger.onclick=()=>{
      panel.hidden=!panel.hidden;
      panel.ariaHidden=String(panel.hidden);
      trigger.ariaExpanded=String(!panel.hidden);
    };
    window.scans=0;
    const query=Document.prototype.querySelectorAll;
    Document.prototype.querySelectorAll=function(s){
      if(s.includes("[role=gridcell]"))window.scans++;
      return query.call(this,s);
    };
  });
  await focus("p0");
  await press("LEFT","search");
  await press("OK","query");
  assert.equal(await p.locator("#rltv-inline-osk.visible").count(),1);
  await press("BACK");
  await press("BACK","search");
  await press("DOWN","p0");
  await p.evaluate(()=>window.scans=0);
  for(let i=1;i<36;i++)await press("RIGHT","p"+i);
  // A late snap by the site must not scroll away from the active card.
  await p.evaluate(()=>document.querySelector("ul").scrollLeft=0);
  await p.waitForFunction(()=>document.querySelector("#p35").getBoundingClientRect().right<=innerWidth);
  await focus("p35");
  await press("RIGHT");
  await press("RIGHT");
  await p.evaluate(html=>document.querySelector("ul").insertAdjacentHTML("beforeend",html),primeTile(36)+primeTile(37));
  await focus("p36");
  for(let i=35;i>=0;i--)await press("LEFT","p"+i);
  const count=await p.evaluate(()=>window.scans);
  assert(count<4,`Unexpected full focus scans: ${count}`);
  console.log("Prime",width,"72 title moves, full scans",count);
  // Empty neighboring slots are waiting for artwork. Downstream loading
  // must neither jump to Search nor replay a canceled direction.
  await press("RIGHT","p1");
  await p.evaluate(()=>document.querySelector("li").replaceChildren());
  await press("LEFT","p1");
  await p.evaluate(html=>document.querySelector("li").outerHTML=html,primeTile(0));
  await focus("p0");
  await p.evaluate(()=>document.querySelectorAll("li")[1].replaceChildren());
  await press("RIGHT","p0");
  await press("LEFT","search");
  await p.evaluate(html=>document.querySelectorAll("li")[1].outerHTML=html,primeTile(1));
  await focus("search");
  await finish();
}

async function sony(browser) {
  const {p,focus,press,finish}=await open(browser,"sonyliv",`
    <header><nav class="sidebar"><a href="/search" id="find">Search</a><a href="/" id="home">Home</a></nav></header>
    <main class="home-main-div">
      <div class="spotlight-card-revamp swiper-slide"><a href="/hidden">Decorative</a></div>
      <button class="playBtnRevamp" id="watch" style="margin-top:440px">Watch Now</button>
      <div class="slick-slider" style="margin-top:144px">
        <div class="slick-list"><div class="slick-track">
          ${Array.from({length:9},(_,i)=>`<div class="slick-slide" aria-hidden="${i>=4}"><a href="/shows/${i}" id="s${i}">Show ${i}</a></div>`).join("")}
        </div></div>
        <button class="slick-prev slick-arrow slick-disabled">Previous</button>
        <button class="slick-next slick-arrow">Next</button>
      </div>
    </main>`);
  await p.evaluate(()=>{
    const $=s=>document.querySelector(s);
    let start=0;
    window.turns=0;
    $("#find").onmouseover=()=>$("#find").className="selected";
    $("#s0").addEventListener("focus",()=>setTimeout(()=>window.scrollTo(0,0),25),{once:true});
    function move(dx){
      window.turns++;
      start=Math.max(0,Math.min(6,start+dx*3));
      setTimeout(()=>{
        $(".slick-track").style.transform="translateX("+(-190*start)+"px)";
        document.querySelectorAll(".slick-slide").forEach((e,i)=>e.ariaHidden=String(i<start||i>start+3));
        $(".slick-prev").classList.toggle("slick-disabled",start===0);
        $(".slick-next").classList.toggle("slick-disabled",start===6);
      },70);
    }
    $(".slick-next").onclick=()=>move(1);
    $(".slick-prev").onclick=()=>move(-1);
    $("#s8").onclick=e=>{
      e.preventDefault();
      document.body.insertAdjacentHTML("beforeend",'<div role="dialog"><button id="exit" aria-label="Close">Close</button><button id="episode">Episode</button></div>');
      $("#exit").onclick=()=>$("#exit").parentElement.remove();
    };
  });
  await focus("watch");
  await press("DOWN");
  await p.waitForTimeout(175);
  await focus("s0");
  await press("LEFT","find");
  await press("DOWN","home");
  await press("RIGHT","s0");
  await press("RIGHT","s1");
  await press("RIGHT","s2");
  for(let i=0;i<6;i++)await press("RIGHT");
  await focus("s3");
  assert.equal(await p.evaluate(()=>window.turns),1);
  for(let i=4;i<9;i++)await press("RIGHT","s"+i);
  await press("RIGHT","s8");
  await press("OK","exit");
  await press("DOWN","episode");
  await press("BACK","s8");
  for(let i=7;i>=0;i--)await press("LEFT","s"+i);
  assert.equal(await p.evaluate(()=>window.turns),4);
  await press("RIGHT","s1");
  await press("RIGHT","s2");
  await press("RIGHT");
  await press("LEFT");
  await p.waitForFunction(()=>window.turns===6);
  await p.waitForTimeout(440);
  await focus("s2");
  console.log("SonyLIV paging, repeated keys, menu, episode dialog and reverse navigation passed");
  await finish();
}

(async()=>{
  const browser=await chromium.launch();
  try{
    await sony(browser);
    for(const width of [960,1280,1920])await prime(browser,width);
    for(const host of ["primevideo","sonyliv"]){
      const p=await browser.newPage();
      await install(p,"https://www."+host+".com/watch/test","<video></video><button>Pause</button>");
      assert(await p.evaluate(()=>["ArrowLeft","ArrowDown","Enter","MediaPlayPause","Escape"].every(key=>
        window.dispatchEvent(new KeyboardEvent("keydown",{key,cancelable:true,bubbles:true})))));
      assert.equal(await p.locator(".rltv-spatial-focus").count(),0);
      await p.close();
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
