-- Aplicar após etapa 06.
begin;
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

commit;
