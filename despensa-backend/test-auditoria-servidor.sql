\set ON_ERROR_STOP on
-- Banco descartável: stub-auth.sql + schema.sql + fix-unidades-tabela.sql.
begin;
insert into auth.users(id,email,raw_user_meta_data) values
 ('11111111-1111-1111-1111-111111111181','auditoria-admin@example.invalid','{"name":"Admin teste"}'),
 ('11111111-1111-1111-1111-111111111182','auditoria-padrao@example.invalid','{"name":"Operador teste","area":"cozinha"}');
update public.profiles set approved=true,role='admin',area='ambas' where id='11111111-1111-1111-1111-111111111181';
update public.profiles set approved=true where id='11111111-1111-1111-1111-111111111182';
set local role authenticated;
set local request.jwt.claim.sub='11111111-1111-1111-1111-111111111181';
set local request.jwt.claim.role='authenticated';
do $$
declare cat uuid; item uuid; n bigint; aid uuid; mov uuid; a public.audit_log;
begin
 insert into public.categories(nome,area) values('Teste auditoria','cozinha') returning id into cat;
 insert into public.items(name,category_id,unit,qty) values('Teste auditoria',cat,'kg',8) returning id into item;
 update public.items set qty=20 where id=item;
 select * into a from public.audit_log where tabela='items' and registro_id=item::text and operacao='UPDATE' order by em desc limit 1;
 if a.id is null or a.antes->>'qty'<>'8' or a.depois->>'qty'<>'20' or a.actor_uuid is distinct from auth.uid() or a.actor_nome<>'Admin teste' then raise exception 'Snapshot/autor incorretos';end if;
 aid:=a.id;select count(*) into n from public.audit_log;
 begin
  insert into public.audit_log(tipo,descricao,actor_id) values('ajuste','forjado',auth.uid());
  raise exception 'TESTE FALHOU: inserção direta';
 exception when insufficient_privilege then null;end;
 begin
  update public.audit_log set descricao='forjado' where id=aid;
  raise exception 'TESTE FALHOU: edição direta';
 exception when insufficient_privilege then null;end;
 begin
  delete from public.audit_log where id=aid;
  raise exception 'TESTE FALHOU: exclusão direta';
 exception when insufficient_privilege then null;end;
 begin
  update public.items set qty=21 where id=item;
  raise exception 'rollback deliberado';
 exception when others then if sqlerrm<>'rollback deliberado' then raise;end if;end;
 if (select count(*) from public.audit_log)<>n or (select qty from public.items where id=item)<>20 then raise exception 'Rollback não atômico';end if;
 select * into a from public.consultar_auditoria(null,null,1);
 if a.id is null or exists(select 1 from public.consultar_auditoria(a.em,a.id,100) where id=a.id) then raise exception 'Cursor inválido';end if;
 perform set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111182',true);
 mov:=(public.registrar_movimento(item,'saida',2,'kg')).id;
 if exists(select 1 from public.consultar_auditoria()) then raise exception 'Padrão acessou auditoria';end if;
 perform set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111181',true);
 if not exists(select 1 from public.audit_log where tabela='movements' and registro_id=mov::text and actor_uuid='11111111-1111-1111-1111-111111111182') then raise exception 'Movimento sem autoria';end if;
 delete from public.profiles where id='11111111-1111-1111-1111-111111111182';
 if not exists(select 1 from public.audit_log where tabela='movements' and registro_id=mov::text and actor_uuid='11111111-1111-1111-1111-111111111182' and actor_nome='Operador teste') then raise exception 'Identidade histórica perdida';end if;
end $$;
rollback;
