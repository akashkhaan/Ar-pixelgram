-- End-to-end encryption: har device ki PUBLIC key yahan. Private key sirf device par rehti hai.
create table if not exists public.e2ee_device_keys (
  device_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  public_key text not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists e2ee_device_keys_user_idx on public.e2ee_device_keys(user_id);

alter table public.e2ee_device_keys enable row level security;
grant select, insert, update, delete on public.e2ee_device_keys to authenticated;
grant all on public.e2ee_device_keys to service_role;

drop policy if exists "read public keys" on public.e2ee_device_keys;
create policy "read public keys" on public.e2ee_device_keys
  for select to authenticated using (true);

drop policy if exists "own device insert" on public.e2ee_device_keys;
create policy "own device insert" on public.e2ee_device_keys
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "own device update" on public.e2ee_device_keys;
create policy "own device update" on public.e2ee_device_keys
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own device delete" on public.e2ee_device_keys;
create policy "own device delete" on public.e2ee_device_keys
  for delete to authenticated using (user_id = auth.uid());
