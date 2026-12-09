/* Pendências duráveis por conta. Não armazenar saldos, perfil, tokens ou senhas.
   Cada registro tem sua própria chave (sem sobrescrever uma lista entre abas).
   O servidor, não o armazenamento local, garante unicidade e autorização. */
function redeOffline(){return typeof navigator!=='undefined'&&navigator.onLine===false}
function competenciaAtual(){var p=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit'}).formatToParts(new Date());return p.find(x=>x.type==='year').value+'-'+p.find(x=>x.type==='month').value}
function donoPendencias(){return auth.session&&auth.profile&&auth.profile.approved===true&&auth.session.user.id===auth.profile.id?auth.session.user.id:null}
function prefixoPendencias(dono){return 'despensa-pend-v1:'+dono+':'}
function chavePendencia(p){return prefixoPendencias(p.p_actor_id)+p.p_operacao_id}
function listarPendencias(){
 var dono=donoPendencias();if(!dono)return [];
 var prefix=prefixoPendencias(dono),rows=[];
 for(var i=0;i<localStorage.length;i++){
  var k=localStorage.key(i);if(!k||!k.startsWith(prefix))continue;
  var p=JSON.parse(localStorage.getItem(k));
  if(!p||p.p_actor_id!==dono||chavePendencia(p)!==k||!['aguardando','enviado'].includes(p.local_status))throw Error('Pendência local inválida. Procure a direção.');
  rows.push(p);
 }
 return rows.sort((a,b)=>a.criado.localeCompare(b.criado)||a.p_operacao_id.localeCompare(b.p_operacao_id));
}
function gravarPendencia(p){var k=chavePendencia(p),data=JSON.stringify(p);localStorage.setItem(k,data);if(localStorage.getItem(k)!==data)throw Error('Não foi possível preservar a pendência.')}
function dadosPendencia(p,cancelar){
 return {p_operacao_id:p.p_operacao_id,p_actor_id:p.p_actor_id,p_competencia:p.p_competencia,p_item_id:p.p_item_id,p_tipo:p.p_tipo,p_qty:p.p_qty,p_unidade:p.p_unidade,p_fornecedor:p.p_fornecedor,p_motivo:p.p_motivo,p_nota:p.p_nota,p_cancelar:!!cancelar};
}
function limparFormMovimento(){ui.formItemId='';ui.formQty=1;ui.formUnidade='';ui.formFornecedor='';ui.formMotivo=REASONS_SAIDA[0];ui.formNota=''}
function renderPendencias(){
 var offline=redeOffline(),rows;
 try{rows=listarPendencias()}catch(e){return '<section class="queue-panel"><b>Armazenamento de pendências indisponível.</b> Não registre novas movimentações. Procure a direção.</section>'}
 var stale=offline||state.estoqueDesatualizado||!state.estoqueAtualizadoEm;
 if(!rows.length&&!stale)return '';
 var time=state.estoqueAtualizadoEm?new Date(state.estoqueAtualizadoEm).toLocaleString('pt-BR'):'não consultado';
 var html='<section class="queue-panel" aria-label="Pendências de movimentação"><h2>'+(offline?'Sem internet — modo de contingência':'Movimentações pendentes')+'</h2>'+
  '<p>Última consulta do estoque: '+escHtml(time)+'. '+(stale?'Os saldos podem estar desatualizados. ':'')+'Pendências não alteram o saldo até confirmação do servidor. Não registre novamente a mesma movimentação.</p>';
 if(rows.length)html+='<b>'+rows.length+' pendência(s) neste computador · sua conta</b>';
 rows.forEach(function(p){
  var it=state.estoqueUsuario===donoPendencias()?findItem(p.p_item_id):null;
  html+='<div class="queue-row"><div><b>'+escHtml(p.p_tipo==='entrada'?'Receber':'Usar')+' · '+escHtml(it?it.name:'Produto indisponível')+'</b><span>'+escHtml(fmtQty(Number(p.p_qty))+' '+p.p_unidade+' · '+p.p_competencia)+'</span><small>'+escHtml(p.local_status==='enviado'?'Confirmação não recebida; reenvio seguro':'Ainda não enviada')+'</small><small>'+escHtml(p.p_tipo==='entrada'?'Fornecedor: '+p.p_fornecedor:'Motivo: '+p.p_motivo)+(p.p_nota?' · '+escHtml(p.p_nota):'')+'</small></div><div class="queue-actions"><button type="button" class="btn btn-primary" data-action="enviar-pendencia" data-id="'+escHtml(p.p_operacao_id)+'"'+(offline||ui.saving?' disabled':'')+'>Conferir e enviar</button><button type="button" class="btn btn-ghost" data-action="cancelar-pendencia" data-id="'+escHtml(p.p_operacao_id)+'"'+(offline||ui.saving?' disabled':'')+'>Cancelar com segurança</button></div></div>';
 });
 if(!offline)html+='<button type="button" class="btn btn-ghost" data-action="atualizar-estoque"'+(ui.saving?' disabled':'')+'>Atualizar estoque</button>';
 return html+'</section>';
}
async function confirmarPendencia(p,cancelar){
 if(ui.saving||redeOffline()||p.p_actor_id!==donoPendencias())return;
 ui.saving=true;paint();
 var confirmado=false;
 try{
  // Persistir antes de enviar: até resposta perdida reutiliza o mesmo UUID.
  p.local_status='enviado';gravarPendencia(p);
  var r=await comTimeout(Promise.resolve(sb.rpc('confirmar_movimento_pendente',dadosPendencia(p,cancelar))),20000);
  if(r.error)throw r.error;
  var recibo=r.data;
  if(!recibo||recibo.operacao_id!==p.p_operacao_id||!['aplicado','cancelado'].includes(recibo.status)||(recibo.status==='aplicado'&&!recibo.movimento_id))throw Error('Recibo inválido');
  confirmado=true;localStorage.removeItem(chavePendencia(p));
  if(donoPendencias()===p.p_actor_id){
   toast(recibo.status==='aplicado'?(cancelar?'A movimentação já estava registrada; não foi cancelada.':'Movimentação confirmada no estoque.'):'Pendência cancelada sem movimentar estoque.');
   try{await carregarTudo()}catch(e){state.estoqueDesatualizado=true;toast('Recibo confirmado. Atualize o estoque; não repita o lançamento.')}
  }
 }catch(e){
  if(donoPendencias()===p.p_actor_id){state.estoqueDesatualizado=true;toast(confirmado?'Recibo confirmado; pendência local não removida. Reenvie com o mesmo identificador.':'Pendência mantida. '+traduzErroAcao(e.message||'Sem confirmação do servidor.'));}
 }finally{ui.saving=false;paint()}
}
async function prepararMovimentoPendente(item,kind,qty,fornecedor,motivo,nota){
 var dono=donoPendencias();
 if(!dono||state.estoqueUsuario!==dono||!state.estoqueAtualizadoEm){toast('Atualize o estoque com internet antes de registrar.');return}
 if(ui.saving)return;
 try{
  if(listarPendencias().some(p=>p.p_item_id===item.id)){toast('Já existe uma pendência deste produto. Confira antes de criar outra.');return}
  if(!globalThis.crypto||typeof crypto.randomUUID!=='function')throw Error('Navegador sem geração segura de identificadores');
  if(fornecedor.length>500||motivo.length>500||nota.length>1000)throw Error('Texto muito longo; reduza a observação.');
  var p={p_operacao_id:crypto.randomUUID(),p_actor_id:dono,p_competencia:competenciaAtual(),p_item_id:item.id,p_tipo:kind,p_qty:qty,p_unidade:item.unit,p_fornecedor:fornecedor,p_motivo:motivo,p_nota:nota,criado:new Date().toISOString(),local_status:'aguardando'};
  gravarPendencia(p);limparFormMovimento();paint();
  if(redeOffline()){toast('Guardado neste computador. Envie quando a internet voltar.');return}
  await confirmarPendencia(p,false);
 }catch(e){toast('Não foi possível guardar a movimentação: '+(e.message||'armazenamento indisponível'))}
}
async function agirPendencia(id,cancelar){
 if(ui.saving||redeOffline())return;
 try{
  var p=listarPendencias().find(x=>x.p_operacao_id===id);if(!p)return;
  if(!cancelar&&!window.confirm('Conferiu produto, quantidade e competência desta pendência? O servidor validará o estoque atual.'))return;
  if(cancelar&&!window.confirm('Cancelar esta pendência? Se já tiver sido registrada, o sistema mostrará a confirmação em vez de cancelar.'))return;
  await confirmarPendencia(p,cancelar);
 }catch(e){toast('Não foi possível acessar a pendência. Procure a direção.')}
}
async function atualizarEstoqueManual(){
 if(redeOffline()||ui.saving)return;
 ui.saving=true;paint();
 try{await carregarTudo();toast('Estoque atualizado.')}catch(e){toast('Não foi possível atualizar. Confira a conexão.')}
 finally{ui.saving=false;paint()}
}
function limparDadosSessao(){
 historicoGeracao++;auditoriaGeracao++;
 state.items=[];state.movements=[];state.categorias=[];state.unidades=[];state.profiles=[];state.auditLog=[];state.planilhaMapa=[];state.arquivoResumo=null;state.historicoCompleto=false;state.estoqueAtualizadoEm=null;state.estoqueUsuario=null;state.estoqueDesatualizado=true;
 ui.tab='estoque';ui.grupoFilter='todos';ui.categoryFilter='todas';ui.search='';ui.stockStatus='todos';ui.showLowOnly=false;ui.modal=null;limparFormMovimento();
}
