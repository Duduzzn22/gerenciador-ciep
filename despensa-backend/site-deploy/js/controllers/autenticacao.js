/* ---------------------------------------------------------------------
   AUTENTICAÇÃO
--------------------------------------------------------------------- */
function traduzErroAuth(msg){
  if(!msg) return 'Não foi possível concluir. Tente de novo.';
  if(/Invalid login credentials/i.test(msg)) return 'E-mail ou senha incorretos.';
  if(/Email not confirmed/i.test(msg)) return 'Confirme seu e-mail antes de entrar (veja o link que te enviamos).';
  if(/User already registered/i.test(msg)) return 'Já existe uma conta com esse e-mail. Tente entrar em vez de criar conta.';
  if(/Password should be at least/i.test(msg)) return 'A senha precisa ter pelo menos 6 caracteres.';
  if(/Unable to validate email address/i.test(msg)) return 'Digite um e-mail válido.';
  return msg;
}
async function fazerLogin(){
  auth.error=''; auth.info='';
  var email = (auth.formEmail||'').trim();
  var senha = auth.formSenha||'';
  if(!email || !senha){ auth.error = 'Preencha e-mail e senha.'; paintAuth(); return; }
  auth.loading = true; paintAuth();
  var res = await sb.auth.signInWithPassword({ email: email, password: senha });
  auth.loading = false;
  if(res.error){ auth.error = traduzErroAuth(res.error.message); paintAuth(); return; }
  await entrarComSessao(res.data.session);
}
async function criarConta(){
  auth.error=''; auth.info='';
  var nome = (auth.formNome||'').trim();
  var email = (auth.formEmail||'').trim();
  var senha = auth.formSenha||'';
  var senha2 = auth.formSenha2||'';
  if(!nome){ auth.error = 'Digite seu nome.'; paintAuth(); return; }
  if(!email){ auth.error = 'Digite seu e-mail.'; paintAuth(); return; }
  if(senha.length < 6){ auth.error = 'A senha precisa ter pelo menos 6 caracteres.'; paintAuth(); return; }
  if(senha !== senha2){ auth.error = 'As senhas não são iguais.'; paintAuth(); return; }
  auth.loading = true; paintAuth();
  var res = await sb.auth.signUp({ email: email, password: senha, options: { data: { name: nome, area: auth.formArea } } });
  auth.loading = false;
  if(res.error){ auth.error = traduzErroAuth(res.error.message); paintAuth(); return; }
  if(res.data && res.data.session){
    await entrarComSessao(res.data.session);
  } else {
    auth.screen = 'entrar';
    auth.info = 'Cadastro solicitado! Confirme seu e-mail, se necessário, e aguarde a aprovação de um administrador antes de entrar.';
    auth.formSenha=''; auth.formSenha2='';
    paintAuth();
  }
}
async function fazerRecuperacao(){
  auth.error=''; auth.info='';
  var email = (auth.formEmail||'').trim();
  if(!email){ auth.error = 'Digite seu e-mail.'; paintAuth(); return; }
  auth.loading = true; paintAuth();
  await sb.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname });
  auth.loading = false;
  auth.screen = 'entrar';
  auth.info = 'Se esse e-mail estiver cadastrado, enviamos um link para redefinir a senha. Verifique sua caixa de entrada.';
  paintAuth();
}
async function salvarNovaSenha(){
  auth.error='';
  var senha = auth.formSenhaNova||''; var senha2 = auth.formSenhaNova2||'';
  if(senha.length < 6){ auth.error = 'A senha precisa ter pelo menos 6 caracteres.'; paintAuth(); return; }
  if(senha !== senha2){ auth.error = 'As senhas não são iguais.'; paintAuth(); return; }
  auth.loading = true; paintAuth();
  var res = await sb.auth.updateUser({ password: senha });
  auth.loading = false;
  if(res.error){ auth.error = traduzErroAuth(res.error.message); paintAuth(); return; }
  auth.formSenhaNova=''; auth.formSenhaNova2='';
  toast('Senha alterada com sucesso!');
  vindoDeRecuperacaoSenha = false;
  await entrarComSessao((res.data && res.data.session) || auth.session);
}
async function sair(){
  historicoGeracao++;state.historicoCompleto=false;state.movements=[];state.arquivoResumo=null;
  desligarRealtime();
  await sb.auth.signOut();
  auth.session = null; auth.profile = null; ui.modal = null;
  auth.formEmail=''; auth.formSenha=''; auth.formNome=''; auth.formSenha2=''; auth.formSenhaNova=''; auth.formSenhaNova2=''; auth.screen='entrar'; auth.info=''; auth.error='';
  paintAuth();
}
async function entrarComSessao(session){
  auth.session = session;
  auth.profile = await carregarPerfil(session.user.id);
  if(auth.profile && auth.profile.approved !== true){
    await sair();
    auth.info='Cadastro pendente de aprovação. Aguarde a liberação de um administrador e tente entrar novamente.';
    paintAuth();
    return;
  }
  if(!auth.profile){
    auth.error = 'Sua conta existe mas o perfil não foi encontrado. Fale com um administrador.';
    auth.session = null;
    paintAuth();
    return;
  }
  try{
    await carregarTudo();
  }catch(e){
    toast('Entrou, mas não consegui carregar os dados agora. Puxe a tela para atualizar.');
  }
  ligarRealtime();
  paint();
}

