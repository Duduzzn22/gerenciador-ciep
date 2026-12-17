-- ============================================================================
-- DESPENSA DIGITAL — schema do banco de dados (Supabase / PostgreSQL)
-- ============================================================================
-- Como rodar: Supabase → seu projeto → SQL Editor → New query → cole este
-- arquivo inteiro → Run. Pode rodar de uma vez só, de cima a baixo.
--
-- O que este script cria:
--   1) Tabelas: profiles, categories, items, movements, audit_log, settings
--   2) Funções auxiliares (is_admin, my_area) usadas pelas regras de acesso
--   3) Um gatilho cria o perfil pendente e padrão para todo cadastro.
--      O primeiro administrador deve ser provisionado pelo responsável
--      pelo banco; os demais acessos são aprovados pela administração.
--   4) Row Level Security (RLS): as regras de quem pode ler/alterar cada
--      coisa passam a ser aplicadas pelo PRÓPRIO BANCO DE DADOS — não é
--      mais o navegador quem decide isso, é o servidor do Supabase. Isso
--      é a correção real do problema de segurança do modelo anterior.
--   5) Uma função (registrar_movimento) que registra entrada/saída de
--      forma segura e "atômica" — sem risco de duas pessoas registrando
--      ao mesmo tempo e uma sobrescrever a outra.
--   6) As categorias padrão já cadastradas (mesmas do app atual).
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1) TABELAS
-- ----------------------------------------------------------------------------

create extension if not exists pgcrypto;

-- Uma linha por pessoa que já tem login. O id é o MESMO id do login dela
-- (auth.users) — é assim que ligamos "quem está logado" a "quais são as
-- permissões dela".
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  role text not null default 'padrao' check (role in ('admin','padrao')),
  area text not null default 'cozinha' check (area in ('cozinha','limpeza','ambas')),
  approved boolean not null default false,
  created_at timestamptz not null default now()
);
comment on table public.profiles is 'Uma linha por pessoa cadastrada; papel (admin/padrao) e área (cozinha/limpeza/ambas) decidem o que ela pode fazer.';

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  area text not null check (area in ('cozinha','limpeza')),
  created_at timestamptz not null default now()
);

create table public.items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category_id uuid not null references public.categories(id),
  unit text not null default 'un',
  qty numeric not null default 0 check (qty >= 0),
  min numeric not null default 0 check (min >= 0),
  criado_por text,
  criado_em timestamptz not null default now(),
  ajustado_por text,
  ajustado_em timestamptz
);

-- item_id, who_id e estornado_por usam "on delete set null": remover um
-- produto ou uma pessoa NÃO pode travar (nem apagar) o histórico de
-- movimentações — o nome de quem fez a ação já fica salvo em "who_name"/
-- "estornado_por_nome" (texto puro), então a movimentação continua
-- mostrando "quem" mesmo que aquela pessoa seja removida depois. O item
-- em si vira "Item removido" na tela quando isso acontece (o frontend já
-- trata esse caso).
create table public.movements (
  id uuid primary key default gen_random_uuid(),
  item_id uuid references public.items(id) on delete set null,
  type text not null check (type in ('entrada','saida')),
  qty numeric not null check (qty > 0),
  unidade text not null,
  who_id uuid references public.profiles(id) on delete set null,
  who_name text not null,
  fornecedor text default '',
  motivo text default '',
  nota text default '',
  at timestamptz not null default now(),
  estornado boolean not null default false,
  estornado_por uuid references public.profiles(id) on delete set null,
  estornado_por_nome text,
  estornado_em timestamptz,
  -- Fica nulo até a movimentação ser levada com sucesso pro Mapa de
  -- Merenda (planilha); é assim que a tela de sincronização sabe quais
  -- movimentações de itens de Cozinha ainda estão pendentes.
  sincronizado_planilha_em timestamptz
);

create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('perfil','categoria','config','arquivamento','produto','ajuste')),
  descricao text not null,
  actor_id uuid references public.profiles(id) on delete set null,
  em timestamptz not null default now()
);

-- Mapeamento "produto do fornecedor" -> item do estoque, usado pela
-- importação automática de nota fiscal (foto da NF -> cadastro). Guarda,
-- por fornecedor (CNPJ) + código do produto na nota, qual item do estoque
-- corresponde e quantas unidades vêm em cada embalagem — assim a segunda
-- vez que aquele fornecedor manda aquele produto, o sistema já sabe.
create table public.fornecedor_produtos (
  id uuid primary key default gen_random_uuid(),
  fornecedor_cnpj text not null,
  fornecedor_nome text,
  cod_prod_nf text not null,
  descricao_nf text,
  item_id uuid references public.items(id) on delete set null,
  item_nome text,
  unidade_nf text,
  unidades_por_embalagem numeric not null default 1 check (unidades_por_embalagem > 0),
  criado_por text,
  criado_em timestamptz not null default now(),
  atualizado_por text,
  atualizado_em timestamptz,
  unique (fornecedor_cnpj, cod_prod_nf)
);
comment on table public.fornecedor_produtos is 'Mapeamento "produto do fornecedor" -> item do estoque, usado pela importação automática de nota fiscal.';

-- Pra cada item de Cozinha, qual linha ("Gênero") do Mapa de Merenda
-- (planilha Excel do Google Drive, prestação de contas mensal) ele
-- corresponde — usado pela sincronização automática de entrada/saída.
create table public.planilha_merenda_mapa (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null unique references public.items(id) on delete cascade,
  genero_planilha text not null,
  unidade_planilha text,
  criado_por text,
  criado_em timestamptz not null default now(),
  atualizado_por text,
  atualizado_em timestamptz
);
comment on table public.planilha_merenda_mapa is 'Pra cada item de Cozinha, qual linha ("Gênero") do Mapa de Merenda (planilha Excel) ele corresponde.';

-- Uma linha só, com as configurações gerais (equivalente ao que ficava
-- solto no JSON de estado do app antigo).
create table public.settings (
  id boolean primary key default true check (id),
  school_name text not null default 'Cozinha da escola',
  arquivo_meses int not null default 12 check (arquivo_meses >= 1),
  ultima_exportacao_em timestamptz
);
insert into public.settings (id) values (true);


-- ----------------------------------------------------------------------------
-- 2) FUNÇÕES AUXILIARES — usadas dentro das regras de segurança abaixo
-- ----------------------------------------------------------------------------

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and approved and role='admin');
$$;
comment on function public.is_admin() is 'true se quem está logado agora é administrador.';

create or replace function public.my_area()
returns text language sql stable security definer set search_path = '' as $$
 select area from public.profiles where id=auth.uid() and approved;
$$;
comment on function public.my_area() is 'área (cozinha/limpeza/ambas) de quem está logado agora.';


-- ----------------------------------------------------------------------------
-- 3) CRIAÇÃO AUTOMÁTICA DE PERFIL QUANDO ALGUÉM SE CADASTRA
-- ----------------------------------------------------------------------------
-- Quando uma pessoa cria a própria conta (e-mail + senha) na tela de login
-- do app, o Supabase Auth insere uma linha em auth.users. Este gatilho
-- reage a isso e cria a linha correspondente em public.profiles.
--
-- IMPORTANTE: quem decide se a pessoa vira "admin" ou "padrao" é ESTA
-- FUNÇÃO, rodando no servidor — nunca o que o navegador da pessoa manda.
-- Toda conta nova fica pendente; primeiro administrador provisionado pelo responsável pelo banco.

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare area_escolhida text;
begin
 area_escolhida:=coalesce(new.raw_user_meta_data->>'area','cozinha');
 if area_escolhida not in ('cozinha','limpeza') then area_escolhida:='cozinha'; end if;
 insert into public.profiles(id,name,role,area,approved)
 values(new.id,coalesce(nullif(trim(new.raw_user_meta_data->>'name'),''),split_part(new.email,'@',1),'Novo usuário'),'padrao',area_escolhida,false);
 return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- ----------------------------------------------------------------------------
-- 3b) PROTEÇÃO DO ÚLTIMO ADMINISTRADOR — agora garantida pelo banco
-- ----------------------------------------------------------------------------
-- No app anterior, "não deixar remover/rebaixar o único admin" era só uma
-- checagem no navegador (podia ser burlada). Agora é o próprio banco que
-- recusa a operação, não importa por onde ela chegue.

create or replace function public.proteger_ultimo_admin()
returns trigger language plpgsql security definer set search_path = '' as $$
declare total_admins int;
begin
 if auth.uid() is not null then
   if tg_op='UPDATE' and not public.is_admin() then
     if new.id is distinct from old.id or new.role is distinct from old.role
       or new.area is distinct from old.area or new.approved is distinct from old.approved
       or new.created_at is distinct from old.created_at then
       raise exception 'Somente administrador pode alterar permissões ou aprovar usuários';
     end if;
   end if;
   if old.approved and old.role='admin' then
     if tg_op='DELETE' or (tg_op='UPDATE' and (not new.approved or new.role<>'admin')) then
       perform pg_advisory_xact_lock(481729,4);
       select count(*) into total_admins from public.profiles where approved and role='admin';
       if total_admins<=1 then raise exception 'não é possível remover ou rebaixar o único administrador'; end if;
     end if;
   end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end;
$$;

create trigger proteger_ultimo_admin_trigger
  before update or delete on public.profiles
  for each row execute function public.proteger_ultimo_admin();


-- ----------------------------------------------------------------------------
-- 4) REGISTRAR MOVIMENTAÇÃO DE FORMA SEGURA E ATÔMICA
-- ----------------------------------------------------------------------------
-- Em vez do frontend calcular "quantidade nova = quantidade antiga +/- X"
-- e mandar o número pronto (arriscado se duas pessoas fizerem isso ao
-- mesmo tempo), o frontend chama esta função e é o BANCO quem calcula,
-- trava a linha certa (FOR UPDATE) e garante que não se perde nenhuma
-- movimentação por causa de uma corrida entre duas pessoas.

