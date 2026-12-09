// Teste estrutural e smoke de scripts clássicos, sem CDN, navegador ou banco.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'..');
const deploy=path.join(root,'..','site-deploy');
require('../../scripts/build-site.cjs').verify(path.join(root,'..'));
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert.equal(html,fs.readFileSync(path.join(deploy,'index.html'),'utf8'),'HTML de publicação divergente');
assert.ok(!/<style(?:\s|>)/i.test(html),'CSS inline inesperado');
assert.ok(!/<script(?:\s[^>]*?)?>\s*[^<\s]/i.test(html),'JS inline inesperado');
const refs=[...html.matchAll(/<script\s+src="(js\/[^"]+)"\s*><\/script>/g)].map(m=>m[1]);
assert.equal(refs.length,24,'Scripts faltando ou adicionais; revise a ordem');
assert.equal(new Set(refs).size,refs.length);
assert.equal(refs[0],'js/core/cliente.js');
assert.equal(refs.at(-1),'js/app.js');
const css='css/app.css';
assert.ok(html.includes('href="'+css+'"'));
for(const file of [css,...refs]){
 const a=fs.readFileSync(path.join(root,file)),b=fs.readFileSync(path.join(deploy,file));
 assert.ok(a.equals(b),'Publicação divergente: '+file);
 assert.ok(a.length>0,'Arquivo vazio: '+file);
}
const injected={};
const sandbox={__DESPENSA_TEST_CLIENT__:injected,__DESPENSA_SKIP_AUTOMOUNT__:true,location:{hash:'',search:''},console,setTimeout,clearTimeout};
sandbox.window=sandbox;
const context=vm.createContext(sandbox);
for(const file of refs){
 const script=new vm.Script(fs.readFileSync(path.join(root,file),'utf8'),{filename:file});
 script.runInContext(context,{timeout:2000});
}
assert.equal(sandbox.sb,injected,'Mock não injetado');
for(const name of ['mount','paint','onClick','onInput','fazerLogin','carregarTudo','renderEstoque','renderRelatorios','renderCadastroAuditoria','buildMovimentacoesCsv','buscarHistoricoCompleto']){
 assert.equal(typeof sandbox[name],'function','Função indisponível: '+name);
}
assert.equal(sandbox.normalizar('FEIJÃO'),'feijao');
assert.equal(sandbox.statusOf({qty:0,min:5}),'critico');
assert.equal(sandbox.statusOf({qty:5,min:5}),'baixo');
assert.equal(sandbox.isAdmin(),false);
assert.equal(sandbox.csvCell('=1+1'),"'=1+1");
assert.ok(sandbox.renderAuthScreen().includes('Despensa Digital'));
console.log('OK: 24 scripts compilados e carregados em ordem; CSS e HTML conferidos; smoke e espelhamento aprovados.');
