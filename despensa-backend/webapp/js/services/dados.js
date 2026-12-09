/* ---------------------------------------------------------------------
   CARREGAMENTO DE DADOS DO SUPABASE
--------------------------------------------------------------------- */
function mapItem(row, catsById){
  var cat = catsById[row.category_id];
  return { id: row.id, name: row.name, cat: cat ? cat.nome : '', category_id: row.category_id, unit: row.unit, qty: Number(row.qty), min: Number(row.min), criadoPor: row.criado_por, criadoEm: row.criado_em, ajustadoPor: row.ajustado_por, ajustadoEm: row.ajustado_em };
}
function mapMovement(row){
  return { id: row.id, itemId: row.item_id, type: row.type, qty: Number(row.qty), unidade: row.unidade, who: row.who_name, whoId: row.who_id, fornecedor: row.fornecedor, motivo: row.motivo, nota: row.nota, at: row.at, estornado: row.estornado, estornadoPor: row.estornado_por_nome, estornadoEm: row.estornado_em, sincronizadoEm: row.sincronizado_planilha_em, arquivadoEm:row.arquivado_em, itemNomeHistorico:row.item_nome_historico, itemAreaHistorico:row.item_area_historico };
}
async function buscarHistoricoCompleto(){
  var rows=[],at=null,id=null;
  while(true){
    var r=await sb.rpc('consultar_movimentos',{p_filtro:'todos',p_antes_at:at,p_antes_id:id,p_limite:250});
    if(r.error)throw r.error;
    if(!Array.isArray(r.data))throw Error('Resposta de histórico inválida');
    if(!r.data.length)break;
    var last=r.data[r.data.length-1];
    if(!last.at||!last.id||(last.at===at&&last.id===id))throw Error('Paginação do histórico inválida');
    rows.push(...r.data);at=last.at;id=last.id;
  }
  return rows.map(mapMovement);
}
async function carregarHistoricoCompleto(){
  var geracao=++historicoGeracao,user=auth.session&&auth.session.user.id;
  var rows=await buscarHistoricoCompleto();
  if(geracao!==historicoGeracao||!auth.session||auth.session.user.id!==user)throw Error('Consulta substituída');
  state.movements=rows;state.historicoCompleto=true;state.historicoErro='';
}
async function atualizarHistorico(){
  if(state.historicoCompleto)return;
  try{await carregarHistoricoCompleto()}catch(e){if(e.message!=='Consulta substituída')state.historicoErro='Histórico incompleto: '+traduzErroAcao(e.message)}
  paint();
}
var auditoriaGeracao=0;
async function carregarAuditoria(mais){
  if(!isAdmin())return;
  var geracao=++auditoriaGeracao,user=auth.session.user.id;
  var ultimo=mais&&state.auditLog.length?state.auditLog[state.auditLog.length-1]:null;
  try{
    var r=await sb.rpc('consultar_auditoria',{p_antes_em:ultimo?ultimo.em:null,p_antes_id:ultimo?ultimo.id:null,p_limite:100});
    if(r.error)throw r.error;
    if(geracao!==auditoriaGeracao||!auth.session||auth.session.user.id!==user||!isAdmin())return;
    if(!Array.isArray(r.data))throw Error('Resposta de auditoria inválida');
    state.auditLog=(mais?state.auditLog:[]).concat(r.data);state.auditMais=r.data.length>0;state.auditErro='';
  }catch(e){if(geracao===auditoriaGeracao){state.auditErro='Não foi possível consultar auditoria: '+traduzErroAcao(e.message);}}
}
async function carregarTudo(){
  if(!auth.session) throw new Error('Sessão encerrada');
  if(redeOffline())throw Error('Sem internet');
  var usuarioConsulta=auth.session.user.id;
  var atual=await carregarPerfil(usuarioConsulta);
  if(!auth.session||auth.session.user.id!==usuarioConsulta)throw Error('Sessão alterada');
  if(!atual || atual.approved!==true){await sair();auth.info='Seu acesso está pendente ou foi removido por um administrador.';paintAuth();throw new Error('Perfil sem acesso');}
  auth.profile=atual;
  var catsRes = await sb.from('categories').select('*').order('nome');
  if(catsRes.error) throw catsRes.error;
  var catsById = {};
  catsRes.data.forEach(function(c){ catsById[c.id] = c; });
  state.categorias = catsRes.data;

  var unitsRes = await sb.from('units').select('*').order('created_at');
  if(unitsRes.error) throw unitsRes.error;
  state.unidades = unitsRes.data;

  var itemsRes = await sb.from('items').select('*');
  if(itemsRes.error) throw itemsRes.error;
  if(!auth.session||auth.session.user.id!==usuarioConsulta)throw Error('Sessão alterada');
  state.items = itemsRes.data.map(function(row){ return mapItem(row, catsById); });
  state.estoqueUsuario=usuarioConsulta;state.estoqueAtualizadoEm=new Date().toISOString();state.estoqueDesatualizado=false;

  auditoriaGeracao++;state.auditLog=[];state.auditMais=false;state.auditErro='';
  historicoGeracao++;state.historicoCompleto=false;state.historicoErro='';
  // Uma página recente para as telas operacionais; histórico e relatórios
  // carregam todas as páginas sob demanda, sem o antigo limite silencioso.
  var movsRes=await sb.rpc('consultar_movimentos',{p_filtro:'ativos',p_limite:250});
  if(movsRes.error)throw movsRes.error;
  state.movements=movsRes.data.map(mapMovement);
  if(ui.tab==='historico'||ui.tab==='relatorios'){
    try{await carregarHistoricoCompleto()}catch(e){if(e.message!=='Consulta substituída')state.historicoErro='Histórico incompleto: '+traduzErroAcao(e.message)}
  }

  var settingsRes = await sb.from('settings').select('*').eq('id', true).single();
  if(!settingsRes.error && settingsRes.data){
    state.schoolName = settingsRes.data.school_name;
    state.arquivoMeses = settingsRes.data.arquivo_meses;
    state.ultimaExportacaoEm = settingsRes.data.ultima_exportacao_em;
  }

  var profilesRes = await sb.from('profiles').select('*').order('created_at');
  if(!profilesRes.error){
    state.profiles = profilesRes.data;
    // Ressincroniza o perfil do usuário logado com o que está no banco agora:
    // sem isso, se o próprio papel/área mudar (auto-rebaixamento, ou outro
    // admin editando essa pessoa), a tela continuaria usando a versão antiga
    // (guardada só no login) e mostraria abas/ações que não deveriam mais existir.
    if(auth.session){
      var perfilAtualizado = state.profiles.filter(function(p){ return p.id === auth.session.user.id; })[0];
      if(perfilAtualizado && perfilAtualizado.approved === true){
        auth.profile = perfilAtualizado;
      } else {
        // A pessoa foi removida (por outro admin, ou removeu a si mesma) enquanto
        // estava com a tela aberta: desconecta e volta pra tela de login.
        await sair();
        auth.info = 'Seu acesso está pendente ou foi removido por um administrador.';
        paintAuth();
        throw { message: 'Sua conta foi removida.' };
      }
    }
  }

  state.arquivoResumo=null;
  if(isAdmin()){
    var resumo=await sb.rpc('resumo_arquivamento');if(!resumo.error)state.arquivoResumo=resumo.data;
    if(ui.tab==='cadastro'&&ui.cadastroSub==='auditoria') await carregarAuditoria(false);
    var mapaPlanilhaRes = await sb.from('planilha_merenda_mapa').select('*');
    if(!mapaPlanilhaRes.error){ state.planilhaMapa = mapaPlanilhaRes.data; }
  } else {
    state.auditLog = [];state.auditMais=false;state.auditErro='';
    state.planilhaMapa = [];
  }
}
function generoPlanilhaDoItem(state, itemId){
  var m = (state.planilhaMapa||[]).filter(function(x){ return x.item_id===itemId; })[0];
  return m ? m.genero_planilha : '';
}
async function carregarPerfil(userId){
  var res = await sb.from('profiles').select('*').eq('id', userId).single();
  if(res.error) return null;
  return res.data;
}

