\set ON_ERROR_STOP on
-- Banco descartável: stub-auth.sql, schema.sql, fix-unidades-tabela.sql.
begin;
insert into auth.users(id,email,raw_user_meta_data) values
('11111111-1111-1111-1111-111111111191','admin-aprovacao@example.invalid','{"name":"Admin","role":"admin","approved":true}'),
('11111111-1111-1111-1111-111111111192','pendente@example.invalid','{"name":"Pendente","area":"cozinha","role":"admin","approved":true}');
do $$ begin
 if exists(select 1 from public.profiles where id in('11111111-1111-1111-1111-111111111191','11111111-1111-1111-1111-111111111192') and (approved or role<>'padrao')) then raise exception 'Cadastro automático privilegiado'; end if;
end $$;
update public.profiles set role='admin',area='ambas',approved=true where id='11111111-1111-1111-1111-111111111191';
insert into public.categories(nome,area) values('Teste aprovação','cozinha');
insert into public.items(name,category_id,unit,qty) select 'Teste aprovação',id,'kg',10 from public.categories where nome='Teste aprovação';
set local role authenticated;
set local request.jwt.claim.sub='11111111-1111-1111-1111-111111111192';
set local request.jwt.claim.role='authenticated';
do $$ declare n int; begin
 if public.is_approved() or public.is_admin() or public.my_area() is not null then raise exception 'Pendente autorizado'; end if;
 if (select count(*) from public.profiles)<>1 then raise exception 'Pendente vê outros perfis'; end if;
 if exists(select 1 from public.items) or exists(select 1 from public.categories) or exists(select 1 from public.settings) or exists(select 1 from public.units) or exists(select 1 from public.movements) then raise exception 'Pendente vê dados internos'; end if;
 update public.profiles set approved=true where id=auth.uid();
 get diagnostics n=row_count;
 if n<>0 then raise exception 'Pendente autoaprovado'; end if;
 begin
  perform public.registrar_movimento('00000000-0000-0000-0000-000000000000','saida',1,'kg');
  raise exception 'TESTE FALHOU: RPC aceita pendente';
 exception when others then if sqlerrm not like 'Perfil sem acesso%' then raise; end if; end;
end $$;
set local request.jwt.claim.sub='11111111-1111-1111-1111-111111111191';
update public.profiles set approved=true,role='padrao',area='cozinha' where id='11111111-1111-1111-1111-111111111192';
do $$ begin
 if not exists(select 1 from public.audit_log where descricao like 'Acesso aprovado: Pendente%' and actor_id=auth.uid()) then raise exception 'Aprovação sem auditoria'; end if;
 begin
  update public.profiles set role='padrao',approved=false where id=auth.uid();
  raise exception 'TESTE FALHOU: último admin revogado';
 exception when others then if sqlerrm not like 'não é possível remover%' then raise; end if; end;
end $$;
set local request.jwt.claim.sub='11111111-1111-1111-1111-111111111192';
do $$ begin
 if not public.is_approved() or public.is_admin() or public.my_area()<>'cozinha' then raise exception 'Aprovação inválida'; end if;
 if not exists(select 1 from public.items where name='Teste aprovação') then raise exception 'Aprovado não vê estoque'; end if;
 begin
  update public.profiles set role='admin' where id=auth.uid();
  raise exception 'TESTE FALHOU: autopromoção';
 exception when others then if sqlerrm not like 'Somente administrador%' then raise; end if; end;
end $$;
rollback;
