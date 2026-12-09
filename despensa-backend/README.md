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
- **`site-deploy/`** — versão publicada no Netlify (mesmos arquivos do
  `webapp/`, sem os arquivos de teste).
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

`site-deploy/` recebe os mesmos arquivos de execução, inclusive as novas subpastas. A unificação da geração da pasta será feita na etapa 09. As três telas auxiliares ainda são independentes. Não publicar a branch de estabilização até homologar.

Teste rápido (Node, sem rede e sem dependências): `node webapp/tests/test0-modulos.js`, executado a partir de despensa-backend. Depois rodar a suíte Playwright completa. Veja `estabilizacao-v1.md` para migrações e o plano de 14 etapas.

## Segredos e configuração

Nenhuma chave de API, senha ou credencial fica gravada neste repositório.
Todas as chaves (Google Gemini, conta de serviço do Google, etc.) ficam
guardadas exclusivamente nos **Secrets** de Edge Functions do painel do
Supabase. Cada função em `supabase/functions/*/index.ts` tem uma seção
"COMO CONFIGURAR" no final do arquivo, com o passo a passo completo.
