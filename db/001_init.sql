-- Everything lives in its own schema. The app logs in as clk_app, which can see this schema and nothing else.
create schema if not exists clk;
set local search_path = clk;

create table config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table drawings (
  id bigint generated always as identity primary key,
  event_key text not null unique,                       -- 'round:<draw time in ms>'. One row per 10 minutes, ever.
  status text not null check (status in ('open','committed','drawn','paying','paid','void','skipped')),
  void_reason text,
  gift_lamports bigint not null check (gift_lamports > 0 or (gift_lamports = 0 and status = 'skipped')),
  reserved_lamports bigint not null check (reserved_lamports >= 0),
  entry_policy text not null,
  rules_version text not null,
  opens_at timestamptz not null,
  closes_at timestamptz not null,
  selects_at timestamptz not null,
  drand_chain text not null,
  drand_round bigint not null,
  entry_count int,
  entry_list text[],                                    -- canonical list, frozen at commitment
  commitment text,
  committed_at timestamptz,
  memo_signature text,
  drand_signature text,
  randomness text,
  winner_index int,
  winner_wallet text,
  drawn_at timestamptz,
  payout_signature text,
  payout_slot bigint,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  check (opens_at < closes_at and closes_at < selects_at)
);
create index drawings_status on drawings(status);

-- One sign-up covers every round from then on. Holders are added when each list locks, unless they've taken their wallet out here.
create table signups (
  wallet text primary key,
  registered_at timestamptz not null,
  consent jsonb,                                        -- rules version, 18+, country. Never published.
  left_at timestamptz,
  check (consent is not null or left_at is not null)
);

-- Practice rounds from the admin page. No SOL moves and none of this is shown to the public.
create table tests (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  result jsonb not null
);

-- One row per attempt. A second attempt can only exist once the first is proven dead.
create table payouts (
  id text primary key,                                  -- 'gift-<drawing>-<attempt>'
  drawing_id bigint not null references drawings(id),
  attempt int not null,
  recipient text not null,
  lamports bigint not null check (lamports > 0),
  signature text not null unique,
  raw_tx text not null,
  last_valid_block_height bigint not null,
  status text not null check (status in ('signed','finalized','failed','expired')),
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (drawing_id, attempt)
);
create unique index payouts_one_live on payouts(drawing_id) where status in ('signed','finalized');

create table treasury_tx (
  signature text primary key,
  direction text not null check (direction in ('in','out','none')),
  lamports bigint not null check (lamports >= 0),       -- gross amount moved, network fee excluded
  fee_lamports bigint not null default 0,               -- network cost paid by the treasury
  counterparty text,
  type text not null check (type in ('creator_fee','gift','network','deposit','other')),
  slot bigint not null,
  block_time timestamptz,
  status text not null default 'finalized',
  drawing_id bigint references drawings(id)
);
create index treasury_tx_time on treasury_tx(slot desc);

create table snapshots (
  id bigint generated always as identity primary key,
  slot bigint not null,
  confirmed_lamports bigint not null,
  pending_lamports bigint,
  reserved_lamports bigint not null,
  spendable_lamports bigint not null,
  sol_usd_micros bigint,
  price_at timestamptz,
  holders int,
  holders_at timestamptz,
  taken_at timestamptz not null default now()
);

create table jobs (
  idempotency_key text primary key,
  job_type text not null,
  status text not null check (status in ('running','done','failed')),
  retries int not null default 0,
  checkpoint jsonb,
  error text,
  lease_until timestamptz,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index jobs_recent on jobs(started_at desc);

create table nonces (
  nonce text primary key,
  wallet text not null,
  message text not null,
  expires_at timestamptz not null,
  used_at timestamptz
);

create table sessions (
  token_hash text primary key,
  wallet text not null,
  authenticated_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table rate_limits (
  bucket text primary key,
  hits int not null,
  resets_at timestamptz not null
);

create table admin_log (
  id bigint generated always as identity primary key,
  wallet text not null,
  action text not null,
  detail jsonb,
  at timestamptz not null default now()
);

-- Money set aside for gifts that are announced but not yet confirmed as paid.
create function reserved_total() returns bigint language sql stable as $$
  select coalesce(sum(reserved_lamports),0)::bigint from clk.drawings where status in ('open','committed','drawn','paying')
$$;

-- Opens a drawing only if the money is really there. The lock makes two jobs take turns, so the same SOL is never reserved twice.
create function open_drawing(p_event_key text, p_balance bigint, p_balance_slot bigint, p_fee_reserve bigint, p_cap bigint, p_min bigint,
  p_opens timestamptz, p_closes timestamptz, p_selects timestamptz, p_chain text, p_round bigint, p_rules text) returns bigint language plpgsql as $$
declare v_spendable bigint; v_gift bigint; v_id bigint;
begin
  perform pg_advisory_xact_lock(202710);
  if exists (select 1 from clk.drawings where event_key = p_event_key) then return null; end if;
  -- A balance read before the last payout landed would count that SOL twice.
  if exists (select 1 from clk.drawings where payout_slot > p_balance_slot) then return null; end if;
  if p_cap > 1000000000 then raise exception 'Cap above 1 SOL'; end if;
  v_spendable := p_balance - p_fee_reserve - clk.reserved_total();
  -- Everything available up to the cap, rounded down to 0.0001 SOL. The rest rolls over.
  v_gift := (least(v_spendable, p_cap) / 100000) * 100000;
  if v_gift < p_min or v_gift <= 0 then return null; end if;
  insert into clk.drawings(event_key,status,gift_lamports,reserved_lamports,entry_policy,rules_version,opens_at,closes_at,selects_at,drand_chain,drand_round)
    values (p_event_key,'open',v_gift,v_gift,'open',p_rules,p_opens,p_closes,p_selects,p_chain,p_round) returning id into v_id;
  return v_id;
end $$;

-- What was published can't be rewritten: not by the app, not by an admin, not by a buggy job.
create function guard_drawing() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Drawings are permanent'; end if;
  if (new.event_key,new.gift_lamports,new.opens_at,new.closes_at,new.selects_at,new.drand_chain,new.drand_round,new.entry_policy,new.rules_version)
     is distinct from (old.event_key,old.gift_lamports,old.opens_at,old.closes_at,old.selects_at,old.drand_chain,old.drand_round,old.entry_policy,old.rules_version)
    then raise exception 'An announced drawing cannot be changed'; end if;
  if old.commitment is not null and (new.commitment,new.entry_list,new.entry_count,new.committed_at) is distinct from (old.commitment,old.entry_list,old.entry_count,old.committed_at)
    then raise exception 'A committed entry list cannot be changed'; end if;
  if old.winner_wallet is not null and (new.winner_wallet,new.winner_index,new.randomness,new.drand_signature) is distinct from (old.winner_wallet,old.winner_index,old.randomness,old.drand_signature)
    then raise exception 'A drawn result cannot be changed'; end if;
  if old.status in ('paid','void','skipped') and new is distinct from old then raise exception 'A finished drawing cannot be changed'; end if;
  if old.winner_wallet is not null and new.status = 'void' then raise exception 'A drawn drawing must be paid'; end if;
  return new;
end $$;
create trigger drawings_guard before update or delete on drawings for each row execute function guard_drawing();

