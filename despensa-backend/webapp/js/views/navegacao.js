function renderTabBar(state, ui){
  function tab(id, icon, label){ return '<button class="tab" type="button" data-action="set-tab" data-tab="' + id + '" aria-current="' + (ui.tab===id?'true':'false') + '">' + icon + '<span>' + label + '</span></button>'; }
  return '<div class="tabbar"><div class="tabbar-inner">' +
    tab('estoque', ICONS.box, 'Estoque') + tab('entrada', ICONS.down, 'Entrada') + tab('saida', ICONS.up, 'Saída') + tab('historico', ICONS.clock, 'Histórico') + tab('relatorios', ICONS.report, 'Relatórios') +
    (isAdmin() ? tab('cadastro', ICONS.gear, 'Cadastro') : '') +
  '</div></div>';
}
