-- Pixelgram Games v2 (Daman-style lobby): sirf coins. Koi real paisa na andar na bahar.
-- Lottery (Win Go / K3 / 5D / MotoRace) = sabke liye ek hi period + countdown (shared).
-- Aviator = sabke liye ek hi live round (shared), 2 bet panel, auto cashout.
-- Instant: Dice, Limbo, Plinko, Dragon Tiger, Andar Bahar, Money Coming slot, Vortex.
-- Step: Chicken Road. Saare result server par bante hain.

create table if not exists public.lottery_draws (
  game text not null, mode int not null, period bigint not null, result jsonb not null,
  created_at timestamptz not null default now(), primary key (game, mode, period)
);
alter table public.lottery_draws enable row level security;
drop policy if exists lottery_draws_select on public.lottery_draws;
create policy lottery_draws_select on public.lottery_draws for select to authenticated using (true);

create table if not exists public.lottery_bets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  game text not null, mode int not null, period bigint not null, choice text not null,
  amount bigint not null check (amount > 0), payout bigint not null default 0,
  status text not null default 'pending' check (status in ('pending','won','lost')),
  result jsonb, created_at timestamptz not null default now()
);
create index if not exists lottery_bets_user_idx on public.lottery_bets(user_id, game, created_at desc);
create index if not exists lottery_bets_pending_idx on public.lottery_bets(game, mode, period) where status = 'pending';
alter table public.lottery_bets enable row level security;
drop policy if exists lottery_bets_select on public.lottery_bets;
create policy lottery_bets_select on public.lottery_bets for select to authenticated using (user_id = auth.uid() or public.is_admin());

