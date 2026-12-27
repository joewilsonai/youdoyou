// Usage from repository root after pack-extension.mjs --store:
// NODE_PATH=/path/to/playwright/node_modules node scripts/test-extension-store.mjs [output]
// Chrome for Testing must support Extensions.triggerAction. Set CHROME_BINARY if
// the browser is installed separately. No running server, credentials or DB.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import JSZip from "jszip";
import { Document, Packer, Paragraph } from "docx";
import { openPopup, poll, surface } from "../chrome-extension/tests/browser-panel.mjs";
import { application, urls } from "../chrome-extension/tests/store-applications.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const output = path.resolve(process.argv[2] || ".next/private/store-check");
const inputs = fs.readdirSync("tests/eight").filter(name => name.endsWith(".json"))
  .map(name => JSON.parse(fs.readFileSync("tests/eight/" + name, "utf8")));
assert.equal(inputs.length, 8);
assert.ok(inputs.every(person => person.email.endsWith("@example.test")));
const zipBytes = fs.readFileSync(".next/private/youdoyou-store.zip");
const zip = await JSZip.loadAsync(zipBytes, {checkCRC32:true});
const manifest = JSON.parse(await zip.file("manifest.json").async("string"));
const [primary, previous] = manifest.content_scripts.find(s => s.js.includes("content-youdoyou.js"))
  .matches.map(pattern => new URL(pattern).origin);
const expected = new Set([primary + "/", previous + "/", ...Object.values(urls)]);
const cover = "developer";
const results = [], blocked = [], screenshots = [], captures = [];
const directory = fs.mkdtempSync(path.join(os.tmpdir(),"ydy-store-"));
fs.mkdirSync(output,{recursive:true});
for (const [name, entry] of Object.entries(zip.files)) {
  if (entry.dir) continue;
  assert.match(name, /^(?:icons\/)?[\w-]+\.(?:html|js|css|json|png|svg)$/);
  const from = await entry.async("nodebuffer");
  assert.deepEqual(from, fs.readFileSync(path.join("chrome-extension",name)));
  const dest = path.join(directory,name);
  fs.mkdirSync(path.dirname(dest),{recursive:true});
  fs.writeFileSync(dest,from);
}

async function packet(person, board) {
  const [firstName, lastName] = person.name.split(" ");
  const lines = [person.name, person.title, person.employer, ...person.facts];
  const file = await Packer.toBuffer(new Document({
    sections:[{children:lines.map(text => new Paragraph(text))}],
  }));
  return {
    approved:true, workspaceId: person.id+"-"+board, title: person.job.title, company:"Fieldstone Works",
    directApplyUrl: urls[board], email:person.email, fullName:person.name, firstName, lastName,
    location:person.city, phone:person.phone,
    experience:[{
      role:person.title, company:person.employer, dates:person.start+" – "+person.end, bullets:person.facts,
    }],
    resumeFile:{
      mime:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      name:person.name.replaceAll(" ","-")+".docx", base64:file.toString("base64"),
    },
  };
}

async function pair(studio, person, data) {
  await studio.goto(primary);
  await studio.waitForSelector("html[data-youdoyou-extension]", {state:"attached",timeout:5000});
  const response = await studio.evaluate(async ({ownerId, packet}) => {
    const send = (type, wait, fields) => new Promise((resolve,reject) => {
      const timeout = setTimeout(()=>reject(new Error(wait)),3000);
      window.addEventListener("message",function handler(e){
        if (e.origin !== location.origin || e.data.type !== wait || e.data.ownerId !== ownerId) return;
        clearTimeout(timeout);
        window.removeEventListener("message",handler);
        resolve(e.data);
      });
      window.postMessage({type,source:"youdoyou-web",ownerId,...fields},location.origin);
    });
    await send("YOUDOYOU_WEB_PING","YOUDOYOU_EXT_READY");
    return send("YOUDOYOU_WEB_SET_APPLY_PACKET","YOUDOYOU_EXT_APPLY_PACKET",{packet});
  },{ownerId:person.id,packet:data});
  assert.equal(response.ok,true,response.error);
  assert.equal(response.applyPacket.workspaceId,data.workspaceId);
}

