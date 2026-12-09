'use strict';
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const dir = path.resolve(__dirname, '../webapp/tests');
const files = fs.readdirSync(dir).filter(f => /^test(?:[1-9]|1[0-9]|[2-9]\d+)-.*\.js$/.test(f)).sort((a,b)=>parseInt(a.slice(4))-parseInt(b.slice(4)));
if (!files.length) throw new Error('Nenhum teste de navegador encontrado');
const failures=[];
for (const file of files) {
  console.log('\n=== '+file+' ===');
  const result=spawnSync(process.execPath,[path.join(dir,file)],{stdio:'inherit',timeout:120000,env:{...process.env,CI:'true'}});
  if(result.error||result.status!==0){failures.push(file);console.error('FALHOU:',file,result.error?.message||result.status);}
}
console.log('\n'+(files.length-failures.length)+'/'+files.length+' testes de navegador concluídos com sucesso.');
if(failures.length){console.error('Falhas: '+failures.join(', '));process.exitCode=1;}
