/* Instalação pelo navegador, sem dados offline nem reload automático. */
(function(){
  'use strict';
  if(window.__DESPENSA_TEST_CLIENT__ || window.__DESPENSA_SKIP_AUTOMOUNT__)return;
  if(!window.isSecureContext || !/^https?:$/.test(location.protocol))return;
  var bar=document.getElementById('pwa-tools'),install=document.getElementById('pwa-install'),update=document.getElementById('pwa-update');
  var status=document.getElementById('pwa-connection'),msg=document.getElementById('pwa-message');
  if(!bar||!install||!update||!status||!msg)return;
  var deferred=null,reg=null;
  function standalone(){return window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true}
  function connection(){
    bar.dataset.offline=String(!navigator.onLine);
    status.textContent=navigator.onLine?'Rede disponível':'Sem conexão — movimentações podem ficar pendentes na sessão aberta.';
    install.disabled=!navigator.onLine;update.disabled=!navigator.onLine;
  }
  function pending(){msg.textContent='Atualização do aplicativo disponível. Termine a operação e feche todas as janelas da Despensa antes de reabrir.';}
  function watch(r){
    if(r.waiting)pending();
    r.addEventListener('updatefound',function(){
      var worker=r.installing;
      if(worker)worker.addEventListener('statechange',function(){if(worker.state==='installed'&&navigator.serviceWorker.controller)pending();});
    });
  }
  bar.hidden=false;connection();
  window.addEventListener('online',connection);window.addEventListener('offline',connection);
  window.addEventListener('beforeinstallprompt',function(e){
    e.preventDefault();deferred=e;install.hidden=standalone();
  });
  window.addEventListener('appinstalled',function(){deferred=null;install.hidden=true;msg.textContent='Aplicativo instalado.';});
  install.addEventListener('click',async function(){
    if(!deferred||!navigator.onLine)return;
    var e=deferred;deferred=null;install.hidden=true;
    try{await e.prompt();var result=await e.userChoice;if(result.outcome!=='accepted')msg.textContent='Instalação cancelada. Use o menu Aplicativos do navegador para instalar depois.';}
    catch(err){msg.textContent='Use o menu Aplicativos do navegador para instalar.';}
  });
  if('serviceWorker' in navigator){
    navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(function(r){
      reg=r;update.hidden=false;watch(r);
    }).catch(function(){msg.textContent='A instalação pode ser feita pelo menu do navegador; não foi possível iniciar o serviço de atualização.';});
    update.addEventListener('click',async function(){
      if(!reg||!navigator.onLine)return;
      update.disabled=true;
      try{await reg.update();if(reg.waiting||reg.installing)pending();else msg.textContent='Verificação concluída. Para carregar a versão publicada mais recente, termine o trabalho e reabra o aplicativo.';}
      catch(err){msg.textContent='Não foi possível verificar atualizações.';}
      finally{update.disabled=!navigator.onLine;}
    });
  }
})();
