-- WhatsApp jaisa E2EE: (1) baad me aaye devices ke liye key-share, (2) group notification me text leak band,
-- (3) server bina-lock (plain) chat text accept nahi karta.

create table if not exists public.e2ee_key_shares (
  message_id uuid not null,
  msg_kind text not null check (msg_kind in ('dm','group')),
  device_id text not null references public.e2ee_device_keys(device_id) on delete cascade,
  wrapped text not null,
  sharer_device text not null,
  sharer_pub text not null,
  salt text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, device_id)
);
create index if not exists e2ee_key_shares_device_idx on public.e2ee_key_shares(device_id);

-- Kya ye user is message ki baat-cheet ka hissa hai? (group me: message ke waqt member tha)
create or replace function public.e2ee_is_participant(p_kind text, p_message_id uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case p_kind
    when 'dm' then exists (select 1 from messages m where m.id = p_message_id and p_user in (m.sender_id, m.receiver_id))
    when 'group' then exists (
      select 1 from group_messages gm join group_members mem on mem.group_id = gm.group_id
      where gm.id = p_message_id and mem.user_id = p_user
        and (mem.joined_at is null or mem.joined_at <= gm.created_at + interval '1 minute'))
    else false end;
$$;
revoke all on function public.e2ee_is_participant(text, uuid, uuid) from public;
grant execute on function public.e2ee_is_participant(text, uuid, uuid) to authenticated;

alter table public.e2ee_key_shares enable row level security;
grant select, insert on public.e2ee_key_shares to authenticated;
grant all on public.e2ee_key_shares to service_role;

drop policy if exists "participants read shares" on public.e2ee_key_shares;
create policy "participants read shares" on public.e2ee_key_shares
  for select to authenticated using (public.e2ee_is_participant(msg_kind, message_id, auth.uid()));

drop policy if exists "participants share keys" on public.e2ee_key_shares;
create policy "participants share keys" on public.e2ee_key_shares
  for insert to authenticated with check (
    exists (select 1 from public.e2ee_device_keys d where d.device_id = sharer_device and d.user_id = auth.uid())
    and public.e2ee_is_participant(msg_kind, message_id, auth.uid())
    and public.e2ee_is_participant(msg_kind, message_id, (select d.user_id from public.e2ee_device_keys d where d.device_id = e2ee_key_shares.device_id))
  );

-- Group notification row me message ka text nahi jayega.
create or replace function public.notify_group_message()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications(user_id, actor_id, type, message, group_id)
  select gm.user_id, new.sender_id, 'message',
         case when new.content like '🔒e2ee:%' then '🔒 New message' else left(new.content, 120) end,
         new.group_id
  from public.group_members gm
  where gm.group_id = new.group_id and gm.user_id <> new.sender_id;
  return new;
end;
$$;
