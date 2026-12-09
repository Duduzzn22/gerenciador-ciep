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

A etapa 02 (sincronização Excel) está descrita abaixo.

## Etapa 02 — sincronização segura com o Mapa de Merenda

Implementada nesta branch: competência explícita em horário de Brasília; lote de até 500 movimentos obtido do banco pelo servidor; reserva durável global; seleção de movimentos de cozinha mapeados, não estornados e não sincronizados; confirmação somente das linhas efetivamente gravadas. O arquivo é verificado por SHA-256 antes/depois do upload. Linhas ausentes, duplicadas ou células de fórmula/texto não recebem valores. O navegador não confirma mais movimentos. A rota de recuperação verifica o arquivo original do lote, sem reenviá-lo.

**Implantação:** pausar sincronização e fazer backup do banco e das planilhas; aplicar `fix-planilha-merenda.sql` atualizado em homologação, publicar Edge Function `sync-planilha` e as duas cópias da tela na mesma janela de manutenção. O servidor usa SUPABASE_SERVICE_ROLE_KEY (segredo interno, nunca no frontend). Testar permissões e falhas reais antes de liberar. A versão antiga da função/tela não é compatível com a nova RPC.

**Limitações:** não há transação distribuída com o Drive. Não editar o XLSX durante a sincronização; a comparação antes/depois não elimina a janela de corrida com edição humana. Se houver dúvida após upload, o lote fica bloqueado; a recuperação só confirma se o SHA-256 do arquivo for igual ao esperado. Se diferente, não cancelar nem reenviar sem conciliar manualmente os valores e as revisões do Drive e confirmar que nenhuma execução segue ativa. Um lote apenas reservado também exige confirmação de que o worker terminou antes de cancelá-lo via administração técnica. A prévia da tela pode ser limitada pela API; o servidor usa lotes de 500. Estorno de movimento já sincronizado continua exigindo ajuste manual no Excel; não corrige inconsistências históricas. Rodar o teste de lógica XLSX e o teste SQL de lote em ambiente descartável; testar Playwright e integração real na homologação.

Próxima etapa 03: impedir saídas acima do saldo e validar estornos sem inconsistências. Não implementada nesta rodada.