create table if not exists public.aviator_rounds (
  id bigserial primary key, starts_at timestamptz not null, crash numeric not null,
  crashed_at timestamptz not null, settled boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.aviator_rounds enable row level security;

create table if not exists public.aviator_bets (
  id uuid primary key default gen_random_uuid(),
  round_id bigint references public.aviator_rounds(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  slot int not null check (slot in (1,2)), amount bigint not null check (amount > 0),
  auto_cashout numeric, cashout_mult numeric, payout bigint not null default 0,
  status text not null check (status in ('queued','placed','cashed','lost','cancelled')),
  created_at timestamptz not null default now()
);
create index if not exists aviator_bets_round_idx on public.aviator_bets(round_id);
create index if not exists aviator_bets_user_idx on public.aviator_bets(user_id, created_at desc);
create index if not exists aviator_bets_queued_idx on public.aviator_bets(status) where status = 'queued';
alter table public.aviator_bets enable row level security;

CREATE OR REPLACE FUNCTION public._game_take(p_uid uuid, p_bet bigint, p_min bigint DEFAULT 10, p_max bigint DEFAULT 1000, p_throttle_ms integer DEFAULT 250)
 RETURNS game_wallets
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare w public.game_wallets;
begin
  if p_uid is null then raise exception 'Login karein'; end if;
  if p_bet is null or p_bet < p_min or p_bet > p_max then
    raise exception 'Bet % se % coins ke beech honi chahiye', p_min, p_max;
  end if;
  w := public._game_wallet_lock(p_uid);
  if p_throttle_ms > 0 and w.last_play_at is not null
     and w.last_play_at > clock_timestamp() - make_interval(secs => p_throttle_ms / 1000.0) then
    raise exception 'Thoda dheere khelein';
  end if;
  if w.coins < p_bet then raise exception 'Itne coins nahi hain'; end if;
  update public.game_wallets set coins = coins - p_bet, last_play_at = clock_timestamp(), updated_at = now()
    where user_id = p_uid returning * into w;
  return w;
end $function$;

CREATE OR REPLACE FUNCTION public._game_mask(p_uid uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(
    (select case when length(username) <= 2 then left(username,1) || '***'
                 else left(username,1) || '***' || right(username,1) end
       from public.profiles where user_id = p_uid), 'u***r')
$function$;

CREATE OR REPLACE FUNCTION public._ms(t timestamp with time zone)
 RETURNS bigint
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select floor(extract(epoch from t) * 1000)::bigint
$function$;

CREATE OR REPLACE FUNCTION public._lottery_modes(p_game text)
 RETURNS integer[]
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_game
    when 'wingo' then array[30,60,180,300]
    when 'k3' then array[60,180,300,600]
    when 'd5' then array[60,180,300,600]
    when 'moto' then array[60,180,300]
    else null end
$function$;

CREATE OR REPLACE FUNCTION public._lottery_gen(p_game text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare n int; d int[]; s int := 0; i int; ord int[];
begin
  if p_game = 'wingo' then
    n := floor(public._game_rand() * 10)::int;
    return jsonb_build_object('number', n, 'big', n >= 5,
      'colors', case n when 0 then '["red","violet"]'::jsonb when 5 then '["green","violet"]'::jsonb
                  else case when n % 2 = 1 then '["green"]'::jsonb else '["red"]'::jsonb end end);
  elsif p_game = 'k3' then
    d := array[1 + floor(public._game_rand()*6)::int, 1 + floor(public._game_rand()*6)::int, 1 + floor(public._game_rand()*6)::int];
    return jsonb_build_object('dice', to_jsonb(d), 'sum', d[1]+d[2]+d[3]);
  elsif p_game = 'd5' then
    d := array[]::int[];
    for i in 1..5 loop d := d || floor(public._game_rand()*10)::int; s := s + d[i]; end loop;
    return jsonb_build_object('digits', to_jsonb(d), 'sum', s);
  elsif p_game = 'moto' then
    select array_agg(x order by r) into ord from (select x, public._game_rand() r from generate_series(1,10) x) t;
    return jsonb_build_object('order', to_jsonb(ord), 'winner', ord[1]);
  end if;
  raise exception 'Game nahi mila';
end $function$;

CREATE OR REPLACE FUNCTION public._lottery_valid_choice(p_game text, p_choice text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_game
    when 'wingo' then p_choice in ('green','red','violet','big','small','0','1','2','3','4','5','6','7','8','9')
    when 'k3' then p_choice in ('big','small','odd','even','triple') or p_choice ~ '^s:(3|4|5|6|7|8|9|10|11|12|13|14|15|16|17|18)$'
    when 'd5' then p_choice ~ '^[ABCDE]:(big|small|odd|even|[0-9])$' or p_choice ~ '^S:(big|small|odd|even)$'
    when 'moto' then p_choice in ('big','small','odd','even') or p_choice ~ '^n:([1-9]|10)$'
    else false end
$function$;

CREATE OR REPLACE FUNCTION public._lottery_mult(p_game text, p_choice text, r jsonb)
 RETURNS numeric
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare n int; s int; d jsonb; v int; pos text; opt text; cnt int[] := array[1,3,6,10,15,21,25,27,27,25,21,15,10,6,3,1];
begin
  if p_game = 'wingo' then
    n := (r->>'number')::int;
    if p_choice ~ '^[0-9]$' then return case when p_choice::int = n then 9 else 0 end; end if;
    return case p_choice
      when 'big' then case when n >= 5 then 2 else 0 end
      when 'small' then case when n <= 4 then 2 else 0 end
      when 'violet' then case when n in (0,5) then 4.5 else 0 end
      when 'green' then case when n in (1,3,7,9) then 2 when n = 5 then 1.5 else 0 end
      when 'red' then case when n in (2,4,6,8) then 2 when n = 0 then 1.5 else 0 end
      else 0 end * 0.98;
  elsif p_game = 'k3' then
    s := (r->>'sum')::int; d := r->'dice';
    if p_choice like 's:%' then
      v := substr(p_choice,3)::int;
      return case when v = s then round(0.96 * 216.0 / cnt[v-2], 2) else 0 end;
    end if;
    return case p_choice
      when 'big' then case when s >= 11 then 1.92 else 0 end
      when 'small' then case when s <= 10 then 1.92 else 0 end
      when 'odd' then case when s % 2 = 1 then 1.92 else 0 end
      when 'even' then case when s % 2 = 0 then 1.92 else 0 end
      when 'triple' then case when (d->>0) = (d->>1) and (d->>1) = (d->>2) then 34.56 else 0 end
      else 0 end;
  elsif p_game = 'd5' then
    pos := split_part(p_choice, ':', 1); opt := split_part(p_choice, ':', 2);
    if pos = 'S' then
      v := (r->>'sum')::int;
      return case opt when 'big' then case when v >= 23 then 1.96 else 0 end
                      when 'small' then case when v <= 22 then 1.96 else 0 end
                      when 'odd' then case when v % 2 = 1 then 1.96 else 0 end
                      when 'even' then case when v % 2 = 0 then 1.96 else 0 end else 0 end;
    end if;
    v := (r->'digits'->>(position(pos in 'ABCDE') - 1))::int;
    if opt ~ '^[0-9]$' then return case when opt::int = v then 9.6 else 0 end; end if;
    return case opt when 'big' then case when v >= 5 then 1.96 else 0 end
                    when 'small' then case when v <= 4 then 1.96 else 0 end
                    when 'odd' then case when v % 2 = 1 then 1.96 else 0 end
                    when 'even' then case when v % 2 = 0 then 1.96 else 0 end else 0 end;
  elsif p_game = 'moto' then
    v := (r->>'winner')::int;
    if p_choice like 'n:%' then return case when substr(p_choice,3)::int = v then 9.6 else 0 end; end if;
    return case p_choice when 'big' then case when v >= 6 then 1.96 else 0 end
                         when 'small' then case when v <= 5 then 1.96 else 0 end
                         when 'odd' then case when v % 2 = 1 then 1.96 else 0 end
                         when 'even' then case when v % 2 = 0 then 1.96 else 0 end else 0 end;
  end if;
  return 0;
end $function$;

CREATE OR REPLACE FUNCTION public._lottery_close(p_game text, p_mode integer, p_period bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare res jsonb; b record; mult numeric; pay bigint;
begin
  if p_period >= floor(extract(epoch from now()) / p_mode)::bigint then
    raise exception 'Period abhi chal raha hai';
  end if;
  insert into public.lottery_draws(game, mode, period, result)
    values (p_game, p_mode, p_period, public._lottery_gen(p_game))
    on conflict do nothing;
  select result into res from public.lottery_draws where game = p_game and mode = p_mode and period = p_period;
  for b in select * from public.lottery_bets
            where game = p_game and mode = p_mode and period = p_period and status = 'pending' for update skip locked loop
    mult := public._lottery_mult(p_game, b.choice, res);
    pay := floor(b.amount * mult)::bigint;
    update public.lottery_bets set status = case when pay > 0 then 'won' else 'lost' end, payout = pay, result = res where id = b.id;
    if pay > 0 then perform public._game_wallet_lock(b.user_id); perform public._game_credit(b.user_id, pay); end if;
    insert into public.game_rounds(user_id, game, bet, choice, result, payout)
      values (b.user_id, p_game, b.amount, b.choice, res || jsonb_build_object('period', p_period, 'mode', p_mode), pay);
  end loop;
  return res;
end $function$;

CREATE OR REPLACE FUNCTION public.lottery_state(p_game text, p_mode integer, p_limit integer DEFAULT 10)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare uid uuid := auth.uid(); cur bigint; i int; p record; hist jsonb; mine jsonb; w public.game_wallets;
begin
  if uid is null then raise exception 'Login karein'; end if;
  if not (p_mode = any(coalesce(public._lottery_modes(p_game), array[]::int[]))) then raise exception 'Game nahi mila'; end if;
  cur := floor(extract(epoch from now()) / p_mode)::bigint;
  -- pichhle 10 period ke result hamesha ready
  for i in 1..10 loop perform public._lottery_close(p_game, p_mode, cur - i); end loop;
  -- purani bachi hui bets (kisi ki bhi) settle
  for p in select distinct period from public.lottery_bets
            where game = p_game and mode = p_mode and status = 'pending' and period < cur - 10 loop
    perform public._lottery_close(p_game, p_mode, p.period);
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('period', period, 'result', result) order by period desc), '[]'::jsonb) into hist
    from (select period, result from public.lottery_draws where game = p_game and mode = p_mode and period < cur
          order by period desc limit least(greatest(p_limit, 1), 50)) t;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'period', period, 'mode', mode, 'choice', choice, 'amount', amount,
            'payout', payout, 'status', status, 'result', result, 'created_at', created_at) order by created_at desc), '[]'::jsonb) into mine
    from (select * from public.lottery_bets where user_id = uid and game = p_game order by created_at desc limit 20) t;
  w := public._game_wallet_lock(uid);
  return jsonb_build_object(
    'now', public._ms(clock_timestamp()),
    'period', cur,
    'ends_at', (cur + 1) * p_mode * 1000,
    'mode', p_mode,
    'history', hist,
    'my_bets', mine,
    'coins', w.coins);
end $function$;

CREATE OR REPLACE FUNCTION public.lottery_bet(p_game text, p_mode integer, p_choice text, p_amount bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare uid uuid := auth.uid(); cur bigint; ends timestamptz; w public.game_wallets; bid uuid;
begin
  if not (p_mode = any(coalesce(public._lottery_modes(p_game), array[]::int[]))) then raise exception 'Game nahi mila'; end if;
  if not public._lottery_valid_choice(p_game, p_choice) then raise exception 'Galat choice'; end if;
  cur := floor(extract(epoch from now()) / p_mode)::bigint;
  ends := to_timestamp((cur + 1) * p_mode);
  if ends - now() < interval '5 seconds' then raise exception 'Last 5 second me bet band hai, agla period try karein'; end if;
  w := public._game_take(uid, p_amount, 1, 10000, 0);
  insert into public.lottery_bets(user_id, game, mode, period, choice, amount)
    values (uid, p_game, p_mode, cur, p_choice, p_amount) returning id into bid;
  return jsonb_build_object('id', bid, 'period', cur, 'coins', w.coins);
end $function$;

CREATE OR REPLACE FUNCTION public._aviator_pay(b aviator_bets, p_mult numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare pay bigint := floor(b.amount * p_mult)::bigint;
begin
  update public.aviator_bets set status = 'cashed', cashout_mult = p_mult, payout = pay where id = b.id;
  perform public._game_wallet_lock(b.user_id);
  perform public._game_credit(b.user_id, pay);
  insert into public.game_rounds(user_id, game, bet, choice, result, payout)
    values (b.user_id, 'aviator', b.amount, p_mult::text, jsonb_build_object('round', b.round_id, 'cashout', p_mult), pay);
end $function$;

CREATE OR REPLACE FUNCTION public._aviator_tick()
 RETURNS aviator_rounds
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare r public.aviator_rounds; nr public.aviator_rounds; b public.aviator_bets; cur numeric; c numeric; st timestamptz;
begin
  perform pg_advisory_xact_lock(7788991);
  select * into r from public.aviator_rounds order by id desc limit 1;
  if r.id is null or now() >= r.crashed_at then
    if r.id is not null and not r.settled then
      for b in select * from public.aviator_bets where round_id = r.id and status = 'placed' for update loop
        if b.auto_cashout is not null and b.auto_cashout <= r.crash then
          perform public._aviator_pay(b, b.auto_cashout);
        else
          update public.aviator_bets set status = 'lost' where id = b.id;
          insert into public.game_rounds(user_id, game, bet, choice, result, payout)
            values (b.user_id, 'aviator', b.amount, coalesce(b.auto_cashout::text, 'manual'), jsonb_build_object('round', r.id, 'crash', r.crash), 0);
        end if;
      end loop;
      update public.aviator_rounds set settled = true where id = r.id;
    end if;
    c := greatest(1.00, floor(100 * 0.97 / greatest(1 - public._game_rand(), 0.0000001)) / 100.0);
    if c > 500 then c := 500; end if;
    st := greatest(coalesce(r.crashed_at, now()) + interval '9 seconds', now() + interval '5 seconds');
    insert into public.aviator_rounds(starts_at, crash, crashed_at)
      values (st, c, st + make_interval(secs => ln(c) / 0.00006 / 1000.0))
      returning * into nr;
    update public.aviator_bets set round_id = nr.id, status = 'placed' where status = 'queued';
    return nr;
  end if;
  if now() >= r.starts_at then
    cur := floor(exp(0.00006 * (extract(epoch from (now() - r.starts_at)) * 1000)) * 100) / 100.0;
    for b in select * from public.aviator_bets where round_id = r.id and status = 'placed'
               and auto_cashout is not null and auto_cashout <= cur for update loop
      perform public._aviator_pay(b, b.auto_cashout);
    end loop;
  end if;
  return r;
end $function$;

CREATE OR REPLACE FUNCTION public.aviator_state()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare uid uuid := auth.uid(); r public.aviator_rounds; pr public.aviator_rounds; w public.game_wallets;
  hist jsonb; mine jsonb; allb jsonb; cnt int; top jsonb; myhist jsonb;
begin
  if uid is null then raise exception 'Login karein'; end if;
  r := public._aviator_tick();
  select * into pr from public.aviator_rounds where id < r.id order by id desc limit 1;
  select coalesce(jsonb_agg(crash order by id desc), '[]'::jsonb) into hist
    from (select id, crash from public.aviator_rounds where id < r.id order by id desc limit 25) t;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'round_id', round_id, 'slot', slot, 'amount', amount,
            'auto_cashout', auto_cashout, 'cashout_mult', cashout_mult, 'payout', payout, 'status', status)), '[]'::jsonb) into mine
    from public.aviator_bets
   where user_id = uid and (status = 'queued' or round_id = r.id or (pr.id is not null and round_id = pr.id));
  select count(*) into cnt from public.aviator_bets where round_id = r.id and status in ('placed','cashed','lost');
  select coalesce(jsonb_agg(jsonb_build_object('user', public._game_mask(user_id), 'amount', amount,
            'mult', cashout_mult, 'payout', payout, 'me', user_id = uid) order by amount desc), '[]'::jsonb) into allb
    from (select * from public.aviator_bets where round_id = r.id and status in ('placed','cashed','lost')
          order by amount desc limit 40) t;
  select coalesce(jsonb_agg(jsonb_build_object('user', public._game_mask(user_id), 'amount', amount,
            'mult', cashout_mult, 'payout', payout) order by cashout_mult desc), '[]'::jsonb) into top
    from (select * from public.aviator_bets where status = 'cashed' and created_at > now() - interval '24 hours'
          order by cashout_mult desc limit 15) t;
  select coalesce(jsonb_agg(jsonb_build_object('amount', amount, 'mult', cashout_mult, 'payout', payout,
            'status', status, 'at', created_at) order by created_at desc), '[]'::jsonb) into myhist
    from (select * from public.aviator_bets where user_id = uid and status in ('cashed','lost')
          order by created_at desc limit 20) t;
  w := public._game_wallet_lock(uid);
  return jsonb_build_object(
    'now', public._ms(clock_timestamp()),
    'round', jsonb_build_object('id', r.id, 'starts_at', public._ms(r.starts_at)),
    'prev', case when pr.id is null then null else
        jsonb_build_object('id', pr.id, 'crash', pr.crash, 'crashed_at', public._ms(pr.crashed_at)) end,
    'history', hist, 'my', mine, 'bets', allb, 'bets_count', cnt, 'top', top, 'my_history', myhist,
    'coins', w.coins);
