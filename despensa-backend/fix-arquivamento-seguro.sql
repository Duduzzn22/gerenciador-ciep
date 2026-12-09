begin;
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

commit;