create or replace function public.registrar_movimento(
  p_item_id uuid,
  p_tipo text,
  p_qty numeric,
  p_unidade text,
  p_fornecedor text default '',
  p_motivo text default '',
  p_nota text default ''
)
returns public.movements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_area_item text;
  v_qty_atual numeric;
  v_unidade text;
  v_nova_qty numeric;
  v_nome text;
  v_role text;
  v_area_usuario text;
  v_mov public.movements;
begin
  if auth.uid() is null then raise exception 'Sessão não autenticada'; end if;
  select name, role, area into v_nome, v_role, v_area_usuario
    from public.profiles where id=auth.uid() and public.my_area() is not null;
  if not found then raise exception 'Perfil sem acesso'; end if;
  if p_tipo is null or p_tipo not in ('entrada','saida') then
    raise exception 'tipo de movimento inválido';
  end if;
  if p_qty is null or p_qty <= 0 or p_qty::text in ('NaN','Infinity','-Infinity') then
    raise exception 'quantidade precisa ser finita e maior que zero';
  end if;

  -- A trava de linha serializa entradas, saídas e ajustes concorrentes.
  select c.area, i.qty, i.unit into v_area_item, v_qty_atual, v_unidade
    from public.items i join public.categories c on c.id=i.category_id
    where i.id=p_item_id for update of i;
  if not found then raise exception 'item não encontrado'; end if;
  if (v_role='admin' or v_area_usuario='ambas' or v_area_item=v_area_usuario) is not true then
    raise exception 'sem permissão para esta área';
  end if;
  if p_unidade is distinct from v_unidade then
    raise exception 'Unidade diferente da cadastrada. Atualize o produto e tente novamente.';
  end if;
  if v_qty_atual::text in ('NaN','Infinity','-Infinity') then
    raise exception 'Saldo inválido; solicite conciliação administrativa';
  end if;

  if p_tipo='saida' and p_qty>v_qty_atual then
    raise exception 'Estoque insuficiente. Saldo disponível: % %.', v_qty_atual, v_unidade;
  end if;
  v_nova_qty := v_qty_atual + case when p_tipo='entrada' then p_qty else -p_qty end;
  if v_nova_qty::text in ('NaN','Infinity','-Infinity') or v_nova_qty<0 then
    raise exception 'Saldo resultante inválido';
  end if;

  update public.items set qty=v_nova_qty, ajustado_por=v_nome, ajustado_em=now()
    where id=p_item_id;
  insert into public.movements(item_id,type,qty,unidade,who_id,who_name,fornecedor,motivo,nota,at)
    values(p_item_id,p_tipo,p_qty,v_unidade,auth.uid(),coalesce(v_nome,'desconhecido'),
      p_fornecedor,p_motivo,p_nota,now())
    returning * into v_mov;
  return v_mov;
end;
$$;

-- Estorno de uma movimentação — também atômico e com o mesmo tipo de
-- checagem de permissão (área) feita no servidor.
create or replace function public.estornar_movimento(p_mov_id uuid)
returns public.movements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mov public.movements;
  v_item_id uuid;
  v_area_item text;
  v_qty_atual numeric;
  v_unidade text;
  v_nova_qty numeric;
  v_nome text;
  v_role text;
  v_area_usuario text;
begin
  if auth.uid() is null then raise exception 'Sessão não autenticada'; end if;
  select name, role, area into v_nome, v_role, v_area_usuario
    from public.profiles where id=auth.uid() and public.my_area() is not null;
  if not found then raise exception 'Perfil sem acesso'; end if;

  -- Trava primeiro o item, depois o movimento (ordem consistente com a
  -- alteração/exclusão do produto). Revalida o vínculo depois da trava.
  select item_id into v_item_id from public.movements where id=p_mov_id;
  if not found then raise exception 'movimentação não encontrada'; end if;
  if v_item_id is null then raise exception 'Não é possível estornar: produto removido'; end if;
  select c.area,i.qty,i.unit into v_area_item,v_qty_atual,v_unidade
    from public.items i join public.categories c on c.id=i.category_id
    where i.id=v_item_id for update of i;
  if not found then raise exception 'Não é possível estornar: produto removido'; end if;
  if (v_role='admin' or v_area_usuario='ambas' or v_area_item=v_area_usuario) is not true then
    raise exception 'sem permissão para esta área';
  end if;

  select * into v_mov from public.movements where id=p_mov_id for update;
  if not found then raise exception 'movimentação não encontrada'; end if;
  if v_mov.item_id is distinct from v_item_id then raise exception 'Produto alterado; atualize e tente novamente'; end if;
  if v_mov.estornado then raise exception 'movimentação já estornada'; end if;
  if v_mov.sincronizado_planilha_em is not null then
    raise exception 'Movimentação já sincronizada com Excel; solicite conciliação administrativa';
  end if;
  if v_mov.unidade is distinct from v_unidade then
    raise exception 'Unidade do produto mudou desde a movimentação; solicite conciliação administrativa';
  end if;
  if v_mov.qty::text in ('NaN','Infinity','-Infinity') or v_qty_atual::text in ('NaN','Infinity','-Infinity') then
    raise exception 'Saldo ou movimentação inválida; solicite conciliação administrativa';
  end if;

  -- Um saldo inicial importado depois do movimento já incorpora o passado.
  -- Estornar um movimento anterior alteraria esse saldo de forma incorreta.
  if exists (select 1 from public.estoque_inicial_planilha e
      where e.item_id=v_item_id and (e.ano*12+e.mes)>
        (extract(year from v_mov.at at time zone 'America/Sao_Paulo')::int*12+
         extract(month from v_mov.at at time zone 'America/Sao_Paulo')::int)) then
    raise exception 'Movimentação anterior ao saldo inicial importado; solicite conciliação administrativa';
  end if;

  v_nova_qty := v_qty_atual + case when v_mov.type='entrada' then -v_mov.qty else v_mov.qty end;
  if v_nova_qty<0 then
    raise exception 'Estoque insuficiente para estornar a entrada. Saldo disponível: % %.',v_qty_atual,v_unidade;
  end if;
  if v_nova_qty::text in ('NaN','Infinity','-Infinity') then raise exception 'Saldo resultante inválido'; end if;

  update public.items set qty=v_nova_qty,ajustado_por=v_nome,ajustado_em=now()
    where id=v_item_id;
  -- A proteção da etapa 02 impede estorno de movimentos reservados.
  -- Qualquer erro no UPDATE desfaz também a alteração de saldo acima.
  update public.movements set estornado=true,estornado_por=auth.uid(),estornado_por_nome=v_nome,estornado_em=now()
    where id=p_mov_id returning * into v_mov;
  return v_mov;
end;
$$;

-- Marca quando cada movimentação foi levada com sucesso pro Mapa de
-- Merenda (planilha). Movimentações não passam por UPDATE direto pra
-- ninguém (nem administrador) — sempre por uma função segura que confere
-- a regra antes de mexer, mesmo padrão de registrar_movimento/
-- estornar_movimento. Só marca a data (nunca mexe em quantidade, tipo
-- etc.) e só aceita movimentações que ainda não tinham sido marcadas.
create or replace function public.marcar_movimentos_sincronizados(p_ids uuid[])
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total int;
begin
  if not public.is_admin() then
    raise exception 'só um administrador pode confirmar a sincronização com a planilha';
  end if;

  update public.movements
    set sincronizado_planilha_em = now()
    where id = any(p_ids) and sincronizado_planilha_em is null;
  get diagnostics v_total = row_count;

  return v_total;
end;
$$;

-- Arquivamento: move para fora da tabela "movements" tudo que passou do
-- prazo (o frontend já exportou o CSV de backup antes de chamar isto).
-- Implementação não destrutiva definida na etapa 06 ao fim deste arquivo.



-- ----------------------------------------------------------------------------
-- 5) ROW LEVEL SECURITY — as regras de acesso valem para QUALQUER acesso
--    ao banco, não só pelo app (inclusive se alguém tentar acessar direto
--    pela API REST do Supabase).
-- ----------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.items enable row level security;
alter table public.movements enable row level security;
alter table public.audit_log enable row level security;
alter table public.settings enable row level security;
alter table public.fornecedor_produtos enable row level security;
alter table public.planilha_merenda_mapa enable row level security;

-- profiles: todo mundo logado pode VER a lista (precisa pra mostrar nomes
-- nas movimentações); só admin pode alterar o papel/área de alguém; a
-- própria pessoa pode alterar seu nome; só admin apaga (e o gatilho da
-- seção 3b impede apagar o último admin).
create policy "profiles_select_authenticated" on public.profiles
  for select using (auth.role() = 'authenticated');

create policy "profiles_update_admin_ou_proprio_nome" on public.profiles
  for update using (public.is_admin() or id = auth.uid())
  with check (
    public.is_admin()
    or (id = auth.uid() and role = (select role from public.profiles where id = auth.uid())
        and area = (select area from public.profiles where id = auth.uid()))
  );

create policy "profiles_delete_admin" on public.profiles
  for delete using (public.is_admin());

-- categories: todo mundo logado lê; só admin cadastra/edita/remove.
create policy "categories_select_authenticated" on public.categories
  for select using (auth.role() = 'authenticated');
create policy "categories_write_admin" on public.categories
  for insert with check (public.is_admin());
create policy "categories_update_admin" on public.categories
  for update using (public.is_admin());
create policy "categories_delete_admin" on public.categories
  for delete using (public.is_admin());

-- items: só vê quem tem acesso à área da categoria do item (ou admin, que
-- vê tudo); só admin cadastra/remove item; ajustar quantidade/mínimo é
-- permitido a qualquer pessoa da área certa (não precisa ser admin).
create policy "items_select_por_area" on public.items
  for select using (
    public.is_admin()
    or public.my_area() = 'ambas'
    or exists (select 1 from public.categories c where c.id = items.category_id and c.area = public.my_area())
  );
create policy "items_insert_admin" on public.items
  for insert with check (public.is_admin());
