'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..'),web=path.join(root,'webapp');
const manifest=JSON.parse(fs.readFileSync(path.join(web,'manifest.json'),'utf8'));
assert.equal(manifest.display,'standalone');assert.equal(manifest.orientation,'any');
assert.equal(manifest.id,'./index.html');assert.equal(manifest.scope,'./');
const allowed=JSON.parse(fs.readFileSync(path.join(root,'deploy-files.json'),'utf8'));
for(const file of ['sw.js','js/core/pwa.js',...manifest.icons.map(i=>i.src)]){assert.ok(allowed.includes(file));assert.ok(fs.existsSync(path.join(web,file)))}
const handlers={};let fail=false,called=0;
const ctx={self:{location:{origin:'https://example.invalid'},addEventListener:(n,f)=>handlers[n]=f},URL,Response,fetch:async(req,options)=>{called++;assert.equal(options.cache,'no-store');if(fail)throw Error('offline');return new Response('online')}};
vm.runInNewContext(fs.readFileSync(path.join(web,'sw.js'),'utf8'),ctx);
function request(url,method='GET',mode='navigate'){let response;handlers.fetch({request:{url,method,mode},respondWith:r=>response=r});return response}
(async()=>{
  assert.equal(request('https://api.example.invalid/rest/v1/items'),undefined);
  assert.equal(request('https://example.invalid/index.html','POST'),undefined);
  assert.equal(request('https://example.invalid/js/app.js','GET','cors'),undefined);
  assert.equal(called,0);
  assert.equal(await (await request('https://example.invalid/index.html')).text(),'online');
  fail=true;const res=await request('https://example.invalid/index.html');
  assert.equal(res.status,503);assert.equal(res.headers.get('cache-control'),'no-store');
  assert.match(await res.text(),/Nenhum saldo ou dado escolar/);
  assert.equal(called,2);console.log('OK: manifesto, publicação e worker online-only.');
})().catch(e=>{console.error(e);process.exitCode=1});