// Display the captured extension and the corresponding synthetic application
// side by side at native resolution, without any overlays or rewritten fields.
async function picture(tab, panel, name, formScroll, panelScroll) {
  const width = 428;

  await tab.setViewportSize({width:1280-width, height:800});
  await tab.evaluate(selector => {
    if (selector) document.querySelector(selector).scrollIntoView({block:"start"});
    else window.scrollTo(0,0);
  },formScroll);
  const widget = await panel.capture(width, 800, panelScroll);
  const page = (await tab.screenshot({type:"png"})).toString("base64");
  captures.push({name, popup:false, page, widget});
}

async function compose(context, {name, popup, page, widget}) {
  const canvas = await context.newPage();
  try {
    await canvas.setViewportSize({width:1280,height:800});
    await canvas.setContent(`<style>body{margin:0}img{position:absolute;top:0;left:0}
      img+img{left:auto;right:${popup?"12px":"0"};top:${popup?"10px":"0"};}</style>
      <img alt="Example application" src="data:image/png;base64,${page}">
      <img alt="YouDoYou" src="data:image/png;base64,${widget}">`);
    // Chrome may still be resizing the previous tab's side panel. Reject
    // stale or tiled captures by comparing pixels to the two source images.
    await canvas.bringToFront();
    const bytes = await poll(async () => {
      const frame = await canvas.screenshot({type:"png"});
      const matches = await canvas.evaluate(async png => {
        const target = document.createElement("canvas");
        target.width = 1280;
        target.height = 800;
        const ctx = target.getContext("2d", {willReadFrequently:true});
        for (const image of document.images) {
          await image.decode();
          ctx.drawImage(image, image.offsetLeft, image.offsetTop);
        }
        const expected = ctx.getImageData(0, 0, 1280, 800).data;
        const actual = new Image();
        actual.src = "data:image/png;base64," + png;
        await actual.decode();
        ctx.drawImage(actual, 0, 0);
        return ctx.getImageData(0, 0, 1280, 800).data.every((v,i) => v === expected[i]);
      }, frame.toString("base64"));
      return matches && frame;
    });
    assert.equal(bytes[25],2,"Screenshots must be opaque RGB");
    fs.writeFileSync(path.join(output,name), bytes);
    assert.equal(bytes.readUInt32BE(16),1280);
    assert.equal(bytes.readUInt32BE(20),800);
    screenshots.push(name);
  } finally {
    await canvas.close();
  }
}

