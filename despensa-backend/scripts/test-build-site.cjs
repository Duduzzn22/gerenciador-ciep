'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { build, verify } = require('./build-site.cjs');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'despensa-build-test-'));
const files = ['index.html','manifest.json','css/app.css','js/app.js','icon-192.png'];
function write(relative, data) {
  const dest = path.join(root, relative);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, data);
}
function setManifest(list) { write('deploy-files.json', JSON.stringify(list)); }
try {
  setManifest(files);
  for (const file of files) write('webapp/' + file, file.endsWith('.png') ? Buffer.from([0,255,128,10]) : 'fixture:' + file);
  write('webapp/mock-supabase.js','mock');
  write('webapp/tests/test1.js','test');
  write('webapp/.env','not public');
  assert.equal(build(root), files.length);
  assert.equal(verify(root), files.length);
  assert.ok(!fs.existsSync(path.join(root,'site-deploy/mock-supabase.js')));
  assert.ok(!fs.existsSync(path.join(root,'site-deploy/tests')));
  assert.ok(!fs.existsSync(path.join(root,'site-deploy/.env')));
  write('site-deploy/obsolete.js','stale');
  assert.throws(() => verify(root));
  build(root);
  assert.equal(verify(root), files.length);
  write('webapp/index.html','updated');
  assert.throws(() => verify(root));
  build(root);
  assert.equal(verify(root), files.length);
  fs.unlinkSync(path.join(root,'webapp/js/app.js'));
  assert.throws(() => build(root));
  assert.equal(fs.readFileSync(path.join(root,'site-deploy/js/app.js'),'utf8'),'fixture:js/app.js');
  write('webapp/js/app.js','fixture:js/app.js');
  for (const bad of ['../outside.js','tests/test1.js','mock-supabase.js','hidden/.env']) {
    setManifest([...files,bad]);
    assert.throws(() => build(root));
  }
  setManifest(files);
  assert.equal(verify(root), files.length);
  console.log('OK: build, binários, exclusões, arquivos obsoletos, divergência, preservação em falha e manifesto seguro.');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