create policy "items_update_por_area" on public.items
  for update using (
    public.is_admin()
    or public.my_area() = 'ambas'
    or exists (select 1 from public.categories c where c.id = items.category_id and c.area = public.my_area())
  );
create policy "items_delete_admin" on public.items
  for delete using (public.is_admin());

-- movements: só vê (e insere/estorna, via função) quem tem acesso à área
-- do item relacionado, ou admin. Inserção/estorno diretos por UPDATE/INSERT
-- de linha NÃO são liberados — só através das funções registrar_movimento
-- e estornar_movimento acima, que já conferem a área.
create policy "movements_select_por_area" on public.movements
  for select using (
    public.is_admin()
    or public.my_area() = 'ambas'
    or exists (
      select 1 from public.items i join public.categories c on c.id = i.category_id
      where i.id = movements.item_id and c.area = public.my_area()
    )
  );

-- audit_log: só admin lê (é uma trilha administrativa). Qualquer pessoa
-- logada pode inserir um registro (o app grava um a cada ação
-- administrativa relevante), mas só em nome de si mesma — o "actor_id"
-- tem que ser obrigatoriamente o próprio auth.uid(), então não dá pra
-- inserir um registro fingindo ser outra pessoa. O texto em si
-- ("descricao") continua sendo de boa-fé, como no app anterior — não é
-- uma trilha à prova de adulteração, mas agora pelo menos a AUTORIA de
-- cada linha é garantida de verdade pelo login.
create policy "audit_log_select_admin" on public.audit_log
  for select using (public.is_admin());
-- Inserção pelo cliente proibida; auditoria estruturada na etapa 07.

-- settings: todo mundo logado lê (precisa saber o prazo de arquivamento
-- etc.); só admin altera.
create policy "settings_select_authenticated" on public.settings
  for select using (auth.role() = 'authenticated');
create policy "settings_update_admin" on public.settings
  for update using (public.is_admin());

-- fornecedor_produtos: só administrador mexe (dado operacional de apoio à
-- importação de nota fiscal, não algo que precisa aparecer no dia a dia de
-- quem só registra entrada/saída).
create policy "fornecedor_produtos_select_admin" on public.fornecedor_produtos
  for select using (public.is_admin());
create policy "fornecedor_produtos_insert_admin" on public.fornecedor_produtos
  for insert with check (public.is_admin());
create policy "fornecedor_produtos_update_admin" on public.fornecedor_produtos
  for update using (public.is_admin());
create policy "fornecedor_produtos_delete_admin" on public.fornecedor_produtos
  for delete using (public.is_admin());

-- planilha_merenda_mapa: só administrador mexe (mesma razão de
-- fornecedor_produtos — dado operacional de apoio, não algo do dia a dia).
create policy "planilha_merenda_mapa_select_admin" on public.planilha_merenda_mapa
  for select using (public.is_admin());
create policy "planilha_merenda_mapa_insert_admin" on public.planilha_merenda_mapa
  for insert with check (public.is_admin());
create policy "planilha_merenda_mapa_update_admin" on public.planilha_merenda_mapa
  for update using (public.is_admin());
create policy "planilha_merenda_mapa_delete_admin" on public.planilha_merenda_mapa
  for delete using (public.is_admin());


-- ----------------------------------------------------------------------------
-- 6) CATEGORIAS PADRÃO (as mesmas do app atual)
-- ----------------------------------------------------------------------------

insert into public.categories (nome, area) values
  ('Grãos e Cereais', 'cozinha'),
  ('Óleos e Temperos', 'cozinha'),
  ('Laticínios', 'cozinha'),
  ('Enlatados e Conservas', 'cozinha'),
  ('Hortifrúti', 'cozinha'),
  ('Açougue', 'cozinha'),
  ('Padaria', 'cozinha'),
  ('Limpeza', 'limpeza'),
  ('Descartáveis', 'limpeza')
on conflict (nome) do nothing;

-- ============================================================================
-- FIM. Depois de rodar este script:
--   1) Vá em Authentication → Providers e confirme que "Email" está ativado
--      (vem ativado por padrão).
--   2) Vá em Authentication → URL Configuration e adicione a URL do app
--      publicado em "Redirect URLs" (eu te aviso essa URL quando publicar
--      a nova versão do frontend).
--   3) A primeira pessoa a criar uma conta pelo app vira administradora
--      automaticamente — combine com a escola quem deve ser essa pessoa
--      antes de divulgar o link pra todo mundo.
-- ============================================================================


-- -----------------------------------------------------------------------------
-- IMPORTAÇÃO DO ESTOQUE INICIAL A PARTIR DO MÊS ANTERIOR
-- -----------------------------------------------------------------------------
-- Importação do ESTOQUE FINAL da planilha do mês anterior como
-- ESTOQUE INICIAL do mês atual na Despensa Digital.
--
-- A importação NÃO cria movimentação de "entrada", porque estoque inicial
-- é saldo carregado do mês anterior. Se já existirem movimentações no mês
-- atual, a função recalcula:
--   estoque atual = estoque inicial importado + entradas - saídas
-- preservando tudo que já foi registrado no app.
--
-- Seguro rodar mais de uma vez.

create table if not exists public.estoque_inicial_planilha (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id) on delete cascade,
  ano int not null check (ano between 2020 and 2100),
  mes int not null check (mes between 1 and 12),
  quantidade numeric not null check (quantidade >= 0),
  genero_planilha text,
  arquivo_origem text,
  importado_por text,
  importado_em timestamptz not null default now(),
  atualizado_em timestamptz,
  unique (item_id, ano, mes)
);

comment on table public.estoque_inicial_planilha is
  'Saldo inicial mensal importado da coluna Estoque Final da aba MENSAL do mês anterior.';

alter table public.estoque_inicial_planilha enable row level security;

drop policy if exists "estoque_inicial_planilha_select_admin" on public.estoque_inicial_planilha;
create policy "estoque_inicial_planilha_select_admin" on public.estoque_inicial_planilha
  for select using (public.is_admin());

drop policy if exists "estoque_inicial_planilha_insert_admin" on public.estoque_inicial_planilha;
create policy "estoque_inicial_planilha_insert_admin" on public.estoque_inicial_planilha
  for insert with check (public.is_admin());

drop policy if exists "estoque_inicial_planilha_update_admin" on public.estoque_inicial_planilha;
create policy "estoque_inicial_planilha_update_admin" on public.estoque_inicial_planilha
  for update using (public.is_admin());

drop policy if exists "estoque_inicial_planilha_delete_admin" on public.estoque_inicial_planilha;
create policy "estoque_inicial_planilha_delete_admin" on public.estoque_inicial_planilha
  for delete using (public.is_admin());

