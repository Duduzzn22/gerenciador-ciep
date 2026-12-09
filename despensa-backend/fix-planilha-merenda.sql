-- Nova tabela + coluna + função: sincronização com o Mapa de Merenda
-- (planilha Excel do Google Drive).
--
-- O que isto adiciona:
--   1) planilha_merenda_mapa: pra cada item de Cozinha, guarda qual é o
--      texto exato da coluna "Gênero" na planilha (é assim que o sistema
--      sabe em qual linha escrever).
--   2) movements.sincronizado_planilha_em: marca quando uma movimentação
--      já foi levada pra planilha (fica nulo até a sincronização
--      acontecer — é isso que faz as movimentações "esperarem" quando a
--      planilha do mês ainda não existe).
--   3) marcar_movimentos_sincronizados(): função segura que o app usa pra
--      marcar como sincronizadas só as movimentações que realmente foram
--      escritas na planilha com sucesso (só administrador pode chamar).
--
-- Rode isto no SQL Editor do Supabase (não precisa rodar o schema.sql
-- inteiro de novo, só isto). Seguro rodar mesmo que já tenha rodado antes.

create table if not exists public.planilha_merenda_mapa (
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

alter table public.planilha_merenda_mapa enable row level security;

drop policy if exists "planilha_merenda_mapa_select_admin" on public.planilha_merenda_mapa;
create policy "planilha_merenda_mapa_select_admin" on public.planilha_merenda_mapa
  for select using (public.is_admin());
drop policy if exists "planilha_merenda_mapa_insert_admin" on public.planilha_merenda_mapa;
create policy "planilha_merenda_mapa_insert_admin" on public.planilha_merenda_mapa
  for insert with check (public.is_admin());
drop policy if exists "planilha_merenda_mapa_update_admin" on public.planilha_merenda_mapa;
create policy "planilha_merenda_mapa_update_admin" on public.planilha_merenda_mapa
  for update using (public.is_admin());
drop policy if exists "planilha_merenda_mapa_delete_admin" on public.planilha_merenda_mapa;
create policy "planilha_merenda_mapa_delete_admin" on public.planilha_merenda_mapa
  for delete using (public.is_admin());

-- Marca quando cada movimentação foi levada com sucesso pra planilha.
-- Fica NULL até a sincronização acontecer — é assim que a tela de
-- sincronização sabe quais movimentações ainda estão pendentes.
alter table public.movements add column if not exists sincronizado_planilha_em timestamptz;

-- Movimentações não passam por UPDATE/INSERT direto pra ninguém (nem
-- administrador) — sempre por uma função segura que confere a regra antes
-- de mexer, seguindo o mesmo padrão de registrar_movimento/
-- estornar_movimento já usado no resto do sistema. Esta função só marca a
-- data de sincronização (nunca mexe em quantidade, tipo, etc.) e só
-- aceita movimentações que ainda não tinham sido marcadas.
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
  if not exists (select 1 from public.profiles where id=p_actor and role='admin' and coalesce((to_jsonb(profiles)->>'approved')::boolean,true)) then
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
