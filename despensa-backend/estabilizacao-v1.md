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

## Etapa 03 — saldo e estornos consistentes

Implementada na branch: saída superior ao saldo é rejeitada integralmente, inclusive por RPC direta. Saída exatamente igual ao saldo é válida. O banco trava o item, confere autorização e quantidade finita, mantém a unidade cadastrada e grava saldo e histórico na mesma transação. Estorno usa a mesma trava e não pode consumir saldo inexistente. Bloqueia estorno repetido, produto removido, unidade alterada, movimento já sincronizado no Excel e movimento anterior a saldo inicial mensal importado. A proteção de lotes da etapa 02 continua vigente. O frontend não limpa os campos quando o lançamento falha e distingue gravação confirmada de falha na recarga.

**Implantação:** depois das etapas 01 e 02, aplicar `fix-saldo-movimentos.sql` em homologação (script transacional, sem alteração de saldos existentes), executar `test-saldo-movimentos.sql` em banco descartável e os testes Playwright 3 e 4. Publicar as duas cópias de index.html. O fix-area-ambas.sql histórico também foi consolidado para não reintroduzir a lógica antiga. Não reexecutar scripts antigos sem os pré-requisitos.

**Limites:** estornos sincronizados ou anteriores a saldo importado exigem conciliação administrativa; não há tela de conciliação nesta etapa. Divergências históricas não são reparadas automaticamente. Ajustes manuais diretos em produtos continuam existentes; trilha de auditoria e regras de ajuste serão tratadas na etapa 07. Uma falha de rede de resposta da RPC ainda exige conferir histórico antes de tentar novamente; esta etapa não adiciona idempotência geral de lançamentos.

## Etapa 04 — aprovação de cadastros

Novos cadastros ficam pendentes, inclusive em banco vazio. O pendente só pode consultar seu próprio perfil; não pode acessar estoque, registrar movimentações ou modificar permissões. O administrador revisa identidade, papel e área em Cadastro > Usuários > Revisar e aprovar. A aprovação gera auditoria no banco. Usuários legados ficam aprovados; revisar a lista antes da migração.

**Implantação:** backup, confirmar um administrador legítimo e executar etapas anteriores e `fix-aprovacao-usuarios.sql` em uma janela de manutenção. Executar `fix-protecao-admin.sql` e `fix-unidades-tabela.sql` atualizados somente depois da aprovação (dependem da nova coluna/função). Não rodar schema.sql sobre produção existente. Republicar as telas e Edge Functions alteradas na mesma janela. Em instalação vazia, criar conta legítima, conferir o UUID em Authentication > Users e no SQL Editor do proprietário executar UPDATE public.profiles SET role='admin', area='ambas', approved=true WHERE id='<UUID verificado>'; jamais liberar a primeira conta automaticamente. Confirmar e-mail no Supabase Auth e verificar a identidade institucional antes de aprovar. Excluir perfil não exclui a conta Auth; o responsável do Supabase deve tratar recuperação se necessário. Não há validação institucional automática.

## Etapa 05 — importação fiscal atômica

A chave de 44 dígitos é conferida pelo servidor (formato, dígito verificador, modelo 55/65, CNPJ, número e mês de emissão quando informado). A tabela permanente notas_fiscais_importadas impede duplicidade pela chave e por emissor/modelo/série/número. Uma RPC administrativa grava nota, produtos, movimentações, mapeamentos e auditoria em uma única transação; qualquer falha reverte o conjunto. Repetir a mesma chave devolve o registro já importado, sem somar estoque. A interface exige conferência integral; não importa documentos sem chave nem notas parcialmente selecionadas. Códigos de produto repetidos precisam ser consolidados antes do lançamento (não são descartados silenciosamente).

**Implantação:** backup e homologação após etapas 01–04; aplicar `fix-importacao-nf.sql` e publicar as duas telas de conferência e a Edge Function ler-nf. Retirar versões antigas do frontend/cache; o fluxo anterior de lançamentos individuais não fornece garantia de deduplicação. Rodar `test-importacao-nf.sql` e Playwright 10 em ambiente descartável. Antes de liberar, conciliar notas legadas já importadas: o histórico anterior não possui chave fiscal. A detecção por fornecedor/número é apenas conservadora e incompleta; arquivamentos anteriores, nomes divergentes e lançamentos manuais podem impedir a detecção. Não reimportar notas anteriores sem conferência. O sistema não consulta SEFAZ nem certifica autenticidade fiscal; conferência do documento original é necessária. Não há cancelamento/reimportação automática de nota estornada; conciliação deve ser administrativa. A deduplicação se aplica à RPC nova, não a entradas manuais genéricas.

