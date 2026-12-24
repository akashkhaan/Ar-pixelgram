-- Pixelgram Games: sirf coins (koi real paisa na andar aata hai na bahar jaata hai).
-- Coins sirf server par badalte hain; app khud coins set nahi kar sakta.
-- 5000 coins = ek Blue Tick request (admin approve karta hai, reject par coins wapas).

create table if not exists public.game_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  coins bigint not null default 0 check (coins >= 0),
  total_earned bigint not null default 0,
  last_daily_at timestamptz,
  last_play_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.game_wallets enable row level security;
drop policy if exists game_wallets_select on public.game_wallets;
create policy game_wallets_select on public.game_wallets
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

create table if not exists public.game_rounds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  game text not null,
  bet bigint not null default 0,
  choice text,
  result jsonb not null default '{}'::jsonb,
  payout bigint not null default 0,
  status text not null default 'done' check (status in ('active','done')),
  secret jsonb,
  created_at timestamptz not null default now()
);
create index if not exists game_rounds_user_idx on public.game_rounds(user_id, created_at desc);
alter table public.game_rounds enable row level security;
-- secret (jaise mines ki jagah) client ko kabhi nahi dikhna chahiye, isliye direct select band; history RPC se.

create table if not exists public.coin_verification_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  coins_spent bigint not null default 5000,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists coin_verif_one_pending on public.coin_verification_requests(user_id) where status = 'pending';
create index if not exists coin_verif_created_idx on public.coin_verification_requests(created_at desc);
alter table public.coin_verification_requests enable row level security;
drop policy if exists coin_verif_select on public.coin_verification_requests;
create policy coin_verif_select on public.coin_verification_requests
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

-- ---------- helpers ----------
create or replace function public._game_wallet_lock(p_uid uuid)
returns public.game_wallets
language plpgsql security definer set search_path = public, pg_temp as $$
declare w public.game_wallets;
begin
  insert into public.game_wallets(user_id, coins, total_earned) values (p_uid, 500, 500)
  on conflict (user_id) do nothing;
  select * into w from public.game_wallets where user_id = p_uid for update;
  return w;
end $$;
revoke all on function public._game_wallet_lock(uuid) from public, anon, authenticated;

create or replace function public._game_rand()
returns double precision language sql volatile as $$
  select (('x' || substr(encode(extensions.gen_random_bytes(7), 'hex'), 1, 13))::bit(52)::bigint)::double precision / 4503599627370496.0
$$;
revoke all on function public._game_rand() from public, anon, authenticated;

create or replace function public._game_debit(p_uid uuid, p_bet bigint)
returns public.game_wallets
language plpgsql security definer set search_path = public, pg_temp as $$
declare w public.game_wallets;
begin
  if p_uid is null then raise exception 'Login karein'; end if;
  if p_bet is null or p_bet < 10 or p_bet > 1000 then raise exception 'Bet 10 se 1000 coins ke beech honi chahiye'; end if;
  w := public._game_wallet_lock(p_uid);
  if w.last_play_at is not null and w.last_play_at > clock_timestamp() - interval '700 milliseconds' then
    raise exception 'Thoda dheere khelein';
  end if;
  if w.coins < p_bet then raise exception 'Itne coins nahi hain'; end if;
  update public.game_wallets set coins = coins - p_bet, last_play_at = clock_timestamp(), updated_at = now()
    where user_id = p_uid returning * into w;
  return w;
end $$;
revoke all on function public._game_debit(uuid, bigint) from public, anon, authenticated;

create or replace function public._game_credit(p_uid uuid, p_amount bigint)
returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare c bigint;
begin
  update public.game_wallets
    set coins = coins + greatest(p_amount, 0),
        total_earned = total_earned + greatest(p_amount, 0),
        updated_at = now()
    where user_id = p_uid returning coins into c;
  return c;
end $$;
revoke all on function public._game_credit(uuid, bigint) from public, anon, authenticated;

-- ---------- wallet ----------
create or replace function public.game_get_wallet()
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare w public.game_wallets; uid uuid := auth.uid(); pend boolean;
begin
  if uid is null then raise exception 'Login karein'; end if;
  w := public._game_wallet_lock(uid);
  select exists(select 1 from public.coin_verification_requests where user_id = uid and status = 'pending') into pend;
  return jsonb_build_object(
    'coins', w.coins,
    'total_earned', w.total_earned,
    'daily_ready', (w.last_daily_at is null or w.last_daily_at <= now() - interval '24 hours'),
    'next_daily_at', case when w.last_daily_at is null then null else w.last_daily_at + interval '24 hours' end,
    'tick_cost', 5000,
    'tick_pending', pend
  );
