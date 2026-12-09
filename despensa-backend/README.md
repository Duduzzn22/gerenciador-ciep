# Despensa Digital

Sistema de controle de estoque (Cozinha e Limpeza) com backend em
[Supabase](https://supabase.com) e frontend estático publicado no
[Netlify](https://netlify.com).

Para o histórico completo de decisões, funcionalidades e pendências, veja
[`estado-do-projeto.md`](./estado-do-projeto.md) — é o documento de
continuidade do projeto, mantido atualizado a cada rodada de mudanças.

## Estrutura do repositório

- **`webapp/`** — código-fonte do site (versão de desenvolvimento, com
  `mock-supabase.js` e a suíte de testes automatizados em `tests/`).
- **`site-deploy/`** — saída gerada localmente para o Netlify; não versionada nem editada manualmente.
- **`deploy-files.json`** — lista explícita dos arquivos autorizados a publicar.
- **`scripts/build-site.cjs`** — geração e validação da saída.
- **`supabase/functions/`** — Edge Functions do Supabase:
  - `ler-nf/` — leitura automática de nota fiscal por foto (IA do Google
    Gemini).
  - `sync-planilha/` — sincronização das movimentações de estoque de
    Cozinha com a planilha "Mapa de Merenda" no Google Drive e leitura do
    Estoque Final do mês anterior para formar o estoque inicial do mês atual.
  - `alerta-estoque-baixo/` — alerta por e-mail quando um item fica em
    falta ou com estoque baixo.
- **`schema.sql`** — schema completo e atualizado do banco de dados.
- **`fix-*.sql`** — scripts incrementais de migração, todos seguros de
  rodar mais de uma vez (idempotentes), incluindo `fix-estoque-inicial-planilha.sql`.

## Organização do frontend

O ponto de entrada `webapp/index.html` carrega `css/app.css` e arquivos em `js/` na ordem declarada no HTML. Não há bundler nem etapa de compilação. Os scripts clássicos compartilham o escopo global nesta migração, para manter os testes existentes, a execução por file:// e as integrações sem mudança de comportamento. Não adicionar `async` ou reordenar scripts sem revisar dependências. A inicialização fica em `js/app.js`, por último.

| Pasta | Responsabilidade |
|---|---|
| `js/core/` | Cliente Supabase, formatação, estado, permissões visuais, interface e erros |
| `js/services/` | Dados, realtime, operações de negócio e exportação |
| `js/views/` | Renderização de estoque, movimentações, relatórios, administração, modais e autenticação |
| `js/controllers/` | Eventos e ciclo de autenticação |
| `css/app.css` | Estilos existentes |

`webapp/` é a única fonte editável. As três telas auxiliares ainda são independentes. Não publicar a branch de estabilização até homologar.

## Geração e validação da publicação

Requer Node.js 22. Não requer npm install. No terminal, a partir da raiz do repositório:

```sh
cd despensa-backend
node scripts/test-build-site.cjs
node scripts/build-site.cjs
node scripts/build-site.cjs --check
node webapp/tests/test0-modulos.js
```

O build copia somente arquivos listados em deploy-files.json, conserva binários, rejeita caminhos inválidos e links simbólicos, e substitui a saída após conferir conteúdo. Se incluir uma tela ou asset novo, atualize a lista. Não adicionar mocks, testes, credenciais ou fontes internas. O modo --check falha se houver conteúdo divergente ou arquivos extras/ausentes. Não executar builds simultâneos na mesma pasta.

**Deploy manual:** arrastar a pasta gerada site-deploy inteira para o Netlify, nunca webapp e nunca só index.html. **Deploy por Git:** netlify.toml na raiz define base despensa-backend, comando node scripts/build-site.cjs e publish site-deploy. Conferir configurações do projeto Netlify e usar apenas após homologação; não ativamos deploy automático nem modificamos o painel. Revisar branch de produção e previews antes de conectar. Deploy de testes deve usar ambiente Supabase isolado. O frontend ainda contém a configuração pública existente do projeto; não usar previews com dados reais.

Depois rodar a suíte Playwright completa. Veja estabilizacao-v1.md para migrações e o plano de 14 etapas.

## Segredos e configuração

Nenhuma chave de API, senha ou credencial fica gravada neste repositório.
Todas as chaves (Google Gemini, conta de serviço do Google, etc.) ficam
guardadas exclusivamente nos **Secrets** de Edge Functions do painel do
Supabase. Cada função em `supabase/functions/*/index.ts` tem uma seção
"COMO CONFIGURAR" no final do arquivo, com o passo a passo completo.

## CI — GitHub Actions

O workflow `.github/workflows/despensa-ci.yml` executa quatro jobs independentes (build e integridade, PostgreSQL 16 descartável, Chromium com mock, lógica Excel com fixtures sintéticas). Dispara em pushes na main e branches jarvis/**, pull requests para main e execução manual quando disponível. Cada caso SQL utiliza um banco novo no container da própria execução; nenhum segredo Supabase, Google ou Netlify é usado. Não existe job de deploy. Os testes de navegador bloqueiam tráfego HTTP(S)/WebSocket e mantêm execução por file://.

Para acompanhar resultados, use a aba Actions do GitHub. Falhas são bloqueios de homologação, não devem ser ocultadas. Antes de integrar à main, revisar todos os jobs e configurar regras de proteção da branch exigindo checks (não configurado nesta etapa). O stub Auth não reproduz integralmente Supabase hospedado; testes reais de Auth, Realtime, migrações incrementais, integração Drive e instalação PWA permanecem para homologação isolada. As dependências de teste diretas estão fixadas; lockfile transitivo ainda deve ser gerado em ambiente com acesso ao registro npm. xlsx@0.18.5 é dependência legada usada apenas para fixtures sintéticas neste job, não deve processar arquivos externos de produção.

## PWA e distribuição Windows (etapa 11)

Manifesto instalável, orientação livre, ícones existentes, botão de instalação quando o navegador oferece o evento nativo, indicador de rede e verificação de atualização. O service worker não armazena dados nem recursos em CacheStorage: navega online e exibe aviso genérico de conexão se a navegação falhar. Não intercepta API ou gravações, não recarrega a tela em uso automaticamente. A conexão indicada pelo navegador não garante disponibilidade do backend. Fechar/reabrir todas as janelas após finalizar operações para receber a versão publicada; cabeçalhos Netlify pedem revalidação. A etapa 13 tratará contingência e segurança da fila.

Pacote assistido: pasta windows/ fora da publicação. Em Windows, executar `powershell -NoProfile -File scripts/package-windows.ps1` a partir de despensa-backend para gerar ZIP e SHA256. O assistente abre a URL HTTPS homologada no Edge e a instalação nativa é confirmada pelo usuário (não é instalador MSI/EXE nem instala silenciosamente). Não contornar políticas do computador; instalação manual pelo Edge é alternativa. Guia oficial: https://support.microsoft.com/pt-br/edge/install-manage-or-uninstall-apps-in-microsoft-edge . Não distribuir até etapa 14. Teste de estrutura: `node scripts/test-pwa.cjs`. Testar instalação, desinstalação, atualização, reconexão e atalhos no Windows real.

CI anterior (run 48330448980): build, Chromium e Excel aprovados; SQL falhou na inicialização do schema por delimitadores de funções. Corrigidos delimitadores no schema e fix-protecao-admin.sql. A nova execução ainda precisa confirmar os oito testes SQL; não considerar banco homologado.

## Interface operacional (etapa 12)

A tela de estoque concentra as ações Receber e Usar e filtros de reposição por área. O menu lateral é responsivo; abaixo de 860px volta à navegação inferior. Os formulários exibem saldo previsto, calculado localmente apenas para conferência; o PostgreSQL continua a validar o saldo real. Testar com funcionárias da cozinha em telas 1366x768 e 1280x720, teclado e mouse, e com zoom de 125%. Cadastro continua restrito a administradores. Teste funcional: webapp/tests/test14-cozinha-desktop.js. A CI anterior identificou uma ambiguidade na comparação de fornecedor da NF; corrigida no schema e migração, aguardando nova execução.

## Contingência offline (etapa 13)

A sessão aberta e já autenticada permite guardar entradas/saídas como pendências; o saldo não é alterado localmente. Quando a rede volta, conferir e enviar uma por vez. O mesmo UUID protege contra respostas perdidas e repetição; o servidor valida perfil, área, unidade, saldo e competência. Cancelar exige internet e confirmação do servidor, e não desfaz movimento já aplicado. Não há login offline nem abertura fria do sistema offline. Reabra online na mesma conta/perfil do navegador para recuperar pendências. A fila local contém dados operacionais mínimos, inclusive campos de fornecedor/motivo e observação; não é criptografada nem backup. Evitar observações pessoais, usar perfil Windows dedicado e não limpar dados do navegador até conciliar. Aplicar fix-contingencia-offline.sql antes do frontend em ambiente homologado. Testes: test-contingencia-offline.sql e webapp/tests/test15-contingencia.js. A CI da etapa 12 passou nos quatro grupos; a etapa 13 ainda deve ser verificada.