## Etapa 06 — arquivamento persistente

Arquivamento lógico: a RPC marca arquivado_em e arquivado_por sem apagar registros nem modificar saldos. Preserva o histórico fiscal e as pendências de sincronização Excel; ignora movimentos reservados em lotes ativos. Guarda nome/área históricos do produto, com preenchimento dos legados quando a relação ainda existe. Consulta por páginas de até 250 (cursor data/UUID), sem o limite silencioso anterior. Histórico oferece ativos/arquivados/todos; relatórios incluem arquivados; exportação CSV consulta todas as páginas visíveis, independente de arquivar. O botão de arquivo não depende de download.

**Implantação:** backup, aplicar `fix-arquivamento-seguro.sql` após etapa 05 e publicar index.html das duas pastas. Testar `test-arquivamento-seguro.sql` e Playwright 5 em homologação. Registros apagados por versões antigas só podem ser recuperados de backups anteriores; não foram recriados. Nome/área de registros legados representam a informação atualmente disponível, não necessariamente a original. Arquivamento lógico não reduz espaço físico do banco; monitorar volume e avaliar partições se necessário. A exportação percorre páginas e não é snapshot transacional de backup; conservar backups do PostgreSQL. Movimentos pendentes de sincronização ainda podem ser sincronizados após arquivar. Registros arquivados não aparecem na lista de desfazer recente; conciliação administrativa ainda necessária. Relatórios de registros legados sem área conhecida podem não incluí-los nos filtros por área.

## Plano aprovado de continuidade (14 etapas)

| Etapa | Escopo | Situação |
|---|---|---|
| 01–05 | Estoque mensal, Excel, saldo/estorno, aprovação, NF | Implementadas; homologação pendente |
| 06 | Arquivamento seguro | Implementada; homologação pendente |
| 07 | Auditoria no servidor | Implementada; homologação pendente |
| 08 | Modularização HTML/CSS/JS | Implementada; homologação pendente |
| 09 | Unificação da publicação | Implementada; homologação pendente |
| 10 | GitHub Actions e testes automatizados | 4/4 jobs aprovados na CI da etapa 12 |
| 11 | PWA instalável para Windows | Implementada; homologação Windows pendente |
| 12 | UI/UX desktop para cozinha e direção | CI aprovada; validação com funcionárias pendente |
| 13 | Contingência offline com sincronização segura | Implementada; CI e homologação pendentes |
| 14 | Homologação final e instalação na escola | Próxima; condicionada à CI e ambiente isolado |

Decisão aprovada: manter aplicação web, Supabase, Netlify e GitHub; distribuir como PWA instalada no Windows após as implementações, com instalação via navegador compatível e instruções/atalho de distribuição. Preparar na etapa 11 um pacote de distribuição/instalação PWA para Windows, a ser entregue após a homologação na etapa 14. Definir e testar o formato de instalação (instalador/atalho gerenciado com navegador compatível), sem criar backend nativo separado. Priorizar segurança de cache, atualizações versionadas e rollback; gravações somente online até validar fila offline idempotente. Não distribuir em produção antes da homologação final. A integração com BN 360 permanece evolução futura.

## Etapa 07 — auditoria gerada no servidor

Gatilhos AFTER INSERT/UPDATE/DELETE nas tabelas de negócio registram estado anterior/novo, entidade, operação, horário do banco e UUID/nome do usuário autenticado. A trilha é gravada na mesma transação: rollback da operação implica rollback da auditoria. A identidade em UUID não tem FK, preservando-a após exclusão de perfil. Operações sem JWT de usuário são marcadas como serviço ou sistema/banco, não como funcionário fictício. Resumos existentes das RPCs são preservados, identificados como resumos de servidor; logs anteriores à migração permanecem legados, sem garantia retroativa. Não são capturados auth.users, credenciais ou segredos; cargas grandes de notas/lotes são omitidas dos snapshots, mas os lançamentos relacionados são auditados. O navegador não insere, edita, exclui ou trunca audit_log, mesmo com papel admin da aplicação. Consulta paginada e detalhes de valores disponíveis em Cadastro > Auditoria.

