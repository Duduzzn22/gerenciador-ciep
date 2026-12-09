/* ---------------------------------------------------------------------
   PERMISSÕES NO CLIENTE — ainda existem (pra esconder botões que a
   pessoa não pode usar), mas agora são só uma conveniência de UX: quem
   garante de verdade é a política de segurança no banco de dados
   (Row Level Security), então mesmo que alguém contorne isso pelo
   DevTools, o servidor recusa a ação.
--------------------------------------------------------------------- */
function currentProfile(){ return auth.profile; }
function quemAtual(){ return auth.profile ? auth.profile.name : ''; }
function isAdmin(){ return !!auth.profile && auth.profile.approved === true && auth.profile.role === 'admin'; }
function areaAtual(state, ui){
  var p = auth.profile;
  if(!p) return 'todos';
  if(p.role === 'padrao' && p.area !== 'ambas') return p.area;
  return ui.grupoFilter || 'todos';
}
function exigirAdmin(){
  if(isAdmin()) return true;
  toast('Só um administrador pode fazer isso.');
  return false;
}

