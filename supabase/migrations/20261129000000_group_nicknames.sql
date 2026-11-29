-- Group nicknames: har member kisi bhi member ka nickname set kar sakta hai, sabko dikhta hai.
create table if not exists public.group_nicknames (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 20),
  set_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  updated_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

alter table public.group_nicknames enable row level security;
grant select, insert, update, delete on public.group_nicknames to authenticated;
grant all on public.group_nicknames to service_role;

drop policy if exists "members read nicknames" on public.group_nicknames;
create policy "members read nicknames" on public.group_nicknames
  for select to authenticated using (public.is_group_member(group_id));

drop policy if exists "members set nicknames" on public.group_nicknames;
create policy "members set nicknames" on public.group_nicknames
  for insert to authenticated
  with check (public.is_group_member(group_id) and public.is_group_member(group_id, user_id) and set_by = auth.uid());

drop policy if exists "members update nicknames" on public.group_nicknames;
create policy "members update nicknames" on public.group_nicknames
  for update to authenticated using (public.is_group_member(group_id))
  with check (public.is_group_member(group_id));

drop policy if exists "members delete nicknames" on public.group_nicknames;
create policy "members delete nicknames" on public.group_nicknames
  for delete to authenticated using (public.is_group_member(group_id));

-- Invite link ka WhatsApp/Instagram preview (group naam + photo) bina login ke
grant execute on function public.preview_group_by_invite(text) to anon;

do $$ begin
  alter publication supabase_realtime add table public.group_nicknames;
exception when others then null; end $$;