end $$;

create or replace function public.game_claim_daily()
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare w public.game_wallets; uid uuid := auth.uid(); c bigint;
begin
  if uid is null then raise exception 'Login karein'; end if;
  w := public._game_wallet_lock(uid);
  if w.last_daily_at is not null and w.last_daily_at > now() - interval '24 hours' then
    raise exception 'Daily bonus 24 ghante me ek baar milta hai';
  end if;
  update public.game_wallets set last_daily_at = now() where user_id = uid;
  c := public._game_credit(uid, 200);
  return jsonb_build_object('coins', c, 'bonus', 200);
end $$;

-- ---------- instant games: wingo, k3, spin, aviator ----------
create or replace function public.game_play(p_game text, p_bet bigint, p_choice text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  n int; d1 int; d2 int; d3 int; s int; mult numeric := 0; res jsonb; payout bigint := 0;
  wheel numeric[] := array[0,0.5,1.5,0.2,2,0.5,1.2,0,3,0.5,1.2,0.5];
  idx int; target numeric; crash numeric; c bigint; colors text[];
begin
  if p_game not in ('wingo','k3','spin','aviator') then raise exception 'Game nahi mila'; end if;
  if p_game = 'wingo' and p_choice not in ('green','red','violet','big','small','0','1','2','3','4','5','6','7','8','9') then raise exception 'Galat choice'; end if;
  if p_game = 'k3' and p_choice not in ('big','small','odd','even') then raise exception 'Galat choice'; end if;
  if p_game = 'aviator' then
    begin target := round(p_choice::numeric, 2); exception when others then raise exception 'Galat cashout'; end;
    if target < 1.01 or target > 100 then raise exception 'Cashout 1.01x se 100x ke beech rakhein'; end if;
  end if;

  perform public._game_debit(uid, p_bet);

  if p_game = 'wingo' then
    n := floor(public._game_rand() * 10)::int;
    colors := case n when 0 then array['red','violet'] when 5 then array['green','violet']
              else case when n % 2 = 1 then array['green'] else array['red'] end end;
    if p_choice ~ '^[0-9]$' then mult := case when p_choice::int = n then 9 else 0 end;
    elsif p_choice = 'big' then mult := case when n >= 5 then 1.96 else 0 end;
    elsif p_choice = 'small' then mult := case when n <= 4 then 1.96 else 0 end;
    elsif p_choice = 'violet' then mult := case when n in (0,5) then 4.5 else 0 end;
    elsif p_choice = 'green' then mult := case when n in (1,3,7,9) then 2 when n = 5 then 1.5 else 0 end;
    elsif p_choice = 'red' then mult := case when n in (2,4,6,8) then 2 when n = 0 then 1.5 else 0 end;
    end if;
    res := jsonb_build_object('number', n, 'colors', to_jsonb(colors), 'big', n >= 5);
  elsif p_game = 'k3' then
    d1 := 1 + floor(public._game_rand() * 6)::int;
    d2 := 1 + floor(public._game_rand() * 6)::int;
    d3 := 1 + floor(public._game_rand() * 6)::int;
    s := d1 + d2 + d3;
    mult := case p_choice
      when 'big' then case when s >= 11 then 1.94 else 0 end
      when 'small' then case when s <= 10 then 1.94 else 0 end
      when 'odd' then case when s % 2 = 1 then 1.94 else 0 end
      when 'even' then case when s % 2 = 0 then 1.94 else 0 end end;
    res := jsonb_build_object('dice', jsonb_build_array(d1,d2,d3), 'sum', s);
  elsif p_game = 'spin' then
    idx := 1 + floor(public._game_rand() * array_length(wheel,1))::int;
    mult := wheel[idx];
    res := jsonb_build_object('segment', idx - 1, 'segments', to_jsonb(wheel));
  else
    crash := greatest(1.00, floor(100 * 0.97 / greatest(1 - public._game_rand(), 0.0000001)) / 100.0);
    if crash > 1000 then crash := 1000; end if;
    mult := case when crash >= target then target else 0 end;
    res := jsonb_build_object('crash', crash, 'target', target);
  end if;

  payout := floor(p_bet * mult)::bigint;
  if payout > 0 then c := public._game_credit(uid, payout);
  else select coins into c from public.game_wallets where user_id = uid; end if;

  insert into public.game_rounds(user_id, game, bet, choice, result, payout)
    values (uid, p_game, p_bet, p_choice, res, payout);

  return res || jsonb_build_object('win', payout > 0, 'payout', payout, 'multiplier', mult, 'coins', c, 'bet', p_bet);
end $$;

-- ---------- mines (5x5) ----------
create or replace function public._mines_mult(p_mines int, p_safe int)
returns numeric language plpgsql immutable as $$
declare m numeric := 1; i int;
begin
  for i in 0..p_safe-1 loop m := m * (25 - i)::numeric / (25 - p_mines - i)::numeric; end loop;
  return floor(m * 0.97 * 100) / 100.0;
end $$;

create or replace function public.game_mines_start(p_bet bigint, p_mines int)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); cells int[]; rid uuid; w public.game_wallets;
begin
  if p_mines is null or p_mines < 1 or p_mines > 20 then raise exception 'Mines 1 se 20 rakhein'; end if;
  -- purana adhoora round khatam (bet gaya)
  update public.game_rounds set status = 'done', result = result || '{"abandoned":true}'::jsonb
    where user_id = uid and game = 'mines' and status = 'active';
  w := public._game_debit(uid, p_bet);
  select array_agg(c order by r) into cells from (
    select c, public._game_rand() r from generate_series(0,24) c order by r limit p_mines) t;
  insert into public.game_rounds(user_id, game, bet, choice, status, secret, result)
    values (uid, 'mines', p_bet, p_mines::text, 'active', jsonb_build_object('mines', to_jsonb(cells)),
            jsonb_build_object('mines_count', p_mines, 'revealed', '[]'::jsonb))
    returning id into rid;
  return jsonb_build_object('round_id', rid, 'coins', w.coins, 'mines_count', p_mines, 'next_multiplier', public._mines_mult(p_mines, 1));
