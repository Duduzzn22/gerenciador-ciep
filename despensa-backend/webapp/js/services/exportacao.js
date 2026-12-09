/* ---------------------------------------------------------------------
   CSV — igual ao app anterior, só que lendo do novo formato de estado.
--------------------------------------------------------------------- */
function csvCell(v){ var s = String(v==null?'':v); if(typeof v==='string' && /^[\s\uFEFF]*[=+\-@]/.test(s) && !/^-?\d+(?:[.,]\d+)?$/.test(s.trim()))s="'"+s; if(/[";\n]/.test(s)){ s = '"' + s.replace(/"/g,'""') + '"'; } return s; }
function rowsToCsv(rows){ return rows.map(function(r){ return r.map(csvCell).join(';'); }).join('\r\n'); }
function buildEstoqueCsv(state){
  var rows = [['Nome','Categoria','Área','Unidade','Quantidade atual','Estoque mínimo','Situação','Cadastrado por']];
  state.items.slice().sort(function(a,b){
    var ca = catOrderIndex(state, a.cat), cb = catOrderIndex(state, b.cat);
    if(ca!==cb) return ca-cb;
    return a.name.localeCompare(b.name,'pt-BR');
  }).forEach(function(it){
    rows.push([it.name, it.cat, areaLabel(areaDaCategoria(state, it.cat)), it.unit, fmtQty(it.qty), fmtQty(it.min), statusLabel(statusOf(it)), it.criadoPor||'']);
  });
  return rowsToCsv(rows);
}
function buildChecklistContagemCsv(state){
  var rows = [['Categoria','Área','Item','Unidade','Estoque no sistema','Contagem real (preencher)','Diferença (preencher)']];
  state.items.slice().sort(function(a,b){
    var ca = catOrderIndex(state, a.cat), cb = catOrderIndex(state, b.cat);
    if(ca!==cb) return ca-cb;
    return a.name.localeCompare(b.name,'pt-BR');
  }).forEach(function(it){ rows.push([it.cat, areaLabel(areaDaCategoria(state, it.cat)), it.name, it.unit, fmtQty(it.qty), '', '']); });
  return rowsToCsv(rows);
}
function buildListaCompras(state){
  var itens = state.items.filter(function(it){ return statusOf(it)!=='ok'; }).sort(function(a,b){
    var ca = catOrderIndex(state, a.cat), cb = catOrderIndex(state, b.cat);
    if(ca!==cb) return ca-cb;
    return a.name.localeCompare(b.name,'pt-BR');
  });
  var linhas = ['Lista de compras - Despensa Digital (' + (state.schoolName || 'Cozinha da escola') + ')', 'Gerada em ' + fmtDateTime(new Date().toISOString()), ''];
  if(!itens.length){ linhas.push('Nenhum item com estoque baixo ou em falta.'); return linhas.join('\n'); }
  var agrupar = itens.length > 5, catAtual = '';
  itens.forEach(function(it){
    if(agrupar && it.cat!==catAtual){ catAtual = it.cat; if(linhas[linhas.length-1] !== '') linhas.push(''); linhas.push(catAtual); }
    var comprar = Math.max(1, round2((parseFloat(it.min)||0) - (parseFloat(it.qty)||0)));
    linhas.push('- ' + it.name + ' - comprar ~' + fmtQty(comprar) + ' ' + it.unit + ' (estoque atual: ' + fmtQty(it.qty) + ' ' + it.unit + ', mínimo: ' + fmtQty(it.min) + ' ' + it.unit + ')');
  });
  return linhas.join('\n');
}
function buildMovimentacoesCsv(state, movsOverride){
  var movs = movsOverride || state.movements;
  var rows = [['Data','Horário','Dia da semana','Mês','Item','Tipo','Quantidade','Unidade','Quem registrou','Fornecedor','Motivo','Observação','Estornada','Estornada por','Estornada em','Arquivada em','ID da movimentação','Área histórica']];
  movs.slice().sort(function(a,b){ return new Date(a.at) - new Date(b.at); }).forEach(function(m){
    var it = state.items.filter(function(i){ return i.id===m.itemId; })[0];
    var d = new Date(m.at);
    rows.push([
      d.toLocaleDateString('pt-BR'), fmtTime(m.at), d.toLocaleDateString('pt-BR', {weekday:'long'}), NOMES_MES[d.getMonth()] + ' de ' + d.getFullYear(),
      m.itemNomeHistorico||(it?it.name:'Item removido'), m.type==='entrada'?'Entrada':'Saída',
      fmtQty(m.qty), m.unidade || (it?it.unit:''), m.who||'', m.fornecedor||'', m.motivo||'', m.nota||'',
      m.estornado ? 'Sim' : 'Não', m.estornadoPor || '', m.estornadoEm ? fmtDateTime(m.estornadoEm) : '', m.arquivadoEm?fmtDateTime(m.arquivadoEm):'',m.id,m.itemAreaHistorico||''
    ]);
  });
  return rowsToCsv(rows);
}
function salvarDownloadBrowser(filename, content){
  var BOM = String.fromCharCode(0xFEFF);
  var blob = new Blob([BOM + content], {type:'text/csv;charset=utf-8'});
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
}

