const {chromium}=require('playwright');
const {launchOptions,abrirApp,seedPadrao}=require('./helpers');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch(launchOptions());
 try{
  const seed=seedPadrao(),page=await abrirApp(browser,seed);
  await page.fill('[data-field="auth-email"]','coz@escola.com');
  await page.fill('[data-field="auth-senha"]','senha123');
  await page.locator('[data-action="fazer-login"]').click();
  await page.waitForSelector('.item-card');
  await page.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false});window.dispatchEvent(new Event('offline'));});
  await page.locator('[data-action="ir-saida"]').first().click();
  await page.fill('[data-field="form-qty"]','3');
  await page.locator('[data-action="confirmar-mov"]').click();
  await page.waitForSelector('.queue-row');
  assert.equal(await page.evaluate(()=>listarPendencias().length),1);
  assert.equal(await page.evaluate(()=>window.__DESPENSA_TEST_CLIENT__._db.movements.length),0);
  assert.equal(await page.locator('[data-action="enviar-pendencia"]').isDisabled(),true);
  const operation=await page.evaluate(()=>listarPendencias()[0].p_operacao_id);
  // Simular internet que voltou e perda de resposta depois de o banco confirmar.
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>true});window.dispatchEvent(new Event('online'));
    const c=window.__DESPENSA_TEST_CLIENT__,original=c.rpc.bind(c);
    c.rpc=async(name,args)=>{const res=await original(name,args);if(name==='confirmar_movimento_pendente'){c.rpc=original;return {data:null,error:{message:'Resposta perdida simulada'}}}return res};
  });
  page.once('dialog',d=>d.accept());
  await page.locator('[data-action="enviar-pendencia"]').click();
  await page.waitForFunction(()=>!ui.saving&&listarPendencias()[0]?.local_status==='enviado');
  assert.equal(await page.evaluate(()=>window.__DESPENSA_TEST_CLIENT__._db.movements.length),1);
  assert.equal(await page.evaluate(()=>listarPendencias()[0].p_operacao_id),operation);
  page.once('dialog',d=>d.accept());
  await page.locator('[data-action="enviar-pendencia"]').click();
  await page.waitForFunction(()=>!ui.saving&&listarPendencias().length===0);
  const final=await page.evaluate(()=>({n:window.__DESPENSA_TEST_CLIENT__._db.movements.length,qty:state.items[0].qty}));
  assert.deepEqual(final,{n:1,qty:7});
  await page.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false});window.dispatchEvent(new Event('offline'));});
  await page.locator('[data-field="form-item"]').selectOption(seed.ids.itemCozId);
  await page.fill('[data-field="form-qty"]','1');
  await page.locator('[data-action="confirmar-mov"]').click();
  await page.waitForSelector('.queue-row');
  const key=await page.evaluate(()=>chavePendencia(listarPendencias()[0]));
  // Troca de conta: fila local continua persistida, mas não aparece para outra.
  await page.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>true});window.dispatchEvent(new Event('online'));});
  await page.locator('[data-action="abrir-conta"]').click();
  await page.locator('[data-action="sair"]').click();
  await page.fill('[data-field="auth-email"]','admin@escola.com');
  await page.fill('[data-field="auth-senha"]','senha123');
  await page.locator('[data-action="fazer-login"]').click();
  await page.waitForSelector('.item-card');
  assert.equal(await page.evaluate(()=>listarPendencias().length),0);
  assert.equal(await page.evaluate(k=>!!localStorage.getItem(k),key),true);
  await page.locator('[data-action="abrir-conta"]').click();
  await page.locator('[data-action="sair"]').click();
  await page.fill('[data-field="auth-email"]','coz@escola.com');
  await page.fill('[data-field="auth-senha"]','senha123');
  await page.locator('[data-action="fazer-login"]').click();
  await page.waitForSelector('.queue-row');
  page.once('dialog',d=>d.accept());
  await page.locator('[data-action="cancelar-pendencia"]').click();
  await page.waitForFunction(()=>!ui.saving&&listarPendencias().length===0);
  assert.equal(await page.evaluate(()=>window.__DESPENSA_TEST_CLIENT__._db.movements.length),1);
  console.log('OK: fila offline, resposta perdida, reenvio, isolamento por conta e cancelamento.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