**Implantação:** executar após etapas 01–06, com backup e `fix-auditoria-servidor.sql`; em instalação nova, executar fix-unidades-tabela.sql após schema.sql para instalar o trigger de unidades. Republicar index.html de ambas as pastas. Testar `test-auditoria-servidor.sql` e Playwright em homologação. A proteção não é contra o proprietário do banco ou manutenção privilegiada; requer backups e controle de acesso ao Supabase. Não registra tentativas rejeitadas (somente transações confirmadas), não é trilha de login, e aumenta uso de armazenamento. Ajustes manuais continuam permitidos conforme RLS existente, agora com valores reais registrados. Não há migração destrutiva de dados.

## Etapa 08 — modularização do frontend principal

Separado o index.html monolítico em HTML de entrada, CSS externo e 22 scripts organizados por responsabilidade (core, services, views, controllers e bootstrap). O código JS foi extraído na ordem original, com conferência de reconstrução byte a byte; CSS preservado. Não alteramos regras de negócio, banco, UI, CDN ou rotas. Mantidos scripts clássicos com escopo compartilhado para compatibilidade com file://, os mocks e os testes existentes; ainda não são módulos ES encapsulados. A futura migração a módulos ES pode ser incremental, após homologação. As páginas auxiliares continuam independentes. As duas árvores de execução estão espelhadas até etapa 09. Adicionado teste Node sem dependências para sintaxe, inicialização controlada e paridade de publicação, além de manter testes Playwright existentes.

**Implantação:** publicar apenas após homologação; manter CSS e todos os JS na mesma versão do HTML. Não copiar só index.html. Testar login/recuperação, papéis e áreas, movimentações, relatórios, auditoria, NF e sincronização. Não foi necessário aplicar SQL nesta etapa.

## Etapa 09 — fonte única e geração de distribuição

A cópia site-deploy deixou de ser versionada após conferência dos 31 arquivos com webapp. O build Node.js sem dependências gera a pasta a partir de deploy-files.json, com cópia binária, validação de conteúdo, exclusão de arquivos obsoletos e proteção da versão anterior quando faltam fontes. Não copiar a pasta webapp inteira para publicação. Atualizar o manifesto sempre que adicionar assets públicos. netlify.toml na raiz configura o build para deploy conectado por Git, sem conectar ou publicar o projeto. Para publicação manual, gerar e enviar a pasta site-deploy inteira. O teste test-build-site.cjs utiliza uma pasta temporária isolada; não modifica o site real. O teste test0-modulos.js requer build prévio. Não iniciar builds concorrentes na mesma pasta. Nenhuma alteração no banco, no conteúdo de execução ou no painel do Netlify. A homologação deve usar backend isolado, pois a configuração pública existente permanece no código.

## Etapa 10 — integração contínua

Workflow GitHub Actions com quatro jobs separados: build/sintaxe, PostgreSQL descartável com stub Auth e todos os testes SQL, Playwright Chromium com mock e rede externa bloqueada, e testes de lógica Excel com dados sintéticos. Actions fixadas por SHA, token com leitura de conteúdo, sem segredos ou deploy, timeout e cancelamento de execução anterior por ref. O runner SQL cria um banco isolado por teste, exige ID do container CI e agrega falhas sem ignorá-las. O runner de navegador agrega os testes funcionais e retorna erro se algum falhar. Convertido test-ambas.sql em teste com asserts, rollback e captura do erro de acesso esperado. Não configura proteção de branch nem muda a implantação Netlify. Resultados reais devem ser conferidos em Actions; qualquer falha precisa ser corrigida antes de integrar. Testes de migração sobre cópia real, Auth/Realtime hospedados e integrações externas continuam pendentes de homologação.

## Etapa 11 — PWA e distribuição Windows

Primeira CI: 3/4 jobs aprovados; PostgreSQL falhou antes dos testes por delimitadores de função incorretos. Corrigidos schema.sql e fix-protecao-admin.sql; nova execução deve confirmar. Não ignorar regressões.

