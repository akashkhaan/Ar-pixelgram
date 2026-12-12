-- Deleted reels/posts/videos and expired stories: remove their files from Storage permanently.
create extension if not exists pg_net;

create table if not exists public.media_delete_queue (
  url text primary key,
  queued_at timestamptz not null default now(),
  attempts int not null default 0,
  done_at timestamptz
);
alter table public.media_delete_queue enable row level security;
revoke all on public.media_delete_queue from anon, authenticated;

create or replace function public.queue_media_urls(urls text[])
returns void language sql security definer set search_path = public as $$
  insert into public.media_delete_queue(url)
  select distinct split_part(u, '?', 1) from unnest(urls) u
  where u ~ '^https://ojctcqahhkdehtgffzvx\.supabase\.co/storage/v1/object/public/(reels|posts|videos|stories)/'
  on conflict (url) do nothing;
$$;

create or replace function public.trg_queue_deleted_media()
returns trigger language plpgsql security definer set search_path = public as $$
declare j jsonb := to_jsonb(old);
begin
  perform public.queue_media_urls(array[j->>'video_url', j->>'thumbnail_url', j->>'image_url']);
  return old;
end $$;

drop trigger if exists trg_media_cleanup on public.reels;
create trigger trg_media_cleanup after delete on public.reels for each row execute function public.trg_queue_deleted_media();
drop trigger if exists trg_media_cleanup on public.posts;
create trigger trg_media_cleanup after delete on public.posts for each row execute function public.trg_queue_deleted_media();
drop trigger if exists trg_media_cleanup on public.videos;
create trigger trg_media_cleanup after delete on public.videos for each row execute function public.trg_queue_deleted_media();
drop trigger if exists trg_media_cleanup on public.stories;
create trigger trg_media_cleanup after delete on public.stories for each row execute function public.trg_queue_deleted_media();

create or replace function public.process_media_delete_queue()
returns void language plpgsql security definer set search_path = public as $$
declare
  r record; b text; p text; k text;
begin
  -- Story khatam (24 ghante) hote hi uski file queue me.
  perform public.queue_media_urls(array[s.image_url, s.thumbnail_url])
  from public.stories s where s.expires_at < now();

  select decrypted_secret into k from vault.decrypted_secrets where name = 'media_cleanup_service_key' limit 1;
  if k is null then return; end if;

  for r in select url from public.media_delete_queue where done_at is null and attempts < 6 order by queued_at limit 300 loop
    b := substring(r.url from '/object/public/([^/]+)/');
    p := substring(r.url from '/object/public/[^/]+/(.+)$');
    -- Agar yahi file kisi aur reel/post/video/chalu story me lagi hai to mat hatao.
    if exists (select 1 from public.reels where video_url like '%' || p || '%' or thumbnail_url like '%' || p || '%')
       or exists (select 1 from public.posts where image_url like '%' || p || '%')
       or exists (select 1 from public.videos where video_url like '%' || p || '%' or thumbnail_url like '%' || p || '%')
       or exists (select 1 from public.stories where expires_at >= now() and (image_url like '%' || p || '%' or thumbnail_url like '%' || p || '%')) then
      update public.media_delete_queue set done_at = now() where url = r.url;
    elsif not exists (select 1 from storage.objects o where o.bucket_id = b and o.name = p) then
      update public.media_delete_queue set done_at = now() where url = r.url;
    else
      perform net.http_delete(
        url := 'https://ojctcqahhkdehtgffzvx.supabase.co/storage/v1/object/' || b || '/' || p,
        headers := jsonb_build_object('Authorization', 'Bearer ' || k, 'apikey', k)
      );
      update public.media_delete_queue set attempts = attempts + 1 where url = r.url;
    end if;
  end loop;
end $$;
revoke all on function public.process_media_delete_queue() from public, anon, authenticated;
revoke all on function public.queue_media_urls(text[]) from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'media-storage-cleanup';
select cron.schedule('media-storage-cleanup', '*/10 * * * *', 'select public.process_media_delete_queue()');

-- One-time helper to store the service key in Vault (called once by service_role, then dropped).
create or replace function public._set_media_cleanup_key(k text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from vault.secrets where name = 'media_cleanup_service_key';
  perform vault.create_secret(k, 'media_cleanup_service_key');
end $$;
revoke all on function public._set_media_cleanup_key(text) from public, anon, authenticated;
grant execute on function public._set_media_cleanup_key(text) to service_role;
