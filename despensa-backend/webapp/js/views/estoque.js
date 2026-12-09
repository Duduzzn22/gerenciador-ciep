/* ---------------------------------------------------------------------
   RENDER — funções puras (recebem estado, devolvem HTML). Mesma lógica
   visual do app anterior.
--------------------------------------------------------------------- */
function renderTopBar(state, ui){
  var p = auth.profile;
  var nome = p ? escHtml(p.name) : '';
  return '' +
  '<div class="topbar">' +
    '<div class="brand">' +
      '<div class="brand-name">Despensa Digital</div>' +
      '<div class="brand-sub">' + escHtml(state.schoolName || 'Cozinha da escola') + '</div>' +
    '</div>' +
    '<button class="who-chip" type="button" data-action="abrir-conta">' + ICONS.user + '<span>' + nome + '</span></button>' +
  '</div>';
}
function renderPendingBanner(ui){
  if(!ui.saving) return '';
  return '<div class="pending-banner">Salvando...</div>';
}
function renderAlertaEstoque(state, ui){
  if(ui.tab==='estoque' && ui.showLowOnly) return '';
  var criticos = 0, baixos = 0;
  state.items.forEach(function(it){ var st = statusOf(it); if(st==='critico') criticos++; else if(st==='baixo') baixos++; });
  if(!criticos && !baixos) return '';
  var partes = [];
  if(criticos) partes.push(criticos + ' item' + (criticos===1?'':'s') + ' em falta');
  if(baixos) partes.push(baixos + ' com estoque baixo');
  return '<button class="alert-banner ' + (criticos?'critico':'baixo') + '" type="button" data-action="ver-baixo-estoque">' + escHtml(partes.join(' · ')) + '</button>';
}
function renderAlertaArquivo(state, ui){
  if(!isAdmin()) return '';
  if(ui.tab==='cadastro' && ui.cadastroSub==='dados') return '';
  var pendentes = state.arquivoResumo ? Number(state.arquivoResumo.pendentes) : 0;
  if(!pendentes) return '';
  return '<button class="alert-banner baixo" type="button" data-action="ir-arquivar">' + pendentes + ' movimentação(ões) com mais de ' + prazoArquivoMeses(state) + ' meses prontas para arquivar</button>';
}
function itemsFiltered(state, ui){
  var q = normalizar((ui.search||'').trim());
  return state.items.filter(function(it){
    if(!categoriaVisivel(state, it.cat, ui)) return false;
    if(ui.categoryFilter && ui.categoryFilter!=='todas' && it.cat!==ui.categoryFilter) return false;
    if(ui.stockStatus==='critico' && statusOf(it)!=='critico') return false;
    if(ui.stockStatus==='baixo' && statusOf(it)!=='baixo') return false;
    if(ui.showLowOnly && statusOf(it)==='ok') return false;
    if(q && normalizar(it.name).indexOf(q)===-1) return false;
    return true;
  }).sort(function(a,b){ return a.name.localeCompare(b.name,'pt-BR'); });
}
function renderItemCard(it, ui){
  var st = statusOf(it);
  var podeAjustar = isAdmin() || (auth.profile && auth.profile.area === 'ambas') || areaDaCategoria(state, it.cat) === (auth.profile ? auth.profile.area : '');
  return '' +
  '<div class="item-card" data-status="' + st + '">' +
    '<div class="item-top">' +
      '<div class="item-name">' + escHtml(it.name) + '</div>' +
      '<div class="item-qty"><b>' + fmtQty(it.qty) + '</b><span>' + escHtml(it.unit) + ' &middot; mín. ' + fmtQty(it.min) + '</span></div>' +
    '</div>' +
    '<div class="item-top" style="align-items:center">' +
      '<span class="status-tag ' + st + '">' + statusLabel(st) + '</span>' +
      '<button class="qtybtn" type="button" aria-label="Ajustar produto" title="Ajustar produto" style="flex:none;width:44px;padding:8px 0" data-action="ajustar-item" data-id="' + it.id + '"' + (podeAjustar?'':' disabled') + '>' + ICONS.gear + '</button>' +
    '</div>' +
    '<div class="item-actions">' +
      '<button class="qtybtn entrada" type="button" data-action="ir-entrada" data-id="' + it.id + '" aria-label="Receber produto">+ Receber (entrada)</button>' +
      '<button class="qtybtn saida" type="button" data-action="ir-saida" data-id="' + it.id + '" aria-label="Usar produto">&minus; Usar (saída)</button>' +
    '</div>' +
  '</div>';
}
function renderGrupoChips(state, ui){
  return '<div class="chip-row grupo-row">' +
    '<button class="chip" type="button" data-action="set-grupo" data-grupo="todos" aria-pressed="' + ((ui.grupoFilter||'todos')==='todos'?'true':'false') + '">Tudo</button>' +
    '<button class="chip" type="button" data-action="set-grupo" data-grupo="cozinha" aria-pressed="' + (ui.grupoFilter==='cozinha'?'true':'false') + '">Cozinha</button>' +
    '<button class="chip" type="button" data-action="set-grupo" data-grupo="limpeza" aria-pressed="' + (ui.grupoFilter==='limpeza'?'true':'false') + '">Limpeza</button>' +
  '</div>';
}
function renderAreaAtualLabel(){
  var p = auth.profile;
  if(!p || p.role!=='padrao') return '';
  return '<div class="label" style="display:block;padding:2px 2px 6px">Área: ' + areaLabel(p.area) + '</div>';
}
function renderCatChips(state, ui){
  var chips = ['<button class="chip" type="button" data-action="set-cat" data-cat="todas" aria-pressed="' + (ui.categoryFilter==='todas'?'true':'false') + '">Todas</button>'];
  categoriasEstado(state).forEach(function(c){
    var nome = nomeCategoria(c);
    if(!categoriaVisivel(state, nome, ui)) return;
    chips.push('<button class="chip" type="button" data-action="set-cat" data-cat="' + escHtml(nome) + '" aria-pressed="' + (ui.categoryFilter===nome?'true':'false') + '">' + escHtml(nome) + '</button>');
  });
  return chips.join('');
}
function renderPainelEstoque(state,ui){
  var itens=state.items.filter(function(it){return categoriaVisivel(state,it.cat,ui)});
  var criticos=itens.filter(function(it){return statusOf(it)==='critico'}).length;
  var baixos=itens.filter(function(it){return statusOf(it)==='baixo'}).length;
  var selected=ui.stockStatus||(ui.showLowOnly?'alertas':'todos');
  function metric(key,n,label,desc){
    return '<button type="button" class="stock-metric '+key+'" data-action="stock-status" data-status="'+key+'" aria-pressed="'+(selected===key?'true':'false')+'"><span>'+label+'</span><strong>'+n+'</strong><small>'+desc+'</small></button>';
  }
  return '<section class="kitchen-welcome" aria-label="Acesso rápido">'+
    '<div><p class="eyebrow">ROTINA DE ESTOQUE · '+escHtml(areaAtual(state,ui)==='todos'?'Todas as áreas':areaLabel(areaAtual(state,ui)))+'</p><h1>O que vamos fazer hoje?</h1><p>Receba produtos, registre o que foi usado ou consulte o saldo.</p></div>'+
    '<div class="quick-actions"><button type="button" class="quick-action receive" data-action="cozinha-atalho" data-tab="entrada">'+ICONS.down+'<span><b>Receber produtos</b><small>Registrar entrada na despensa</small></span></button>'+
    '<button type="button" class="quick-action use" data-action="cozinha-atalho" data-tab="saida">'+ICONS.up+'<span><b>Usar produtos</b><small>Registrar saída para uso</small></span></button></div></section>'+
    '<section class="stock-metrics" aria-label="Situação do estoque">'+metric('todos',itens.length,'Produtos','Ver todos')+metric('baixo',baixos,'Estoque baixo','Precisam de reposição')+metric('critico',criticos,'Em falta','Sem saldo')+'</section>';
}
function renderEstoque(state, ui){
  var list = itemsFiltered(state, ui);
  var lowCount = state.items.filter(function(it){ return statusOf(it)!=='ok'; }).length;
  var byCat = {}, order = [];
  list.forEach(function(it){ if(!byCat[it.cat]){ byCat[it.cat] = []; order.push(it.cat); } byCat[it.cat].push(it); });
  order.sort(function(a,b){ return catOrderIndex(state, a) - catOrderIndex(state, b); });
  var groupsHtml = order.map(function(cat){
    var cards = byCat[cat].map(function(it){ return renderItemCard(it, ui); }).join('');
    return '<div class="cat-group"><div class="cat-header">' + escHtml(cat) + ' <span class="cat-count">(' + byCat[cat].length + ')</span></div><div class="item-list">' + cards + '</div></div>';
  }).join('');
  return '' +
  renderPainelEstoque(state,ui)+
  '<div class="stock-list-heading"><h2>Estoque atual</h2><span>'+list.length+' produto(s) exibido(s)</span></div>' +
  '<div class="search-row"><input class="search-input" type="text" aria-label="Buscar produto pelo nome" placeholder="Buscar produto, ex.: arroz, feijão..." value="' + escHtml(ui.search||'') + '" data-field="search"><button class="btn btn-ghost clear-filters" type="button" data-action="limpar-filtros">Limpar filtros</button></div>' +
  (isAdmin() || (auth.profile && auth.profile.area==='ambas') ? renderGrupoChips(state, ui) : renderAreaAtualLabel()) +
  '<div class="chip-row"><button class="chip low" type="button" data-action="toggle-low" aria-pressed="' + (ui.showLowOnly?'true':'false') + '">Baixo estoque (' + lowCount + ')</button>' + renderCatChips(state, ui) + '</div>' +
  (groupsHtml || '<div class="empty-note">Nenhum produto encontrado. Confira a pesquisa ou limpe os filtros.</div>') +
  (lowCount ? '<button class="btn btn-ghost" type="button" data-action="compartilhar-compras">Compartilhar lista de compras</button>' : '') +
  '<button class="btn btn-ghost" type="button" data-action="gerar-contagem">Gerar lista de contagem</button>' +
  '<button class="btn btn-ghost" type="button" data-action="exportar-planilha">&#8681; Exportar planilha (Excel)</button>';
}