end $function$;

CREATE OR REPLACE FUNCTION public.aviator_bet(p_slot integer, p_amount bigint, p_auto numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare uid uuid := auth.uid(); r public.aviator_rounds; w public.game_wallets; st text; bid uuid;
begin
  if p_slot not in (1,2) then raise exception 'Galat panel'; end if;
  if p_auto is not null and (p_auto < 1.01 or p_auto > 500) then raise exception 'Auto cashout 1.01x se 500x'; end if;
  r := public._aviator_tick();
  if exists(select 1 from public.aviator_bets where user_id = uid and slot = p_slot
             and (status = 'queued' or (status = 'placed' and round_id = r.id))) then
    raise exception 'Is panel ki bet pehle se lagi hai';
  end if;
  w := public._game_take(uid, p_amount, 10, 1000, 0);
  st := case when now() < r.starts_at then 'placed' else 'queued' end;
  insert into public.aviator_bets(round_id, user_id, slot, amount, auto_cashout, status)
    values (case when st = 'placed' then r.id else null end, uid, p_slot, p_amount, round(p_auto, 2), st)
    returning id into bid;
  return jsonb_build_object('id', bid, 'status', st, 'coins', w.coins);
end $function$;

CREATE OR REPLACE FUNCTION public.aviator_cancel(p_bet uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare uid uuid := auth.uid(); r public.aviator_rounds; b public.aviator_bets; c bigint;
begin
  r := public._aviator_tick();
  select * into b from public.aviator_bets where id = p_bet and user_id = uid for update;
  if b.id is null then raise exception 'Bet nahi mili'; end if;
  if not (b.status = 'queued' or (b.status = 'placed' and b.round_id = r.id and now() < r.starts_at)) then
    raise exception 'Ab cancel nahi ho sakta';
  end if;
  update public.aviator_bets set status = 'cancelled' where id = b.id;
  perform public._game_wallet_lock(uid);
  update public.game_wallets set coins = coins + b.amount, updated_at = now() where user_id = uid returning coins into c;
  return jsonb_build_object('coins', c);
end $function$;

CREATE OR REPLACE FUNCTION public.aviator_cashout(p_bet uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare uid uuid := auth.uid(); r public.aviator_rounds; b public.aviator_bets; m numeric; c bigint;
begin
  r := public._aviator_tick();
  select * into b from public.aviator_bets where id = p_bet and user_id = uid for update;
  if b.id is null then raise exception 'Bet nahi mili'; end if;
  if b.status = 'cashed' then
    select coins into c from public.game_wallets where user_id = uid;
    return jsonb_build_object('mult', b.cashout_mult, 'payout', b.payout, 'coins', c);
  end if;
  if b.status <> 'placed' or b.round_id <> r.id or now() < r.starts_at or now() >= r.crashed_at then
    raise exception 'Plane ud gaya!';
  end if;
  m := floor(exp(0.00006 * (extract(epoch from (now() - r.starts_at)) * 1000)) * 100) / 100.0;
  if m > r.crash then m := r.crash; end if;
  perform public._aviator_pay(b, m);
  select coins into c from public.game_wallets where user_id = uid;
  return jsonb_build_object('mult', m, 'payout', floor(b.amount * m)::bigint, 'coins', c);
end $function$;

CREATE OR REPLACE FUNCTION public.game_play_v2(p_game text, p_bet bigint, p_opts jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  uid uuid := auth.uid(); w public.game_wallets; mult numeric := 0; res jsonb; payout bigint; c bigint;
  t numeric; over boolean; roll numeric; risk text; path int[] := array[]::int[]; k int := 0; i int;
  pl numeric[]; vx numeric[]; d1 int; d2 int; side text; joker int; dealt jsonb := '[]'::jsonb; card int;
  reels int[]; sw int[] := array[1,2,3,5,7,10]; pay3 numeric[] := array[200,80,40,20,10,5]; x numeric; acc int;
begin
  if p_game not in ('dice','limbo','plinko','dragontiger','andarbahar','slot','vortex') then raise exception 'Game nahi mila'; end if;
  p_opts := coalesce(p_opts, '{}'::jsonb);
  -- choice pehle check (coins katne se pehle)
  if p_game = 'dice' then
    begin t := round((p_opts->>'target')::numeric, 2); exception when others then raise exception 'Galat target'; end;
    over := coalesce((p_opts->>'over')::boolean, false);
    if t is null or t < 2 or t > 98 then raise exception 'Target 2 se 98'; end if;
  elsif p_game = 'limbo' then
    begin t := round((p_opts->>'target')::numeric, 2); exception when others then raise exception 'Galat target'; end;
    if t is null or t < 1.01 or t > 1000 then raise exception 'Target 1.01x se 1000x'; end if;
  elsif p_game in ('plinko','vortex') then
    risk := coalesce(p_opts->>'risk', 'low');
    if risk not in ('low','medium','high') then raise exception 'Galat risk'; end if;
  elsif p_game = 'dragontiger' then
    side := p_opts->>'side'; if side not in ('dragon','tiger','tie') then raise exception 'Galat side'; end if;
  elsif p_game = 'andarbahar' then
    side := p_opts->>'side'; if side not in ('andar','bahar') then raise exception 'Galat side'; end if;
  end if;

  w := public._game_take(uid, p_bet);

  if p_game = 'dice' then
    roll := floor(public._game_rand() * 10000) / 100.0;
    if over then mult := case when roll > t then floor(97 / (100 - t) * 100) / 100.0 else 0 end;
    else mult := case when roll < t then floor(97 / t * 100) / 100.0 else 0 end; end if;
    res := jsonb_build_object('roll', roll, 'target', t, 'over', over);
  elsif p_game = 'limbo' then
    x := greatest(1.00, floor(100 * 0.97 / greatest(1 - public._game_rand(), 0.000001)) / 100.0);
    if x > 1000000 then x := 1000000; end if;
    mult := case when x >= t then t else 0 end;
    res := jsonb_build_object('result', x, 'target', t);
  elsif p_game = 'plinko' then
    pl := case risk
      when 'low' then array[10,3,1.6,1.4,1.1,1,0.5,1,1.1,1.4,1.6,3,10]
      when 'medium' then array[33,11,4,2,1.1,0.6,0.3,0.6,1.1,2,4,11,33]
      else array[170,24,8.1,2,0.7,0.2,0.2,0.2,0.7,2,8.1,24,170] end;
    for i in 1..12 loop
      if public._game_rand() < 0.5 then path := path || 0; else path := path || 1; k := k + 1; end if;
    end loop;
    mult := pl[k + 1];
    res := jsonb_build_object('path', to_jsonb(path), 'bucket', k, 'risk', risk, 'table', to_jsonb(pl));
  elsif p_game = 'vortex' then
    vx := case risk
      when 'low' then array[1.4,1.2,1.2,1.2,0,1.2,1.2,1.2,1.2,0,1.4,1.2,1.2,1.2,0,1.2,1.2,1.2,1.2,0]
      when 'medium' then array[0,1.9,0,1.5,0,2,0,1.5,0,3,0,1.6,0,1.7,0,1.8,0,1.5,0,3]
      else array[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,19.4] end;
    i := floor(public._game_rand() * 20)::int;
    mult := vx[i + 1];
    res := jsonb_build_object('segment', i, 'risk', risk, 'table', to_jsonb(vx));
  elsif p_game = 'dragontiger' then
    d1 := floor(public._game_rand() * 52)::int; d2 := floor(public._game_rand() * 52)::int;
    -- rank = card % 13 + 1 (A=1 .. K=13), suit = card / 13
    if (d1 % 13) = (d2 % 13) then
      mult := case when side = 'tie' then 11 else 0.5 end;
    elsif (d1 % 13) > (d2 % 13) then mult := case when side = 'dragon' then 2 else 0 end;
    else mult := case when side = 'tiger' then 2 else 0 end; end if;
    res := jsonb_build_object('dragon', d1, 'tiger', d2, 'side', side,
      'winner', case when (d1 % 13) = (d2 % 13) then 'tie' when (d1 % 13) > (d2 % 13) then 'dragon' else 'tiger' end);
  elsif p_game = 'andarbahar' then
    joker := floor(public._game_rand() * 52)::int;
    for i in 0..79 loop
      card := floor(public._game_rand() * 52)::int;
      dealt := dealt || to_jsonb(card);
      exit when (card % 13) = (joker % 13);
    end loop;
    -- index 0,2,4.. = Andar ; 1,3,5.. = Bahar
    i := jsonb_array_length(dealt) - 1;
    mult := case when (i % 2 = 0 and side = 'andar') then 1.85 when (i % 2 = 1 and side = 'bahar') then 2 else 0 end;
    res := jsonb_build_object('joker', joker, 'cards', dealt, 'side', side, 'winner', case when i % 2 = 0 then 'andar' else 'bahar' end);
  elsif p_game = 'slot' then
    reels := array[]::int[];
    for i in 1..3 loop
      x := public._game_rand() * 28; acc := 0;
      for k in 1..6 loop acc := acc + sw[k]; if x < acc then reels := reels || (k - 1); exit; end if; end loop;
    end loop;
    if reels[1] = reels[2] and reels[2] = reels[3] then mult := pay3[reels[1] + 1];
    elsif reels[1] = reels[2] or reels[2] = reels[3] or reels[1] = reels[3] then
      mult := case when (reels[1] = 4 and reels[2] = 4) or (reels[2] = 4 and reels[3] = 4) or (reels[1] = 4 and reels[3] = 4) then 1.5 else 0.4 end;
    else mult := 0; end if;
    res := jsonb_build_object('reels', to_jsonb(reels));
  end if;

  payout := floor(p_bet * mult)::bigint;
  if payout > 0 then c := public._game_credit(uid, payout);
  else select coins into c from public.game_wallets where user_id = uid; end if;
  insert into public.game_rounds(user_id, game, bet, choice, result, payout)
    values (uid, p_game, p_bet, p_opts::text, res, payout);
  return res || jsonb_build_object('win', payout > 0, 'payout', payout, 'multiplier', mult, 'coins', c, 'bet', p_bet);
end $function$;

CREATE OR REPLACE FUNCTION public._chicken_cfg(p_level text, OUT p numeric, OUT lanes integer)
 RETURNS record
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_level when 'easy' then 0.04 when 'medium' then 0.12 when 'hard' then 0.2 else 0.4 end,
         case p_level when 'easy' then 24 when 'medium' then 22 when 'hard' then 20 else 15 end
$function$;

CREATE OR REPLACE FUNCTION public._chicken_mult(p_level text, p_step integer)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select floor(0.97 * power(1 / (1 - (public._chicken_cfg(p_level)).p), p_step) * 100) / 100.0
$function$;

CREATE OR REPLACE FUNCTION public.game_chicken_start(p_bet bigint, p_level text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare uid uuid := auth.uid(); w public.game_wallets; rid uuid; cfg record; lanes jsonb := '[]'::jsonb; i int;
begin
  if p_level not in ('easy','medium','hard','hardcore') then raise exception 'Galat level'; end if;
  update public.game_rounds set status = 'done', result = result || '{"abandoned":true}'::jsonb
    where user_id = uid and game = 'chicken' and status = 'active';
  w := public._game_take(uid, p_bet);
  cfg := public._chicken_cfg(p_level);
  for i in 1..cfg.lanes loop lanes := lanes || to_jsonb(public._chicken_mult(p_level, i)); end loop;
  insert into public.game_rounds(user_id, game, bet, choice, status, result)
    values (uid, 'chicken', p_bet, p_level, 'active', jsonb_build_object('level', p_level, 'step', 0))
    returning id into rid;
  return jsonb_build_object('round_id', rid, 'coins', w.coins, 'lanes', lanes);
end $function$;

CREATE OR REPLACE FUNCTION public.game_chicken_cashout(p_round uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare uid uuid := auth.uid(); r public.game_rounds; st int; m numeric; pay bigint; c bigint;
begin
  select * into r from public.game_rounds where id = p_round and user_id = uid and game = 'chicken' for update;
  if r.id is null or r.status <> 'active' then raise exception 'Round khatam ho gaya'; end if;
  st := (r.result->>'step')::int;
  if st < 1 then raise exception 'Pehle ek lane cross karo'; end if;
  m := public._chicken_mult(r.choice, st);
  pay := floor(r.bet * m)::bigint;
  update public.game_rounds set status = 'done', payout = pay, result = result || jsonb_build_object('cashout', m) where id = r.id;
  c := public._game_credit(uid, pay);
  return jsonb_build_object('cashed_out', true, 'payout', pay, 'multiplier', m, 'coins', c, 'step', st);
end $function$;

CREATE OR REPLACE FUNCTION public.game_chicken_step(p_round uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare uid uuid := auth.uid(); r public.game_rounds; cfg record; st int; c bigint;
begin
  select * into r from public.game_rounds where id = p_round and user_id = uid and game = 'chicken' for update;
  if r.id is null or r.status <> 'active' then raise exception 'Round khatam ho gaya'; end if;
  cfg := public._chicken_cfg(r.choice);
  st := (r.result->>'step')::int + 1;
  if public._game_rand() < cfg.p then
    update public.game_rounds set status = 'done', payout = 0, result = result || jsonb_build_object('dead', st) where id = r.id;
    select coins into c from public.game_wallets where user_id = uid;
    return jsonb_build_object('dead', true, 'step', st, 'coins', c);
  end if;
  update public.game_rounds set result = result || jsonb_build_object('step', st) where id = r.id;
  if st >= cfg.lanes then return public.game_chicken_cashout(p_round) || jsonb_build_object('dead', false); end if;
  return jsonb_build_object('dead', false, 'step', st, 'multiplier', public._chicken_mult(r.choice, st),
    'cashout', floor(r.bet * public._chicken_mult(r.choice, st)));
end $function$;

revoke all on function public._game_take(uuid, bigint, bigint, bigint, int) from public, anon, authenticated;
revoke all on function public._game_mask(uuid) from public, anon, authenticated;
revoke all on function public._lottery_gen(text) from public, anon, authenticated;
revoke all on function public._lottery_close(text, int, bigint) from public, anon, authenticated;
revoke all on function public._aviator_pay(public.aviator_bets, numeric) from public, anon, authenticated;
revoke all on function public._aviator_tick() from public, anon, authenticated;
revoke all on function public.lottery_state(text, int, int) from public, anon;
grant execute on function public.lottery_state(text, int, int) to authenticated;
revoke all on function public.lottery_bet(text, int, text, bigint) from public, anon;
grant execute on function public.lottery_bet(text, int, text, bigint) to authenticated;
revoke all on function public.aviator_state() from public, anon;
grant execute on function public.aviator_state() to authenticated;
revoke all on function public.aviator_bet(int, bigint, numeric) from public, anon;
grant execute on function public.aviator_bet(int, bigint, numeric) to authenticated;
revoke all on function public.aviator_cancel(uuid) from public, anon;
grant execute on function public.aviator_cancel(uuid) to authenticated;
revoke all on function public.aviator_cashout(uuid) from public, anon;
grant execute on function public.aviator_cashout(uuid) to authenticated;
revoke all on function public.game_play_v2(text, bigint, jsonb) from public, anon;
grant execute on function public.game_play_v2(text, bigint, jsonb) to authenticated;
revoke all on function public.game_chicken_start(bigint, text) from public, anon;
grant execute on function public.game_chicken_start(bigint, text) to authenticated;
revoke all on function public.game_chicken_step(uuid) from public, anon;
grant execute on function public.game_chicken_step(uuid) to authenticated;
revoke all on function public.game_chicken_cashout(uuid) from public, anon;
grant execute on function public.game_chicken_cashout(uuid) to authenticated;
