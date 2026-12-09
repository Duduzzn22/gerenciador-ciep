/* ---------------------------------------------------------------------
   AÇÕES QUE MEXEM NO BANCO — cada uma trata erro isoladamente; se falhar
   a pessoa recebe um aviso e pode tentar de novo (não há mais o modelo
   antigo de "publicar o HTML inteiro de novo").
--------------------------------------------------------------------- */
async function executarAcao(fn, msgSucesso, msgErroPadrao){
  ui.saving = true; paint();
  try{
    await fn();
    // A gravação já foi confirmada. Falha ao recarregar não significa que
    // a operação deve ser repetida, pois isso poderia duplicar movimentos.
    try{ await carregarTudo(); if(msgSucesso) toast(msgSucesso); }
    catch(e){ toast('Operação salva. Não repita; atualize a página para conferir.'); }
    ui.saving = false;
    paint();
    return true;
  }catch(err){
    ui.saving = false;
    var msg = (err && err.message) ? traduzErroAcao(err.message) : (msgErroPadrao || 'Não foi possível salvar. Tente de novo.');
    try{ await carregarTudo(); }catch(e){}
    toast(msg);
    paint();
    return false;
  }
}

async function arquivarAntigos(){
  if(!exigirAdmin()||ui.saving)return;
  var total=0;
  var ok=await executarAcao(async function(){
    var r=await sb.rpc('arquivar_movimentos_antigos');
    if(r.error)throw r.error;
    total=Number(r.data)||0;
  },null);
  if(ok)toast(total+' movimentação(ões) arquivadas no banco. Nenhuma excluída.');
}
async function exportarPlanilha(){
  if(ui.saving)return;
  ui.saving=true;paint();
  try{
    var usuario=auth.session&&auth.session.user.id;
    var movs=await buscarHistoricoCompleto();
    if(!auth.session||auth.session.user.id!==usuario)throw Error('Sessão alterada durante exportação');
    var hoje=new Date().toISOString().slice(0,10);
    salvarDownloadBrowser('despensa-estoque-'+hoje+'.csv',buildEstoqueCsv(state));
    salvarDownloadBrowser('despensa-movimentacoes-completo-'+hoje+'.csv',buildMovimentacoesCsv(state,movs));
    toast('Exportações solicitadas. Confira os arquivos na pasta Downloads.');
  }catch(e){toast('Exportação não concluída: '+traduzErroAcao(e.message));}
  finally{ui.saving=false;paint();}
}
function gerarListaContagem(){
  try{
    salvarDownloadBrowser('despensa-contagem-' + new Date().toISOString().slice(0,10) + '.csv', buildChecklistContagemCsv(state));
    toast('Lista de contagem salva.');
  }catch(e){ toast('Não foi possível gerar a lista agora.'); }
}
async function compartilharListaCompras(){
  var texto = buildListaCompras(state);
  if(navigator.share){ try{ await navigator.share({ text: texto }); return; }catch(e){} }
  try{ await navigator.clipboard.writeText(texto); toast('Lista copiada! Cole no WhatsApp ou onde quiser enviar.'); }
  catch(e){ toast('Não foi possível compartilhar automaticamente. Use Exportar para salvar uma cópia.'); }
}
async function executarRemoverPerfil(pid){
  await executarAcao(async function(){
    var res = await sb.from('profiles').delete().eq('id', pid);
    if(res.error) throw res.error;
  }, 'Pessoa removida.');
  ui.modal = null; paint();
}
async function executarSalvarEdicaoPerfil(id, dados){
  await executarAcao(async function(){
    var patch={name:dados.name,role:dados.role,area:dados.area};
    if(dados.aprovar) patch.approved=true;
    var res = await sb.from('profiles').update(patch).eq('id', id);
    if(res.error) throw res.error;
    var detalhe = dados._detalhe || '';
  }, 'Pessoa atualizada!');
  ui.modal = null; paint();
}
async function executarSalvarNovoItem(name, catNome, catObj, unit, qty, min){
  await executarAcao(async function(){
    var res = await sb.from('items').insert({ name: name, category_id: catObj.id, unit: unit, qty: qty, min: min, criado_por: quemAtual() });
    if(res.error) throw res.error;
  }, 'Produto cadastrado!');
  ui.modal = null; ui.grupoFilter = 'todos'; ui.categoryFilter = catNome; switchTab('estoque');
}

