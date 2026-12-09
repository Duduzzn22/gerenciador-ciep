/* ---------------------------------------------------------------------
   EVENTOS DE CLIQUE
--------------------------------------------------------------------- */
async function onClick(e){
  var el = e.target.closest('[data-action]');
  if(!el) return;
  var action = el.getAttribute('data-action');

  if(action==='noop') return;
  if(ui.saving&&['confirmar-mov','enviar-pendencia','cancelar-pendencia','sair','set-tab','cozinha-atalho','ir-entrada','ir-saida'].includes(action))return;
  if(donoPendencias()&&redeOffline()&&!['sair','abrir-conta','close-modal','set-tab','cozinha-atalho','ir-entrada','ir-saida','set-cat','set-grupo','stock-status','limpar-filtros','toggle-low','ver-baixo-estoque','qty-step','confirmar-mov'].includes(action)){toast('Esta ação precisa de internet. Apenas entradas e saídas podem ficar pendentes.');return;}
  if(action==='enviar-pendencia'||action==='cancelar-pendencia'){await agirPendencia(el.getAttribute('data-id'),action==='cancelar-pendencia');return;}
  if(action==='atualizar-estoque'){await atualizarEstoqueManual();return;}

  /* --- tela de login/criar conta --- */
  if(action==='auth-tab'){ auth.screen = el.getAttribute('data-tab'); auth.error=''; auth.info=''; paintAuth(); return; }
  if(action==='fazer-login'){ fazerLogin(); return; }
  if(action==='criar-conta'){ criarConta(); return; }
  if(action==='ir-recuperar'){ auth.screen='recuperar'; auth.error=''; auth.info=''; paintAuth(); return; }
  if(action==='voltar-login'){ auth.screen='entrar'; auth.error=''; auth.info=''; paintAuth(); return; }
  if(action==='enviar-recuperacao'){ fazerRecuperacao(); return; }
  if(action==='salvar-nova-senha'){ salvarNovaSenha(); return; }
  if(action==='sair'){ sair(); return; }
  if(action==='tentar-novamente-inicial'){ window.location.reload(); return; }
  if(action==='abrir-conta'){ ui.modal = {type:'conta'}; paint(); return; }

  if(action==='set-tab'||action==='cozinha-atalho'){ ui.formItemId=''; ui.formQty=1; ui.formUnidade=''; ui.formFornecedor=''; ui.formMotivo=REASONS_SAIDA[0]; ui.formNota=''; switchTab(el.getAttribute('data-tab')); return; }
  if(action==='ir-entrada'){ var itX = findItem(el.getAttribute('data-id')); ui.formItemId = el.getAttribute('data-id'); ui.formQty=1; ui.formUnidade = itX?itX.unit:''; ui.formFornecedor=''; ui.formMotivo=REASONS_SAIDA[0]; ui.formNota=''; switchTab('entrada'); return; }
  if(action==='ir-saida'){ var itY = findItem(el.getAttribute('data-id')); ui.formItemId = el.getAttribute('data-id'); ui.formQty=1; ui.formUnidade = itY?itY.unit:''; ui.formFornecedor=''; ui.formMotivo=REASONS_SAIDA[0]; ui.formNota=''; switchTab('saida'); return; }
  if(action==='set-cat'){ ui.categoryFilter = el.getAttribute('data-cat'); paint(); return; }
  if(action==='set-grupo'){ ui.grupoFilter = el.getAttribute('data-grupo') || 'todos'; if(ui.categoryFilter!=='todas' && !categoriaVisivel(state, ui.categoryFilter, ui)) ui.categoryFilter = 'todas'; paint(); return; }
  if(action==='stock-status'){var filtro=el.getAttribute('data-status');ui.stockStatus=['todos','baixo','critico'].includes(filtro)?filtro:'todos';ui.showLowOnly=false;ui.categoryFilter='todas';ui.search='';paint();return;}
  if(action==='limpar-filtros'){ui.stockStatus='todos';ui.showLowOnly=false;ui.categoryFilter='todas';ui.search='';paint();return;}
  if(action==='toggle-low'){ ui.stockStatus='todos';ui.showLowOnly = !ui.showLowOnly; paint(); return; }
  if(action==='ver-baixo-estoque'){ ui.stockStatus='todos';ui.search='';ui.showLowOnly = true; ui.categoryFilter = 'todas'; ui.grupoFilter='todos'; switchTab('estoque'); return; }
  if(action==='close-modal'){ ui.modal = null; paint(); return; }
  if(action==='set-cadastro-sub'){ ui.cadastroSub = el.getAttribute('data-sub') || 'produtos'; if(ui.cadastroSub==='auditoria')await carregarAuditoria(false);paint(); return; }
  if(action==='mais-auditoria'){await carregarAuditoria(true);paint();return;}
  if(action==='ir-arquivar'){ if(!exigirAdmin()) return; ui.cadastroSub = 'dados'; switchTab('cadastro'); return; }
  if(action==='arquivar-antigas'){ arquivarAntigos(); return; }
  if(action==='ver-arquivadas'){ ui.histFiltro='arquivados';switchTab('historico');return; }
  if(action==='recarregar-historico'){ state.historicoCompleto=false;atualizarHistorico();return; }
  if(action==='salvar-prazo-arquivo'){
    if(!exigirAdmin()) return;
    var novoMeses = parseInt((document.querySelector('[data-field="arquivo-meses"]')||{}).value, 10);
    if(!novoMeses || novoMeses<1){ toast('Informe um número de meses válido (mínimo 1).'); return; }
    executarAcao(async function(){
      var res = await sb.from('settings').update({ arquivo_meses: novoMeses }).eq('id', true);
      if(res.error) throw res.error;
    }, 'Prazo de arquivamento atualizado!');
    return;
  }
  if(action==='salvar-area-categoria'){
    if(!exigirAdmin()) return;
    var catId = el.getAttribute('data-cat-id');
    var rowEl = el.closest('.cad-row');
    var selEl = rowEl ? rowEl.querySelector('[data-field="cat-area-edit"]') : null;
    var novaAreaCat = selEl ? selEl.value : 'cozinha';
    if(novaAreaCat!=='cozinha' && novaAreaCat!=='limpeza') novaAreaCat = 'cozinha';
    var catAlvo = state.categorias.filter(function(c){ return c.id===catId; })[0];
    executarAcao(async function(){
      var res = await sb.from('categories').update({ area: novaAreaCat }).eq('id', catId);
      if(res.error) throw res.error;
    }, 'Área da categoria salva!');
    return;
  }
  if(action==='novo-item'){
    if(!exigirAdmin()) return;
    var catsList = categoriasEstado(state);
    var catInicial = catsList.length ? nomeCategoria(catsList[0]) : '';
    ui.modal = {type:'novo-item', cat:catInicial, unit:nomeUnidade(unidadesEstado(state)[0]), qty:0, min:1};
    paint();
    return;
  }
  if(action==='ajustar-item'){ ui.modal = {type:'ajustar', id:el.getAttribute('data-id')}; paint(); return; }
  if(action==='qty-step'){ var d = parseFloat(el.getAttribute('data-delta')); ui.formQty = round2(Math.max(0, (parseFloat(ui.formQty)||0) + d)); paint(); return; }
  if(action==='adicionar-categoria'){
    if(!exigirAdmin()) return;
    var novaCat = ((document.querySelector('[data-field="cat-nova"]')||{}).value || '').trim();
    var novaArea = ((document.querySelector('[data-field="cat-area"]')||{}).value || 'cozinha');
    if(novaArea!=='cozinha' && novaArea!=='limpeza') novaArea = 'cozinha';
    if(!novaCat){ toast('Digite o nome da categoria.'); return; }
    var existe = state.categorias.filter(function(c){ return normalizar(c.nome)===normalizar(novaCat); })[0];
    if(existe){ toast('Essa categoria já existe.'); return; }
    executarAcao(async function(){
      var res = await sb.from('categories').insert({ nome: novaCat, area: novaArea });
      if(res.error) throw res.error;
    }, 'Categoria adicionada!');
    return;
  }
  if(action==='remover-categoria'){
    if(!exigirAdmin()) return;
    var catId2 = el.getAttribute('data-cat-id');
    var catRem = el.getAttribute('data-cat');
    var emUso = state.items.filter(function(it){ return it.cat===catRem; }).length;
    if(emUso){ toast('Só dá para remover categoria sem produto.'); return; }
    executarAcao(async function(){
      var res = await sb.from('categories').delete().eq('id', catId2);
      if(res.error) throw res.error;
    }, 'Categoria removida.');
    if(ui.categoryFilter===catRem) ui.categoryFilter = 'todas';
    return;
  }
  if(action==='adicionar-unidade'){
    if(!exigirAdmin()) return;
    var novaUn = ((document.querySelector('[data-field="un-nova"]')||{}).value || '').trim();
    if(!novaUn){ toast('Digite o nome da unidade.'); return; }
    var unExiste = unidadesEstado(state).filter(function(u){ return normalizar(nomeUnidade(u))===normalizar(novaUn); })[0];
    if(unExiste){ toast('Essa unidade já existe.'); return; }
    executarAcao(async function(){
      var res = await sb.from('units').insert({ nome: novaUn });
      if(res.error) throw res.error;
    }, 'Unidade adicionada!');
    return;
  }
  if(action==='remover-unidade'){
    if(!exigirAdmin()) return;
    var unId = el.getAttribute('data-un-id');
    var unRem = el.getAttribute('data-un');
    var unEmUso = state.items.filter(function(it){ return it.unit===unRem; }).length;
    if(unEmUso){ toast('Só dá para remover unidade sem produto.'); return; }
    executarAcao(async function(){
      var res = await sb.from('units').delete().eq('id', unId);
      if(res.error) throw res.error;
    }, 'Unidade removida.');
    return;
  }
  if(action==='editar-perfil'){
    if(!exigirAdmin()) return;
    var pidEdit = el.getAttribute('data-id');
    var alvoEdit = state.profiles.filter(function(p){ return p.id===pidEdit; })[0];
    if(!alvoEdit) return;
    ui.modal = { type:'perfil-editar', id:pidEdit, name:alvoEdit.name, role:alvoEdit.role, area: alvoEdit.role==='padrao' ? alvoEdit.area : 'cozinha' };
    paint();
    return;
  }
  if(action==='remover-perfil'){
    if(!exigirAdmin()) return;
    var pidRem = el.getAttribute('data-id');
    var alvoRem = state.profiles.filter(function(p){ return p.id===pidRem; })[0];
    if(!alvoRem) return;
    if(alvoRem.role==='admin'){
      var totalAdminsRem = state.profiles.filter(function(p){ return p.approved===true && p.role==='admin'; }).length;
      if(totalAdminsRem<=1){ toast('Não é possível remover o único administrador.'); return; }
    }
    if(pidRem === auth.session.user.id){ ui.modal = { type:'confirmar-perfil', acao:'remover', id:pidRem, name:alvoRem.name }; paint(); return; }
    executarRemoverPerfil(pidRem);
    return;
  }
  if(action==='confirmar-remover-proprio'){
    if(!exigirAdmin()) return;
    if(!ui.modal || ui.modal.type!=='confirmar-perfil') return;
    executarRemoverPerfil(ui.modal.id);
    return;
  }
  if(action==='salvar-edicao-perfil'){
    if(!exigirAdmin()) return;
    var idEdit = el.getAttribute('data-id');
    var peNome = ((document.querySelector('[data-field="pe-nome"]')||{}).value || '').trim();
    if(!peNome){ toast('Digite o nome.'); return; }
    var peRole = ((document.querySelector('[data-field="pe-role"]')||{}).value || 'padrao');
    if(peRole!=='admin' && peRole!=='padrao') peRole = 'padrao';
    var peArea = 'ambas';
    if(peRole==='padrao'){ peArea = ((document.querySelector('[data-field="pe-area"]')||{}).value || 'cozinha'); if(peArea!=='cozinha' && peArea!=='limpeza' && peArea!=='ambas') peArea = 'cozinha'; }
    var alvoEdit2 = state.profiles.filter(function(p){ return p.id===idEdit; })[0];
    if(!alvoEdit2) return;
    if(alvoEdit2.role==='admin' && peRole!=='admin'){
      var totalAdminsEdit = state.profiles.filter(function(p){ return p.approved===true && p.role==='admin'; }).length;
      if(totalAdminsEdit<=1){ toast('Precisa existir pelo menos um administrador.'); return; }
    }
    var detalhe = (alvoEdit2.role==='admin' && peRole!=='admin') ? ' (rebaixado de administrador para padrão)' : ((alvoEdit2.role!=='admin' && peRole==='admin') ? ' (promovido a administrador)' : '');
    var dadosEdit = {name:peNome, role:peRole, area:peArea, _detalhe: detalhe, aprovar:alvoEdit2.approved!==true};
    var estaSeRebaixando = (idEdit === auth.session.user.id) && alvoEdit2.role==='admin' && peRole!=='admin';
    if(estaSeRebaixando){ ui.modal = { type:'confirmar-perfil', acao:'rebaixar', id:idEdit, name:peNome, dados:dadosEdit }; paint(); return; }
    executarSalvarEdicaoPerfil(idEdit, dadosEdit);
    return;
  }
  if(action==='confirmar-rebaixar-proprio'){
    if(!exigirAdmin()) return;
    if(!ui.modal || ui.modal.type!=='confirmar-perfil') return;
    executarSalvarEdicaoPerfil(ui.modal.id, ui.modal.dados);
    return;
  }
  if(action==='salvar-novo-item'){
    if(!exigirAdmin()) return;
    var name = ((document.querySelector('[data-field="ni-nome"]')||{}).value || '').trim();
    if(!name){ toast('Digite o nome do item.'); return; }
    var catNome = (document.querySelector('[data-field="ni-cat"]')||{}).value || nomeCategoria(categoriasEstado(state)[0]);
    var catObj = state.categorias.filter(function(c){ return c.nome===catNome; })[0];
    if(!catObj){ toast('Categoria inválida.'); return; }
    var unit = (document.querySelector('[data-field="ni-un"]')||{}).value || nomeUnidade(unidadesEstado(state)[0]);
    var qty = round2(parseFloat((document.querySelector('[data-field="ni-qty"]')||{}).value) || 0);
    var min = round2(parseFloat((document.querySelector('[data-field="ni-min"]')||{}).value) || 0);
    var nomeParecido = state.items.filter(function(it){ return it.cat===catNome && normalizar(it.name)===normalizar(name); })[0];
    if(nomeParecido){
      ui.modal = { type:'confirmar-duplicado', nome:name, catNome:catNome, nomeExistente:nomeParecido.name, catObj:catObj, unit:unit, qty:qty, min:min };
      paint();
      return;
    }
    executarSalvarNovoItem(name, catNome, catObj, unit, qty, min);
    return;
  }
  if(action==='confirmar-duplicado-cadastrar'){
    if(!ui.modal || ui.modal.type!=='confirmar-duplicado') return;
    var cd2 = ui.modal;
    executarSalvarNovoItem(cd2.nome, cd2.catNome, cd2.catObj, cd2.unit, cd2.qty, cd2.min);
    return;
  }
  if(action==='salvar-ajuste'){
    var idAj = el.getAttribute('data-id');
    var itAj = findItem(idAj);
    var qty = parseFloat((document.querySelector('[data-field="aj-qty"]')||{}).value);
    var min = parseFloat((document.querySelector('[data-field="aj-min"]')||{}).value);
    var unField = document.querySelector('[data-field="aj-un"]');
    var novaUnidade = (isAdmin() && unField) ? unField.value : null;
    var generoField = document.querySelector('[data-field="aj-genero-planilha"]');
    var novoGenero = generoField ? generoField.value.trim() : null;
    var patch = { ajustado_por: quemAtual(), ajustado_em: new Date().toISOString() };
    if(!isNaN(qty)) patch.qty = round2(Math.max(0,qty));
    if(!isNaN(min)) patch.min = round2(Math.max(0,min));
    if(novaUnidade) patch.unit = novaUnidade;
    var partesAj = [];
    if(itAj && !isNaN(qty) && round2(Math.max(0,qty))!==round2(itAj.qty)) partesAj.push('quantidade de ' + fmtQty(itAj.qty) + ' para ' + fmtQty(round2(Math.max(0,qty))) + ' ' + itAj.unit);
    if(itAj && !isNaN(min) && round2(Math.max(0,min))!==round2(itAj.min)) partesAj.push('mínimo de ' + fmtQty(itAj.min) + ' para ' + fmtQty(round2(Math.max(0,min))) + ' ' + itAj.unit);
    if(itAj && novaUnidade && novaUnidade!==itAj.unit) partesAj.push('unidade de ' + itAj.unit + ' para ' + novaUnidade);
    executarAcao(async function(){
      var res = await sb.from('items').update(patch).eq('id', idAj);
      if(res.error) throw res.error;
      if(generoField){
        if(novoGenero){
          var upMapaRes = await sb.from('planilha_merenda_mapa').upsert({ item_id: idAj, genero_planilha: novoGenero, atualizado_por: quemAtual(), atualizado_em: new Date().toISOString() }, { onConflict: 'item_id' });
          if(upMapaRes.error) throw upMapaRes.error;
        } else {
          var delMapaRes = await sb.from('planilha_merenda_mapa').delete().eq('item_id', idAj);
          if(delMapaRes.error) throw delMapaRes.error;
        }
      }
    }, 'Ajuste salvo!');
    ui.modal = null; paint();
    return;
  }
  if(action==='remover-item'){
    if(!exigirAdmin()) return;
    var idRemIt = el.getAttribute('data-id');
    var itRemIt = findItem(idRemIt);
    executarAcao(async function(){
      var res = await sb.from('items').delete().eq('id', idRemIt);
      if(res.error) throw res.error;
    }, 'Item removido.');
    ui.modal = null; paint();
    return;
  }
  if(action==='estornar-mov'){
    if(ui.saving) return;
    var movId = el.getAttribute('data-id');
    executarAcao(async function(){
      var res = await sb.rpc('estornar_movimento', { p_mov_id: movId });
      if(res.error) throw res.error;
    }, 'Movimentação desfeita!');
    return;
  }
  if(action==='exportar-planilha'){ exportarPlanilha(); return; }
  if(action==='gerar-contagem'){ gerarListaContagem(); return; }
  if(action==='compartilhar-compras'){ compartilharListaCompras(); return; }
  if(action==='confirmar-mov'){
    var kind = el.getAttribute('data-kind2');
    var itemId = ui.formItemId;
    var item = findItem(itemId);
    if(!item){ toast('Selecione um item.'); return; }
    var qtyMov = parseFloat(ui.formQty);
    if(ui.saving) return;
    if(!Number.isFinite(qtyMov) || qtyMov<=0){ toast('Informe uma quantidade maior que zero.'); return; }
    if(!redeOffline() && !state.estoqueDesatualizado && kind==='saida' && qtyMov>item.qty){ toast('Estoque insuficiente. Saldo disponível: '+fmtQty(item.qty)+' '+item.unit+'.'); return; }
    var unidade = item.unit;
    var fornecedor = (ui.formFornecedor||'').trim();
    if(kind==='entrada' && !fornecedor){ toast('Informe o fornecedor para registrar a entrada.'); return; }
    await prepararMovimentoPendente(item,kind,qtyMov,kind==='entrada'?fornecedor:'',kind==='saida'?ui.formMotivo:'',ui.formNota||'');
    return;
  }
}