end $$;

create or replace function public.game_mines_reveal(p_round uuid, p_cell int)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); r public.game_rounds; mines jsonb; revealed jsonb; cnt int; safe int; mult numeric; c bigint;
begin
  select * into r from public.game_rounds where id = p_round and user_id = uid and game = 'mines' for update;
  if r.id is null or r.status <> 'active' then raise exception 'Round khatam ho gaya'; end if;
  if p_cell < 0 or p_cell > 24 then raise exception 'Galat box'; end if;
  mines := r.secret->'mines'; revealed := coalesce(r.result->'revealed', '[]'::jsonb);
  if revealed @> to_jsonb(p_cell) then raise exception 'Ye box khul chuka hai'; end if;
  cnt := (r.result->>'mines_count')::int;
  if mines @> to_jsonb(p_cell) then
    update public.game_rounds set status = 'done', payout = 0,
      result = result || jsonb_build_object('revealed', revealed || to_jsonb(p_cell), 'boom', p_cell)
      where id = r.id;
    select coins into c from public.game_wallets where user_id = uid;
    return jsonb_build_object('boom', true, 'cell', p_cell, 'mines', mines, 'coins', c, 'payout', 0);
  end if;
  revealed := revealed || to_jsonb(p_cell);
  safe := jsonb_array_length(revealed);
  mult := public._mines_mult(cnt, safe);
  update public.game_rounds set result = result || jsonb_build_object('revealed', revealed, 'multiplier', mult) where id = r.id;
  if safe >= 25 - cnt then
    return public.game_mines_cashout(p_round);
  end if;
  return jsonb_build_object('boom', false, 'cell', p_cell, 'multiplier', mult,
    'cashout', floor(r.bet * mult), 'next_multiplier', public._mines_mult(cnt, safe + 1));
end $$;

