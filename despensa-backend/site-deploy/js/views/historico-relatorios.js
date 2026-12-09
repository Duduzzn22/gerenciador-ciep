function renderHistRow(m, state, allowUndo){
  var it = state.items.filter(function(i){return i.id===m.itemId;})[0];
  var isEntrada = m.type==='entrada';
  var un = m.unidade || (it?it.unit:'');
  return '<div class="hist-row">' +
    '<div class="hist-time">' + fmtTime(m.at) + '</div>' +
    '<div class="hist-icon ' + m.type + '">' + (isEntrada?ICONS.down:ICONS.up) + '</div>' +
    '<div class="hist-main"><div class="hist-title' + (m.estornado?' is-undone':'') + '">' + escHtml(m.itemNomeHistorico||(it?it.name:'Item removido')) + (m.arquivadoEm?' <span class="undo-tag">Arquivada</span>':'') + (m.estornado?' <span class="undo-tag">Estornada</span>':'') + '</div>' +
    '<div class="hist-sub">' + (m.who?escHtml(m.who):'Sem identificação') + (m.fornecedor?' · '+escHtml(m.fornecedor):'') + (m.motivo?' · '+escHtml(m.motivo):'') + (m.nota?' · '+escHtml(m.nota):'') + (m.estornado?' · desfeita por '+escHtml(m.estornadoPor||''):'') + '</div></div>' +
    '<div class="hist-side"><div class="hist-qty ' + m.type + '">' + (isEntrada?'+':'-') + fmtQty(m.qty) + ' ' + escHtml(un) + '</div>' +
    (allowUndo && !m.estornado && !m.arquivadoEm ? (m.sincronizadoEm ? '<span class="undo-tag">Sincronizada · conciliar</span>' : !it ? '<span class="undo-tag">Produto removido</span>' : '<button class="undo-btn" type="button" data-action="estornar-mov" data-id="' + m.id + '"' + (ui.saving?' disabled':'') + '>Desfazer</button>') : '') + '</div>' +
  '</div>';
}
function renderHistorico(state, ui){
  var q = normalizar((ui.histSearch||'').trim());
  var list = state.movements.slice().sort(function(a,b){ return new Date(b.at) - new Date(a.at); }).filter(function(m){
    if(ui.histFiltro==='ativos'&&m.arquivadoEm)return false;
    if(ui.histFiltro==='arquivados'&&!m.arquivadoEm)return false;
    if(!q) return true;
    var it = state.items.filter(function(i){return i.id===m.itemId;})[0];
    var name = normalizar(m.itemNomeHistorico||(it?it.name:''));
    return name.indexOf(q)!==-1 || normalizar(m.who||'').indexOf(q)!==-1 || normalizar(m.fornecedor||'').indexOf(q)!==-1 || normalizar(m.motivo||'').indexOf(q)!==-1;
  });
  var byDay = {}, order = [];
  list.forEach(function(m){ var k = dayKey(m.at); if(!byDay[k]){ byDay[k] = { label: fmtWeekdayDate(m.at), rows: [] }; order.push(k); } byDay[k].rows.push(m); });
  var groupsHtml = order.map(function(k){
    var g = byDay[k];
    return '<div class="day-group"><div class="day-header">' + escHtml(g.label) + '</div><div class="hist-list">' + g.rows.map(function(m){ return renderHistRow(m, state, false); }).join('') + '</div></div>';
  }).join('');
  return '' +
  '<div class="section-title">Histórico de movimentações</div>' +
  '<div class="field"><label>Exibir</label><select data-field="hist-filtro">'+['ativos','arquivados','todos'].map(function(v){return '<option value="'+v+'" '+(ui.histFiltro===v?'selected':'')+'>'+({ativos:'Ativas',arquivados:'Arquivadas',todos:'Todas'})[v]+'</option>'}).join('')+'</select></div>' +
  (!state.historicoCompleto?'<div class="field-hint">'+escHtml(state.historicoErro||'Consultando histórico completo…')+'</div><button class="btn btn-ghost" data-action="recarregar-historico">Recarregar histórico</button>':'') +
  '<div class="field-hint">Pra desfazer uma entrada ou saída, use o botão "Desfazer" que aparece em "Últimas registradas" nas abas Entrada/Saída (só fica disponível ali, logo depois de registrar).</div>' +
  '<div class="search-row"><input class="search-input" type="text" placeholder="Buscar por item, fornecedor ou nome..." value="' + escHtml(ui.histSearch||'') + '" data-field="hist-search"></div>' +
  (groupsHtml || '<div class="empty-note">Nenhuma movimentação registrada ainda.</div>') +
  '<button class="btn btn-ghost" type="button" data-action="gerar-contagem">Gerar lista de contagem</button>' +
  '<button class="btn btn-ghost" type="button" data-action="exportar-planilha">&#8681; Exportar planilha (Excel)</button>';
}
function areasPermitidasRelatorio(){
  var p = auth.profile;
  if(p && p.role === 'padrao' && p.area !== 'ambas') return [p.area];
  return ['cozinha','limpeza'];
}
function areaDoItemRelatorio(state, item){
  if(!item || !item.cat) return '';
  var cats = categoriasEstado(state);
  for(var i=0;i<cats.length;i++){ if(nomeCategoria(cats[i])===item.cat) return cats[i].area || 'cozinha'; }
  return '';
}
function areaDaMovimentacaoRelatorio(state, mov){
  return mov.itemAreaHistorico || areaDoItemRelatorio(state, findItem(mov.itemId));
}
function anosRelatorio(state){
  var atual = new Date().getFullYear();
  var anos = {};
  anos[atual] = true;
  var areas = areasPermitidasRelatorio();
  state.movements.forEach(function(m){
    var area = areaDaMovimentacaoRelatorio(state, m);
    if(areas.indexOf(area)===-1) return;
    var d = new Date(m.at);
    if(!isNaN(d.getTime())) anos[d.getFullYear()] = true;
  });
  return Object.keys(anos).map(function(a){ return parseInt(a, 10); }).sort(function(a,b){ return a-b; });
}
function renderRelatorios(state, ui){
  var areas = areasPermitidasRelatorio();
  var podeTodas = areas.length > 1;
  var areaSel = (podeTodas && ui.relArea==='todos') ? 'todos' : (areas.indexOf(ui.relArea)!==-1 ? ui.relArea : areas[0]);
  var mesSel = parseInt(ui.relMes, 10) || (new Date().getMonth()+1);
  var anoSel = parseInt(ui.relAno, 10) || new Date().getFullYear();
  var anos = anosRelatorio(state);
  if(anos.indexOf(anoSel)===-1) anos.push(anoSel);
  anos.sort(function(a,b){ return a-b; });
  var areaOptions = (podeTodas ? '<option value="todos"' + (areaSel==='todos'?' selected':'') + '>Todas</option>' : '') +
    areas.map(function(a){ return '<option value="' + a + '"' + (areaSel===a?' selected':'') + '>' + areaLabel(a) + '</option>'; }).join('');
  var mesOptions = NOMES_MES.map(function(nome, idx){ var v = idx+1; return '<option value="' + v + '"' + (mesSel===v?' selected':'') + '>' + (nome.charAt(0).toUpperCase() + nome.slice(1)) + '</option>'; }).join('');
  var anoOptions = anos.map(function(ano){ return '<option value="' + ano + '"' + (anoSel===ano?' selected':'') + '>' + ano + '</option>'; }).join('');
  var filtradas = state.movements.slice().filter(function(m){
    var d = new Date(m.at);
    if(isNaN(d.getTime()) || d.getMonth()+1 !== mesSel || d.getFullYear() !== anoSel) return false;
    var area = areaDaMovimentacaoRelatorio(state, m);
    if(areas.indexOf(area)===-1) return false;
    return areaSel==='todos' || area===areaSel;
  }).sort(function(a,b){ return new Date(b.at) - new Date(a.at); });
  var entradas = filtradas.filter(function(m){ return m.type==='entrada'; }).length;
  var saidas = filtradas.filter(function(m){ return m.type==='saida'; }).length;
  var produtos = {};
  filtradas.forEach(function(m){ var it = findItem(m.itemId); if(it) produtos[it.name] = true; });
  var byDay = {}, order = [];
  filtradas.forEach(function(m){ var k = dayKey(m.at); if(!byDay[k]){ byDay[k] = { label: fmtWeekdayDate(m.at), rows: [] }; order.push(k); } byDay[k].rows.push(m); });
  var grupos = order.map(function(k){ var g = byDay[k]; return '<div class="day-group"><div class="day-header">' + escHtml(g.label) + '</div><div class="hist-list">' + g.rows.map(function(m){ return renderHistRow(m, state, false); }).join('') + '</div></div>'; }).join('');
  var titulo = NOMES_MES[mesSel-1].toUpperCase() + ' DE ' + anoSel + ' · ' + (areaSel==='todos' ? 'TODAS AS ÁREAS' : areaLabel(areaSel).toUpperCase());
  return '' +
  '<div class="section-title">Relatórios de movimentações</div>' +
  '<div class="field-hint">Consulte entradas e saídas por área e período, inclusive arquivadas.</div>' +
  (!state.historicoCompleto?'<div class="field-hint">'+escHtml(state.historicoErro||'Consultando histórico completo; totais ainda parciais.')+'</div><button class="btn btn-ghost" data-action="recarregar-historico">Recarregar histórico</button>':'') +
  '<div class="report-filters">' +
    '<div class="field"><label>Área</label><select data-field="rel-area">' + areaOptions + '</select></div>' +
    '<div class="field"><label>Mês</label><select data-field="rel-mes">' + mesOptions + '</select></div>' +
    '<div class="field"><label>Ano</label><select data-field="rel-ano">' + anoOptions + '</select></div>' +
  '</div>' +
  '<div class="report-summary">' +
    '<div class="label">' + escHtml(titulo) + '</div>' +
    '<div class="report-count">' + filtradas.length + ' movimentaç' + (filtradas.length===1?'ão encontrada':'ões encontradas') + '</div>' +
    '<div class="report-metrics">' +
      '<div class="picked-item"><span>Total</span><b>' + filtradas.length + '</b></div>' +
      '<div class="picked-item"><span>Entradas</span><b>' + entradas + '</b></div>' +
      '<div class="picked-item"><span>Saídas</span><b>' + saidas + '</b></div>' +
      '<div class="picked-item"><span>Produtos envolvidos</span><b>' + Object.keys(produtos).length + '</b></div>' +
    '</div>' +
  '</div>' +
  (grupos || '<div class="empty-note">Não há movimentações para os filtros selecionados.</div>');
}
