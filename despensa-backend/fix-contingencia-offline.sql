begin;
-- Etapa 13: recibos idempotentes e cancelamento definitivo, na mesma transação.
create table if not exists despensa_privado.recibos_movimento (
  actor_uuid uuid not null,
  operacao_id uuid not null,
  dados jsonb not null,
  status text not null check(status in ('reservado','aplicado','cancelado')),
  movimento_id uuid,
  registrado_em timestamptz not null default clock_timestamp(),
  primary key(actor_uuid,operacao_id),
  check ((status='aplicado')=(movimento_id is not null))
);
alter table despensa_privado.recibos_movimento enable row level security;
revoke all on despensa_privado.recibos_movimento from public,authenticated;

-- A função pública é a única fronteira para gravar/reconciliar o recibo.
-- A RPC existente continua responsável por estoque, unidade, área e auditoria.
create or replace function public.confirmar_movimento_pendente(
 p_operacao_id uuid,p_actor_id uuid,p_competencia text,p_item_id uuid,p_tipo text,
 p_qty numeric,p_unidade text,p_fornecedor text,p_motivo text,p_nota text,
 p_cancelar boolean default false
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_actor uuid:=auth.uid();
 v_payload jsonb;
 v_recibo despensa_privado.recibos_movimento;
 v_mov public.movements;
begin
 if v_actor is null or p_actor_id is distinct from v_actor or public.is_approved() is not true then
  raise exception 'Perfil sem acesso à pendência';
 end if;
 if p_operacao_id is null or p_item_id is null or p_competencia is null or p_competencia !~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
  or p_tipo is null or p_tipo not in('entrada','saida') or p_qty is null or p_qty<=0
  or p_qty::text in('NaN','Infinity','-Infinity') or p_unidade is null or p_cancelar is null
  or length(coalesce(p_fornecedor,''))>500 or length(coalesce(p_motivo,''))>500 or length(coalesce(p_nota,''))>1000 then
  raise exception 'Dados da pendência inválidos';
 end if;
 if p_tipo='entrada' and nullif(btrim(coalesce(p_fornecedor,'')),'') is null then raise exception 'Informe o fornecedor'; end if;
 v_payload:=jsonb_build_object('competencia',p_competencia,'item_id',p_item_id,'tipo',p_tipo,'qty',p_qty,'unidade',p_unidade,
 'fornecedor',coalesce(p_fornecedor,''),'motivo',coalesce(p_motivo,''),'nota',coalesce(p_nota,''));
 insert into despensa_privado.recibos_movimento(actor_uuid,operacao_id,dados,status)
 values(v_actor,p_operacao_id,v_payload,'reservado') on conflict(actor_uuid,operacao_id) do nothing;
 select * into strict v_recibo from despensa_privado.recibos_movimento
 where actor_uuid=v_actor and operacao_id=p_operacao_id for update;
 if v_recibo.dados is distinct from v_payload then raise exception 'Identificador já utilizado com dados diferentes';end if;
 -- Repetições devolvem o recibo original, inclusive após mudança de mês,
 -- arquivamento, estorno ou remoção do produto. Não recriam movimento.
 if v_recibo.status in('aplicado','cancelado') then
  return jsonb_build_object('operacao_id',p_operacao_id,'status',v_recibo.status,'movimento_id',v_recibo.movimento_id);
 end if;
 if p_cancelar then
  update despensa_privado.recibos_movimento set status='cancelado'
   where actor_uuid=v_actor and operacao_id=p_operacao_id;
  return jsonb_build_object('operacao_id',p_operacao_id,'status','cancelado','movimento_id',null);
 end if;
 if p_competencia<>to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM') then
  raise exception 'Competência encerrada: solicite conciliação à direção';
 end if;
 v_mov:=public.registrar_movimento(p_item_id,p_tipo,p_qty,p_unidade,p_fornecedor,p_motivo,p_nota);
 update despensa_privado.recibos_movimento set status='aplicado',movimento_id=v_mov.id
 where actor_uuid=v_actor and operacao_id=p_operacao_id;
 return jsonb_build_object('operacao_id',p_operacao_id,'status','aplicado','movimento_id',v_mov.id);
end $$;
revoke execute on function public.confirmar_movimento_pendente(uuid,uuid,text,uuid,text,numeric,text,text,text,text,boolean) from public;
grant execute on function public.confirmar_movimento_pendente(uuid,uuid,text,uuid,text,numeric,text,text,text,text,boolean) to authenticated;
do $$ begin
 if exists(select 1 from pg_roles where rolname='anon') then
  execute 'revoke execute on function public.confirmar_movimento_pendente(uuid,uuid,text,uuid,text,numeric,text,text,text,text,boolean) from anon';
  execute 'revoke all on despensa_privado.recibos_movimento from anon';
 end if;
end $$;

commit;
