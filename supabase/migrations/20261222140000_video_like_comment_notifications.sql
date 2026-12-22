-- Video par like/comment ke notifications allow karo
do $$
declare
  allowed text[] := array[
    'like','comment','follow','follow_request','follow_accepted','verified',
    'broadcast','suspended','story_like','story_reply','reel_like','reel_comment',
    'comment_reply','message','new_story','new_post','new_reel','new_video',
    'group_mention','group_message','group_call',
    'comment_like','reel_comment_like','video_comment_like',
    'mention','reel_mention','video_mention',
    'video_like','video_comment'
  ];
begin
  alter table public.notifications drop constraint if exists notifications_type_check;
  execute format(
    'alter table public.notifications add constraint notifications_type_check check (type = any(%L::text[]))',
    allowed
  );
end $$;
