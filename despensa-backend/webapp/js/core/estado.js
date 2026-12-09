/* ---------------------------------------------------------------------
   ESTADO EM MEMÓRIA
--------------------------------------------------------------------- */
var auth = { session:null, profile:null, screen:'entrar', loading:true, error:'', info:'',
  formEmail:'', formSenha:'', formNome:'', formArea:'cozinha', formSenha2:'',
  formSenhaNova:'', formSenhaNova2:'' };
// Se a pessoa chegou aqui clicando no link de "Esqueci minha senha" do
// e-mail, o Supabase coloca essa informação na URL. Detectamos aqui em
// cima (antes de qualquer outra coisa rodar) pra garantir que ela caia
// direto na tela de "definir nova senha", mesmo se o evento
// PASSWORD_RECOVERY do Supabase disparar antes de mount() se inscrever
// pra escutá-lo.
var vindoDeRecuperacaoSenha = /type=recovery/.test(window.location.hash) || /type=recovery/.test(window.location.search);
var state = { schoolName:'Cozinha da escola', items:[], movements:[], categorias:[], unidades:[], profiles:[], auditLog:[], auditMais:false, auditErro:'', planilhaMapa:[], arquivoMeses:12, ultimaExportacaoEm:null, arquivoResumo:null, historicoCompleto:false, historicoErro:'', estoqueAtualizadoEm:null, estoqueUsuario:null, estoqueDesatualizado:true };
var ui = { tab:'estoque', search:'', userSearch:'', categoryFilter:'todas', grupoFilter:'todos', showLowOnly:false, stockStatus:'todos', modal:null, cadastroSub:'produtos',
  formItemId:'', formQty:1, formUnidade:'', formFornecedor:'', formMotivo:REASONS_SAIDA[0], formNota:'', histSearch:'', histFiltro:'ativos',
  relArea:'todos', relMes:(new Date().getMonth()+1), relAno:(new Date().getFullYear()), saving:false };
var toastTimer = null;

function toast(msg){
  var el = document.getElementById('toast');
  if(!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function(){ el.classList.remove('show'); }, 2600);
}

