\set ON_ERROR_STOP on
-- Executar SOMENTE em banco local descartável, após stub-auth.sql, schema.sql e fix-unidades-tabela.sql.
begin;
insert into auth.users (id,email,raw_user_meta_data) values ('11111111-1111-1111-1111-111111111199','estoque-teste@example.invalid','{"name":"Admin teste"}');
update public.profiles set role='admin',area='ambas',approved=true where id='11111111-1111-1111-1111-111111111199';
set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111199';
set local request.jwt.claim.role = 'authenticated';
do $$
declare
  item uuid;
  cat uuid;
  ano int := extract(year from now() at time zone 'America/Sao_Paulo');
  mes int := extract(month from now() at time zone 'America/Sao_Paulo');
  payload jsonb;
  q numeric;
  anterior timestamp := date_trunc('month',now() at time zone 'America/Sao_Paulo') - interval '1 month';
begin
  insert into public.categories(nome,area) values ('Teste saldo mensal','cozinha') returning id into cat;
  insert into public.items(name,category_id,unit,qty) values ('Arroz teste saldo',cat,'kg',100) returning id into item;
  perform public.registrar_movimento(item,'entrada',20,'kg');
  perform public.registrar_movimento(item,'saida',5,'kg');
  payload := jsonb_build_array(jsonb_build_object('item_id',item,'nome_produto','Arroz teste saldo','genero_planilha','ARROZ TESTE','unidade_planilha','kg','estoque_inicial',100));
  perform public.aplicar_estoque_inicial_planilha(ano,mes,'teste.xlsx',payload);
  select qty into q from public.items where id=item;
  if q<>115 then raise exception 'primeira importação: esperado 115, obtido %',q; end if;
  perform public.aplicar_estoque_inicial_planilha(ano,mes,'teste.xlsx',payload);
  select qty into q from public.items where id=item;
  if q<>115 then raise exception 'reimportação: esperado 115, obtido %',q; end if;
  perform public.registrar_movimento(item,'saida',10,'kg');
  perform public.aplicar_estoque_inicial_planilha(ano,mes,'teste.xlsx',payload);
  select qty into q from public.items where id=item;
  if q<>105 then raise exception 'movimentação posterior: esperado 105, obtido %',q; end if;
  begin
    perform public.aplicar_estoque_inicial_planilha(extract(year from anterior)::int,extract(month from anterior)::int,'teste.xlsx',payload);
    raise exception 'TESTE FALHOU: mês anterior aceito';
  exception when others then
    if sqlerrm not like 'só é permitido importar%' then raise; end if;
  end;
  begin
    perform public.aplicar_estoque_inicial_planilha(ano,mes,'teste.xlsx',jsonb_build_array((payload->0)||jsonb_build_object('qty_esperada',999)));
    raise exception 'TESTE FALHOU: saldo desatualizado aceito';
  exception when others then
    if sqlerrm not like 'estoque de % mudou desde a conferência%' then raise; end if;
  end;
  begin
    perform public.aplicar_estoque_inicial_planilha(ano,mes,'teste.xlsx',payload||payload);
    raise exception 'TESTE FALHOU: produto duplicado aceito';
  exception when others then
    if sqlerrm not like 'produto repetido na importação:%' then raise; end if;
  end;
  select qty into q from public.items where id=item;
  if q<>105 then raise exception 'rollback de lote falhou'; end if;
  perform public.registrar_movimento(item,'saida',10,'kg');
  begin
    perform public.aplicar_estoque_inicial_planilha(ano,mes,'teste.xlsx',jsonb_build_array((payload->0)||jsonb_build_object('estoque_inicial',1)));
    raise exception 'TESTE FALHOU: saldo negativo aceito';
  exception when others then
    if sqlerrm not like 'saldo recalculado negativo%' then raise; end if;
  end;
  perform public.aplicar_estoque_inicial_planilha(ano,mes,'teste.xlsx',jsonb_build_array(jsonb_build_object('nome_produto','Produto novo teste saldo','estoque_inicial',7,'unidade_planilha','kg')));
  select qty into q from public.items where name='Produto novo teste saldo';
  if q is distinct from 7 then raise exception 'cadastro automático falhou'; end if;
end $$;
rollback;
