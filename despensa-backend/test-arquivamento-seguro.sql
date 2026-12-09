\set ON_ERROR_STOP on
-- Banco descartável: stub-auth.sql + schema.sql, após etapa 05.
begin;
insert into auth.users(id,email,raw_user_meta_data) values
('11111111-1111-1111-1111-111111111187','arquivo-admin@example.invalid','{"name":"Admin arquivo"}'),
('11111111-1111-1111-1111-111111111186','arquivo-padrao@example.invalid','{"name":"Cozinha arquivo","area":"cozinha"}');
update public.profiles set approved=true,role='admin',area='ambas' where id='11111111-1111-1111-1111-111111111187';
update public.profiles set approved=true where id='11111111-1111-1111-1111-111111111186';
insert into public.categories(nome,area) values('Arquivo teste cozinha','cozinha'),('Arquivo teste limpeza','limpeza');
insert into public.items(name,category_id,unit,qty) select 'Arquivo '||nome,id,'un',20 from public.categories where nome in('Arquivo teste cozinha','Arquivo teste limpeza');
insert into public.movements(item_id,type,qty,unidade,who_name,at)
 select id,'entrada',1,'un','Teste',now()-interval '14 months' from public.items where name like 'Arquivo Arquivo teste %';
insert into public.movements(item_id,type,qty,unidade,who_name,at)
 select id,'entrada',1,'un','Teste',now() from public.items where name='Arquivo Arquivo teste cozinha';
update public.settings set arquivo_meses=12 where id=true;
set local role authenticated;
set local request.jwt.claim.sub='11111111-1111-1111-1111-111111111187';
set local request.jwt.claim.role='authenticated';
do $$ declare n bigint; total int; soma numeric; a jsonb; ultimo public.movements;
begin
 select count(*) into n from public.movements;
 select sum(qty) into soma from public.items;
 a:=public.resumo_arquivamento();
 if (a->>'pendentes')::int<>2 then raise exception 'contagem pendente incorreta';end if;
 total:=public.arquivar_movimentos_antigos();
 if total<>2 or (select count(*) from public.movements)<>n or (select sum(qty) from public.items)<>soma then raise exception 'arquivamento alterou registros ou estoque';end if;
 if (select count(*) from public.consultar_movimentos('arquivados'))<>2 or (select count(*) from public.consultar_movimentos('ativos'))<>1 then raise exception 'filtro de arquivo incorreto';end if;
 if public.arquivar_movimentos_antigos()<>0 then raise exception 'arquivamento não idempotente';end if;
 select * into ultimo from public.consultar_movimentos('todos',null,null,1);
 if (select count(*) from public.consultar_movimentos('todos',ultimo.at,ultimo.id,250))<>2 then raise exception 'paginação incorreta';end if;
 if not exists(select 1 from public.audit_log where tipo='arquivamento' and actor_id=auth.uid()) then raise exception 'auditoria ausente';end if;
 perform set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111186',true);
 if (select count(*) from public.consultar_movimentos('arquivados'))<>1 then raise exception 'RLS do arquivo incorreta';end if;
 begin
  perform public.arquivar_movimentos_antigos();
  raise exception 'TESTE FALHOU: padrão arquivou';
 exception when others then if sqlerrm not like 'só um administrador%' then raise;end if;end;
end $$;
reset role;
-- Após remoção de item o snapshot histórico deve continuar disponível.
delete from public.items where name='Arquivo Arquivo teste cozinha';
do $$ begin
 if not exists(select 1 from public.movements where item_id is null and item_nome_historico='Arquivo Arquivo teste cozinha' and item_area_historico='cozinha' and arquivado_em is not null) then raise exception 'histórico perdido na remoção do produto';end if;
end $$;
rollback;
