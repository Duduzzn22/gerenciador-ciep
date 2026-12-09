-- Aplicar após etapas 01–03. Revisar contas preexistentes e manter um administrador legítimo.
begin;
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
commit;
