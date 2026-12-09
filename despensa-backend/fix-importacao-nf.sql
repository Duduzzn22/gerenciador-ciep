-- Executar após etapa 04, em homologação.
begin;
-- Etapa 05 — registro permanente de NF-e/NFC-e e lançamento atômico.
create table if not exists public.notas_fiscais_importadas (
 id uuid primary key default gen_random_uuid(),
 chave text not null unique check(chave ~ '^[0-9]{44}$'),
 fornecedor_cnpj text not null,
 fornecedor_nome text not null,
 modelo text not null,
 serie text not null,
 numero text not null,
 data_emissao date,
 actor_id uuid references public.profiles(id) on delete set null,
 importado_em timestamptz not null default now(),
 resultado jsonb not null default '[]'::jsonb,
 unique(fornecedor_cnpj,modelo,serie,numero)
);
alter table public.notas_fiscais_importadas enable row level security;
revoke all on public.notas_fiscais_importadas from public,authenticated;
grant select on public.notas_fiscais_importadas to authenticated;
drop policy if exists notas_fiscais_admin_select on public.notas_fiscais_importadas;
create policy notas_fiscais_admin_select on public.notas_fiscais_importadas for select to authenticated using(public.is_admin());

create or replace function public.importar_nota_fiscal(p_nota jsonb,p_itens jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 chave_nf text; cnpj text; modelo_nf text; serie_nf text; numero_nf text;
 fornecedor text; emissao date; ator text; nota_id uuid; existente public.notas_fiscais_importadas;
 linha jsonb; produto public.items; movimento public.movements;
 produto_id uuid; cat_id uuid; nome_prod text; unidade text; codigo text;
 qtd numeric; qtd_nf numeric; minimo numeric; fator numeric;
 total int:=0; resultados jsonb:='[]'::jsonb; codigos text[]:='{}';
 soma int:=0; peso int:=2; dv int; pos int; duplicados int;
begin
 if auth.uid() is null or not public.is_admin() then raise exception 'Somente administrador aprovado pode importar nota fiscal'; end if;
 select name into ator from public.profiles where id=auth.uid();
 if jsonb_typeof(p_nota) is distinct from 'object' or jsonb_typeof(p_itens) is distinct from 'array' then raise exception 'Dados da nota inválidos'; end if;
 if jsonb_array_length(p_itens) not between 1 and 500 then raise exception 'Informe de 1 a 500 itens em uma única nota'; end if;
 -- Aceita apenas dígitos ou formatação com espaços/hífens/pontos.
 if coalesce(p_nota->>'chave','') !~ '^[0-9 .-]+$' then raise exception 'Informe a chave de acesso de 44 dígitos'; end if;
 chave_nf:=regexp_replace(p_nota->>'chave','[^0-9]','','g');
 if length(chave_nf)<>44 then raise exception 'Informe a chave de acesso de 44 dígitos'; end if;
 for pos in reverse 43..1 loop
   soma:=soma+substring(chave_nf,pos,1)::int*peso;
   peso:=case when peso=9 then 2 else peso+1 end;
 end loop;
 dv:=11-(soma%11); if dv>=10 then dv:=0; end if;
 if dv<>right(chave_nf,1)::int then raise exception 'Dígito verificador da chave fiscal inválido'; end if;
 cnpj:=substring(chave_nf,7,14); modelo_nf:=substring(chave_nf,21,2);
 serie_nf:=substring(chave_nf,23,3); numero_nf:=substring(chave_nf,26,9);
 if modelo_nf not in ('55','65') then raise exception 'Modelo fiscal não suportado'; end if;
 if cnpj is distinct from regexp_replace(coalesce(p_nota->>'fornecedor_cnpj',''),'[^0-9]','','g') then raise exception 'CNPJ não corresponde à chave fiscal'; end if;
 if coalesce(p_nota->>'numero','') !~ '^[0-9]+$' or length(p_nota->>'numero')>9 then raise exception 'Número da nota inválido'; end if;
 if lpad(p_nota->>'numero',9,'0')<>numero_nf then raise exception 'Número não corresponde à chave fiscal'; end if;
 fornecedor:=nullif(btrim(p_nota->>'fornecedor_nome'),'');
 if fornecedor is null or length(fornecedor)>300 then raise exception 'Informe o fornecedor'; end if;
 emissao:=nullif(btrim(p_nota->>'data_emissao'),'')::date;
 if emissao is not null and to_char(emissao,'YYMM')<>substring(chave_nf,3,4) then raise exception 'Data de emissão não corresponde ao mês da chave fiscal'; end if;
 -- Serializa as importações do próprio fluxo e protege o registro único.
 perform pg_advisory_xact_lock(481729,5);
 select * into existente from public.notas_fiscais_importadas n where n.chave=chave_nf
   or (n.fornecedor_cnpj=cnpj and n.modelo=modelo_nf and n.serie=serie_nf and n.numero=numero_nf);
 if found then return jsonb_build_object('duplicada',true,'nota_id',existente.id,'chave',existente.chave,'importado_em',existente.importado_em,'itens',existente.resultado); end if;
 insert into public.notas_fiscais_importadas(chave,fornecedor_cnpj,fornecedor_nome,modelo,serie,numero,data_emissao,actor_id)
 values(chave_nf,cnpj,fornecedor,modelo_nf,serie_nf,numero_nf,emissao,auth.uid()) returning id into nota_id;
 -- Bloqueio conservador para notas antigas que ainda têm descrição no histórico.
 if exists(select 1 from public.movements m where lower(btrim(m.fornecedor))=lower(btrim(p_nota->>'fornecedor_nome'))
  and m.nota ~ '^Importação de NF nº [0-9]+$'
  and ltrim(regexp_replace(m.nota,'^Importação de NF nº ',''),'0')=ltrim(numero_nf,'0')) then
  raise exception 'Possível importação anterior sem chave fiscal; confira o histórico antes de prosseguir';
 end if;
 for linha in select value from jsonb_array_elements(p_itens) loop
  if jsonb_typeof(linha) is distinct from 'object' then raise exception 'Item inválido'; end if;
  qtd:=nullif(linha->>'quantidade_total','')::numeric;
  qtd_nf:=nullif(linha->>'quantidade_nf','')::numeric;
  if qtd is null or qtd<=0 or qtd::text in ('NaN','Infinity','-Infinity')
     or qtd_nf is null or qtd_nf<=0 or qtd_nf::text in ('NaN','Infinity','-Infinity') then raise exception 'Quantidade inválida na nota'; end if;
  unidade:=nullif(btrim(linha->>'unidade'),'');
  if unidade is null or length(unidade)>40 then raise exception 'Unidade inválida'; end if;
  codigo:=nullif(btrim(linha->>'cod_prod'),'');
  if codigo is not null and codigo=any(codigos) then raise exception 'Código de produto repetido na nota; consolide as linhas antes de importar: %',codigo; end if;
  if codigo is not null then codigos:=array_append(codigos,codigo); end if;
  produto_id:=nullif(linha->>'item_id','')::uuid;
  if produto_id is null then
   nome_prod:=nullif(btrim(linha->>'nome'),'');
   cat_id:=nullif(linha->>'category_id','')::uuid;
   minimo:=coalesce(nullif(linha->>'minimo','')::numeric,0);
   if nome_prod is null or length(nome_prod)>300 or cat_id is null or minimo<0 or minimo::text in ('NaN','Infinity','-Infinity') then raise exception 'Cadastro de produto inválido'; end if;
   if exists(select 1 from public.items i where i.category_id=cat_id and lower(btrim(i.name))=lower(nome_prod)) then raise exception 'Produto já cadastrado: %. Vincule o item existente.',nome_prod; end if;
   insert into public.items(name,category_id,unit,qty,min,criado_por) values(nome_prod,cat_id,unidade,0,minimo,ator) returning * into produto;
   produto_id:=produto.id;
   insert into public.audit_log(tipo,descricao,actor_id) values('produto','Produto cadastrado via NF: '||produto.name,auth.uid());
  else
   select * into produto from public.items where id=produto_id for update;
   if not found then raise exception 'Produto vinculado não encontrado'; end if;
   if unidade is distinct from produto.unit then raise exception 'Unidade alterada para %; revise a nota',produto.name; end if;
  end if;
  -- RPC da etapa 03 valida autorização, unidade e saldo; falhas revertem toda a nota.
  movimento:=public.registrar_movimento(produto_id,'entrada',qtd,unidade,fornecedor,'','NF-e chave '||chave_nf);
  if codigo is not null then
   fator:=qtd/qtd_nf;
   if fator<=0 or fator::text in ('NaN','Infinity','-Infinity') then raise exception 'Conversão inválida'; end if;
   insert into public.fornecedor_produtos(fornecedor_cnpj,fornecedor_nome,cod_prod_nf,descricao_nf,item_id,item_nome,unidade_nf,unidades_por_embalagem,atualizado_por,atualizado_em)
    values(cnpj,fornecedor,codigo,linha->>'descricao_nf',produto_id,produto.name,linha->>'unidade_nf',fator,ator,now())
    on conflict(fornecedor_cnpj,cod_prod_nf) do update set fornecedor_nome=excluded.fornecedor_nome,descricao_nf=excluded.descricao_nf,
    item_id=excluded.item_id,item_nome=excluded.item_nome,unidade_nf=excluded.unidade_nf,unidades_por_embalagem=excluded.unidades_por_embalagem,
    atualizado_por=excluded.atualizado_por,atualizado_em=excluded.atualizado_em;
  end if;
  resultados:=resultados||jsonb_build_array(jsonb_build_object('item_id',produto_id,'movimento_id',movimento.id,'nome',produto.name,'quantidade',qtd,'unidade',unidade,'cod_prod',codigo));
  total:=total+1;
 end loop;
 update public.notas_fiscais_importadas set resultado=resultados where id=nota_id;
 insert into public.audit_log(tipo,descricao,actor_id) values('produto','NF importada: '||chave_nf||' ('||total||' linhas)',auth.uid());
 return jsonb_build_object('duplicada',false,'nota_id',nota_id,'chave',chave_nf,'itens',resultados);
end $$;
revoke execute on function public.importar_nota_fiscal(jsonb,jsonb) from public;
grant execute on function public.importar_nota_fiscal(jsonb,jsonb) to authenticated;
do $$ begin
 if exists(select 1 from pg_roles where rolname='anon') then
  execute 'revoke all on public.notas_fiscais_importadas from anon';
  execute 'revoke execute on function public.importar_nota_fiscal(jsonb,jsonb) from anon';
 end if;
end $$;

commit;
