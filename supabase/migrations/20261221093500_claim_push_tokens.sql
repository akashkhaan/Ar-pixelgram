-- Phone/browser notification token ko abhi login wale account pe shift karo
create or replace function public.register_device_token(p_token text, p_platform text default 'android', p_device_info text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or p_token is null or length(p_token) < 10 then
    return;
  end if;
  insert into public.device_tokens (user_id, token, platform, device_info, updated_at)
  values (auth.uid(), p_token, coalesce(p_platform,'android'), p_device_info, now())
  on conflict (token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        device_info = excluded.device_info,
        updated_at = now();
end;
$$;
revoke all on function public.register_device_token(text,text,text) from public, anon;
grant execute on function public.register_device_token(text,text,text) to authenticated;

create or replace function public.device_tokens_claim_token()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Same phone token pehle kisi aur account pe tha to use hata do,
  -- taaki ye phone ab sirf abhi login wale account ke notification le.
  delete from public.device_tokens where token = new.token and user_id is distinct from new.user_id;
  return new;
end; $$;
drop trigger if exists device_tokens_claim_token on public.device_tokens;
create trigger device_tokens_claim_token before insert on public.device_tokens
for each row execute function public.device_tokens_claim_token();

create or replace function public.push_subscriptions_claim_endpoint()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.push_subscriptions where endpoint = new.endpoint and user_id is distinct from new.user_id;
  return new;
end; $$;
drop trigger if exists push_subscriptions_claim_endpoint on public.push_subscriptions;
create trigger push_subscriptions_claim_endpoint before insert on public.push_subscriptions
for each row execute function public.push_subscriptions_claim_endpoint();
revoke all on function public.device_tokens_claim_token() from public, anon, authenticated;
revoke all on function public.push_subscriptions_claim_endpoint() from public, anon, authenticated;
