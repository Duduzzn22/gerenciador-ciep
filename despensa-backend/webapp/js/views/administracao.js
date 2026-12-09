function renderCadastroSubChips(ui){
  var sub = ui.cadastroSub || 'produtos';
  function chip(id, label){ return '<button class="chip" type="button" data-action="set-cadastro-sub" data-sub="' + id + '" aria-pressed="' + (sub===id?'true':'false') + '">' + label + '</button>'; }
  return '<div class="chip-row">' + chip('resumo','Resumo') + chip('produtos','Produtos') + chip('categorias','Categorias') + chip('unidades','Unidades') + chip('usuarios','Usuários') + chip('dados','Dados') + chip('auditoria','Auditoria') + '</div>';
}
function renderCadastroProdutos(state, ui){
  return '' +
    '<div class="section-title" style="font-size:15px">Produtos</div>' +
    '<div style="font-size:12px;color:var(--muted)">Para remover um produto, abra o item no Estoque (ícone de engrenagem) e use "Remover item".</div>' +
    '<button class="btn btn-primary" type="button" data-action="novo-item">+ Cadastrar produto</button>' +
    '<a class="btn btn-ghost" style="text-align:center;text-decoration:none;display:block" href="conferencia-nf.html">&#128247; Importar de nota fiscal (foto)</a>' +
    '<a class="btn btn-ghost" style="text-align:center;text-decoration:none;display:block" href="sync-planilha.html">&#128190; Sincronizar com a planilha (Merenda)</a>' +
    '<a class="btn btn-ghost" style="text-align:center;text-decoration:none;display:block" href="importar-estoque-inicial.html">&#128229; Importar estoque inicial da planilha</a>';
}
function renderCadastroCategorias(state, ui){
  var cats = categoriasEstado(state);
  var rows = cats.map(function(c){
    var nome = nomeCategoria(c);
    var area = c.area || 'cozinha';
    var total = state.items.filter(function(it){ return it.cat===nome; }).length;
    return '<div class="cad-row categoria-row" style="flex-wrap:wrap;gap:8px">' +
      '<span>' + escHtml(nome) + ' <small>(' + total + ' produto' + (total===1?'':'s') + ')</small></span>' +
      '<span style="display:flex;gap:6px;align-items:center">' +
        '<select data-field="cat-area-edit" data-cat-id="' + escHtml(c.id) + '">' +
          '<option value="cozinha"' + (area==='cozinha'?' selected':'') + '>Cozinha</option>' +
          '<option value="limpeza"' + (area==='limpeza'?' selected':'') + '>Limpeza</option>' +
        '</select>' +
        '<button class="undo-btn" type="button" data-action="salvar-area-categoria" data-cat-id="' + escHtml(c.id) + '">Salvar área</button>' +
        '<button class="undo-btn" type="button" data-action="remover-categoria" data-cat-id="' + escHtml(c.id) + '" data-cat="' + escHtml(nome) + '"' + (total?' disabled':'') + '>Remover</button>' +
      '</span>' +
    '</div>';
  }).join('');
  return '' +
    '<div class="section-title" style="font-size:15px">Categorias</div>' +
    '<div class="profile-list">' + rows + '</div>' +
    '<div class="form">' +
      '<div class="field"><label>Nova categoria</label><input type="text" value="" data-field="cat-nova" placeholder="Ex.: Higiene"></div>' +
      '<div class="field"><label>Área</label><select data-field="cat-area"><option value="cozinha" selected>Cozinha</option><option value="limpeza">Limpeza</option></select></div>' +
      '<button class="btn btn-primary" type="button" data-action="adicionar-categoria">Adicionar categoria</button>' +
    '</div>';
}
function renderCadastroUnidades(state, ui){
  var uns = unidadesEstado(state);
  var rows = uns.map(function(u){
    var nome = nomeUnidade(u);
    var total = state.items.filter(function(it){ return it.unit===nome; }).length;
    return '<div class="cad-row categoria-row">' +
      '<span>' + escHtml(nome) + ' <small>(' + total + ' produto' + (total===1?'':'s') + ')</small></span>' +
      '<button class="undo-btn" type="button" data-action="remover-unidade" data-un-id="' + escHtml(u.id||'') + '" data-un="' + escHtml(nome) + '"' + (total?' disabled':'') + '>Remover</button>' +
    '</div>';
  }).join('');
  return '' +
    '<div class="section-title" style="font-size:15px">Unidades</div>' +
    '<div style="font-size:12px;color:var(--muted)">São as unidades disponíveis para escolher ao cadastrar ou ajustar um produto (ex.: kg, L, un, caixa).</div>' +
    '<div class="profile-list">' + rows + '</div>' +
    '<div class="form">' +
      '<div class="field"><label>Nova unidade</label><input type="text" value="" data-field="un-nova" placeholder="Ex.: Litro"></div>' +
      '<button class="btn btn-primary" type="button" data-action="adicionar-unidade">Adicionar unidade</button>' +
    '</div>';
}
function renderCadastroUsuarios(state, ui){
  var q = normalizar((ui.userSearch||'').trim());
  var profilesFiltrados = state.profiles.filter(function(p){ return !q || normalizar(p.name).indexOf(q)!==-1; });
  var rows = profilesFiltrados.map(function(p){
    var badge = p.approved!==true ? 'Pendente' : (p.role==='admin' ? 'Admin' : 'Padrão');
    var areaLbl = p.role==='padrao' ? (' · ' + areaLabel(p.area)) : '';
    return '<div class="cad-row categoria-row">' +
      '<span>' + escHtml(p.name) + ' <small>(' + badge + areaLbl + ')</small></span>' +
      '<span style="display:flex;gap:6px">' +
        '<button class="undo-btn" type="button" data-action="editar-perfil" data-id="' + p.id + '">' + (p.approved!==true?'Revisar e aprovar':'Editar') + '</button>' +
        '<button class="undo-btn" type="button" data-action="remover-perfil" data-id="' + p.id + '">Remover</button>' +
      '</span>' +
    '</div>';
  }).join('');
  return '' +
    '<div class="section-title" style="font-size:15px">Usuários</div>' +
    '<div style="font-size:12px;color:var(--muted)">Novos cadastros ficam pendentes e não acessam o sistema. Confira a identidade, o papel e a área antes de aprovar.</div>' +
    (state.profiles.length > 5 ? '<div class="search-row"><input class="search-input" type="text" placeholder="Buscar pessoa..." value="' + escHtml(ui.userSearch||'') + '" data-field="user-search"></div>' : '') +
    '<div class="profile-list">' + rows + '</div>' +
    (profilesFiltrados.length ? '' : (q ? '<div class="empty-note">Nenhuma pessoa encontrada com esse nome.</div>' : '<div class="empty-note">Nenhuma pessoa cadastrada ainda.</div>'));
}
function renderCadastroDados(state, ui){
  var meses = prazoArquivoMeses(state);
  var pendentes = state.arquivoResumo ? Number(state.arquivoResumo.pendentes) : null;
  return '' +
    '<div class="section-title" style="font-size:15px">Dados e arquivamento</div>' +
    '<div style="font-size:12px;color:var(--muted)">Movimentações antigas são marcadas como arquivadas no banco. Nenhum registro é apagado; histórico e relatórios continuam disponíveis. A exportação CSV é uma cópia adicional.</div>' +
    '<div class="form">' +
      '<div class="field"><label>Arquivar movimentações com mais de (meses)</label><input type="number" min="1" step="1" value="' + meses + '" data-field="arquivo-meses"></div>' +
      '<button class="btn btn-ghost" type="button" data-action="salvar-prazo-arquivo"' + (ui.saving?' disabled':'') + '>Salvar prazo</button>' +
    '</div>' +
    '<div style="font-size:13px;margin-top:12px">' + (pendentes===null?'Contagem indisponível; o servidor verificará o prazo.':pendentes+' movimentação(ões) já passaram do prazo atual.') + '</div>' +
    '<div class="field-hint">'+(state.arquivoResumo?state.arquivoResumo.arquivadas+' arquivada(s) no banco.':'')+' Movimentações reservadas para Excel são ignoradas até a conciliação.</div>' +
    '<button class="btn btn-primary" type="button" data-action="arquivar-antigas"' + (ui.saving?' disabled':'') + '>Arquivar movimentações antigas agora</button>' +
    '<button class="btn btn-ghost" type="button" data-action="ver-arquivadas">Consultar movimentações arquivadas</button>';
}
function renderCadastroResumo(state, ui){
  var criticos = state.items.filter(function(it){ return statusOf(it)==='critico'; });
  var baixos = state.items.filter(function(it){ return statusOf(it)==='baixo'; });
  var recentes = state.movements.slice(0, 8);
  var porPessoa = {};
  state.movements.forEach(function(m){
    var nome = m.who || 'Desconhecido';
    porPessoa[nome] = (porPessoa[nome]||0) + 1;
  });
  var rankingPessoas = Object.keys(porPessoa).map(function(n){ return {nome:n, total:porPessoa[n]}; })
    .sort(function(a,b){ return b.total - a.total; }).slice(0, 8);

  var recentesHtml = recentes.map(function(m){
    var it = state.items.filter(function(i){ return i.id===m.itemId; })[0];
    var isEntrada = m.type==='entrada';
    return '<div class="cad-row categoria-row" style="align-items:flex-start;flex-direction:column;gap:2px">' +
      '<span style="font-size:13px">' + (isEntrada?'Entrada':'Saída') + ' de ' + fmtQty(m.qty) + ' ' + escHtml(m.unidade||'') + ' — ' + escHtml(it?it.name:'Item removido') + (m.estornado?' <span class="undo-tag">Estornada</span>':'') + '</span>' +
      '<small style="color:var(--muted)">' + escHtml(m.who||'') + ', ' + fmtDateTime(m.at) + '</small>' +
    '</div>';
  }).join('');

  var pessoasHtml = rankingPessoas.map(function(p){
    return '<div class="cad-row categoria-row"><span>' + escHtml(p.nome) + '</span><small style="color:var(--muted)">' + p.total + ' ação(ões)</small></div>';
  }).join('');

  return '' +
    '<div class="section-title" style="font-size:15px">Resumo geral</div>' +
    '<div style="font-size:12px;color:var(--muted)">Visão geral do estoque e da atividade recente, pra você acompanhar sem precisar entrar em cada aba.</div>' +
    '<button class="picked-item" type="button" style="width:100%;border:none;cursor:pointer" data-action="ver-baixo-estoque"><span>Itens em falta (zerados)</span><b style="' + (criticos.length?'color:var(--crit)':'') + '">' + criticos.length + '</b></button>' +
    '<button class="picked-item" type="button" style="width:100%;border:none;cursor:pointer" data-action="ver-baixo-estoque"><span>Itens com estoque baixo</span><b style="' + (baixos.length?'color:var(--warn)':'') + '">' + baixos.length + '</b></button>' +
    '<div class="picked-item"><span>Total de produtos cadastrados</span><b>' + state.items.length + '</b></div>' +
    '<div class="picked-item"><span>Pessoas cadastradas</span><b>' + state.profiles.length + '</b></div>' +
    '<div class="section-title" style="font-size:15px;margin-top:14px">Atividade recente</div>' +
    '<div class="profile-list">' + recentesHtml + '</div>' +
    (recentesHtml ? '' : '<div class="empty-note">Nenhuma movimentação registrada ainda.</div>') +
    '<div class="section-title" style="font-size:15px;margin-top:14px">Ações por pessoa</div>' +
    '<div class="profile-list">' + pessoasHtml + '</div>' +
    (pessoasHtml ? '' : '<div class="empty-note">Ninguém registrou entrada/saída ainda.</div>');
}
function renderCadastroAuditoria(state, ui){
  var log=state.auditLog||[];
  function valor(v){return v===undefined?'—':(v===null?'nulo':(typeof v==='object'?JSON.stringify(v):String(v)))}
  var rows=log.map(function(a){
    var antes=a.antes||{},depois=a.depois||{},keys=Array.from(new Set(Object.keys(antes).concat(Object.keys(depois))));
    var campos=keys.filter(function(k){return JSON.stringify(antes[k])!==JSON.stringify(depois[k])});
    var detalhes=campos.map(function(k){return '<div style="overflow-wrap:anywhere"><b>'+escHtml(k)+'</b>: '+escHtml(valor(antes[k]))+' → '+escHtml(valor(depois[k]))+'</div>'}).join('');
    var origem=a.origem==='gatilho_servidor'?'Registro do banco':a.origem==='resumo_servidor'?'Resumo do servidor':'Legado · texto não verificável';
    var ator=a.actor_nome||(a.actor_contexto==='servico'?'Serviço de integração':a.actor_contexto==='sistema_banco'?'Sistema/banco':a.actor_uuid||'Identidade histórica indisponível');
    return '<div class="cad-row categoria-row" style="align-items:flex-start;flex-direction:column;gap:4px;overflow-wrap:anywhere">'+
      '<span style="font-size:13px">'+escHtml(a.descricao)+'</span><small style="color:var(--muted)">'+escHtml(new Date(a.em).toLocaleString('pt-BR'))+' · '+escHtml(origem)+'</small>'+
      '<small>'+escHtml(ator)+(a.actor_uuid?' · '+escHtml(a.actor_uuid):'')+'</small>'+
      (a.tabela?'<small>'+escHtml(a.tabela+' · '+a.operacao+' · '+(a.registro_id||''))+'</small>':'')+
      (detalhes?'<details style="width:100%;font-size:12px"><summary>Valores anteriores e novos</summary>'+detalhes+'</details>':'')+'</div>';
  }).join('');
  return '<div class="section-title" style="font-size:15px">Auditoria</div>'+
    '<div class="field-hint">Registros novos são gerados pelo banco. Histórico legado não comprova o conteúdo das alterações.</div>'+
    (state.auditErro?'<div class="field-hint">'+escHtml(state.auditErro)+'</div>':'')+
    '<div class="profile-list">'+rows+'</div>'+
    (log.length?'':'<div class="empty-note">Nenhuma ação carregada.</div>')+
    (state.auditMais?'<button class="btn btn-ghost" data-action="mais-auditoria" type="button">Carregar registros anteriores</button>':'');
}
function renderCadastro(state, ui){
  var sub = ui.cadastroSub || 'produtos';
  var body = sub==='resumo' ? renderCadastroResumo(state, ui) : (sub==='categorias' ? renderCadastroCategorias(state, ui) : (sub==='unidades' ? renderCadastroUnidades(state, ui) : (sub==='usuarios' ? renderCadastroUsuarios(state, ui) : (sub==='dados' ? renderCadastroDados(state, ui) : (sub==='auditoria' ? renderCadastroAuditoria(state, ui) : renderCadastroProdutos(state, ui))))));
  return '<div class="section-title">Cadastro</div>' + renderCadastroSubChips(ui) + body;
}
