-- Corrige a área "Ambas" para pessoas de papel "padrão".
-- Versão consolidada: requer fix-estoque-inicial-planilha.sql e fix-planilha-merenda.sql antes de usar os estornos.
-- Rode isto no SQL Editor do Supabase (não precisa rodar o schema.sql
-- inteiro de novo, só isto).
--
-- O que estava acontecendo: era possível marcar a área de uma pessoa
-- padrão como "Ambas" (cozinha e limpeza), mas o banco não reconhecia esse
-- valor — as regras de permissão só comparavam a área da pessoa com a área
-- da categoria (cozinha=cozinha ou limpeza=limpeza), e "ambas" nunca é
-- igual a "cozinha" nem a "limpeza". Na prática, uma pessoa marcada como
-- "Ambas" não conseguia ver NENHUM item nem registrar NENHUMA
-- entrada/saída — ficava com a tela vazia.
--
-- Agora: sempre que a área da pessoa for "ambas", ela tem acesso de leitura
-- e de ajuste às duas áreas (cozinha e limpeza), sem precisar ser
-- administradora.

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

drop policy if exists "items_select_por_area" on public.items;
create policy "items_select_por_area" on public.items
  for select using (
    public.is_admin()
    or public.my_area() = 'ambas'
    or exists (select 1 from public.categories c where c.id = items.category_id and c.area = public.my_area())
  );

drop policy if exists "items_update_por_area" on public.items;
create policy "items_update_por_area" on public.items
  for update using (
    public.is_admin()
    or public.my_area() = 'ambas'
    or exists (select 1 from public.categories c where c.id = items.category_id and c.area = public.my_area())
  );

drop policy if exists "movements_select_por_area" on public.movements;
create policy "movements_select_por_area" on public.movements
  for select using (
    public.is_admin()
    or public.my_area() = 'ambas'
    or exists (
      select 1 from public.items i join public.categories c on c.id = i.category_id
      where i.id = movements.item_id and c.area = public.my_area()
    )
  );

revoke execute on function public.registrar_movimento(uuid,text,numeric,text,text,text,text), public.estornar_movimento(uuid) from public;
grant execute on function public.registrar_movimento(uuid,text,numeric,text,text,text,text), public.estornar_movimento(uuid) to authenticated;
do $$ begin
  if exists(select 1 from pg_roles where rolname='anon') then
    execute 'revoke execute on function public.registrar_movimento(uuid,text,numeric,text,text,text,text), public.estornar_movimento(uuid) from anon';
  end if;
end $$;
