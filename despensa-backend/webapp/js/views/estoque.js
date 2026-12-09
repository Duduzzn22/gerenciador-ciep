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
      '<button class="qtybtn" type="button" style="flex:none;width:34px;padding:6px 0" data-action="ajustar-item" data-id="' + it.id + '"' + (podeAjustar?'':' disabled') + '>' + ICONS.gear + '</button>' +
    '</div>' +
    '<div class="item-actions">' +
      '<button class="qtybtn entrada" type="button" data-action="ir-entrada" data-id="' + it.id + '">+ Entrada</button>' +
      '<button class="qtybtn saida" type="button" data-action="ir-saida" data-id="' + it.id + '">&minus; Saída</button>' +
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
  '<div class="section-title">Estoque atual</div>' +
  '<div class="search-row"><input class="search-input" type="text" placeholder="Buscar item..." value="' + escHtml(ui.search||'') + '" data-field="search"></div>' +
  (isAdmin() || (auth.profile && auth.profile.area==='ambas') ? renderGrupoChips(state, ui) : renderAreaAtualLabel()) +
  '<div class="chip-row"><button class="chip low" type="button" data-action="toggle-low" aria-pressed="' + (ui.showLowOnly?'true':'false') + '">Baixo estoque (' + lowCount + ')</button>' + renderCatChips(state, ui) + '</div>' +
  (groupsHtml || '<div class="empty-note">Nenhum item encontrado com esse filtro.</div>') +
  (lowCount ? '<button class="btn btn-ghost" type="button" data-action="compartilhar-compras">Compartilhar lista de compras</button>' : '') +
  '<button class="btn btn-ghost" type="button" data-action="gerar-contagem">Gerar lista de contagem</button>' +
  '<button class="btn btn-ghost" type="button" data-action="exportar-planilha">&#8681; Exportar planilha (Excel)</button>';
}
