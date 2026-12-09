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
function textoPreviaMovimento(item,qty,kind){
  if(!item)return 'Escolha um produto para conferir o saldo.';
  var n=Number(qty);
  if(!Number.isFinite(n)||n<=0)return 'Informe uma quantidade maior que zero.';
  if(redeOffline())return 'Sem internet: quantidade será guardada como pendência. O saldo disponível será conferido ao enviar.';
  if(state.estoqueDesatualizado)return 'Saldo desatualizado. O servidor conferirá a quantidade ao confirmar.';
  if(kind==='saida'&&n>item.qty)return 'Quantidade acima do saldo disponível. Reduza a quantidade.';
  return 'Saldo previsto após '+(kind==='entrada'?'receber':'usar')+': '+fmtQty(item.qty+(kind==='entrada'?n:-n))+' '+item.unit+'. O saldo final será conferido pelo sistema.';
}
function atualizarPreviaMovimento(){
  var el=document.getElementById('mov-preview');
  if(!el)return;
  var item=findItem(ui.formItemId),n=Number(ui.formQty);
  el.textContent=textoPreviaMovimento(item,ui.formQty,ui.tab);
  el.dataset.invalid=String(!item||!Number.isFinite(n)||n<=0||(ui.tab==='saida'&&n>item.qty));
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
  '<div class="movement-heading '+kind+'"><p class="eyebrow">'+(isEntrada?'ENTRADA NA DESPENSA':'SAÍDA DA DESPENSA')+'</p><h1>'+(isEntrada?'Receber produtos':'Usar produtos')+'</h1><p>'+(isEntrada?'Registre o que chegou à escola.':'Registre o que foi retirado para uso.')+'</p></div>'+
  '<div class="movement-grid"><div class="form movement-form">' +
    '<div class="field"><label for="mov-product">1. Escolha o produto</label><select id="mov-product" data-field="form-item"' + (disab?' disabled':'') + '>' + optionsForSelect(state, ui, itemId) + '</select></div>' +
    (item ? '<div class="picked-item"><span>'+(redeOffline()||state.estoqueDesatualizado?'Último saldo consultado':'Estoque atual')+'</span><b>' + fmtQty(item.qty) + ' ' + escHtml(item.unit) + '</b></div>' : '') +
    (!isEntrada && item ? '<div class="field-hint">A saída não pode ultrapassar o saldo disponível. O banco confere o saldo novamente ao salvar.</div>' : '') +
    '<div class="field"><label for="mov-quantity">2. Informe a quantidade</label><div class="qty-row">' +
      '<button class="stepper" type="button" data-action="qty-step" data-delta="-0.5"' + (disab?' disabled':'') + '>&minus;</button>' +
      '<input id="mov-quantity" type="number" min="0" step="0.5" inputmode="decimal" style="text-align:center" value="' + escHtml(qty) + '" data-field="form-qty"' + (disab?' disabled':'') + '>' +
      '<button class="stepper" type="button" data-action="qty-step" data-delta="0.5"' + (disab?' disabled':'') + '>+</button>' +
    '</div></div>' +
    (item ? '<div class="field"><label>Unidade</label><div class="picked-item" style="margin:0"><span>' + escHtml(unidade) + '</span></div><div class="field-hint">A unidade é definida no cadastro do produto. Um(a) administrador(a) pode corrigi-la em "Ajustar".</div></div>' : '') +
    (isEntrada ?
    '<div class="field"><label for="mov-supplier">3. Informe o fornecedor</label><input id="mov-supplier" type="text" list="fornecedores-list" placeholder="Nome do fornecedor" value="' + escHtml(ui.formFornecedor||'') + '" data-field="form-fornecedor"' + (disab?' disabled':'') + '><datalist id="fornecedores-list">' + fornecedores.map(function(f){ return '<option value="' + escHtml(f) + '">'; }).join('') + '</datalist></div>'
    :
    '<div class="field"><label for="mov-reason">3. Por que o produto foi usado?</label><select id="mov-reason" data-field="form-motivo"' + (disab?' disabled':'') + '>' + REASONS_SAIDA.map(function(r){ return '<option' + (ui.formMotivo===r?' selected':'') + '>' + escHtml(r) + '</option>'; }).join('') + '</select></div>') +
    '<div class="field"><label>Observação (opcional)</label><input type="text" placeholder="Ex.: lote, nota fiscal..." value="' + escHtml(ui.formNota||'') + '" data-field="form-nota"' + (disab?' disabled':'') + '></div>' +
    '<div class="movement-preview" id="mov-preview" role="status" aria-live="polite" data-invalid="'+String(!item||!Number.isFinite(Number(qty))||Number(qty)<=0||(!isEntrada&&Number(qty)>item.qty))+'">'+escHtml(textoPreviaMovimento(item,qty,kind))+'</div>'+
    '<button class="btn btn-primary" data-kind="' + kind + '" type="button" data-action="confirmar-mov" data-kind2="' + kind + '"' + ((disab || !item)?' disabled':'') + '>' + (redeOffline()?'Guardar pendência de ':'Confirmar ') + (isEntrada?'entrada':'saída') + '</button>' +
  '</div>' +
  '<aside class="movement-recent"><h2>Últimas movimentações</h2>'+(recentHtml?'<div class="hist-list">'+recentHtml+'</div>':'<p class="empty-note">Nenhuma movimentação recente deste tipo.</p>')+'</aside></div>';
}
