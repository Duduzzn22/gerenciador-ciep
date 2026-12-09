# Estabilização V1 — etapa 01: estoque inicial mensal

Branch de trabalho: jarvis/estabilizacao-v1. Não aplicar em produção sem backup e homologação.

Regra: para cada produto positivo incluído na planilha, saldo atual = saldo final do mês anterior + entradas válidas do mês atual - saídas válidas do mês atual. Não soma saldo importado ao estoque global. Preserva movimentos, cadastro automático e mapeamento. Bloqueia mês histórico, saldo negativo, produto repetido e estoque alterado desde a conferência (quando enviado pelo frontend).

Limites: linhas com estoque final zero continuam fora da importação, conforme comportamento anterior. Ajustes manuais não registrados como movimentos podem ser substituídos; conferir antes de confirmar. Estornos de períodos anteriores e histórico já arquivado exigem conciliação manual. Não corrige automaticamente produtos de meses antigos nem dados já corrompidos. Antes de liberar, conferir unidades, planilhas e saldos reais em ambiente de homologação.

## Aplicação
1. Backup do banco e exportação das movimentações; confirmar que não há lançamentos concorrentes ou ajustes pendentes.
2. Executar o fix-estoque-inicial-planilha.sql atualizado em homologação (não reexecutar schema.sql em produção).
3. Executar test-estoque-inicial-mensal.sql em banco descartável com stub-auth.sql, schema.sql e fix-unidades-tabela.sql.
4. Publicar as telas atualizadas somente após aprovação dos testes e migração.
5. Conferir primeira importação, repetição, troca de mês, novas entradas/saídas, produto novo e divergências.

Próxima etapa: sincronização Excel com controle de lote, confirmação por linha, competência mensal e recuperação de falhas. Não está implementada neste commit.
