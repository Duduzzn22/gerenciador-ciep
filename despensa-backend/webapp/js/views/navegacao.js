function renderTabBar(state, ui){
  function tab(id, icon, label){ return '<button class="tab" type="button" data-action="set-tab" data-tab="' + id + '" aria-current="' + (ui.tab===id?'true':'false') + '">' + icon + '<span>' + label + '</span></button>'; }
  return '<nav class="tabbar" aria-label="Menu principal"><div class="tabbar-inner"><div class="sidebar-title"><b>Despensa Digital</b><small>Gestão escolar</small></div>' +
    tab('estoque', ICONS.box, 'Estoque') + tab('entrada', ICONS.down, 'Receber') + tab('saida', ICONS.up, 'Usar') + tab('historico', ICONS.clock, 'Histórico') + tab('relatorios', ICONS.report, 'Relatórios') +
    (isAdmin() ? tab('cadastro', ICONS.gear, 'Cadastro') : '') +
  '</div></nav>';
}
