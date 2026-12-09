\set ON_ERROR_STOP on
-- Banco descartável: stub-auth.sql + schema.sql, após etapa 04.
begin;
insert into auth.users(id,email,raw_user_meta_data) values
('11111111-1111-1111-1111-111111111190','nf-admin@example.invalid','{"name":"Admin NF"}'),
('11111111-1111-1111-1111-111111111189','nf-padrao@example.invalid','{"name":"Padrão NF"}');
update public.profiles set approved=true,role='admin',area='ambas' where id='11111111-1111-1111-1111-111111111190';
update public.profiles set approved=true where id='11111111-1111-1111-1111-111111111189';
set local role authenticated;
set local request.jwt.claim.sub='11111111-1111-1111-1111-111111111190';
set local request.jwt.claim.role='authenticated';
do $$
declare
 cat uuid; item uuid; nota jsonb; linhas jsonb; r jsonb; n int; q numeric; outra text;
 base text:='3326081122233300014455001000012346112345678'; soma int:=0; peso int:=2; dv int; i int;
begin
 insert into public.categories(nome,area) values('Teste NF atômica','limpeza') returning id into cat;
 insert into public.items(name,category_id,unit,qty) values('Detergente teste NF',cat,'un',3) returning id into item;
 nota:=jsonb_build_object('chave','33260811222333000144550010000123451123456789','numero','12345','fornecedor_cnpj','11222333000144','fornecedor_nome','Fornecedor Teste NF','data_emissao','2026-08-20');
 linhas:=jsonb_build_array(
 jsonb_build_object('item_id',item,'unidade','un','quantidade_total',12,'quantidade_nf',2,'cod_prod','DET'),
 jsonb_build_object('nome','Saco teste NF','category_id',cat,'unidade','un','quantidade_total',400,'quantidade_nf',4,'cod_prod','SACO'));
 r:=public.importar_nota_fiscal(nota,linhas);
 if (r->>'duplicada')::boolean or jsonb_array_length(r->'itens')<>2 then raise exception 'Importação inicial falhou'; end if;
 if (select qty from public.items where id=item)<>15 then raise exception 'Saldo incorreto'; end if;
 if (select qty from public.items where name='Saco teste NF')<>400 then raise exception 'Cadastro novo incorreto'; end if;
 if (select unidades_por_embalagem from public.fornecedor_produtos where cod_prod_nf='SACO' and fornecedor_cnpj='11222333000144')<>100 then raise exception 'Conversão incorreta'; end if;
 select count(*) into n from public.movements;
 r:=public.importar_nota_fiscal(nota,linhas);
 if not (r->>'duplicada')::boolean or (select count(*) from public.movements)<>n or (select qty from public.items where id=item)<>15 then raise exception 'Repetição duplicou estoque'; end if;
 -- Segunda chave sintética válida, com número distinto; segunda linha inválida.
 for i in reverse 43..1 loop soma:=soma+substring(base,i,1)::int*peso;peso:=case when peso=9 then 2 else peso+1 end;end loop;
 dv:=11-soma%11;if dv>=10 then dv:=0;end if;
 outra:=base||dv::text;
 begin
  perform public.importar_nota_fiscal(nota||jsonb_build_object('chave',outra,'numero','12346'),jsonb_build_array(linhas->0,(linhas->1)||jsonb_build_object('quantidade_total',0)));
  raise exception 'TESTE FALHOU: nota parcial';
 exception when others then if sqlerrm not like 'Quantidade inválida%' then raise;end if;end;
 if (select qty from public.items where id=item)<>15 or (select count(*) from public.movements)<>n or exists(select 1 from public.notas_fiscais_importadas where chave=outra) then raise exception 'Rollback incompleto';end if;
 perform set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111189',true);
 begin
  perform public.importar_nota_fiscal(nota,linhas);
  raise exception 'TESTE FALHOU: padrão importou';
 exception when others then if sqlerrm not like 'Somente administrador%' then raise;end if;end;
 if exists(select 1 from public.notas_fiscais_importadas) then raise exception 'Padrão vê notas';end if;
end $$;
rollback;
