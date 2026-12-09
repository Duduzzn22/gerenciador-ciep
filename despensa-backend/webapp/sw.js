/* PWA online-only. Nenhum CacheStorage, IndexedDB ou fila de gravação.
   Não tomar controle de janelas em uso com skipWaiting/clients.claim. */
'use strict';
const OFFLINE = '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Despensa Digital — sem conexão</title></head><body><main><h1>Despensa Digital</h1><h2>Conexão indisponível</h2><p>Não foi possível abrir o sistema. Nenhum saldo ou dado escolar está disponível nesta tela offline. Pendências guardadas permanecem neste navegador; reabra com internet e entre na mesma conta.</p><p>Verifique a conexão e tente novamente. Se uma operação anterior ficou sem confirmação, confira o histórico antes de repetir.</p><a href="./index.html">Tentar novamente</a></main></body></html>';
self.addEventListener('fetch',function(event){
  const request=event.request;
  const url=new URL(request.url);
  // Não interceptar API, autenticação, arquivos externos ou mutações.
  if(request.method!=='GET'||request.mode!=='navigate'||url.origin!==self.location.origin)return;
  event.respondWith(fetch(request,{cache:'no-store'}).catch(()=>new Response(OFFLINE,{
    status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}
  })));
});