create or replace function public.game_mines_cashout(p_round uuid)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); r public.game_rounds; mult numeric; payout bigint; c bigint;
begin
  select * into r from public.game_rounds where id = p_round and user_id = uid and game = 'mines' for update;
  if r.id is null or r.status <> 'active' then raise exception 'Round khatam ho gaya'; end if;
  if jsonb_array_length(coalesce(r.result->'revealed','[]'::jsonb)) = 0 then raise exception 'Pehle ek box kholein'; end if;
  mult := coalesce((r.result->>'multiplier')::numeric, 0);
  payout := floor(r.bet * mult)::bigint;
  update public.game_rounds set status = 'done', payout = payout where id = r.id;
  c := public._game_credit(uid, payout);
  return jsonb_build_object('cashed_out', true, 'payout', payout, 'multiplier', mult, 'coins', c, 'mines', r.secret->'mines');
end $$;

create or replace function public.game_history(p_limit int default 20)
returns jsonb
language sql security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'game', game, 'bet', bet, 'choice', choice,
           'payout', payout, 'created_at', created_at) order by created_at desc), '[]'::jsonb)
  from (select * from public.game_rounds where user_id = auth.uid() and status = 'done'
        order by created_at desc limit least(greatest(p_limit,1),50)) t
$$;

-- ---------- Blue Tick with coins ----------
create or replace function public.request_blue_tick_with_coins()
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid := auth.uid(); w public.game_wallets; p record; rid uuid;
begin
  if uid is null then raise exception 'Login karein'; end if;
  select is_verified, verified_at into p from public.profiles where user_id = uid;
  if coalesce(p.is_verified,false) and (p.verified_at is null or p.verified_at > now() - interval '30 days') then
    raise exception 'Aapke paas pehle se Blue Tick hai';
  end if;
  if exists(select 1 from public.coin_verification_requests where user_id = uid and status = 'pending') then
    raise exception 'Aapki coins request pehle se review me hai';
  end if;
  w := public._game_wallet_lock(uid);
  if w.coins < 5000 then raise exception 'Blue Tick ke liye 5000 coins chahiye'; end if;
  update public.game_wallets set coins = coins - 5000, updated_at = now() where user_id = uid returning * into w;
  insert into public.coin_verification_requests(user_id, coins_spent) values (uid, 5000) returning id into rid;
  return jsonb_build_object('request_id', rid, 'coins', w.coins);
end $$;

create or replace function public.admin_review_coin_verification(p_request uuid, p_approve boolean)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.coin_verification_requests;
begin
  if not public.is_admin() then raise exception 'Sirf admin'; end if;
  select * into r from public.coin_verification_requests where id = p_request for update;
  if r.id is null or r.status <> 'pending' then raise exception 'Request pending nahi hai'; end if;
  if p_approve then
    update public.coin_verification_requests set status = 'approved', reviewed_at = now() where id = r.id;
    update public.profiles set is_verified = false where user_id = r.user_id and is_verified;
    update public.profiles set is_verified = true where user_id = r.user_id;
  else
    update public.coin_verification_requests set status = 'rejected', reviewed_at = now() where id = r.id;
    perform public._game_wallet_lock(r.user_id);
    update public.game_wallets set coins = coins + r.coins_spent, updated_at = now() where user_id = r.user_id;
  end if;
  return jsonb_build_object('id', r.id, 'user_id', r.user_id, 'approved', p_approve);
end $$;

revoke all on function public.game_get_wallet() from public, anon;
revoke all on function public.game_claim_daily() from public, anon;
revoke all on function public.game_play(text, bigint, text) from public, anon;
revoke all on function public.game_mines_start(bigint, int) from public, anon;
revoke all on function public.game_mines_reveal(uuid, int) from public, anon;
revoke all on function public.game_mines_cashout(uuid) from public, anon;
revoke all on function public.game_history(int) from public, anon;
revoke all on function public.request_blue_tick_with_coins() from public, anon;
revoke all on function public.admin_review_coin_verification(uuid, boolean) from public, anon;
grant execute on function public.game_get_wallet() to authenticated;
grant execute on function public.game_claim_daily() to authenticated;
grant execute on function public.game_play(text, bigint, text) to authenticated;
grant execute on function public.game_mines_start(bigint, int) to authenticated;
grant execute on function public.game_mines_reveal(uuid, int) to authenticated;
grant execute on function public.game_mines_cashout(uuid) to authenticated;
grant execute on function public.game_history(int) to authenticated;
grant execute on function public.request_blue_tick_with_coins() to authenticated;
grant execute on function public.admin_review_coin_verification(uuid, boolean) to authenticated;
