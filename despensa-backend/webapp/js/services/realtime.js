var realtimeChannel = null;
function ligarRealtime(){
  if(realtimeChannel) return;
  realtimeChannel = sb.channel('despensa-mudancas')
    .on('postgres_changes', {event:'*', schema:'public', table:'items'}, function(){ recarregarSilencioso(); })
    .on('postgres_changes', {event:'*', schema:'public', table:'movements'}, function(){ recarregarSilencioso(); })
    .on('postgres_changes', {event:'*', schema:'public', table:'categories'}, function(){ recarregarSilencioso(); })
    .on('postgres_changes', {event:'*', schema:'public', table:'units'}, function(){ recarregarSilencioso(); })
    .on('postgres_changes', {event:'*', schema:'public', table:'profiles'}, function(){ recarregarSilencioso(); })
    .on('postgres_changes', {event:'*', schema:'public', table:'settings'}, function(){ recarregarSilencioso(); })
    .subscribe();
}
function desligarRealtime(){
  if(realtimeChannel){ sb.removeChannel(realtimeChannel); realtimeChannel = null; }
}
var recarregarTimer = null;
function recarregarSilencioso(){
  clearTimeout(recarregarTimer);
  recarregarTimer = setTimeout(async function(){
    if(redeOffline()||!auth.session||ui.saving)return;
    try{ await carregarTudo(); paint(); }catch(e){}
  }, 400);
}

