\set ON_ERROR_STOP on
-- Executar somente em banco descartável após stub-auth.sql e schema.sql.
begin;
insert into auth.users(id,email,raw_user_meta_data) values
('11111111-1111-1111-1111-111111111197','saldo-admin@example.invalid','{"name":"Admin saldo"}'),
('11111111-1111-1111-1111-111111111196','saldo-padrao@example.invalid','{"name":"Cozinha","area":"cozinha"}');
update public.profiles set role='admin',area='ambas',approved=true where id='11111111-1111-1111-1111-111111111197';
update public.profiles set approved=true where id='11111111-1111-1111-1111-111111111196';
set local role authenticated;
set local request.jwt.claim.sub = '11111111-1111-1111-1111-111111111197';
set local request.jwt.claim.role = 'authenticated';
do $$
declare
 cat uuid; item uuid; entrada uuid; saida uuid; q numeric; n bigint;
begin
 insert into public.categories(nome,area) values('Teste saldo transacional','cozinha') returning id into cat;
 insert into public.items(name,category_id,unit,qty) values('Teste saldo transacional',cat,'kg',10) returning id into item;
 select count(*) into n from public.movements where item_id=item;
 begin
   perform public.registrar_movimento(item,'saida',15,'kg');
   raise exception 'TESTE FALHOU: saída excessiva';
 exception when others then if sqlerrm not like 'Estoque insuficiente.%' then raise; end if; end;
 select qty into q from public.items where id=item;
 if q<>10 or (select count(*) from public.movements where item_id=item)<>n then raise exception 'saída inválida alterou estoque ou histórico'; end if;
 begin
   perform public.registrar_movimento(item,'entrada',1,'L');
   raise exception 'TESTE FALHOU: unidade inválida';
 exception when others then if sqlerrm not like 'Unidade diferente%' then raise; end if; end;
 begin
   perform public.registrar_movimento(item,'entrada','NaN'::numeric,'kg');
   raise exception 'TESTE FALHOU: NaN';
 exception when others then if sqlerrm not like 'quantidade precisa ser finita%' then raise; end if; end;
 entrada:=(public.registrar_movimento(item,'entrada',5,'kg')).id;
 saida:=(public.registrar_movimento(item,'saida',15,'kg')).id;
 if (select qty from public.items where id=item)<>0 then raise exception 'saída exata falhou'; end if;
 begin
   perform public.estornar_movimento(entrada);
   raise exception 'TESTE FALHOU: estorno sem saldo';
 exception when others then if sqlerrm not like 'Estoque insuficiente para estornar%' then raise; end if; end;
 if (select qty from public.items where id=item)<>0 or (select estornado from public.movements where id=entrada) then raise exception 'estorno rejeitado modificou estado'; end if;
 perform public.estornar_movimento(saida);
 if (select qty from public.items where id=item)<>15 then raise exception 'estorno saída incorreto'; end if;
 perform public.estornar_movimento(entrada);
 if (select qty from public.items where id=item)<>10 then raise exception 'estorno entrada incorreto'; end if;
 begin
   perform public.estornar_movimento(entrada);
   raise exception 'TESTE FALHOU: estorno repetido';
 exception when others then if sqlerrm not like 'movimentação já estornada%' then raise; end if; end;
 perform set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111196',true);
 perform public.registrar_movimento(item,'saida',1,'kg');
 if (select qty from public.items where id=item)<>9 then raise exception 'usuário padrão perdeu acesso legítimo'; end if;
 perform set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111195',true);
 begin
   perform public.registrar_movimento(item,'entrada',1,'kg');
   raise exception 'TESTE FALHOU: perfil inexistente';
 exception when others then if sqlerrm not like 'Perfil sem acesso%' then raise; end if; end;
end $$;
reset role;
-- Casos de conciliação: dados de teste preparados como proprietário local.
do $$
declare item uuid; mov uuid; q numeric;
begin
 select id into item from public.items where name='Teste saldo transacional';
 insert into public.movements(item_id,type,qty,unidade,who_name,sincronizado_planilha_em)
 values(item,'entrada',1,'kg','teste',now()) returning id into mov;
 perform set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111197',true);
 begin
   perform public.estornar_movimento(mov);
   raise exception 'TESTE FALHOU: movimento sincronizado';
 exception when others then if sqlerrm not like 'Movimentação já sincronizada%' then raise; end if; end;
 if (select estornado from public.movements where id=mov) then raise exception 'sincronizado estornado'; end if;
 insert into public.movements(item_id,type,qty,unidade,who_name,at)
 values(item,'entrada',1,'kg','teste',now()-interval '2 months') returning id into mov;
 insert into public.estoque_inicial_planilha(item_id,ano,mes,quantidade)
 values(item,extract(year from now() at time zone 'America/Sao_Paulo'),extract(month from now() at time zone 'America/Sao_Paulo'),9);
 begin
   perform public.estornar_movimento(mov);
   raise exception 'TESTE FALHOU: movimento histórico';
 exception when others then if sqlerrm not like 'Movimentação anterior ao saldo inicial%' then raise; end if; end;
 if (select qty from public.items where id=item)<>9 then raise exception 'saldo alterado por estorno bloqueado'; end if;
end $$;
rollback;
