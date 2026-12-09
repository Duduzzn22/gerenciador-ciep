/* ---------------------------------------------------------------------
   TRADUÇÃO DE ERROS — o banco de dados e a rede às vezes devolvem
   mensagens técnicas em inglês (ex.: violação de política de segurança,
   chave duplicada, falha de rede). Quem está usando o app no dia a dia
   não precisa ver isso: aqui a gente reconhece os formatos técnicos mais
   comuns e troca por uma frase simples em português. Mensagens que o
   PRÓPRIO sistema já escreve em português (vindas das funções do banco,
   como "sem permissão para esta área") não batem em nenhum desses
   padrões em inglês, então passam direto sem alteração.
--------------------------------------------------------------------- */
function traduzErroAcao(msg){
  if(!msg) return 'Não foi possível salvar agora. Tente de novo em instantes.';
  if(/row-level security policy/i.test(msg)) return 'Você não tem permissão para fazer isso.';
  if(/duplicate key value violates unique constraint/i.test(msg)) return 'Já existe um registro com esse nome.';
  if(/violates foreign key constraint/i.test(msg)) return 'Não é possível concluir: ainda existe algo vinculado a isso.';
  if(/violates check constraint|invalid input value for enum/i.test(msg)) return 'Um dos valores informados não é válido.';
  if(/failed to fetch|networkerror|network request failed|load failed|err_internet|err_connection|err_name_not_resolved/i.test(msg)) return 'Sem conexão com a internet agora. Verifique e tente de novo.';
  if(/jwt expired|invalid jwt|refresh_token_not_found|invalid refresh token/i.test(msg)) return 'Sua sessão expirou. Saia e entre de novo.';
  if(/permission denied for|relation .* does not exist|syntax error at or near|column .* does not exist/i.test(msg)) return 'Algo deu errado ao salvar. Tente de novo, e avise o administrador do sistema se continuar acontecendo.';
  return msg;
}