-- V3: saldo inicial + movimentações líquidas do mês; mantém cadastro automático.
create or replace function public.aplicar_estoque_inicial_planilha(
  p_ano int,
  p_mes int,
  p_arquivo text,
  p_itens jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nome_admin text;
  v_categoria_merenda uuid;
  v_categoria_area text;
  v_item jsonb;
  v_item_id uuid;
  v_item_nome text;
  v_nome_planilha text;
  v_genero text;
  v_unidade_raw text;
  v_unidade text;
  v_qtd numeric;
  v_importado_anterior numeric;
  v_inicio timestamptz;
  v_fim timestamptz;
  v_saldo_mov numeric;
  v_esperado numeric;
  v_seen uuid[] := '{}'::uuid[];
  v_qty_antes numeric;
  v_qty_depois numeric;
  v_criado boolean;
  v_criados int := 0;
  v_atualizados int := 0;
  v_resultados jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'só um administrador pode importar o estoque inicial';
  end if;
  if p_ano is null or p_ano < 2020 or p_ano > 2100 or p_mes is null or p_mes < 1 or p_mes > 12 then
    raise exception 'ano/mês inválidos';
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'nenhum item válido foi enviado';
  end if;

  -- Estoque atual é global: não permita que uma importação histórica o altere.
  v_inicio := make_timestamptz(p_ano, p_mes, 1, 0, 0, 0, 'America/Sao_Paulo');
  v_fim := ((v_inicio at time zone 'America/Sao_Paulo') + interval '1 month') at time zone 'America/Sao_Paulo';
  if now() < v_inicio or now() >= v_fim then
    raise exception 'só é permitido importar o estoque inicial do mês atual';
  end if;

  -- Serializa importações (inclusive cadastro de produtos que ainda não existem).
  perform pg_advisory_xact_lock(481729, 1);
  select name into v_nome_admin from public.profiles where id = auth.uid();

  -- Categoria padrão para itens novos vindos do Mapa de Merenda.
  insert into public.categories (nome, area)
  values ('Merenda', 'cozinha')
  on conflict (nome) do nothing;

  select id, area into v_categoria_merenda, v_categoria_area
  from public.categories
  where nome = 'Merenda'
  limit 1;

  if v_categoria_merenda is null or v_categoria_area <> 'cozinha' then
    raise exception 'não foi possível preparar a categoria "Merenda" na área Cozinha';
  end if;

  for v_item in select value from jsonb_array_elements(p_itens)
  loop
    v_item_id := null;
    v_criado := false;

    begin
      if nullif(v_item->>'item_id','') is not null then
        v_item_id := (v_item->>'item_id')::uuid;
      end if;
      v_qtd := (v_item->>'estoque_inicial')::numeric;
      v_esperado := nullif(v_item->>'qty_esperada','')::numeric;
      v_nome_planilha := nullif(trim(v_item->>'nome_produto'), '');
      v_genero := coalesce(nullif(trim(v_item->>'genero_planilha'), ''), v_nome_planilha);
      v_unidade_raw := coalesce(nullif(trim(v_item->>'unidade_planilha'), ''), 'Unid.');
    exception when others then
      raise exception 'item da importação possui formato inválido';
    end;

    if v_qtd is null or v_qtd <= 0 or v_qtd::text in ('NaN','Infinity','-Infinity') or v_nome_planilha is null then
      raise exception 'saldo inicial ou nome inválido na importação';
    end if;

    -- Mantém nomes de unidade simples e compatíveis com o app.
    case lower(v_unidade_raw)
      when 'kg' then v_unidade := 'Kg';
      when 'quilo' then v_unidade := 'Kg';
      when 'quilos' then v_unidade := 'Kg';
      when 'unid' then v_unidade := 'Unid.';
      when 'unid.' then v_unidade := 'Unid.';
      when 'und' then v_unidade := 'Unid.';
      when 'un' then v_unidade := 'Unid.';
      when 'pct' then v_unidade := 'PCT';
      when 'pct.' then v_unidade := 'PCT';
      when 'pacote' then v_unidade := 'PCT';
      when 'l' then v_unidade := 'L';
      when 'lt' then v_unidade := 'L';
      when 'litro' then v_unidade := 'L';
      else v_unidade := v_unidade_raw;
    end case;

    -- 1) Se veio um item_id do frontend, confirma que é item de Cozinha.
    if v_item_id is not null then
      select i.name, i.qty into v_item_nome, v_qty_antes
      from public.items i
      join public.categories c on c.id = i.category_id
      where i.id = v_item_id and c.area = 'cozinha'
      for update of i;

      if not found then
        raise exception 'produto de Cozinha não encontrado: %', v_item_id;
      end if;
    end if;

    -- 2) Se não veio item_id, tenta achar pelo nome (case-insensitive).
    if v_item_id is null then
      select i.id, i.name, i.qty
      into v_item_id, v_item_nome, v_qty_antes
      from public.items i
      join public.categories c on c.id = i.category_id
      where c.area = 'cozinha'
        and lower(trim(i.name)) = lower(trim(v_nome_planilha))
      order by i.criado_em nulls last, i.id
      limit 1
      for update of i;
    end if;

    -- 3) Ainda não existe: cadastra automaticamente.
    if v_item_id is null then
      insert into public.items
        (name, category_id, unit, qty, min, criado_por, criado_em, ajustado_por, ajustado_em)
      values
        (v_nome_planilha, v_categoria_merenda, v_unidade, 0, 0, coalesce(v_nome_admin,'Admin'), now(), coalesce(v_nome_admin,'Admin'), now())
      returning id, name, qty into v_item_id, v_item_nome, v_qty_antes;

      v_criado := true;
      v_criados := v_criados + 1;
    else
      v_atualizados := v_atualizados + 1;
    end if;

    if v_item_id = any(v_seen) then
      raise exception 'produto repetido na importação: %', v_item_nome;
    end if;
    v_seen := array_append(v_seen, v_item_id);

    if v_esperado is not null and v_qty_antes <> v_esperado then
      raise exception 'estoque de % mudou desde a conferência; releia a planilha', v_item_nome;
    end if;

    -- Quanto deste saldo já foi importado neste mês? (apenas para auditoria)
    select quantidade into v_importado_anterior
    from public.estoque_inicial_planilha
    where item_id = v_item_id and ano = p_ano and mes = p_mes;

    v_importado_anterior := coalesce(v_importado_anterior, 0);
    -- O saldo anterior já pertence à base mensal. Não o some ao saldo global.
    select coalesce(sum(case when m.type = 'entrada' then m.qty else -m.qty end), 0)
      into v_saldo_mov
    from public.movements m
    where m.item_id = v_item_id and not m.estornado
      and m.at >= v_inicio and m.at < v_fim;

    v_qty_depois := v_qtd + v_saldo_mov;
    if v_qty_depois < 0 then
      raise exception 'saldo recalculado negativo para %; confira a planilha e as movimentações', v_item_nome;
    end if;

    update public.items
      set qty = v_qty_depois,
          unit = case when v_criado then v_unidade else unit end,
          ajustado_por = coalesce(v_nome_admin,'Admin'),
          ajustado_em = now()
      where id = v_item_id
      returning qty into v_qty_depois;

    insert into public.estoque_inicial_planilha
      (item_id, ano, mes, quantidade, genero_planilha, arquivo_origem, importado_por, importado_em, atualizado_em)
    values
      (v_item_id, p_ano, p_mes, v_qtd, v_genero, coalesce(p_arquivo,''), coalesce(v_nome_admin,'Admin'), now(), now())
    on conflict (item_id, ano, mes) do update
      set quantidade = excluded.quantidade,
          genero_planilha = excluded.genero_planilha,
          arquivo_origem = excluded.arquivo_origem,
          importado_por = excluded.importado_por,
          atualizado_em = now();

    -- Já deixa o produto mapeado para as sincronizações futuras.
    if v_genero is not null then
      insert into public.planilha_merenda_mapa
        (item_id, genero_planilha, unidade_planilha, criado_por, criado_em, atualizado_por, atualizado_em)
      values
        (v_item_id, v_genero, v_unidade_raw, coalesce(v_nome_admin,'Admin'), now(), coalesce(v_nome_admin,'Admin'), now())
      on conflict (item_id) do update
        set genero_planilha = excluded.genero_planilha,
            unidade_planilha = excluded.unidade_planilha,
            atualizado_por = excluded.atualizado_por,
            atualizado_em = now();
    end if;

    v_resultados := v_resultados || jsonb_build_array(jsonb_build_object(
      'item_id', v_item_id,
      'item_nome', v_item_nome,
      'criado', v_criado,
      'estoque_planilha', v_qtd,
      'ja_importado_antes', v_importado_anterior,
      'delta_aplicado', v_qty_depois - v_qty_antes,
      'movimentacao_liquida_mes', v_saldo_mov,
      'estoque_antes', v_qty_antes,
      'estoque_depois', v_qty_depois
    ));
  end loop;

  insert into public.audit_log (tipo, descricao, actor_id, em)
  values (
    'ajuste',
    coalesce(v_nome_admin,'Admin') || ' importou estoque do Mapa de Merenda de ' ||
      lpad(p_mes::text,2,'0') || '/' || p_ano || ' a partir de "' ||
      coalesce(p_arquivo,'planilha') || '" — ' || v_atualizados ||
      ' produto(s) existente(s) atualizado(s) e ' || v_criados ||
      ' produto(s) novo(s) criado(s).',
    auth.uid(),
    now()
  );

  return jsonb_build_object(
    'ok', true,
    'atualizados', v_atualizados,
    'criados', v_criados,
    'ano', p_ano,
    'mes', p_mes,
    'arquivo', p_arquivo,
    'itens', v_resultados
  );
end;
$$;

revoke execute on function public.aplicar_estoque_inicial_planilha(int,int,text,jsonb) from public;
grant execute on function public.aplicar_estoque_inicial_planilha(int,int,text,jsonb) to authenticated;
-- Supabase pode conceder EXECUTE diretamente ao papel anon por padrão.
-- Revogar PUBLIC não remove uma concessão direta.
do $$ begin
  if exists(select 1 from pg_roles where rolname='anon') then
    execute 'revoke execute on function public.aplicar_estoque_inicial_planilha(int,int,text,jsonb) from anon';
  end if;
end $$;

-- V2: sincronização por competência, reserva durável e confirmação pelo servidor.
-- Não há transação distribuída entre PostgreSQL e Google Drive. Se o upload
-- ficar incerto, a reserva permanece bloqueada até verificação do arquivo.
create table if not exists public.sync_merenda_lotes (
  id uuid primary key default gen_random_uuid(),
  ano int not null check (ano between 2020 and 2100),
  mes int not null check (mes between 1 and 12),
  arquivo_id text not null,
  actor_id uuid not null,
  estado text not null default 'reservado' check (estado in ('reservado','preparado','concluido','cancelado')),
  mov_ids uuid[] not null,
  itens jsonb not null,
  ids_aplicados uuid[] not null default '{}',
  hash_antes text,
  hash_depois text,
  criado_em timestamptz not null default now(),
  concluido_em timestamptz
);
alter table public.sync_merenda_lotes enable row level security;
revoke all on public.sync_merenda_lotes from public, authenticated;
-- Uma operação de escrita por vez, inclusive em competências diferentes.
create unique index if not exists sync_merenda_um_lote_ativo
  on public.sync_merenda_lotes ((true)) where estado in ('reservado','preparado');

