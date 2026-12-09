/* ---------------------------------------------------------------------
   TELA DE LOGIN / CRIAR CONTA
--------------------------------------------------------------------- */
function renderAuthScreen(){
  if(auth.screen==='recuperar') return renderRecuperarSenhaScreen();
  if(auth.screen==='nova-senha') return renderNovaSenhaScreen();
  var ehLogin = auth.screen==='entrar';
  return '' +
  '<div class="auth-wrap"><div class="auth-box">' +
    '<div class="auth-title">Despensa Digital</div>' +
    '<div class="auth-sub">Controle de estoque da cozinha e limpeza da escola</div>' +
    '<div class="auth-tabs">' +
      '<button class="auth-tab" type="button" data-action="auth-tab" data-tab="entrar" aria-pressed="' + (ehLogin?'true':'false') + '">Entrar</button>' +
      '<button class="auth-tab" type="button" data-action="auth-tab" data-tab="criar" aria-pressed="' + (!ehLogin?'true':'false') + '">Criar conta</button>' +
    '</div>' +
    (auth.error ? '<div class="auth-error">' + escHtml(auth.error) + '</div>' : '') +
    (auth.info ? '<div class="auth-info">' + escHtml(auth.info) + '</div>' : '') +
    (ehLogin ? '' : '<div class="field"><label>Seu nome</label><input type="text" value="' + escHtml(auth.formNome) + '" data-field="auth-nome" placeholder="Ex.: Maria da Cozinha"></div>') +
    '<div class="field"><label>E-mail</label><input type="email" value="' + escHtml(auth.formEmail) + '" data-field="auth-email" placeholder="seu@email.com" autocomplete="username"></div>' +
    '<div class="field"><label>Senha</label><input type="password" value="' + escHtml(auth.formSenha) + '" data-field="auth-senha" placeholder="Mínimo 6 caracteres" autocomplete="' + (ehLogin?'current-password':'new-password') + '"></div>' +
    (ehLogin ? '' :
      '<div class="field"><label>Confirmar senha</label><input type="password" value="' + escHtml(auth.formSenha2) + '" data-field="auth-senha2" placeholder="Repita a senha"></div>' +
      '<div class="field"><label>Sua área principal</label><select data-field="auth-area">' +
        '<option value="cozinha"' + (auth.formArea==='cozinha'?' selected':'') + '>Cozinha</option>' +
        '<option value="limpeza"' + (auth.formArea==='limpeza'?' selected':'') + '>Limpeza</option>' +
      '</select></div>' +
      '<div class="field-hint">Toda conta nova aguarda aprovação da equipe administradora. A área escolhida será revisada antes da liberação.</div>'
    ) +
    (ehLogin ?
      '<button class="btn btn-primary" type="button" data-action="fazer-login"' + (auth.loading?' disabled':'') + '>Entrar</button>'
      :
      '<button class="btn btn-primary" type="button" data-action="criar-conta"' + (auth.loading?' disabled':'') + '>Criar conta</button>'
    ) +
    (ehLogin ? '<button class="btn btn-ghost" type="button" data-action="ir-recuperar"' + (auth.loading?' disabled':'') + '>Esqueci minha senha</button>' : '') +
  '</div></div>';
}
function renderRecuperarSenhaScreen(){
  return '' +
  '<div class="auth-wrap"><div class="auth-box">' +
    '<div class="auth-title">Recuperar senha</div>' +
    '<div class="auth-sub">Vamos te enviar um link por e-mail para você criar uma senha nova.</div>' +
    (auth.error ? '<div class="auth-error">' + escHtml(auth.error) + '</div>' : '') +
    (auth.info ? '<div class="auth-info">' + escHtml(auth.info) + '</div>' : '') +
    '<div class="field"><label>E-mail</label><input type="email" value="' + escHtml(auth.formEmail) + '" data-field="auth-email" placeholder="seu@email.com" autocomplete="username"></div>' +
    '<button class="btn btn-primary" type="button" data-action="enviar-recuperacao"' + (auth.loading?' disabled':'') + '>Enviar link por e-mail</button>' +
    '<button class="btn btn-ghost" type="button" data-action="voltar-login"' + (auth.loading?' disabled':'') + '>Voltar para entrar</button>' +
  '</div></div>';
}
function renderNovaSenhaScreen(){
  return '' +
  '<div class="auth-wrap"><div class="auth-box">' +
    '<div class="auth-title">Criar nova senha</div>' +
    '<div class="auth-sub">Escolha uma senha nova para a sua conta.</div>' +
    (auth.error ? '<div class="auth-error">' + escHtml(auth.error) + '</div>' : '') +
    (auth.info ? '<div class="auth-info">' + escHtml(auth.info) + '</div>' : '') +
    '<div class="field"><label>Nova senha</label><input type="password" value="' + escHtml(auth.formSenhaNova) + '" data-field="auth-senha-nova" placeholder="Mínimo 6 caracteres" autocomplete="new-password" autofocus></div>' +
    '<div class="field"><label>Confirmar nova senha</label><input type="password" value="' + escHtml(auth.formSenhaNova2) + '" data-field="auth-senha-nova2" placeholder="Repita a senha" autocomplete="new-password"></div>' +
    '<button class="btn btn-primary" type="button" data-action="salvar-nova-senha"' + (auth.loading?' disabled':'') + '>Salvar nova senha</button>' +
  '</div></div>';
}

