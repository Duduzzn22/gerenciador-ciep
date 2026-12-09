/* ---------------------------------------------------------------------
   ARQUIVAMENTO — marcação persistente no banco, sem exclusão.
--------------------------------------------------------------------- */
function mesesAtras(n){ var d = new Date(); d.setMonth(d.getMonth() - n); return d; }
function prazoArquivoMeses(state){ var n = parseInt(state && state.arquivoMeses, 10); return (n && n>0) ? n : 12; }
function movimentacoesParaArquivar(state){
  var corte = mesesAtras(prazoArquivoMeses(state));
  return state.movements.filter(function(m){ return !m.arquivadoEm && new Date(m.at) < corte; });
}