create or replace function public.reservar_sync_merenda(p_ano int,p_mes int,p_arquivo_id text,p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  inicio timestamptz;
  fim timestamptz;
  ids uuid[];
  dados jsonb;
  lote public.sync_merenda_lotes;
begin
  if not exists (select 1 from public.profiles where id=p_actor and role='admin' and approved) then
    raise exception 'Administrador necessário';
  end if;
  if p_ano is null or p_ano not between 2020 and 2100 or p_mes is null or p_mes not between 1 and 12 or nullif(p_arquivo_id,'') is null then
    raise exception 'Competência ou arquivo inválido';
  end if;
  inicio := make_timestamptz(p_ano,p_mes,1,0,0,0,'America/Sao_Paulo');
  fim := ((inicio at time zone 'America/Sao_Paulo') + interval '1 month') at time zone 'America/Sao_Paulo';
  perform pg_advisory_xact_lock(481729,2);
  if exists (select 1 from public.sync_merenda_lotes where estado in ('reservado','preparado')) then
    raise exception 'Existe um lote de sincronização em aberto. Use Verificar lote em aberto antes de tentar novamente.';
  end if;
  -- Bloqueia os movimentos antes de materializar o lote. Dados vêm do banco,
  -- não de totais ou identificadores enviados pelo navegador.
  with escolhidos as materialized (
    select m.id,m.item_id,m.type,m.qty,mp.genero_planilha
    from public.movements m join public.items i on i.id=m.item_id
    join public.categories c on c.id=i.category_id
    join public.planilha_merenda_mapa mp on mp.item_id=i.id
    where c.area='cozinha' and not m.estornado and m.sincronizado_planilha_em is null
      and m.at>=inicio and m.at<fim and btrim(mp.genero_planilha)<>''
    order by m.at,m.id limit 500 for update of m
  ), grupos as (
    select genero_planilha,
      coalesce(sum(qty) filter(where type='entrada'),0) entrada_total,
      coalesce(sum(qty) filter(where type='saida'),0) saida_total,
      array_agg(id order by id) mov_ids
    from escolhidos group by genero_planilha
  )
  select coalesce((select array_agg(id order by id) from escolhidos),'{}'::uuid[]),
         coalesce((select jsonb_agg(to_jsonb(g)) from grupos g),'[]'::jsonb)
  into ids,dados;
  if cardinality(ids)=0 then return null; end if;
  insert into public.sync_merenda_lotes(ano,mes,arquivo_id,actor_id,mov_ids,itens)
    values(p_ano,p_mes,p_arquivo_id,p_actor,ids,dados) returning * into lote;
  return to_jsonb(lote);
end $$;

create or replace function public.preparar_sync_merenda(p_lote uuid,p_ids uuid[],p_hash_antes text,p_hash_depois text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_ids is null or cardinality(p_ids)=0 or p_hash_antes is null or p_hash_depois is null
    or p_hash_antes !~ '^[a-f0-9]{64}$' or p_hash_depois !~ '^[a-f0-9]{64}$' then
    raise exception 'Resultado de sincronização inválido';
  end if;
  update public.sync_merenda_lotes set estado='preparado',ids_aplicados=p_ids,
    hash_antes=p_hash_antes,hash_depois=p_hash_depois
    where id=p_lote and estado='reservado' and p_ids <@ mov_ids;
  if not found then raise exception 'Reserva inválida para preparar'; end if;
end $$;

create or replace function public.finalizar_sync_merenda(p_lote uuid,p_hash text)
returns int language plpgsql security definer set search_path = '' as $$
declare lote public.sync_merenda_lotes; total int;
begin
  select * into lote from public.sync_merenda_lotes where id=p_lote for update;
  if not found or p_hash is null or lote.hash_depois is distinct from p_hash then
    raise exception 'Arquivo não corresponde ao lote';
  end if;
  if lote.estado='concluido' then return cardinality(lote.ids_aplicados); end if;
  if lote.estado<>'preparado' then raise exception 'Lote não preparado'; end if;
  update public.movements set sincronizado_planilha_em=now()
    where id=any(lote.ids_aplicados) and not estornado and sincronizado_planilha_em is null;
  get diagnostics total=row_count;
  if total<>cardinality(lote.ids_aplicados) then raise exception 'Movimentações divergentes; conciliação necessária'; end if;
  update public.sync_merenda_lotes set estado='concluido',concluido_em=now() where id=p_lote;
  return total;
end $$;

create or replace function public.cancelar_reserva_sync_merenda(p_lote uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  -- Só antes de preparar o upload. Nunca desbloqueia uma escrita incerta.
  update public.sync_merenda_lotes set estado='cancelado',concluido_em=now()
    where id=p_lote and estado='reservado';
end $$;

create or replace function public.proteger_movimento_sync_merenda()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op='UPDATE' then
    if new.item_id is not distinct from old.item_id and new.type=old.type
       and new.qty=old.qty and new.at=old.at and new.estornado=old.estornado
       and new.unidade=old.unidade then return new; end if;
  end if;
  if exists(select 1 from public.sync_merenda_lotes
      where estado in ('reservado','preparado') and old.id=any(mov_ids)) then
    raise exception 'Movimentação reservada para sincronização; conclua ou concilie o lote primeiro';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists proteger_movimento_sync_merenda on public.movements;
create trigger proteger_movimento_sync_merenda before update or delete on public.movements
  for each row execute function public.proteger_movimento_sync_merenda();

-- Desativa o caminho legado do navegador: só o servidor confirma gravações.
create or replace function public.marcar_movimentos_sincronizados(p_ids uuid[])
returns int language plpgsql security definer set search_path = '' as $$
begin raise exception 'Sincronização deve ser confirmada pelo servidor'; end $$;

revoke execute on function public.marcar_movimentos_sincronizados(uuid[]) from public, authenticated;
revoke execute on function public.reservar_sync_merenda(int,int,text,uuid) from public, authenticated;
revoke execute on function public.preparar_sync_merenda(uuid,uuid[],text,text) from public, authenticated;
revoke execute on function public.finalizar_sync_merenda(uuid,text) from public, authenticated;
revoke execute on function public.cancelar_reserva_sync_merenda(uuid) from public, authenticated;
revoke execute on function public.proteger_movimento_sync_merenda() from public, authenticated;
-- O stub PostgreSQL local pode não ter o papel service_role.
do $$ begin
  if exists(select 1 from pg_roles where rolname='anon') then
    execute 'revoke all on public.sync_merenda_lotes from anon';
    execute 'revoke execute on function public.marcar_movimentos_sincronizados(uuid[]), public.reservar_sync_merenda(int,int,text,uuid), public.preparar_sync_merenda(uuid,uuid[],text,text), public.finalizar_sync_merenda(uuid,text), public.cancelar_reserva_sync_merenda(uuid), public.proteger_movimento_sync_merenda() from anon';
  end if;
  if exists(select 1 from pg_roles where rolname='service_role') then
    execute 'grant select on public.sync_merenda_lotes to service_role';
    execute 'grant execute on function public.reservar_sync_merenda(int,int,text,uuid), public.preparar_sync_merenda(uuid,uuid[],text,text), public.finalizar_sync_merenda(uuid,text), public.cancelar_reserva_sync_merenda(uuid) to service_role';
  end if;
end $$;

-- Etapa 03: restringe RPCs de movimentação a usuários autenticados.
revoke execute on function public.registrar_movimento(uuid,text,numeric,text,text,text,text), public.estornar_movimento(uuid) from public;
grant execute on function public.registrar_movimento(uuid,text,numeric,text,text,text,text), public.estornar_movimento(uuid) to authenticated;
do $$ begin
  if exists(select 1 from pg_roles where rolname='anon') then
    execute 'revoke execute on function public.registrar_movimento(uuid,text,numeric,text,text,text,text), public.estornar_movimento(uuid) from anon';
  end if;
end $$;

-- Etapa 04: preserva usuários legados; novos cadastros sempre pendentes.
alter table public.profiles add column if not exists approved boolean not null default true;
alter table public.profiles alter column approved set default false;
do $$ begin
 if not exists(select 1 from pg_constraint where conrelid='public.profiles'::regclass and conname='profiles_pending_not_admin') then
  alter table public.profiles add constraint profiles_pending_not_admin check(approved or role='padrao');
 end if;
end $$;

create or replace function public.is_approved()
returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and approved);
$$;
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and approved and role='admin');
$$;
create or replace function public.my_area()
returns text language sql stable security definer set search_path = '' as $$
 select area from public.profiles where id=auth.uid() and approved;
$$;
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare area_escolhida text;
begin
 area_escolhida:=coalesce(new.raw_user_meta_data->>'area','cozinha');
 if area_escolhida not in ('cozinha','limpeza') then area_escolhida:='cozinha'; end if;
 insert into public.profiles(id,name,role,area,approved)
 values(new.id,coalesce(nullif(trim(new.raw_user_meta_data->>'name'),''),split_part(new.email,'@',1),'Novo usuário'),'padrao',area_escolhida,false);
 return new;
end;
$$;
create or replace function public.proteger_ultimo_admin()
returns trigger language plpgsql security definer set search_path = '' as $$
declare total_admins int;
begin
 if auth.uid() is not null then
   if tg_op='UPDATE' and not public.is_admin() then
     if new.id is distinct from old.id or new.role is distinct from old.role
       or new.area is distinct from old.area or new.approved is distinct from old.approved
       or new.created_at is distinct from old.created_at then
       raise exception 'Somente administrador pode alterar permissões ou aprovar usuários';
     end if;
   end if;
   if old.approved and old.role='admin' then
     if tg_op='DELETE' or (tg_op='UPDATE' and (not new.approved or new.role<>'admin')) then
       perform pg_advisory_xact_lock(481729,4);
       select count(*) into total_admins from public.profiles where approved and role='admin';
       if total_admins<=1 then raise exception 'não é possível remover ou rebaixar o único administrador'; end if;
     end if;
   end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end;
$$;
drop policy if exists profiles_select_authenticated on public.profiles;
create policy profiles_select_authenticated on public.profiles for select to authenticated
 using(id=auth.uid() or public.is_admin() or (public.is_approved() and approved));
drop policy if exists profiles_update_admin_ou_proprio_nome on public.profiles;
create policy profiles_update_admin_ou_proprio_nome on public.profiles for update to authenticated
 using(public.is_admin() or (id=auth.uid() and public.is_approved()))
 with check(public.is_admin() or (id=auth.uid() and public.is_approved()));
-- Restrições adicionais impedem que políticas permissivas antigas liberem dados.
drop policy if exists profiles_gate_select on public.profiles;
create policy profiles_gate_select on public.profiles as restrictive for select to authenticated
 using(id=auth.uid() or public.is_admin() or (public.is_approved() and approved));
drop policy if exists profiles_gate_update on public.profiles;
create policy profiles_gate_update on public.profiles as restrictive for update to authenticated
 using(public.is_admin() or (id=auth.uid() and public.is_approved()))
 with check(public.is_admin() or (id=auth.uid() and public.is_approved()));
drop policy if exists profiles_gate_delete on public.profiles;
create policy profiles_gate_delete on public.profiles as restrictive for delete to authenticated using(public.is_admin());
drop policy if exists profiles_gate_insert on public.profiles;
create policy profiles_gate_insert on public.profiles as restrictive for insert to authenticated with check(false);
do $$
declare t text;
begin
 foreach t in array array['categories','units','items','movements','audit_log','settings','fornecedor_produtos','planilha_merenda_mapa','estoque_inicial_planilha','sync_merenda_lotes'] loop
  if to_regclass('public.'||t) is not null then
   execute format('drop policy if exists approved_access_gate on public.%I',t);
   execute format('create policy approved_access_gate on public.%I as restrictive for all to authenticated using(public.is_approved()) with check(public.is_approved())',t);
  end if;
 end loop;
end $$;
create or replace function public.auditar_aprovacao_perfil()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if old.approved is distinct from new.approved then
  insert into public.audit_log(tipo,descricao,actor_id)
  values('perfil',case when new.approved then 'Acesso aprovado: ' else 'Acesso revogado: ' end
    ||new.name||' ['||new.id::text||'] — '||new.role||' / '||new.area,auth.uid());
 end if;
 return new;
end;
$$;
drop trigger if exists auditar_aprovacao_perfil_trigger on public.profiles;
create trigger auditar_aprovacao_perfil_trigger after update on public.profiles for each row execute function public.auditar_aprovacao_perfil();
revoke execute on function public.is_approved(),public.is_admin(),public.my_area() from public;
grant execute on function public.is_approved(),public.is_admin(),public.my_area() to authenticated;
revoke execute on function public.handle_new_user(),public.proteger_ultimo_admin(),public.auditar_aprovacao_perfil() from public,authenticated;
do $$ begin
 if exists(select 1 from pg_roles where rolname='anon') then
  execute 'revoke execute on function public.is_approved(),public.is_admin(),public.my_area(),public.handle_new_user(),public.proteger_ultimo_admin(),public.auditar_aprovacao_perfil() from anon';
 end if;
end $$;

-- Etapa 05 — registro permanente de NF-e/NFC-e e lançamento atômico.
create table if not exists public.notas_fiscais_importadas (
 id uuid primary key default gen_random_uuid(),
 chave text not null unique check(chave ~ '^[0-9]{44}$'),
 fornecedor_cnpj text not null,
 fornecedor_nome text not null,
 modelo text not null,
 serie text not null,
 numero text not null,
 data_emissao date,
 actor_id uuid references public.profiles(id) on delete set null,
 importado_em timestamptz not null default now(),
 resultado jsonb not null default '[]'::jsonb,
 unique(fornecedor_cnpj,modelo,serie,numero)
);
alter table public.notas_fiscais_importadas enable row level security;
revoke all on public.notas_fiscais_importadas from public,authenticated;
grant select on public.notas_fiscais_importadas to authenticated;
drop policy if exists notas_fiscais_admin_select on public.notas_fiscais_importadas;
create policy notas_fiscais_admin_select on public.notas_fiscais_importadas for select to authenticated using(public.is_admin());

create or replace function public.importar_nota_fiscal(p_nota jsonb,p_itens jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 chave_nf text; cnpj text; modelo_nf text; serie_nf text; numero_nf text;
 fornecedor text; emissao date; ator text; nota_id uuid; existente public.notas_fiscais_importadas;
 linha jsonb; produto public.items; movimento public.movements;
 produto_id uuid; cat_id uuid; nome_prod text; unidade text; codigo text;
 qtd numeric; qtd_nf numeric; minimo numeric; fator numeric;
 total int:=0; resultados jsonb:='[]'::jsonb; codigos text[]:='{}';
 soma int:=0; peso int:=2; dv int; pos int; duplicados int;
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Somente administrador aprovado pode importar nota fiscal'; end if;
 select name into ator from public.profiles where id=auth.uid();
 if jsonb_typeof(p_nota) is distinct from 'object' or jsonb_typeof(p_itens) is distinct from 'array' then raise exception 'Dados da nota inválidos'; end if;
 if jsonb_array_length(p_itens) not between 1 and 500 then raise exception 'Informe de 1 a 500 itens em uma única nota'; end if;
 -- Aceita apenas dígitos ou formatação com espaços/hífens/pontos.
 if coalesce(p_nota->>'chave','') !~ '^[0-9 .-]+$' then raise exception 'Informe a chave de acesso de 44 dígitos'; end if;
 chave_nf:=regexp_replace(p_nota->>'chave','[^0-9]','','g');
 if length(chave_nf)<>44 then raise exception 'Informe a chave de acesso de 44 dígitos'; end if;
 for pos in reverse 43..1 loop
   soma:=soma+substring(chave_nf,pos,1)::int*peso;
   peso:=case when peso=9 then 2 else peso+1 end;
 end loop;
 dv:=11-(soma%11); if dv>=10 then dv:=0; end if;
 if dv<>right(chave_nf,1)::int then raise exception 'Dígito verificador da chave fiscal inválido'; end if;
 cnpj:=substring(chave_nf,7,14); modelo_nf:=substring(chave_nf,21,2);
 serie_nf:=substring(chave_nf,23,3); numero_nf:=substring(chave_nf,26,9);
 if modelo_nf not in ('55','65') then raise exception 'Modelo fiscal não suportado'; end if;
 if cnpj is distinct from regexp_replace(coalesce(p_nota->>'fornecedor_cnpj',''),'[^0-9]','','g') then raise exception 'CNPJ não corresponde à chave fiscal'; end if;
 if coalesce(p_nota->>'numero','') !~ '^[0-9]+$' or length(p_nota->>'numero')>9 then raise exception 'Número da nota inválido'; end if;
 if lpad(p_nota->>'numero',9,'0')<>numero_nf then raise exception 'Número não corresponde à chave fiscal'; end if;
 fornecedor:=nullif(btrim(p_nota->>'fornecedor_nome'),'');
 if fornecedor is null or length(fornecedor)>300 then raise exception 'Informe o fornecedor'; end if;
 emissao:=nullif(btrim(p_nota->>'data_emissao'),'')::date;
 if emissao is not null and to_char(emissao,'YYMM')<>substring(chave_nf,3,4) then raise exception 'Data de emissão não corresponde ao mês da chave fiscal'; end if;
 -- Serializa as importações do próprio fluxo e protege o registro único.
 perform pg_advisory_xact_lock(481729,5);
 select * into existente from public.notas_fiscais_importadas n where n.chave=chave_nf
   or (n.fornecedor_cnpj=cnpj and n.modelo=modelo_nf and n.serie=serie_nf and n.numero=numero_nf);
 if found then return jsonb_build_object('duplicada',true,'nota_id',existente.id,'chave',existente.chave,'importado_em',existente.importado_em,'itens',existente.resultado); end if;
 insert into public.notas_fiscais_importadas(chave,fornecedor_cnpj,fornecedor_nome,modelo,serie,numero,data_emissao,actor_id)
 values(chave_nf,cnpj,fornecedor,modelo_nf,serie_nf,numero_nf,emissao,auth.uid()) returning id into nota_id;
 -- Bloqueio conservador para notas antigas que ainda têm descrição no histórico.
 if exists(select 1 from public.movements m where lower(btrim(m.fornecedor))=lower(btrim(p_nota->>'fornecedor_nome'))
  and m.nota ~ '^Importação de NF nº [0-9]+$'
  and ltrim(regexp_replace(m.nota,'^Importação de NF nº ',''),'0')=ltrim(numero_nf,'0')) then
  raise exception 'Possível importação anterior sem chave fiscal; confira o histórico antes de prosseguir';
 end if;
 for linha in select value from jsonb_array_elements(p_itens) loop
  if jsonb_typeof(linha) is distinct from 'object' then raise exception 'Item inválido'; end if;
  qtd:=nullif(linha->>'quantidade_total','')::numeric;
  qtd_nf:=nullif(linha->>'quantidade_nf','')::numeric;
  if qtd is null or qtd<=0 or qtd::text in ('NaN','Infinity','-Infinity')
     or qtd_nf is null or qtd_nf<=0 or qtd_nf::text in ('NaN','Infinity','-Infinity') then raise exception 'Quantidade inválida na nota'; end if;
  unidade:=nullif(btrim(linha->>'unidade'),'');
  if unidade is null or length(unidade)>40 then raise exception 'Unidade inválida'; end if;
  codigo:=nullif(btrim(linha->>'cod_prod'),'');
  if codigo is not null and codigo=any(codigos) then raise exception 'Código de produto repetido na nota; consolide as linhas antes de importar: %',codigo; end if;
  if codigo is not null then codigos:=array_append(codigos,codigo); end if;
  produto_id:=nullif(linha->>'item_id','')::uuid;
  if produto_id is null then
   nome_prod:=nullif(btrim(linha->>'nome'),'');
   cat_id:=nullif(linha->>'category_id','')::uuid;
   minimo:=coalesce(nullif(linha->>'minimo','')::numeric,0);
   if nome_prod is null or length(nome_prod)>300 or cat_id is null or minimo<0 or minimo::text in ('NaN','Infinity','-Infinity') then raise exception 'Cadastro de produto inválido'; end if;
   if exists(select 1 from public.items i where i.category_id=cat_id and lower(btrim(i.name))=lower(nome_prod)) then raise exception 'Produto já cadastrado: %. Vincule o item existente.',nome_prod; end if;
   insert into public.items(name,category_id,unit,qty,min,criado_por) values(nome_prod,cat_id,unidade,0,minimo,ator) returning * into produto;
   produto_id:=produto.id;
   insert into public.audit_log(tipo,descricao,actor_id) values('produto','Produto cadastrado via NF: '||produto.name,auth.uid());
  else
   select * into produto from public.items where id=produto_id for update;
   if not found then raise exception 'Produto vinculado não encontrado'; end if;
   if unidade is distinct from produto.unit then raise exception 'Unidade alterada para %; revise a nota',produto.name; end if;
  end if;
  -- RPC da etapa 03 valida autorização, unidade e saldo; falhas revertem toda a nota.
  movimento:=public.registrar_movimento(produto_id,'entrada',qtd,unidade,fornecedor,'','NF-e chave '||chave_nf);
  if codigo is not null then
   fator:=qtd/qtd_nf;
   if fator<=0 or fator::text in ('NaN','Infinity','-Infinity') then raise exception 'Conversão inválida'; end if;
   insert into public.fornecedor_produtos(fornecedor_cnpj,fornecedor_nome,cod_prod_nf,descricao_nf,item_id,item_nome,unidade_nf,unidades_por_embalagem,atualizado_por,atualizado_em)
    values(cnpj,fornecedor,codigo,linha->>'descricao_nf',produto_id,produto.name,linha->>'unidade_nf',fator,ator,now())
    on conflict(fornecedor_cnpj,cod_prod_nf) do update set fornecedor_nome=excluded.fornecedor_nome,descricao_nf=excluded.descricao_nf,
    item_id=excluded.item_id,item_nome=excluded.item_nome,unidade_nf=excluded.unidade_nf,unidades_por_embalagem=excluded.unidades_por_embalagem,
    atualizado_por=excluded.atualizado_por,atualizado_em=excluded.atualizado_em;
  end if;
  resultados:=resultados||jsonb_build_array(jsonb_build_object('item_id',produto_id,'movimento_id',movimento.id,'nome',produto.name,'quantidade',qtd,'unidade',unidade,'cod_prod',codigo));
  total:=total+1;
 end loop;
 update public.notas_fiscais_importadas set resultado=resultados where id=nota_id;
 insert into public.audit_log(tipo,descricao,actor_id) values('produto','NF importada: '||chave_nf||' ('||total||' linhas)',auth.uid());
 return jsonb_build_object('duplicada',false,'nota_id',nota_id,'chave',chave_nf,'itens',resultados);
end $$;
revoke execute on function public.importar_nota_fiscal(jsonb,jsonb) from public;
grant execute on function public.importar_nota_fiscal(jsonb,jsonb) to authenticated;
do $$ begin
 if exists(select 1 from pg_roles where rolname='anon') then
  execute 'revoke all on public.notas_fiscais_importadas from anon';
  execute 'revoke execute on function public.importar_nota_fiscal(jsonb,jsonb) from anon';
 end if;
end $$;

-- Etapa 06: arquivamento lógico, sem DELETE e sem dependência de CSV.
alter table public.movements add column if not exists arquivado_em timestamptz;
alter table public.movements add column if not exists arquivado_por uuid references public.profiles(id) on delete set null;
alter table public.movements add column if not exists item_nome_historico text;
alter table public.movements add column if not exists item_area_historico text;

-- Preserva a melhor informação disponível para registros legados e registra
-- nome/área no momento de cada novo lançamento. Não inventa nomes perdidos.
update public.movements m set item_nome_historico=i.name,item_area_historico=c.area
 from public.items i join public.categories c on c.id=i.category_id
 where m.item_id=i.id and (m.item_nome_historico is null or m.item_area_historico is null);
create or replace function public.preencher_historico_movimento()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
 select i.name,c.area into new.item_nome_historico,new.item_area_historico
 from public.items i join public.categories c on c.id=i.category_id where i.id=new.item_id;
 return new;
end $$;
drop trigger if exists preencher_historico_movimento_trigger on public.movements;
create trigger preencher_historico_movimento_trigger before insert on public.movements
 for each row execute function public.preencher_historico_movimento();

create index if not exists movements_historico_ordenado on public.movements(at desc,id desc);
create index if not exists movements_ativos_ordenados on public.movements(at desc,id desc) where arquivado_em is null;
create index if not exists movements_arquivo_ordenado on public.movements(at desc,id desc) where arquivado_em is not null;

-- Visibilidade por área original, mesmo após remoção/transferência de item.
-- Registros legados sem área conhecida são acessíveis só a administradores.
drop policy if exists movements_select_por_area on public.movements;
create policy movements_select_por_area on public.movements for select to authenticated using(
 public.is_admin() or (public.my_area() is not null and item_area_historico is not null
  and (public.my_area()='ambas' or public.my_area()=item_area_historico))
);
drop policy if exists movements_historico_area_gate on public.movements;
create policy movements_historico_area_gate on public.movements as restrictive for select to authenticated using(
 public.is_admin() or (public.my_area() is not null and item_area_historico is not null
  and (public.my_area()='ambas' or public.my_area()=item_area_historico))
);

create or replace function public.arquivar_movimentos_antigos()
returns int language plpgsql security definer set search_path = '' as $$
declare meses int; total int; corte timestamptz;
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'só um administrador pode arquivar'; end if;
 select arquivo_meses into meses from public.settings where id=true;
 if meses is null or meses<1 then raise exception 'Prazo de arquivamento inválido'; end if;
 corte:=now()-make_interval(months=>meses);
 -- Usa a mesma trava de coordenação do sincronizador. A marca não exclui
 -- movimentos da contabilidade, nem da seleção de pendências no Excel.
 perform pg_advisory_xact_lock(481729,2);
 update public.movements m set arquivado_em=now(),arquivado_por=auth.uid()
 where m.arquivado_em is null and m.at<corte
  and not exists(select 1 from public.sync_merenda_lotes l where l.estado in ('reservado','preparado') and m.id=any(l.mov_ids));
 get diagnostics total=row_count;
 if total>0 then
  insert into public.audit_log(tipo,descricao,actor_id)
   values('arquivamento',total||' movimentação(ões) arquivadas no banco, sem exclusão.',auth.uid());
 end if;
 return total;
end;
$$;
create or replace function public.resumo_arquivamento()
returns jsonb language sql stable security invoker set search_path = '' as $$
 select jsonb_build_object('pendentes',count(*) filter(where m.arquivado_em is null and m.at<now()-make_interval(months=>s.arquivo_meses)),
  'arquivadas',count(*) filter(where m.arquivado_em is not null))
 from public.movements m cross join public.settings s where s.id=true and public.is_admin();
$$;

-- Paginação por chave estável. RLS permanece ativa (SECURITY INVOKER).
-- Retorna tanto arquivados como ativos quando p_filtro='todos'.
create or replace function public.consultar_movimentos(p_filtro text default 'todos',p_antes_at timestamptz default null,p_antes_id uuid default null,p_limite int default 250)
returns setof public.movements language sql stable security invoker set search_path = '' as $$
 select m.* from public.movements m
 where public.is_approved() and
  (p_filtro='todos' or (p_filtro='ativos' and m.arquivado_em is null) or (p_filtro='arquivados' and m.arquivado_em is not null))
  and ((p_antes_at is null and p_antes_id is null) or (m.at,m.id)<(p_antes_at,p_antes_id))
 order by m.at desc,m.id desc limit least(250,greatest(1,coalesce(p_limite,250)));
$$;
revoke execute on function public.arquivar_movimentos_antigos(),public.resumo_arquivamento(),public.consultar_movimentos(text,timestamptz,uuid,int) from public;
grant execute on function public.arquivar_movimentos_antigos(),public.resumo_arquivamento(),public.consultar_movimentos(text,timestamptz,uuid,int) to authenticated;
revoke execute on function public.preencher_historico_movimento() from public,authenticated;
do $$ begin
 if exists(select 1 from pg_roles where rolname='anon') then
  execute 'revoke execute on function public.arquivar_movimentos_antigos(),public.resumo_arquivamento(),public.consultar_movimentos(text,timestamptz,uuid,int),public.preencher_historico_movimento() from anon';
 end if;
end $$;

-- Etapa 07: auditoria estruturada, gerada no banco na mesma transação.
alter table public.audit_log add column if not exists origem text not null default 'legado';
alter table public.audit_log add column if not exists tabela text;
alter table public.audit_log add column if not exists operacao text;
alter table public.audit_log add column if not exists registro_id text;
alter table public.audit_log add column if not exists antes jsonb;
alter table public.audit_log add column if not exists depois jsonb;
alter table public.audit_log add column if not exists actor_uuid uuid;
alter table public.audit_log add column if not exists actor_nome text;
alter table public.audit_log add column if not exists actor_contexto text;
alter table public.audit_log alter column origem set default 'resumo_servidor';
alter table public.audit_log drop constraint if exists audit_log_tipo_check;
alter table public.audit_log add constraint audit_log_tipo_check
 check(tipo in ('perfil','categoria','unidade','config','arquivamento','produto','ajuste'));
-- Preserva logs antigos sem atribuir confiança retroativa.
drop policy if exists audit_log_insert_self on public.audit_log;
revoke insert,update,delete,truncate,references,trigger on public.audit_log from public,authenticated;
grant select on public.audit_log to authenticated;
drop policy if exists audit_log_select_admin on public.audit_log;
create policy audit_log_select_admin on public.audit_log for select to authenticated using(public.is_admin());
drop policy if exists audit_log_admin_gate on public.audit_log;
create policy audit_log_admin_gate on public.audit_log as restrictive for select to authenticated using(public.is_admin());
drop policy if exists audit_log_no_insert on public.audit_log;
create policy audit_log_no_insert on public.audit_log as restrictive for insert to authenticated with check(false);
drop policy if exists audit_log_no_update on public.audit_log;
create policy audit_log_no_update on public.audit_log as restrictive for update to authenticated using(false) with check(false);
drop policy if exists audit_log_no_delete on public.audit_log;
create policy audit_log_no_delete on public.audit_log as restrictive for delete to authenticated using(false);
do $$ begin
 if exists(select 1 from pg_roles where rolname='anon') then
  execute 'revoke all on public.audit_log from anon';
 end if;
end $$;

create schema if not exists despensa_privado;
revoke all on schema despensa_privado from public,authenticated;

-- Captura identidade real para os resumos que as RPCs anteriores já gravam.
-- actor_uuid não possui FK: sobrevive à remoção de um perfil.
create or replace function despensa_privado.identificar_auditoria()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 new.em:=clock_timestamp();
 new.actor_uuid:=auth.uid();
 if new.actor_uuid is not null then
  select name into new.actor_nome from public.profiles where id=new.actor_uuid;
  new.actor_contexto:='usuario';
  -- Em autoexclusão, o trigger de linha mantém o nome anterior e não
  -- referencia a FK já removida.
  if new.actor_nome is null and new.tabela='profiles' and new.operacao='DELETE'
    and new.antes->>'id'=new.actor_uuid::text then new.actor_nome:=new.antes->>'name'; end if;
  new.actor_id:=case when exists(select 1 from public.profiles where id=new.actor_uuid) then new.actor_uuid else null end;
 else
  new.actor_id:=null;
  new.actor_nome:=null;
  new.actor_contexto:=case when auth.role()='service_role' then 'servico' else 'sistema_banco' end;
 end if;
 return new;
end $$;
drop trigger if exists identificar_auditoria_trigger on public.audit_log;
create trigger identificar_auditoria_trigger before insert on public.audit_log
 for each row execute function despensa_privado.identificar_auditoria();

create or replace function despensa_privado.auditar_linha()
returns trigger language plpgsql security definer set search_path='' as $$
declare anterior jsonb; posterior jsonb; ref jsonb; tipo_log text; descricao_log text; identificador text;
begin
 if tg_op<>'INSERT' then anterior:=to_jsonb(old);end if;
 if tg_op<>'DELETE' then posterior:=to_jsonb(new);end if;
 if tg_op='UPDATE' and anterior=posterior then return new;end if;
 -- Evita duplicar grandes cargas fiscais/sync; itens e movimentos têm
 -- registros próprios. Não captura tokens, senhas ou auth.users.
 if tg_table_name='sync_merenda_lotes' then anterior:=anterior-'itens';posterior:=posterior-'itens';end if;
 if tg_table_name='notas_fiscais_importadas' then anterior:=anterior-'resultado';posterior:=posterior-'resultado';end if;
 ref:=coalesce(posterior,anterior);
 identificador:=coalesce(ref->>'id',ref->>'item_id',ref->>'chave');
 tipo_log:=case tg_table_name when 'profiles' then 'perfil' when 'categories' then 'categoria'
  when 'units' then 'unidade' when 'items' then case when tg_op='UPDATE' then 'ajuste' else 'produto' end
  when 'movements' then case when tg_op='UPDATE' and anterior->>'arquivado_em' is distinct from posterior->>'arquivado_em' then 'arquivamento' else 'ajuste' end
  when 'notas_fiscais_importadas' then 'produto' when 'estoque_inicial_planilha' then 'ajuste' else 'config' end;
 descricao_log:=case
  when tg_table_name='profiles' and tg_op='UPDATE' and anterior->>'approved' is distinct from posterior->>'approved'
   then case when (posterior->>'approved')::boolean then 'Acesso aprovado: ' else 'Acesso revogado: ' end||coalesce(ref->>'name','')
  when tg_table_name='items' and tg_op='INSERT' then 'Produto cadastrado: '||coalesce(ref->>'name','')
  when tg_table_name='items' and tg_op='UPDATE' then 'Produto alterado: '||coalesce(ref->>'name','')
  when tg_table_name='items' and tg_op='DELETE' then 'Produto removido: '||coalesce(ref->>'name','')
  when tg_table_name='movements' and tipo_log='arquivamento' then 'Movimentação arquivada: '||coalesce(ref->>'item_nome_historico','')
  else case tg_op when 'INSERT' then 'Inclusão' when 'UPDATE' then 'Alteração' else 'Exclusão' end||' — '||tg_table_name||' · '||coalesce(ref->>'name',ref->>'nome',ref->>'item_nome_historico',identificador,'registro') end;
 insert into public.audit_log(tipo,descricao,origem,tabela,operacao,registro_id,antes,depois)
 values(tipo_log,descricao_log,'gatilho_servidor',tg_table_name,tg_op,identificador,anterior,posterior);
 if tg_op='DELETE' then return old;end if;return new;
end $$;
revoke execute on function despensa_privado.identificar_auditoria(),despensa_privado.auditar_linha() from public,authenticated;
-- Mantém resumos administrativos das RPCs legadas; substitui o trigger
-- específico de aprovação para não registrar duas vezes a mesma mudança.
drop trigger if exists auditar_aprovacao_perfil_trigger on public.profiles;
do $$
declare t text;
begin
 foreach t in array array['profiles','categories','units','items','movements','settings','fornecedor_produtos','planilha_merenda_mapa','estoque_inicial_planilha','sync_merenda_lotes','notas_fiscais_importadas'] loop
  if to_regclass('public.'||t) is not null then
   execute format('drop trigger if exists auditoria_servidor on public.%I',t);
   execute format('create trigger auditoria_servidor after insert or update or delete on public.%I for each row execute function despensa_privado.auditar_linha()',t);
  end if;
 end loop;
end $$;

create index if not exists audit_log_cursor_idx on public.audit_log(em desc,id desc);
create or replace function public.consultar_auditoria(p_antes_em timestamptz default null,p_antes_id uuid default null,p_limite int default 100)
returns setof public.audit_log language sql stable security invoker set search_path='' as $$
 select a.* from public.audit_log a where public.is_admin()
 and ((p_antes_em is null and p_antes_id is null) or (a.em,a.id)<(p_antes_em,p_antes_id))
 order by a.em desc,a.id desc limit least(100,greatest(1,coalesce(p_limite,100)));
$$;
revoke execute on function public.consultar_auditoria(timestamptz,uuid,int) from public;
grant execute on function public.consultar_auditoria(timestamptz,uuid,int) to authenticated;
do $$ begin
 if exists(select 1 from pg_roles where rolname='anon') then
  execute 'revoke execute on function public.consultar_auditoria(timestamptz,uuid,int) from anon';
 end if;
end $$;

-- Etapa 13: recibos idempotentes e cancelamento definitivo, na mesma transação.
create table if not exists despensa_privado.recibos_movimento (
  actor_uuid uuid not null,
  operacao_id uuid not null,
  dados jsonb not null,
  status text not null check(status in ('reservado','aplicado','cancelado')),
  movimento_id uuid,
  registrado_em timestamptz not null default clock_timestamp(),
  primary key(actor_uuid,operacao_id),
  check ((status='aplicado')=(movimento_id is not null))
);
alter table despensa_privado.recibos_movimento enable row level security;
revoke all on despensa_privado.recibos_movimento from public,authenticated;

-- A função pública é a única fronteira para gravar/reconciliar o recibo.
-- A RPC existente continua responsável por estoque, unidade, área e auditoria.
create or replace function public.confirmar_movimento_pendente(
 p_operacao_id uuid,p_actor_id uuid,p_competencia text,p_item_id uuid,p_tipo text,
 p_qty numeric,p_unidade text,p_fornecedor text,p_motivo text,p_nota text,
 p_cancelar boolean default false
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_actor uuid:=auth.uid();
 v_payload jsonb;
 v_recibo despensa_privado.recibos_movimento;
 v_mov public.movements;
begin
 if v_actor is null or p_actor_id is distinct from v_actor or public.is_approved() is not true then
  raise exception 'Perfil sem acesso à pendência';
 end if;
 if p_operacao_id is null or p_item_id is null or p_competencia is null or p_competencia !~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
  or p_tipo is null or p_tipo not in('entrada','saida') or p_qty is null or p_qty<=0
  or p_qty::text in('NaN','Infinity','-Infinity') or p_unidade is null or p_cancelar is null
  or length(coalesce(p_fornecedor,''))>500 or length(coalesce(p_motivo,''))>500 or length(coalesce(p_nota,''))>1000 then
  raise exception 'Dados da pendência inválidos';
 end if;
 if p_tipo='entrada' and nullif(btrim(coalesce(p_fornecedor,'')),'') is null then raise exception 'Informe o fornecedor'; end if;
 v_payload:=jsonb_build_object('competencia',p_competencia,'item_id',p_item_id,'tipo',p_tipo,'qty',p_qty,'unidade',p_unidade,
 'fornecedor',coalesce(p_fornecedor,''),'motivo',coalesce(p_motivo,''),'nota',coalesce(p_nota,''));
 insert into despensa_privado.recibos_movimento(actor_uuid,operacao_id,dados,status)
 values(v_actor,p_operacao_id,v_payload,'reservado') on conflict(actor_uuid,operacao_id) do nothing;
 select * into strict v_recibo from despensa_privado.recibos_movimento
 where actor_uuid=v_actor and operacao_id=p_operacao_id for update;
 if v_recibo.dados is distinct from v_payload then raise exception 'Identificador já utilizado com dados diferentes';end if;
 -- Repetições devolvem o recibo original, inclusive após mudança de mês,
 -- arquivamento, estorno ou remoção do produto. Não recriam movimento.
 if v_recibo.status in('aplicado','cancelado') then
  return jsonb_build_object('operacao_id',p_operacao_id,'status',v_recibo.status,'movimento_id',v_recibo.movimento_id);
 end if;
 if p_cancelar then
  update despensa_privado.recibos_movimento set status='cancelado'
   where actor_uuid=v_actor and operacao_id=p_operacao_id;
  return jsonb_build_object('operacao_id',p_operacao_id,'status','cancelado','movimento_id',null);
 end if;
 if p_competencia<>to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM') then
  raise exception 'Competência encerrada: solicite conciliação à direção';
 end if;
 v_mov:=public.registrar_movimento(p_item_id,p_tipo,p_qty,p_unidade,p_fornecedor,p_motivo,p_nota);
 update despensa_privado.recibos_movimento set status='aplicado',movimento_id=v_mov.id
 where actor_uuid=v_actor and operacao_id=p_operacao_id;
 return jsonb_build_object('operacao_id',p_operacao_id,'status','aplicado','movimento_id',v_mov.id);
end $$;
revoke execute on function public.confirmar_movimento_pendente(uuid,uuid,text,uuid,text,numeric,text,text,text,text,boolean) from public;
grant execute on function public.confirmar_movimento_pendente(uuid,uuid,text,uuid,text,numeric,text,text,text,text,boolean) to authenticated;
do $$ begin
 if exists(select 1 from pg_roles where rolname='anon') then
  execute 'revoke execute on function public.confirmar_movimento_pendente(uuid,uuid,text,uuid,text,numeric,text,text,text,text,boolean) from anon';
  execute 'revoke all on despensa_privado.recibos_movimento from anon';
 end if;
end $$;
