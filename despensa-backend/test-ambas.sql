\set ON_ERROR_STOP on
-- Teste transacional da área ambas e isolamento entre cozinha e limpeza.
begin;
insert into auth.users(id,email,raw_user_meta_data) values
 ('11111111-1111-1111-1111-111111111111','admin@teste.invalid','{"name":"Admin Teste"}'),
 ('22222222-2222-2222-2222-222222222222','ambas@teste.invalid','{"name":"Pessoa Ambas","area":"cozinha"}'),
 ('33333333-3333-3333-3333-333333333333','cozinha@teste.invalid','{"name":"Pessoa Cozinha","area":"cozinha"}');
update public.profiles set approved=true,role='admin',area='ambas' where id='11111111-1111-1111-1111-111111111111';
update public.profiles set approved=true where id='33333333-3333-3333-3333-333333333333';
set local role authenticated;
set local request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
set local request.jwt.claim.role='authenticated';
do $$
declare c uuid; l uuid; arroz uuid; detergente uuid;
begin
 update public.profiles set area='ambas',approved=true where id='22222222-2222-2222-2222-222222222222';
 insert into public.categories(nome,area) values('CI Ambas cozinha','cozinha') returning id into c;
 insert into public.categories(nome,area) values('CI Ambas limpeza','limpeza') returning id into l;
 insert into public.items(name,category_id,unit,qty,min) values('Arroz CI Ambas',c,'kg',10,2) returning id into arroz;
 insert into public.items(name,category_id,unit,qty,min) values('Detergente CI Ambas',l,'un',5,1) returning id into detergente;
 perform set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',true);
 if (select count(*) from public.items where id in(arroz,detergente))<>2 then raise exception 'Área ambas não vê os dois itens';end if;
 perform public.registrar_movimento(arroz,'entrada',3,'kg');
 perform public.registrar_movimento(detergente,'saida',1,'un');
 if (select qty from public.items where id=arroz)<>13 or (select qty from public.items where id=detergente)<>4 then raise exception 'Saldo incorreto';end if;
 if (select count(*) from public.movements where item_id in(arroz,detergente))<>2 then raise exception 'Histórico área ambas incorreto';end if;
 update public.items set min=2 where id=detergente;
 if (select min from public.items where id=detergente)<>2 then raise exception 'Ajuste legítimo falhou';end if;
 perform set_config('request.jwt.claim.sub','33333333-3333-3333-3333-333333333333',true);
 if (select count(*) from public.items where id in(arroz,detergente))<>1 or exists(select 1 from public.items where id=detergente) then raise exception 'RLS cozinha incorreta';end if;
 begin
  perform public.registrar_movimento(detergente,'entrada',1,'un');
  raise exception 'TESTE FALHOU: cozinha movimentou limpeza';
 exception when others then
  if sqlerrm not like 'sem permissão para esta área%' then raise;end if;
 end;
end $$;
rollback;