Manifesto com orientação livre, identidade estável, ícones e modo standalone. Barra de instalação quando o navegador disponibiliza o prompt, estado de rede e verificação de atualização. Worker online-only, sem CacheStorage nem fila, fallback genérico de conexão, sem interceptar APIs nem mutações, sem ativação/reload forçado durante operação. Cabeçalhos de revalidação no Netlify. Distribuição assistida Windows (CMD + PowerShell + guia), gerador ZIP e hash, URL oficial a fornecer na homologação; confirmação nativa do Edge, sem privilégios, sem MSI/EXE e sem contornar políticas. Pacote fora do site público. Teste sintético do worker integrado à CI. Não houve instalação real, deploy ou migração do banco. Fechar/reabrir após terminar operações; sem garantia offline até etapa 13. Etapa 14 entrega o ZIP homologado.

## Etapa 12 — interface de operação da cozinha

Menu lateral em telas a partir de 860px, navegação inferior no celular; uma única árvore de navegação, mantendo seletores e permissões. Estoque inicial com atalhos Receber/Usar, três indicadores clicáveis por área (todos, baixo, em falta), pesquisa nominal, limpeza de filtros, cartões com quantidades grandes e botões rotulados. Formulários em três passos, prévia de saldo em tempo real (estimativa, não garantia), saldo e unidade visíveis, histórico recente ao lado em telas largas. Mantidas RPCs, RLS e ações administrativas. Teste Playwright específico com 1280x720 e 390x844; screenshots opcionais apenas de fixtures. Corrigida ambiguidade fornecedor na RPC fiscal, encontrada na CI 48331405044 (7/8 SQL, 3/4 jobs). Não publicar antes de todos os checks e homologação com funcionárias. Sem alteração de produção.

## Etapa 13 — contingência limitada e recibos idempotentes

CI da etapa 12 (48335587829) concluída com sucesso. A nova RPC confirmar_movimento_pendente registra recibo privado por UUID do usuário e UUID da operação. A mesma transação aplica a RPC de estoque e grava o recibo; repetição idêntica devolve o mesmo resultado, payload divergente falha. Cancelamento é registrado sob a mesma trava, impedindo envio atrasado; se já aplicado, retorna o recibo original, não estorna. A autorização é conferida novamente no servidor e a competência deve ser a atual em São Paulo para novo lançamento. Pendência de mês anterior deve ser conciliada com a direção; não retrodata nem migra automaticamente. Recibos são permanentes e não dependem de FKs dos movimentos.

Na sessão aberta e previamente carregada, entrada/saída pode ser guardada em localStorage por conta (UUID, produto, quantidade, unidade, fornecedor/motivo, observação, competência, data local). Não grava token, senha ou cópia do estoque nesse mecanismo. O estoque consultado fica na memória e é marcado como desatualizado ao cair a conexão; pendência não altera saldo exibido. Mesmo operações online são preservadas antes de envio, para resposta perdida. Reenvio e cancelamento são manuais e online, com o mesmo identificador; não há sincronização automática nem repetição com novo UUID. Um produto com pendência da conta deve ser resolvido antes de novo lançamento. O navegador não é um cofre: dados pendentes ficam acessíveis ao perfil Windows e podem ser perdidos com limpeza dos dados do navegador. Usar conta Windows dedicada e controlada; não colocar dados pessoais nas observações. Contas diferentes não veem a fila pela interface, mas isolamento não é criptografia. Não abrir offline do zero: o worker exibe aviso, sem cache de dados. Pendências reaparecem após reabrir com internet na mesma conta e navegador. Outros dispositivos não têm acesso à fila local. Sem novas notas fiscais, ajustes, estornos ou sincronização Excel offline.

**Implantação:** backup; aplicar fix-contingencia-offline.sql após etapas 01–07 antes de publicar frontend, executar test-contingencia-offline.sql e test15-contingencia.js em homologação. Não distribuir até validar CI, teste no Windows real e política da escola sobre dados locais. Limite conhecido: não há deduplicação semântica entre registros com UUIDs diferentes (pessoas/dispositivos distintos); a direção precisa revisar pendências conflitantes. Não limpar armazenamento antes de resolver pendências.

Próxima etapa 14: homologação e distribuição Windows.
