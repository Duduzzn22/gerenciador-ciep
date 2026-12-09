'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

function manifest(root) {
  const files = JSON.parse(fs.readFileSync(path.join(root, 'deploy-files.json'), 'utf8'));
  assert.ok(Array.isArray(files) && files.length && new Set(files).size === files.length, 'Manifesto inválido');
  for (const file of files) {
    assert.ok(typeof file === 'string' && /^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:html|js|css|png|json)$/.test(file), 'Caminho inválido: ' + file);
    assert.ok(!/(?:^|\/)(?:tests?|mocks?)(?:\/|[-_.])|(?:^|\/)mock-supabase\.js$/i.test(file), 'Arquivo de teste proibido: ' + file);
  }
  for (const required of ['index.html','manifest.json','css/app.css','js/app.js']) assert.ok(files.includes(required), 'Obrigatório ausente: ' + required);
  return files.slice().sort();
}
function checkedFile(root, file) {
  let current = root;
  assert.ok(fs.lstatSync(current).isDirectory(), 'Diretório fonte inválido');
  const parts = file.split('/');
  parts.forEach((part, i) => {
    current = path.join(current, part);
    const stat = fs.lstatSync(current);
    assert.ok(i === parts.length - 1 ? stat.isFile() : stat.isDirectory(), 'Arquivo ou pasta inválida: ' + current);
  });
  return current;
}
function enumerate(dir, prefix = '') {
  assert.ok(fs.lstatSync(dir).isDirectory(), 'Diretório de publicação inválido: ' + dir);
  return fs.readdirSync(dir).flatMap(name => {
    const full = path.join(dir, name), relative = prefix + name, stat = fs.lstatSync(full);
    if (stat.isDirectory()) return enumerate(full, relative + '/');
    assert.ok(stat.isFile(), 'Arquivo não regular: ' + relative);
    return [relative];
  }).sort();
}
function verify(root, output = path.join(root, 'site-deploy')) {
  const files = manifest(root);
  assert.deepEqual(enumerate(output), files, 'Arquivos ausentes ou extras na publicação');
  for (const file of files) {
    const src = checkedFile(path.join(root, 'webapp'), file);
    assert.ok(fs.readFileSync(src).equals(fs.readFileSync(checkedFile(output, file))), 'Conteúdo divergente: ' + file);
  }
  return files.length;
}
function build(root) {
  const files = manifest(root), output = path.join(root, 'site-deploy');
  const stage = fs.mkdtempSync(path.join(root, '.site-deploy-build-'));
  const next = path.join(stage, 'new'), previous = path.join(stage, 'previous');
  let preserve = false;
  try {
    fs.mkdirSync(next);
    for (const file of files) {
      const src = checkedFile(path.join(root, 'webapp'), file), dest = path.join(next, file);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
    }
    verify(root, next);
    let exists = false;
    try { assert.ok(fs.lstatSync(output).isDirectory(), 'Destino não é diretório regular'); exists = true; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (exists) fs.renameSync(output, previous);
    try { fs.renameSync(next, output); }
    catch (error) {
      if (exists) {
        try { fs.renameSync(previous, output); }
        catch (restoreError) { preserve = true; throw new Error('Falha de restauração; cópia anterior em ' + previous, { cause: restoreError }); }
      }
      throw error;
    }
    return files.length;
  } finally { if (!preserve) fs.rmSync(stage, { recursive: true, force: true }); }
}
if (require.main === module) {
  try {
    const args = process.argv.slice(2), root = path.resolve(__dirname, '..');
    assert.ok(args.length === 0 || (args.length === 1 && args[0] === '--check'), 'Uso: node scripts/build-site.cjs [--check]');
    const total = args.length ? verify(root) : build(root);
    console.log('OK: ' + total + ' arquivos de publicação ' + (args.length ? 'verificados' : 'gerados') + '.');
  } catch (error) { console.error('Build/checagem falhou:', error.message); process.exitCode = 1; }
}
module.exports = { build, verify };