function onInput(e){
  var el = e.target;
  var field = el.getAttribute && el.getAttribute('data-field');
  if(!field) return;
  if(field==='search'){ ui.search = el.value; paintBuscaDebounced('[data-field="search"]', el.selectionStart); return; }
  if(field==='hist-filtro'){ ui.histFiltro=el.value;paint();return; }
  if(field==='hist-search'){ ui.histSearch = el.value; paintBuscaDebounced('[data-field="hist-search"]', el.selectionStart); return; }
  if(field==='user-search'){ ui.userSearch = el.value; paintBuscaDebounced('[data-field="user-search"]', el.selectionStart); return; }
  if(field==='rel-area'){ ui.relArea = el.value; paint(); return; }
  if(field==='rel-mes'){ ui.relMes = parseInt(el.value, 10) || (new Date().getMonth()+1); paint(); return; }
  if(field==='rel-ano'){ ui.relAno = parseInt(el.value, 10) || new Date().getFullYear(); paint(); return; }
  if(field==='form-item'){ ui.formItemId = el.value; ui.formQty=1; ui.formFornecedor=''; ui.formMotivo=REASONS_SAIDA[0]; ui.formNota=''; var picked = findItem(el.value); ui.formUnidade = picked ? picked.unit : ''; paint(); return; }
  if(field==='form-qty'){ ui.formQty = el.value; atualizarPreviaMovimento();return; }
  if(field==='form-fornecedor'){ ui.formFornecedor = el.value; return; }
  if(field==='form-motivo'){ ui.formMotivo = el.value; return; }
  if(field==='form-nota'){ ui.formNota = el.value; return; }
  if(field==='ni-nome' && ui.modal){ ui.modal.name = el.value; return; }
  if(field==='ni-cat' && ui.modal){ ui.modal.cat = el.value; return; }
  if(field==='ni-un' && ui.modal){ ui.modal.unit = el.value; return; }
  if(field==='ni-qty' && ui.modal){ ui.modal.qty = el.value; return; }
  if(field==='ni-min' && ui.modal){ ui.modal.min = el.value; return; }
  if(field==='pe-nome' && ui.modal){ ui.modal.name = el.value; return; }
  if(field==='pe-role' && ui.modal){ ui.modal.role = el.value; paint(); return; }
  if(field==='pe-area' && ui.modal){ ui.modal.area = el.value; return; }
  if(field==='auth-email'){ auth.formEmail = el.value; return; }
  if(field==='auth-senha'){ auth.formSenha = el.value; return; }
  if(field==='auth-senha2'){ auth.formSenha2 = el.value; return; }
  if(field==='auth-nome'){ auth.formNome = el.value; return; }
  if(field==='auth-area'){ auth.formArea = el.value; return; }
  if(field==='auth-senha-nova'){ auth.formSenhaNova = el.value; return; }
  if(field==='auth-senha-nova2'){ auth.formSenhaNova2 = el.value; return; }
}

