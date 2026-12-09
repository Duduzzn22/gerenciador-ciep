function renderRoot(state, ui){
  var panel = '';
  var tab = (ui.tab==='cadastro' && !isAdmin()) ? 'estoque' : ui.tab;
  if(tab==='estoque') panel = renderEstoque(state, ui);
  else if(tab==='entrada') panel = renderMovForm(state, ui, 'entrada');
  else if(tab==='saida') panel = renderMovForm(state, ui, 'saida');
  else if(tab==='cadastro') panel = renderCadastro(state, ui);
  else if(tab==='relatorios') panel = renderRelatorios(state, ui);
  else panel = renderHistorico(state, ui);
  return renderTopBar(state, ui) + renderAlertaEstoque(state, ui) + renderAlertaArquivo(state, ui) + renderPendingBanner(ui) +
    '<div class="content">' + panel + '</div>' + renderTabBar(state, ui) + renderModal(state, ui);
}