async function run(context) {
  const cdp = await context.browser().newBrowserCDPSession();
  const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker",{timeout:6000});
  const id = new URL(worker.url()).hostname;
  const extension = (await cdp.send("Extensions.getExtensions")).extensions.find(ext => ext.id===id);
  assert.equal(extension.enabled,true);
  assert.equal(extension.version,manifest.version);
  const studio = context.pages()[0];
  let current;
  await context.route("**/*",route => {
    const url = route.request().url();
    if (!expected.has(url) || route.request().method()!=="GET") {
      blocked.push(new URL(url).origin);
      return route.abort();
    }
    const body = url === urls[current.board] ? application(current.board,current.person) : "<!doctype html><h1>Test account</h1>";
    return route.fulfill({contentType:"text/html; charset=utf-8",body});
  });
  for(const person of inputs) {
    for(const board of Object.keys(urls)) {
      current = {person,board};
      const data = await packet(person,board);
      await pair(studio,person,data);
      const tab = await context.newPage();
      await tab.goto(urls[board]);
      await tab.evaluate(()=>{
        window.audit=[];
        for (const type of ["click","input","change","submit"]) document.addEventListener(type,event=>{
          if(type==="submit") event.preventDefault();
          window.audit.push([type,event.target.dataset.check || event.target.id || event.target.tagName]);
        },true);
      });
      const preview = person.id===cover;
      let example;
      if (preview && board==="Workday") {
        await tab.setViewportSize({width:1280,height:800});
        await delay(100);
        example = (await tab.screenshot()).toString("base64");
      }
      const popup = await openPopup(cdp,id,tab.url());
      await poll(()=>popup.run('document.getElementById("review-application")?.offsetWidth'));
      if (example) captures.push({name:"01-open.png", popup:true, page:example, widget:await popup.capture()});
      await popup.click("#review-application");
      const panel = await surface(cdp,"chrome-extension://"+id+"/panel.html");
      await poll(()=>panel.run('document.visibilityState === "visible" && document.readyState === "complete"'));
      await delay(180);
      await panel.click("#preview");
      const status = () => panel.run('document.getElementById("status").textContent');
      try {
        await poll(()=>panel.run('document.getElementById("fill")?.offsetWidth'));
        assert.deepEqual(await tab.evaluate(()=>window.audit),[]);
        assert.equal(await panel.run('Array.from(document.querySelectorAll("label.item")).find(el=>el.innerText.includes(".docx"))?.querySelector("input").checked'), true);
        if(preview && board==="Greenhouse") await picture(tab,panel,"02-review.png");
        if(preview && board==="Workday") await picture(tab,panel,"03-work.png",'[data-block="work"]',
          'Array.from(document.querySelectorAll("label.item")).find(el=>el.innerText.includes("Job title")).scrollIntoView()');
        if(preview && board==="Lever") await picture(tab,panel,"04-files.png",'[data-block="documents"]',
          'Array.from(document.querySelectorAll("label.item")).find(el=>el.innerText.includes(".docx")).scrollIntoView()');
        await panel.click("#fill");
        await poll(async()=>/selected fields filled/.test(await status()));
        const outcome = await tab.evaluate(()=>({
          fields:Object.fromEntries([...document.querySelectorAll("[data-check]")].map(el =>
            [el.dataset.check,el.type==="checkbox" ? el.checked : el.value])),
          protected:[document.querySelector("#signature").value,document.querySelector("#consent").checked,
            document.querySelector("#resume").files[0]?.name,document.querySelector("#letter").files.length],
          unexpected:window.audit.filter(([type,id])=>type==="submit"||id!=="resume"&&!document.querySelector('[data-check="'+id+'"]')),
        }));
        const active = person.end==="Present";
        assert.deepEqual(outcome.protected,["",false,data.resumeFile.name,0]);
        assert.deepEqual(outcome.unexpected,[]);
        assert.deepEqual(outcome.fields,{
          ...(["Greenhouse","Workday"].includes(board) ? {firstName:data.firstName,lastName:data.lastName} :
            {fullName:person.name,location:person.city}),
          email:person.email,phone:person.phone,title:person.title,employer:person.employer,
          ...(board==="Workday" ? {month:String(Number(person.start.slice(5))),year:person.start.slice(0,4)} :
            {start:person.start}),
          end:active?"":person.end,current:active,bullets:person.facts.map(f=>"• "+f).join("\n"),
        });
        const [,filled,total] = (await status()).match(/(\d+) of (\d+)/);
        assert.equal(filled,total);
        if(preview && board==="Ashby") await picture(tab,panel,"05-filled.png");
        results.push({id:person.id,board,filled:Number(filled),unexpectedActions:0});
        console.log("PASS",person.id,board,filled);
      }catch(error){
        console.error("Check failed",person.id,board,await status());
        throw error;
      }finally{ await tab.close(); }
    }
    await studio.evaluate(id=>window.dispatchEvent(new CustomEvent("youdoyou:disconnect",{detail:id})),person.id);
    await poll(()=>worker.evaluate(async()=>!(await chrome.storage.local.get("ydy_owner_id")).ydy_owner_id));
    assert.deepEqual(await worker.evaluate(()=>chrome.storage.session.get(null)),{});
  }
  assert.equal(results.length,32);
  for (const capture of captures) await compose(context, capture);
  assert.equal(screenshots.length,5);
  assert.deepEqual(blocked,[]);
  const summary = {browser:context.browser().version(),extension:manifest.version,
    sha256:createHash("sha256").update(zipBytes).digest("hex"),results,screenshots,blocked};
  fs.writeFileSync(path.join(output,"verification.json"),JSON.stringify(summary,null,2)+"\n");
}

try {
  const context = await chromium.launchPersistentContext("",{
    headless:true, executablePath:process.env.CHROME_BINARY || chromium.executablePath(),
    args:["--disable-extensions-except="+directory,"--load-extension="+directory,"--enable-unsafe-extension-debugging",
      "--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND","--proxy-server=http://127.0.0.1:0"],
  });
  try { await run(context); } finally { await context.close(); }
} finally { fs.rmSync(directory,{recursive:true,force:true}); }
