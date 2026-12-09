function paintAuth(){
  document.getElementById('root').innerHTML = renderAuthScreen();
}
function paint(){
  if(!auth.session || !auth.profile || auth.profile.approved !== true){ paintAuth(); return; }
  document.getElementById('root').innerHTML = renderRoot(state, ui);
}
function debounce(fn, delayMs){
  var timer = null;
  return function(){ var args = arguments, ctx = this; clearTimeout(timer); timer = setTimeout(function(){ fn.apply(ctx, args); }, delayMs); };
}
var paintDebounced = debounce(paint, 150);
function refocusPos(sel, pos){ requestAnimationFrame(function(){ var el = document.querySelector(sel); if(el){ el.focus(); try{ el.setSelectionRange(pos,pos); }catch(e){} } }); }
var paintBuscaDebounced = debounce(function(sel, pos){ paint(); refocusPos(sel, pos); }, 150);

var historicoGeracao=0;
function switchTab(tab){
  if(['estoque','entrada','saida','historico','relatorios','cadastro'].indexOf(tab)===-1) tab = 'estoque';
  ui.tab = tab;
  paint();
  if(tab==='historico'||tab==='relatorios')atualizarHistorico();
  if(tab==='cadastro'&&ui.cadastroSub==='auditoria')carregarAuditoria(false).then(paint);
}
function findItem(id){ return state.items.filter(function(i){return i.id===id;})[0]; }

