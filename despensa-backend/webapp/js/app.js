/* ---------------------------------------------------------------------
   INICIALIZAÇÃO
--------------------------------------------------------------------- */
async function mount(){
  var root = document.getElementById('root');
  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  window.addEventListener('offline',function(){state.estoqueDesatualizado=true;if(donoPendencias())paint()});
  window.addEventListener('online',function(){if(donoPendencias())paint()});
  window.addEventListener('storage',function(e){if(donoPendencias()&&e.key&&e.key.startsWith(prefixoPendencias(donoPendencias()))&&!ui.saving)paint()});

  sb.auth.onAuthStateChange(function(event, session){
    if(event === 'SIGNED_OUT'){
      auth.session = null; auth.profile = null;limparDadosSessao();
      paintAuth();
    }
    if(event === 'PASSWORD_RECOVERY'){
      vindoDeRecuperacaoSenha = false;
      auth.session = session; auth.screen = 'nova-senha'; auth.error=''; auth.info='';
      auth.loading = false;
      paintAuth();
    }
  });

  try{
    var sessRes = await comTimeout(sb.auth.getSession(), 15000);
    var session = sessRes && sessRes.data ? sessRes.data.session : null;
    if(session && vindoDeRecuperacaoSenha){
      vindoDeRecuperacaoSenha = false;
      auth.session = session; auth.screen = 'nova-senha'; auth.error=''; auth.info='';
      auth.loading = false;
      paintAuth();
    } else if(session){
      await comTimeout(entrarComSessao(session), 20000);
    } else {
      auth.loading = false;
      paintAuth();
    }
  }catch(e){
    paintErroInicial();
  }
}
// Faz uma promessa "desistir" depois de ms milissegundos, pra tela inicial
// nunca ficar travada em "Carregando..." pra sempre se a internet cair ou o
// Supabase demorar demais pra responder.
function comTimeout(promise, ms){
  return new Promise(function(resolve, reject){
    var jaResolveu = false;
    var timer = setTimeout(function(){
      if(jaResolveu) return;
      jaResolveu = true;
      reject(new Error('tempo esgotado'));
    }, ms);
    promise.then(function(v){
      if(jaResolveu) return;
      jaResolveu = true;
      clearTimeout(timer);
      resolve(v);
    }, function(err){
      if(jaResolveu) return;
      jaResolveu = true;
      clearTimeout(timer);
      reject(err);
    });
  });
}
function paintErroInicial(){
  document.getElementById('root').innerHTML =
    '<div class="auth-wrap"><div class="auth-box">' +
      '<div class="auth-title">Não foi possível carregar</div>' +
      '<div class="auth-sub">A conexão demorou demais ou falhou. Verifique sua internet e tente de novo.</div>' +
      '<button class="btn btn-primary" type="button" data-action="tentar-novamente-inicial">Tentar novamente</button>' +
    '</div></div>';
}

if(!window.__DESPENSA_SKIP_AUTOMOUNT__){
  if(document.readyState==='loading'){ document.addEventListener('DOMContentLoaded', mount); }
  else { mount(); }
}
