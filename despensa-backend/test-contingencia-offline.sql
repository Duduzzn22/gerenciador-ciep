\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email,raw_user_meta_data) values
 ('11111111-1111-1111-1111-111111111171','offline-admin@example.invalid','{"name":"Admin offline"}'),
 ('11111111-1111-1111-1111-111111111172','offline-coz@example.invalid','{"name":"Cozinha offline","area":"cozinha"}');
update public.profiles set approved=true,role='admin',area='ambas' where id='11111111-1111-1111-1111-111111111171';
update public.profiles set approved=true where id='11111111-1111-1111-1111-111111111172';
set local role authenticated;
set local request.jwt.claim.sub='11111111-1111-1111-1111-111111111171';
set local request.jwt.claim.role='authenticated';
do $$
declare c uuid; l uuid; item uuid; limpeza uuid; op uuid:=gen_random_uuid(); cancel_op uuid:=gen_random_uuid(); conflict_op uuid:=gen_random_uuid(); old_op uuid:=gen_random_uuid();
 actor uuid:='11111111-1111-1111-1111-111111111172'; mes text:=to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM'); r jsonb; r2 jsonb;
begin
 insert into public.categories(nome,area) values('Teste offline cozinha','cozinha') returning id into c;
 insert into public.categories(nome,area) values('Teste offline limpeza','limpeza') returning id into l;
 insert into public.items(name,category_id,unit,qty) values('Teste offline',c,'kg',10) returning id into item;
 insert into public.items(name,category_id,unit,qty) values('Limpeza offline',l,'un',10) returning id into limpeza;
 perform set_config('request.jwt.claim.sub',actor::text,true);
 r:=public.confirmar_movimento_pendente(op,actor,mes,item,'saida',3,'kg','','Uso','',false);
 r2:=public.confirmar_movimento_pendente(op,actor,mes,item,'saida',3,'kg','','Uso','',false);
 if r is distinct from r2 or r->>'status'<>'aplicado' or (select qty from public.items where id=item)<>7 or (select count(*) from public.movements where item_id=item)<>1 then raise exception 'Reenvio duplicou lançamento';end if;
 r2:=public.confirmar_movimento_pendente(op,actor,mes,item,'saida',3,'kg','','Uso','',true);
 if r2 is distinct from r then raise exception 'Cancelamento tardio alterou recibo';end if;
 begin
  perform public.confirmar_movimento_pendente(op,actor,mes,item,'saida',4,'kg','','Uso','',false);
  raise exception 'TESTE FALHOU payload diferente';
 exception when others then if sqlerrm not like 'Identificador já utilizado%' then raise;end if;end;
 r:=public.confirmar_movimento_pendente(cancel_op,actor,mes,item,'saida',1,'kg','','Uso','',true);
 r2:=public.confirmar_movimento_pendente(cancel_op,actor,mes,item,'saida',1,'kg','','Uso','',false);
 if r is distinct from r2 or r2->>'status'<>'cancelado' or (select qty from public.items where id=item)<>7 then raise exception 'Cancelamento não impediu envio';end if;
 begin
  perform public.confirmar_movimento_pendente(conflict_op,actor,mes,item,'saida',99,'kg','','Uso','',false);
  raise exception 'TESTE FALHOU saldo';
 exception when others then if sqlerrm not like 'Estoque insuficiente.%' then raise;end if;end;
 r:=public.confirmar_movimento_pendente(conflict_op,actor,mes,item,'saida',99,'kg','','Uso','',true);
 if r->>'status'<>'cancelado' then raise exception 'Falha não permitiu cancelamento';end if;
 begin
  perform public.confirmar_movimento_pendente(old_op,actor,'2000-01',item,'saida',1,'kg','','Uso','',false);
  raise exception 'TESTE FALHOU competência';
 exception when others then if sqlerrm not like 'Competência encerrada%' then raise;end if;end;
 begin
  perform public.confirmar_movimento_pendente(gen_random_uuid(),actor,mes,limpeza,'saida',1,'un','','Uso','',false);
  raise exception 'TESTE FALHOU área';
 exception when others then if sqlerrm not like 'sem permissão para esta área%' then raise;end if;end;
 begin
  perform public.confirmar_movimento_pendente(gen_random_uuid(),'11111111-1111-1111-1111-111111111171',mes,item,'saida',1,'kg','','Uso','',false);
  raise exception 'TESTE FALHOU autor';
 exception when others then if sqlerrm not like 'Perfil sem acesso%' then raise;end if;end;
 begin
  perform 1 from despensa_privado.recibos_movimento;
  raise exception 'TESTE FALHOU acesso direto';
 exception when insufficient_privilege then null;end;
 if (select qty from public.items where id=item)<>7 or (select count(*) from public.movements where item_id=item)<>1 then raise exception 'Falha modificou saldo ou histórico';end if;
end $$;
rollback;
