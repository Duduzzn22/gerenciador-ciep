function renderModal(state, ui){
  if(!ui.modal) return '';
  if(ui.modal.type==='conta'){
    var p = auth.profile || {name:'',role:'padrao',area:'cozinha'};
    return '<div class="overlay" data-action="close-modal"><div class="modal" data-action="noop">' +
      '<div class="modal-title">' + escHtml(p.name) + '</div>' +
      '<div style="font-size:13px;color:var(--muted)">' + (p.role==='admin' ? 'Administrador(a)' : 'Padrão · ' + areaLabel(p.area)) + '</div>' +
      '<button class="btn btn-ghost" type="button" data-action="sair">Sair da conta</button>' +
      '<button class="btn btn-ghost" type="button" data-action="close-modal">Fechar</button>' +
    '</div></div>';
  }
  if(ui.modal.type==='novo-item'){
    var f = ui.modal;
    return '<div class="overlay" data-action="close-modal"><div class="modal" data-action="noop">' +
      '<div class="modal-title">Adicionar novo item</div>' +
      '<div class="field"><label>Nome do item</label><input type="text" value="' + escHtml(f.name||'') + '" data-field="ni-nome" placeholder="Ex.: Molho shoyu"></div>' +
      '<div class="field"><label>Categoria</label><select data-field="ni-cat">' + categoriasEstado(state).map(function(c){var nome=nomeCategoria(c); return '<option' + (f.cat===nome?' selected':'') + '>' + escHtml(nome) + '</option>';}).join('') + '</select></div>' +
      '<div class="field"><label>Unidade</label><select data-field="ni-un">' + unidadesEstado(state).map(function(u){var nome=nomeUnidade(u); return '<option' + (f.unit===nome?' selected':'') + '>' + escHtml(nome) + '</option>';}).join('') + '</select></div>' +
      '<div class="field"><label>Quantidade inicial</label><input type="number" min="0" step="0.5" value="' + (f.qty==null?0:f.qty) + '" data-field="ni-qty"></div>' +
      '<div class="field"><label>Estoque mínimo (para alerta)</label><input type="number" min="0" step="0.5" value="' + (f.min==null?1:f.min) + '" data-field="ni-min"></div>' +
      '<div class="field-hint">Quando a quantidade em estoque chegar nesse número (ou menos), o item aparece com a etiqueta "Estoque baixo" e entra na lista de compras.</div>' +
      '<button class="btn btn-primary" type="button" data-action="salvar-novo-item"' + (ui.saving?' disabled':'') + '>Adicionar item</button>' +
      '<button class="btn btn-ghost" type="button" data-action="close-modal">Cancelar</button>' +
    '</div></div>';
  }
  if(ui.modal.type==='perfil-editar'){
    var pe = ui.modal;
    var alvoPe = state.profiles.filter(function(p){ return p.id===pe.id; })[0];
    if(!alvoPe) return '';
    var peRoleAtual = pe.role!=null ? pe.role : alvoPe.role;
    var peAreaAtual = pe.area!=null ? pe.area : (alvoPe.area==='limpeza' ? 'limpeza' : (alvoPe.area==='ambas' ? 'ambas' : 'cozinha'));
    return '<div class="overlay" data-action="close-modal"><div class="modal" data-action="noop">' +
      '<div class="modal-title">' + (alvoPe.approved!==true?'Revisar solicitação de acesso':'Editar pessoa') + '</div>' +
      (alvoPe.approved!==true?'<div class="field-hint">Confirme a identidade da pessoa com a escola. Salvar e aprovar libera acesso conforme o papel e a área abaixo.</div>':'') +
      '<div class="field"><label>Nome</label><input type="text" value="' + escHtml(pe.name!=null?pe.name:alvoPe.name) + '" data-field="pe-nome" autofocus></div>' +
      '<div class="field"><label>Papel</label><select data-field="pe-role">' +
        '<option value="padrao"' + (peRoleAtual==='padrao'?' selected':'') + '>Padrão</option>' +
        '<option value="admin"' + (peRoleAtual==='admin'?' selected':'') + '>Administrador</option>' +
      '</select></div>' +
      (peRoleAtual==='padrao' ?
      '<div class="field"><label>Área</label><select data-field="pe-area">' +
        '<option value="cozinha"' + (peAreaAtual==='cozinha'?' selected':'') + '>Cozinha</option>' +
        '<option value="limpeza"' + (peAreaAtual==='limpeza'?' selected':'') + '>Limpeza</option>' +
        '<option value="ambas"' + (peAreaAtual==='ambas'?' selected':'') + '>Cozinha e Limpeza</option>' +
      '</select></div>' +
      '<div class="field-hint">"Cozinha e Limpeza" dá acesso às duas áreas ao mesmo tempo, sem precisar ser administrador(a).</div>' : '') +
      '<button class="btn btn-primary" type="button" data-action="salvar-edicao-perfil" data-id="' + alvoPe.id + '"' + (ui.saving?' disabled':'') + '>' + (alvoPe.approved!==true?'Salvar e aprovar':'Salvar alterações') + '</button>' +
      '<button class="btn btn-ghost" type="button" data-action="close-modal">Cancelar</button>' +
    '</div></div>';
  }
  if(ui.modal.type==='confirmar-perfil'){
    var cp = ui.modal;
    var ehRemover = cp.acao==='remover';
    var titulo = ehRemover ? 'Remover seu próprio acesso?' : 'Remover seu próprio acesso de administrador?';
    var texto = ehRemover ?
      'Você está prestes a remover o seu próprio cadastro ("' + escHtml(cp.name) + '"). Você vai perder o acesso imediatamente e vai precisar que outro administrador te readicione. Tem certeza?' :
      'Você está prestes a mudar seu próprio papel de Administrador para Padrão. Você vai perder acesso à aba Cadastro e a ações administrativas imediatamente. Tem certeza?';
    var acaoConfirmar = ehRemover ? 'confirmar-remover-proprio' : 'confirmar-rebaixar-proprio';
    return '<div class="overlay" data-action="close-modal"><div class="modal" data-action="noop">' +
      '<div class="modal-title">' + titulo + '</div>' +
      '<div style="font-size:13px">' + texto + '</div>' +
      '<button class="btn btn-primary" type="button" style="background:var(--crit)" data-action="' + acaoConfirmar + '"' + (ui.saving?' disabled':'') + '>Sim, tenho certeza</button>' +
      '<button class="btn btn-ghost" type="button" data-action="close-modal">Cancelar</button>' +
    '</div></div>';
  }
  if(ui.modal.type==='ajustar'){
    var it = state.items.filter(function(i){return i.id===ui.modal.id;})[0];
    if(!it) return '';
    return '<div class="overlay" data-action="close-modal"><div class="modal" data-action="noop">' +
      '<div class="modal-title">Ajustar ' + escHtml(it.name) + '</div>' +
      (it.ajustadoPor ? '<div class="field-hint">Última correção: ' + escHtml(it.ajustadoPor) + ', ' + fmtDateTime(it.ajustadoEm) + '</div>' : '') +
      '<div class="field"><label>Quantidade em estoque (contagem)</label><input type="number" min="0" step="0.5" value="' + it.qty + '" data-field="aj-qty"></div>' +
      '<div class="field-hint">Use isso só pra corrigir uma contagem errada (ex.: depois de conferir no armário). Pra registrar uma compra ou um uso normal, use as abas Entrada/Saída.</div>' +
      '<div class="field"><label>Estoque mínimo (para alerta)</label><input type="number" min="0" step="0.5" value="' + it.min + '" data-field="aj-min"></div>' +
      '<div class="field-hint">Quando a quantidade chegar nesse número (ou menos), o item aparece com a etiqueta "Estoque baixo".</div>' +
      (isAdmin() ?
        '<div class="field"><label>Unidade</label><select data-field="aj-un">' + unidadesEstado(state).map(function(u){ var nome=nomeUnidade(u); return '<option' + (it.unit===nome?' selected':'') + '>' + escHtml(nome) + '</option>'; }).join('') + '</select></div>' +
        '<div class="field-hint">Mudar a unidade aqui não converte a quantidade já registrada — confira o número acima depois de trocar.</div>'
        : '') +
      (isAdmin() && areaDaCategoria(state, it.cat)==='cozinha' ?
        '<div class="field"><label>Linha no Mapa de Merenda (Gênero)</label><input type="text" placeholder="Ex.: ARROZ TIPO 1" value="' + escHtml(generoPlanilhaDoItem(state, it.id)) + '" data-field="aj-genero-planilha"></div>' +
        '<div class="field-hint">Texto exatamente como aparece na coluna "Gênero" da planilha do Mapa de Merenda — é assim que a sincronização automática de entrada/saída acha a linha certa. Deixe em branco se este item não entra nessa planilha.</div>'
        : '') +
      '<button class="btn btn-primary" type="button" data-action="salvar-ajuste" data-id="' + it.id + '"' + (ui.saving?' disabled':'') + '>Salvar ajuste</button>' +
      (isAdmin() ? '<button class="btn btn-ghost" type="button" style="color:var(--crit)" data-action="remover-item" data-id="' + it.id + '"' + (ui.saving?' disabled':'') + '>Remover item</button>' : '') +
      '<button class="btn btn-ghost" type="button" data-action="close-modal">Cancelar</button>' +
    '</div></div>';
  }
  if(ui.modal.type==='confirmar-duplicado'){
    var cd = ui.modal;
    return '<div class="overlay" data-action="close-modal"><div class="modal" data-action="noop">' +
      '<div class="modal-title">Já existe um item parecido</div>' +
      '<div style="font-size:13px">Já existe "' + escHtml(cd.nomeExistente) + '" cadastrado em ' + escHtml(cd.catNome) + '. Tem certeza que quer cadastrar "' + escHtml(cd.nome) + '" como um item novo e separado (em vez de usar o que já existe)?</div>' +
      '<button class="btn btn-primary" type="button" data-action="confirmar-duplicado-cadastrar"' + (ui.saving?' disabled':'') + '>Sim, cadastrar mesmo assim</button>' +
      '<button class="btn btn-ghost" type="button" data-action="close-modal">Cancelar</button>' +
    '</div></div>';
  }
  return '';
}
