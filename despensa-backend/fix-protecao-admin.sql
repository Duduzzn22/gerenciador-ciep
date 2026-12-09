-- Correção do gatilho de proteção do último administrador.
-- Rode isto no SQL Editor do Supabase (não precisa rodar o schema.sql
-- inteiro de novo, só isto).
--
-- O que estava acontecendo: o gatilho bloqueava a exclusão do único admin
-- mesmo quando era você, o dono do projeto, apagando um usuário direto em
-- Authentication > Users — por isso o erro "Database error deleting user".
-- Agora ele só protege quando a ação vem de dentro do app (alguém logado
-- tentando se auto-rebaixar ou se auto-remover pelo próprio sistema).

create or replace function public.proteger_ultimo_admin()
returns trigger language plpgsql security definer set search_path = '' as $$
declare total_admins int;
begin
 if auth.uid() is not null then
   if tg_op='UPDATE' and not public.is_admin() then
     if new.id is distinct from old.id or new.role is distinct from old.role
       or new.area is distinct from old.area or new.approved is distinct from old.approved
       or new.created_at is distinct from old.created_at then
       raise exception 'Somente administrador pode alterar permissões ou aprovar usuários';
     end if;
   end if;
   if old.approved and old.role='admin' then
     if tg_op='DELETE' or (tg_op='UPDATE' and (not new.approved or new.role<>'admin')) then
       perform pg_advisory_xact_lock(481729,4);
       select count(*) into total_admins from public.profiles where approved and role='admin';
       if total_admins<=1 then raise exception 'não é possível remover ou rebaixar o único administrador'; end if;
     end if;
   end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end;
$$;
