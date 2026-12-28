// Only run against a disposable Extension Development Host with synthetic models.
// Playwright checks native workbench layout; Electron OOPIF webview is exercised
// using its own loopback CDP target (not a mock DOM).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const url=process.env.LOCALAI_UI_CDP||'http://127.0.0.1:23789';
assert.equal(new URL(url).hostname,'127.0.0.1');
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href);
const b=await chromium.connectOverCDP(url);
try{
 const page=b.contexts()[0].pages().find(p=>p.url().includes('workbench'));
 assert(page);
 const left=page.locator('[id="workbench.parts.sidebar"]'),right=page.locator('[id="workbench.parts.auxiliarybar"]');
 await left.waitFor();await right.waitFor();
 assert((await left.boundingBox()).x<(await right.boundingBox()).x);
 assert((await left.innerText()).toLowerCase().includes('explorer'));
 assert((await right.innerText()).includes('LocalAI'));
 if(process.env.LOCALAI_UI_SCREENSHOT)await page.screenshot({path:process.env.LOCALAI_UI_SCREENSHOT});
 const targets=await(await fetch(url+'/json/list')).json();
 const target=targets.find(t=>t.type==='iframe'&&t.url.includes('extensionId=webfacemedia.localai-toolkit'));
 assert(target);assert.equal(new URL(target.webSocketDebuggerUrl).hostname,'127.0.0.1');
 const ws=new WebSocket(target.webSocketDebuggerUrl),pending=new Map(),contexts=[];
 let id=0;
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.executionContextCreated')contexts.push(m.params.context);if(m.id&&pending.has(m.id)){pending.get(m.id)(m.result);pending.delete(m.id)}});
 await new Promise(r=>ws.addEventListener('open',r,{once:true}));
 try{
  const send=(method,params={})=>new Promise(r=>{pending.set(++id,r);ws.send(JSON.stringify({id,method,params}))});
  await send('Runtime.enable');
  await new Promise(r=>setTimeout(r,100));
  let contextId;
  for(const c of contexts.filter(c=>c.auxData?.isDefault)){
   const r=await send('Runtime.evaluate',{contextId:c.id,expression:"!!document.querySelector('#question')",returnByValue:true});
   if(r?.result?.value){contextId=c.id;break}
  }
  assert(contextId,'actual companion webview');
  const ev=async expression=>(await send('Runtime.evaluate',{contextId,expression,returnByValue:true})).result.value;
  const wait=async expression=>{for(let n=0;n<100;n++){if(await ev(expression))return;await new Promise(r=>setTimeout(r,100))}throw Error('UI action timed out: '+expression)};
  assert.equal(await ev("document.querySelector('#model').selectedOptions[0].textContent"),'Fixture Fast');
  assert.equal(await ev("document.querySelector('#inline-model').textContent"),'Fixture Fast');
  await ev("(()=>{let m=document.querySelector('#model');m.value=[...m.options].find(o=>o.textContent==='Fixture Reasoning').value;m.dispatchEvent(new Event('change',{bubbles:true}));return true})()");
  await wait("document.querySelector('#model').selectedOptions[0].textContent==='Fixture Reasoning'&&!document.querySelector('#send').disabled");
  await ev("(()=>{document.querySelector('#question').value='UI fixture question';document.querySelector('#send').click();return true})()");
  await wait("document.querySelector('#conversation').innerText.includes('Synthetic UI answer')");
  assert.equal(await ev("document.querySelectorAll('img').length"),0);
  assert.equal(await ev("document.querySelector('#inline-model').textContent"),'Fixture Fast');
  assert.equal(await ev("document.querySelector('#inline').getAttribute('aria-checked')"),'true');
  assert(await ev("document.body.innerText.includes('Draft staged commit message')&&document.body.innerText.includes('Settings and models')"));
  await ev("document.querySelector('#clear').click()");
  await wait("document.querySelector('#conversation').innerText.includes('Ask about code')");
  assert.equal(await ev("document.querySelector('#copy').disabled"),true);
  if(process.env.LOCALAI_UI_TEST_RECEIPT)await fs.writeFile(process.env.LOCALAI_UI_TEST_RECEIPT,'ok');
  console.log('REAL UI PASS: Explorer left, LocalAI right, model picker, Ask, inert output, clear chat, independent inline model and draft controls');
 }finally{ws.close();}
}finally{await b.close();}
