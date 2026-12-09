function optionsForSelect(state, ui, selectedId){
  var byCat = {};
  state.items.forEach(function(it){ if(!categoriaVisivel(state, it.cat, ui)) return; (byCat[it.cat] = byCat[it.cat]||[]).push(it); });
  var html = '<option value="">Selecione um item...</option>';
  categoriasEstado(state).forEach(function(c){
    var nome = nomeCategoria(c);
    if(!byCat[nome] || !byCat[nome].length) return;
    html += '<optgroup label="' + escHtml(nome) + '">';
    byCat[nome].sort(function(a,b){return a.name.localeCompare(b.name,'pt-BR');}).forEach(function(it){
      html += '<option value="' + it.id + '"' + (it.id===selectedId?' selected':'') + '>' + escHtml(it.name) + ' (' + fmtQty(it.qty) + ' ' + escHtml(it.unit) + ')</option>';
    });
    html += '</optgroup>';
  });
  return html;
}
function fornecedoresConhecidos(state){
  var seen = {}, list = [];
  state.movements.forEach(function(m){ if(m.type==='entrada' && m.fornecedor && !seen[m.fornecedor]){ seen[m.fornecedor]=true; list.push(m.fornecedor); } });
  return list.sort(function(a,b){ return a.localeCompare(b,'pt-BR'); });
}
function renderMovForm(state, ui, kind){
  var isEntrada = kind==='entrada';
  var itemId = ui.formItemId || '';
  var item = state.items.filter(function(i){return i.id===itemId;})[0];
  var qty = ui.formQty==null ? 1 : ui.formQty;
  var unidade = item ? item.unit : '';
  var recent = state.movements.filter(function(m){return m.type===kind && !m.arquivadoEm;}).sort(function(a,b){return new Date(b.at)-new Date(a.at)}).slice(0,5);
  var recentHtml = recent.map(function(m){ return renderHistRow(m, state, true); }).join('');
  var fornecedores = isEntrada ? fornecedoresConhecidos(state) : [];
  var disab = ui.saving;
  return '' +
  '<div class="section-title">' + (isEntrada ? 'Registrar entrada' : 'Registrar saída') + '</div>' +
  '<div class="form">' +
    '<div class="field"><label>Item</label><select data-field="form-item"' + (disab?' disabled':'') + '>' + optionsForSelect(state, ui, itemId) + '</select></div>' +
    (item ? '<div class="picked-item"><span>Estoque atual</span><b>' + fmtQty(item.qty) + ' ' + escHtml(item.unit) + '</b></div>' : '') +
    (!isEntrada && item ? '<div class="field-hint">A saída não pode ultrapassar o saldo disponível. O banco confere o saldo novamente ao salvar.</div>' : '') +
    '<div class="field"><label>Quantidade</label><div class="qty-row">' +
      '<button class="stepper" type="button" data-action="qty-step" data-delta="-0.5"' + (disab?' disabled':'') + '>&minus;</button>' +
      '<input type="number" min="0" step="0.5" style="text-align:center" value="' + qty + '" data-field="form-qty"' + (disab?' disabled':'') + '>' +
      '<button class="stepper" type="button" data-action="qty-step" data-delta="0.5"' + (disab?' disabled':'') + '>+</button>' +
    '</div></div>' +
    (item ? '<div class="field"><label>Unidade</label><div class="picked-item" style="margin:0"><span>' + escHtml(unidade) + '</span></div><div class="field-hint">A unidade é definida no cadastro do produto. Um(a) administrador(a) pode corrigi-la em "Ajustar".</div></div>' : '') +
    (isEntrada ?
    '<div class="field"><label>Fornecedor</label><input type="text" list="fornecedores-list" placeholder="Nome do fornecedor" value="' + escHtml(ui.formFornecedor||'') + '" data-field="form-fornecedor"' + (disab?' disabled':'') + '><datalist id="fornecedores-list">' + fornecedores.map(function(f){ return '<option value="' + escHtml(f) + '">'; }).join('') + '</datalist></div>'
    :
    '<div class="field"><label>Motivo</label><select data-field="form-motivo"' + (disab?' disabled':'') + '>' + REASONS_SAIDA.map(function(r){ return '<option' + (ui.formMotivo===r?' selected':'') + '>' + escHtml(r) + '</option>'; }).join('') + '</select></div>') +
    '<div class="field"><label>Observação (opcional)</label><input type="text" placeholder="Ex.: lote, nota fiscal..." value="' + escHtml(ui.formNota||'') + '" data-field="form-nota"' + (disab?' disabled':'') + '></div>' +
    '<button class="btn btn-primary" data-kind="' + kind + '" type="button" data-action="confirmar-mov" data-kind2="' + kind + '"' + ((disab || !item)?' disabled':'') + '>Confirmar ' + (isEntrada?'entrada':'saída') + '</button>' +
  '</div>' +
  (recentHtml ? '<div class="section-title" style="margin-top:4px;font-size:15px">Últimas registradas</div><div class="hist-list">' + recentHtml + '</div>' : '');
}
