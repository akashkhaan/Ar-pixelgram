-- Media now lives on Backblaze B2 (served through the b2-media function).
-- Deleted reels/posts/videos and expired stories are removed from B2 the same way as from Supabase storage.

create or replace function public.queue_media_urls(urls text[])
returns void language sql security definer set search_path = public as $$
  insert into public.media_delete_queue(url)
  select distinct split_part(u, '?', 1) from unnest(urls) u
  where u ~ '^https://ojctcqahhkdehtgffzvx\.supabase\.co/storage/v1/object/public/(reels|posts|videos|stories)/'
     or u ~ '^https://ojctcqahhkdehtgffzvx\.supabase\.co/functions/v1/b2-media/(reels|posts|videos|stories)/'
  on conflict (url) do nothing;
$$;

create or replace function public.process_media_delete_queue()
returns void language plpgsql security definer set search_path = public as $$
declare
  r record; b text; p text; k text; t text;
begin
  -- Story khatam (24 ghante) hote hi uski file queue me.
  perform public.queue_media_urls(array[s.image_url, s.thumbnail_url])
  from public.stories s where s.expires_at < now();

  select decrypted_secret into k from vault.decrypted_secrets where name = 'media_cleanup_service_key' limit 1;
  select decrypted_secret into t from vault.decrypted_secrets where name = 'b2_cleanup_token' limit 1;

  for r in select url from public.media_delete_queue where done_at is null and attempts < 6 order by queued_at limit 300 loop
    if r.url like '%/functions/v1/b2-media/%' then
      p := substring(r.url from '/functions/v1/b2-media/(.+)$');
    else
      b := substring(r.url from '/object/public/([^/]+)/');
      p := substring(r.url from '/object/public/[^/]+/(.+)$');
    end if;
    -- Agar yahi file kisi aur reel/post/video/chalu story me lagi hai to mat hatao.
    if exists (select 1 from public.reels where video_url like '%' || p || '%' or thumbnail_url like '%' || p || '%')
       or exists (select 1 from public.posts where image_url like '%' || p || '%')
       or exists (select 1 from public.videos where video_url like '%' || p || '%' or thumbnail_url like '%' || p || '%')
       or exists (select 1 from public.stories where expires_at >= now() and (image_url like '%' || p || '%' or thumbnail_url like '%' || p || '%')) then
      update public.media_delete_queue set done_at = now() where url = r.url;
    elsif r.url like '%/functions/v1/b2-media/%' then
      if t is null then continue; end if;
      perform net.http_post(
        url := 'https://ojctcqahhkdehtgffzvx.supabase.co/functions/v1/b2-media',
        body := jsonb_build_object('action', 'delete', 'keys', jsonb_build_array(p)),
        headers := jsonb_build_object('Authorization', 'Bearer ' || t, 'Content-Type', 'application/json')
      );
      -- B2 delete is idempotent; the bucket lifecycle rule removes hidden versions after 1 day.
      update public.media_delete_queue set attempts = attempts + 1, done_at = now() where url = r.url;
    elsif k is null then
      continue;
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
