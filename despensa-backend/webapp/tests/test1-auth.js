// Aprovação de acesso: interface e tentativas diretas pelo mock.
const { chromium }=require('playwright');
const {launchOptions,abrirApp,seedPadrao}=require('./helpers');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch(launchOptions());
 try{
  const vazio=await abrirApp(browser,{});
  await vazio.waitForSelector('.auth-box');
  const primeiro=await vazio.evaluate(async()=>{
   const c=window.__DESPENSA_TEST_CLIENT__;
   await c.auth.signUp({email:'primeiro@example.invalid',password:'senha123',options:{data:{name:'Primeiro',role:'admin',approved:true}}});
   return c._db.profiles[0];
  });
  assert.equal(primeiro.role,'padrao');assert.equal(primeiro.approved,false);
  await vazio.close();
  const seed=seedPadrao(),page=await abrirApp(browser,seed);
  await page.waitForSelector('.auth-box');
  await page.locator('[data-action="auth-tab"][data-tab="criar"]').click();
  await page.fill('[data-field="auth-nome"]','Novo usuário');
  await page.fill('[data-field="auth-email"]','novo@escola.com');
  await page.fill('[data-field="auth-senha"]','senha123');
  await page.fill('[data-field="auth-senha2"]','senha123');
  await page.locator('[data-action="criar-conta"]').click();
  await page.waitForSelector('.auth-info:has-text("pendente de aprovação")');
  assert.equal(await page.locator('.tabbar').count(),0);
  const acesso=await page.evaluate(async(ids)=>{
   const c=window.__DESPENSA_TEST_CLIENT__;
   await c.auth.signInWithPassword({email:'novo@escola.com',password:'senha123'});
   const id=c._db.profiles.find(p=>p.name==='Novo usuário').id;
   const a=await c.from('items').select('*'),b=await c.from('profiles').select('*');
   const x=await c.from('profiles').update({approved:true,role:'admin'}).eq('id',id);
   const y=await c.rpc('registrar_movimento',{p_item_id:ids.itemCozId,p_tipo:'saida',p_qty:1,p_unidade:'kg'});
   await c.auth.signOut();
   return {itens:a.data.length,perfis:b.data.length,rejeitado:!!x.error,rpc:!!y.error,id};
  },seed.ids);
  assert.deepEqual([acesso.itens,acesso.perfis,acesso.rejeitado,acesso.rpc],[0,1,true,true]);
  await page.fill('[data-field="auth-email"]','admin@escola.com');
  await page.fill('[data-field="auth-senha"]','senha123');
  await page.locator('[data-action="fazer-login"]').click();
  await page.waitForSelector('.tabbar');
  await page.locator('[data-action="set-tab"][data-tab="cadastro"]').click();
  const aprovado=await page.evaluate(async(id)=>{
    const c=window.__DESPENSA_TEST_CLIENT__;
    const r=await c.from('profiles').update({approved:true,role:'padrao',area:'cozinha'}).eq('id',id);
    return !r.error&&c._db.audit_log.some(a=>a.descricao.includes('Acesso aprovado'));
  },acesso.id);
  assert.equal(aprovado,true);
  await page.locator('[data-action="abrir-conta"]').click();
  await page.locator('[data-action="sair"]').click();
  await page.fill('[data-field="auth-email"]','novo@escola.com');
  await page.fill('[data-field="auth-senha"]','senha123');
  await page.locator('[data-action="fazer-login"]').click();
  await page.waitForSelector('.tabbar');
  assert.equal(await page.locator('[data-action="set-tab"][data-tab="cadastro"]').count(),0);
  assert.equal(await page.locator('.item-card').count(),1);
  console.log('OK: aprovação, bloqueios e login após liberação');
  await page.close();
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
