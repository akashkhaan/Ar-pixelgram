-- Server sirf locked (E2EE) chat text accept kare. Delete/unsend markers me koi user text nahi hota.
create or replace function public.e2ee_require_locked_content()
returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.content is not distinct from old.content then return new; end if;
  if new.content is null or new.content = '' or new.content like '🔒e2ee:v1:%'
     or new.content like '[UNSENT]:%' or new.content = 'Message deleted' then
    return new;
  end if;
  raise exception 'e2ee_required' using hint = 'Update Pixelgram to send end-to-end encrypted messages.';
end;
$$;

drop trigger if exists trg_e2ee_require_locked on public.messages;
create trigger trg_e2ee_require_locked before insert or update of content on public.messages
  for each row execute function public.e2ee_require_locked_content();

drop trigger if exists trg_e2ee_require_locked on public.group_messages;
create trigger trg_e2ee_require_locked before insert or update of content on public.group_messages
  for each row execute function public.e2ee_require_locked_content();
