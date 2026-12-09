\set ON_ERROR_STOP on
-- Banco descartável: stub-auth.sql, schema.sql, depois este teste.
begin;
insert into auth.users(id,email,raw_user_meta_data) values ('11111111-1111-1111-1111-111111111198','sync@example.invalid','{"name":"Sync teste"}');
update public.profiles set role='admin',area='ambas',approved=true where id='11111111-1111-1111-1111-111111111198';
do $$
declare
  actor uuid := '11111111-1111-1111-1111-111111111198';
  cat uuid; item uuid; a uuid; b uuid; antigo uuid; lote uuid; dados jsonb;
  ano int := extract(year from now() at time zone 'America/Sao_Paulo');
  mes int := extract(month from now() at time zone 'America/Sao_Paulo');
  h text := repeat('a',64);
begin
  insert into public.categories(nome,area) values('Teste sync lote','cozinha') returning id into cat;
  insert into public.items(name,category_id,unit,qty) values('Teste sync lote',cat,'kg',10) returning id into item;
  insert into public.planilha_merenda_mapa(item_id,genero_planilha) values(item,'TESTE SYNC');
  insert into public.movements(item_id,type,qty,unidade,who_name) values(item,'entrada',1,'kg','teste') returning id into a;
  insert into public.movements(item_id,type,qty,unidade,who_name) values(item,'entrada',2,'kg','teste') returning id into b;
  insert into public.movements(item_id,type,qty,unidade,who_name,at) values(item,'entrada',3,'kg','teste',(date_trunc('month',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo') - interval '1 second') returning id into antigo;
  dados:=public.reservar_sync_merenda(ano,mes,'arquivo-teste',actor);
  lote:=(dados->>'id')::uuid;
  if jsonb_array_length(dados->'mov_ids')<>2 then raise exception 'competência incorreta'; end if;
  begin
    perform public.reservar_sync_merenda(ano,mes,'arquivo-teste',actor);
    raise exception 'TESTE FALHOU: concorrência';
  exception when others then if sqlerrm not like 'Existe um lote%' then raise; end if; end;
  begin
    update public.movements set estornado=true where id=a;
    raise exception 'TESTE FALHOU: estorno de reservado';
  exception when others then if sqlerrm not like 'Movimentação reservada%' then raise; end if; end;
  perform public.preparar_sync_merenda(lote,array[a],repeat('b',64),h);
  perform public.cancelar_reserva_sync_merenda(lote);
  if (select estado from public.sync_merenda_lotes where id=lote)<>'preparado' then raise exception 'upload incerto desbloqueado'; end if;
  begin
    perform public.finalizar_sync_merenda(lote,repeat('c',64));
    raise exception 'TESTE FALHOU: hash errado';
  exception when others then if sqlerrm not like 'Arquivo não corresponde%' then raise; end if; end;
  if public.finalizar_sync_merenda(lote,h)<>1 then raise exception 'confirmação incorreta'; end if;
  if public.finalizar_sync_merenda(lote,h)<>1 then raise exception 'repetição não idempotente'; end if;
  if (select sincronizado_planilha_em from public.movements where id=a) is null then raise exception 'linha aplicada não confirmada'; end if;
  if exists(select 1 from public.movements where id in(b,antigo) and sincronizado_planilha_em is not null) then raise exception 'linha não aplicada confirmada'; end if;
  dados:=public.reservar_sync_merenda(ano,mes,'arquivo-teste',actor);
  if jsonb_array_length(dados->'mov_ids')<>1 then raise exception 'pendência residual incorreta'; end if;
  perform public.cancelar_reserva_sync_merenda((dados->>'id')::uuid);
end $$;
rollback;
