/** The background worker. Every step can run twice, stop halfway or start late without paying or drawing anything twice. */
import { CLOSE_LEAD, MAX_PAYOUT, OPEN_LEAD, RENT_MINIMUM, RULES_VERSION, nextDraw, sol } from "../shared/config.js";
import { DRAND, canonicalList, commitmentOf, roundAt, selectIndex, timeOfRound, verifyBeacon, verifyDrawing } from "../shared/draw.js";
import type { Chain, LedgerTx } from "./chain.js";
import type { Db, Row } from "./db.js";
import { jsonSafe, loadSettings, type Settings } from "./settings.js";
import { winnerPost, type XAccount } from "./x.js";

export type Feeds = { beacon(round: number): Promise<string>; solUsdMicros(): Promise<bigint> };
export type Env = {
  db: Db; chain: Chain; feeds: Feeds; now: () => number; sleep: (ms: number) => Promise<void>;
  /** The master switch, set in the server's environment. Off means no round opens and no SOL moves out. */
  livePayouts: boolean;
  signerAddress: string | null;
  /** True when Solana is reached through the owner's Helius mainnet connection. The holder list needs it. */
  helius: boolean;
  /** The owner's own wallets. They never take part. */
  insiders: string[];
  /** The project's X account. Missing until its app keys are set. */
  x?: Pick<XAccount, "poster"> | null;
};
const iso = (ms: number) => new Date(ms).toISOString();
const big = (v: unknown) => BigInt(String(v));
/** The list must be public at least this long before the randomness exists. */
export const COMMIT_MARGIN_MS = 10_000;
/** Everything about a round except the long entry list */
export const COLUMNS = "id,event_key,status,void_reason,gift_lamports,reserved_lamports,rules_version,opens_at,closes_at,selects_at,drand_chain,drand_round,entry_count,commitment,committed_at,memo_signature,drand_signature,randomness,winner_index,winner_wallet,drawn_at,payout_signature,payout_slot,paid_at";

export class Engine {
  constructor(readonly e: Env) {}
  private get db() { return this.e.db; }

  /** Everything that still stands between the site and a real gift. Empty means live. */
  blockers(s: Settings): string[] {
    const out: string[] = [];
    if (!s.mint) out.push("The coin isn't live on Solana yet");
    if (!s.treasury) out.push("The payout wallet isn't set yet");
    if (!this.e.signerAddress) out.push("The payout wallet's key isn't in Vercel yet");
    else if (s.treasury && this.e.signerAddress !== s.treasury) out.push("The key in Vercel belongs to a different wallet than the payout wallet");
    if (!this.e.helius) out.push("The Helius connection isn't set, so holders can't be read");
    if (!s.sponsorName || !s.sponsorContact) out.push("The giveaway rules need a sponsor name and contact");
    if (!s.rulesApproved) out.push("The giveaway rules haven't been approved yet");
    if (!this.e.livePayouts) out.push("Live payouts are switched off");
    return out;
  }

  /** Runs once per key. A crashed run is picked up again after its lease ends. */
  async job(type: string, key: string, fn: () => Promise<unknown>, leaseSeconds = 90): Promise<boolean> {
    const now = this.e.now();
    const got = await this.db.q(
      `insert into clk.jobs(idempotency_key, job_type, status, lease_until, started_at) values ($1,$2,'running',$3,$4)
       on conflict (idempotency_key) do update set status='running', lease_until=excluded.lease_until, retries=clk.jobs.retries+1, error=null
       where clk.jobs.status='failed' or (clk.jobs.status='running' and clk.jobs.lease_until < $4) returning idempotency_key`,
      [key, type, iso(now + leaseSeconds * 1000), iso(now)]);
    if (!got.length) return false;
    try {
      const r = await fn();
      await this.db.q("update clk.jobs set status='done', finished_at=$2, checkpoint=$3::text::jsonb where idempotency_key=$1", [key, iso(this.e.now()), JSON.stringify(jsonSafe(r ?? null))]);
    } catch (err) {
      await this.db.q("update clk.jobs set status='failed', finished_at=$2, error=$3 where idempotency_key=$1", [key, iso(this.e.now()), String((err as Error)?.message ?? err).slice(0, 500)]);
    }
    return true;
  }

  /** The settings in force. A coin address can be saved before launch: it stays unused until the coin exists on Solana. */
  async current(): Promise<Settings> {
    const s = await loadSettings(this.db);
    if (s.mint && (await this.get<string>("mint_seen")) !== s.mint) s.mint = null;
    return s;
  }

  async tick() {
    const min = Math.floor(this.e.now() / 60_000), saved = await loadSettings(this.db);
    // Rounds first: a draw or a payment never waits behind bookkeeping.
    await this.job("rounds", `rounds:${min}`, async () => this.advance(await this.current()));
    await this.announce(saved).catch((e) => console.warn("announce", (e as Error).message));
    await this.testPost().catch((e) => console.warn("test post", (e as Error).message));
    if (saved.mint && (await this.get<string>("mint_seen")) !== saved.mint)
      await this.job("launch", `launch:${min}`, async () => { if (!(await this.e.chain.exists(saved.mint!))) return "waiting for launch"; await this.put("mint_seen", saved.mint); return "live"; });
    const s = await this.current();
    await this.job("open", `open:${min}`, () => this.open(s));
    const two = Math.floor(min / 2), five = Math.floor(min / 5);
    if (s.treasury) {
      if (s.mint) await this.job("collect", `collect:${two}`, () => this.collect(s));
      await this.job("treasury", `treasury:${min}`, () => this.snapshot(s));
      await this.job("ledger", `ledger:${five}`, () => this.reconcile(s));
    }
    if (s.mint && this.e.helius) await this.job("holders", `holders:${two}`, () => this.updateHolders(s));
    await this.job("price", `price:${five}`, async () => { const p = await this.e.feeds.solUsdMicros(); await this.put("price", { micros: p.toString(), at: iso(this.e.now()) }); return p; });
    if (min % 60 === 0) await this.job("cleanup", `cleanup:${min}`, () => this.cleanup());
  }

  // --- who takes part -----------------------------------------------------------------------------------------------
  async updateHolders(s: Settings) {
    const all = await this.e.chain.holders(s.mint!);
    if (!all) throw new Error("The holder list can't be read");
    const list = this.qualifying(all, s), at = iso(this.e.now());
    await this.put("holder_list", { mint: s.mint, wallets: list, at });
    await this.put("holders", { mint: s.mint, count: all.size, entered: list.length, at });
    return { count: all.size, entered: list.length };
  }
  /** Token accounts are already added up per owner. Pools, curves and other program accounts aren't people, so they're left out. */
  private qualifying = (all: Map<string, bigint>, s: Settings) => [...all].filter(([w, n]) => n >= s.holderMinimum && this.e.chain.isWallet(w)).map(([w]) => w);
  /** Reads who holds the coin right now. If that fails, a list saved minutes ago stands in. With neither, the caller tries again. */
  private async holdersNow(s: Settings): Promise<string[]> {
    try { const all = await this.e.chain.holders(s.mint!); if (all) return this.qualifying(all, s); } catch (err) { console.warn("holders", (err as Error).message); }
    const saved = await this.get<{ mint: string; wallets: string[]; at: string }>("holder_list");
    if (saved?.mint === s.mint && this.e.now() - +new Date(saved.at) < 10 * 60_000) return saved.wallets;
    throw new Error("The holder list can't be read");
  }
  /** Holders and sign-ups in one list, one entry per wallet, however many coins it holds. */
  async eligible(s: Settings, before: string): Promise<string[]> {
    const signed = await this.db.q("select wallet, left_at is not null as out from clk.signups where registered_at < $1 or left_at is not null", [before]);
    const holders = s.mint ? await this.holdersNow(s) : [];
    const out = new Set([s.treasury, ...this.e.insiders, ...signed.filter((x) => x.out).map((x) => x.wallet)]);
    return canonicalList(signed.map((x) => x.wallet as string).concat(holders).filter((w) => !out.has(w)));
  }

  // --- money --------------------------------------------------------------------------------------------------------
  put = (key: string, value: unknown) =>
    this.db.q("insert into clk.config(key,value) values ($1,$2::text::jsonb) on conflict (key) do update set value=excluded.value, updated_at=now()", [key, JSON.stringify(value)]);
  async get<T>(key: string): Promise<T | null> { return ((await this.db.q("select value from clk.config where key=$1", [key]))[0]?.value as T) ?? null; }
  async reserved() { return big((await this.db.q("select clk.reserved_total() as r"))[0].r); }

  /** What gifts may never touch: the network reserve, or everything that was sent in by hand if that's more. Gifts are paid from creator fees only. */
  async held(s: Settings) {
    const own = big((await this.db.q("select coalesce(sum(case when type='deposit' then lamports when type='other' and direction='out' then -lamports else 0 end),0)::bigint as n from clk.treasury_tx where status='finalized'"))[0].n);
    return own > s.feeReserve ? own : s.feeReserve;
  }

  async snapshot(s: Settings) {
    const { lamports, slot } = await this.e.chain.balance(s.treasury!);
    let pending: bigint | null = null;
    if (s.mint) {
      try {
        const route = await this.e.chain.feeRoute(s.mint, s.treasury!);
        await this.put("fee_route", { ...route, at: iso(this.e.now()) });
        pending = route.treasuryBps ? ((await this.e.chain.pendingFees(s.mint)) * BigInt(route.treasuryBps)) / 10_000n : 0n;
      } catch { pending = null; } // Unknown is shown as unknown, never as zero.
    }
    const reserved = await this.reserved(), raw = lamports - (await this.held(s)) - RENT_MINIMUM - reserved, spendable = raw > 0n ? raw : 0n;
    const price = await this.get<{ micros: string; at: string }>("price"), holders = await this.get<{ count: number; at: string }>("holders");
    await this.db.q(
      "insert into clk.snapshots(slot,confirmed_lamports,pending_lamports,reserved_lamports,spendable_lamports,sol_usd_micros,price_at,holders,holders_at,taken_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
      [slot, lamports, pending, reserved, spendable, price?.micros ?? null, price?.at ?? null, holders?.count ?? null, holders?.at ?? null, iso(this.e.now())]);
    return { spendable };
  }
  async collect(s: Settings) {
    if (!this.e.livePayouts || !this.e.signerAddress || this.e.signerAddress !== s.treasury) return "payouts off";
    const route = await this.e.chain.feeRoute(s.mint!, s.treasury!);
    if (!route.ok) throw new Error(route.reason ?? "Fee route not verified");
    if ((await this.e.chain.pendingFees(s.mint!)) < s.collectThreshold) return "below threshold";
    if ((await this.e.chain.balance(s.treasury!)).lamports < RENT_MINIMUM + 100_000n) return "not enough SOL for the network fee";
    const tx = await this.e.chain.signCollect(s.mint!);
    if (!tx) return "nothing to collect";
    await this.e.chain.send(tx.raw); // Collecting twice is harmless: the second one finds an empty vault.
    return { signature: tx.signature };
  }
  async reconcile(s: Settings, limit = 40) {
    const cp = await this.get<{ signature: string; treasury: string }>("ledger_checkpoint");
    const until = cp?.treasury === s.treasury ? cp?.signature : undefined;
    const todo = (await this.e.chain.recentSignatures(s.treasury!, until)).reverse().slice(0, limit);
    for (const { signature } of todo) {
      const t = await this.e.chain.ledger(signature, s.treasury!);
      if (!t) break; // Not readable yet. Continue from this point next time.
      await this.record(t);
      await this.put("ledger_checkpoint", { signature, treasury: s.treasury });
    }
    return { processed: todo.length };
  }
  private async record(t: LedgerTx) {
    const fee = t.paidFee ? t.fee : 0n, gross = t.delta + fee;
    const gift = (await this.db.q("select drawing_id from clk.payouts where signature=$1", [t.signature]))[0];
    const isFeeClaim = t.steps.some((x) => /^(DistributeCreatorFees|CollectCreatorFee|CollectCoinCreatorFee|TransferCreatorFees)/.test(x));
    const type = t.failed || gross === 0n ? "network" : gift ? "gift" : gross > 0n ? (isFeeClaim ? "creator_fee" : "deposit") : "other";
    const moved = t.failed ? 0n : gross < 0n ? -gross : gross;
    await this.db.q(
      "insert into clk.treasury_tx(signature,direction,lamports,fee_lamports,counterparty,type,slot,block_time,status,drawing_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict (signature) do nothing",
      [t.signature, moved === 0n ? "none" : gross > 0n ? "in" : "out", moved, fee, t.counterparty, type, t.slot, t.blockTime ? iso(t.blockTime * 1000) : null, t.failed ? "failed" : "finalized", gift?.drawing_id ?? null]);
  }

  // --- rounds -------------------------------------------------------------------------------------------------------
  /** Opens the next round a few minutes before its draw, or writes down why it was skipped. */
  async open(s: Settings) {
    if (this.blockers(s).length) return "not live";
    const now = this.e.now(), at = nextDraw(now, s.intervalMinutes, s.startsAt, s.endsAt);
    if (at === null) return "the giveaway has ended";
    const lead = at - now, key = `round:${at}`;
    if (lead > OPEN_LEAD || (await this.db.q("select 1 from clk.drawings where event_key=$1", [key])).length) return "nothing due";
    const late = lead <= CLOSE_LEAD + 5_000;
    let reason = "Gifts are paused", failed: unknown = null;
    if (!s.paused) try {
      const route = await this.e.chain.feeRoute(s.mint!, s.treasury!);
      if (!route.ok) reason = route.reason ?? "The creator fee route couldn't be verified";
      else {
        await this.reconcile(s); // A deposit made a minute ago must not be mistaken for fees.
        const hold = await this.held(s), { lamports, slot } = await this.e.chain.balance(s.treasury!), left = lamports - hold - RENT_MINIMUM - (await this.reserved()), has = left > 0n ? left : 0n;
        reason = has < s.minGift ? `Not enough creator fees: ${sol(has, 4)} SOL available, ${sol(s.minGift)} SOL needed` : "The previous payment was still being confirmed";
        // With less than the cap ready, wait one more minute in case more fees arrive.
        if (!late && (has >= s.cap || lead <= CLOSE_LEAD + 90_000)) {
          const [{ id }] = await this.db.q("select clk.open_drawing($1,$2::bigint,$3::bigint,$4::bigint,$5::bigint,$6::bigint,$7,$8,$9,$10,$11::bigint,$12) as id",
            [key, lamports, slot, hold + RENT_MINIMUM, s.cap, s.minGift, iso(now), iso(at - CLOSE_LEAD), iso(at), DRAND.chain, roundAt(Math.ceil(at / 1000)), RULES_VERSION]);
          if (id) return { opened: Number(id) };
        }
      }
    } catch (err) { failed = err; reason = "Solana couldn't be reached in time"; }
    if (late) {
      await this.db.q(`insert into clk.drawings(event_key,status,void_reason,gift_lamports,reserved_lamports,entry_policy,rules_version,opens_at,closes_at,selects_at,drand_chain,drand_round)
        values ($1,'skipped',$2,0,0,'open',$3,$4,$5,$6,$7,$8) on conflict (event_key) do nothing`,
        [key, reason, RULES_VERSION, iso(at - 180_000), iso(at - CLOSE_LEAD), iso(at), DRAND.chain, roundAt(Math.ceil(at / 1000))]);
      return { skipped: reason };
    }
    if (failed) throw failed;
    return { waiting: reason };
  }

  async advance(s: Settings) {
    const errors: string[] = [];
    const step = async () => {
      const rows = await this.db.q(`select ${COLUMNS} from clk.drawings where status in ('open','committed','drawn','paying') order by selects_at`);
      for (let d of rows) try { // One stuck round must not hold up the others.
        if (d.status === "open" && this.e.now() >= +new Date(d.closes_at)) d = await this.commit(d, s);
        if (d.status === "committed") {
          const wait = timeOfRound(Number(d.drand_round)) * 1000 + 1_500 - this.e.now();
          if (wait > 0 && wait < 9_000) await this.e.sleep(wait); // The number is seconds away, so the winner doesn't wait another minute.
          if (this.e.now() >= timeOfRound(Number(d.drand_round)) * 1000) d = await this.draw(d);
        }
        if (d.status === "drawn" || d.status === "paying") await this.pay(d, s);
      } catch (err) { errors.push(`#${d.id}: ${(err as Error).message}`); }
      return rows.length;
    };
    const n = await step();
    // A payment takes about 15 seconds to become final. Watch it here so the site and stream can announce it.
    for (let i = 0; i < 7 && !errors.length; i++) {
      if (!(await this.db.q("select 1 from clk.drawings where status='paying' limit 1")).length) break;
      await this.e.sleep(4_000); await step();
    }
    if (errors.length) throw new Error(errors.join(" | "));
    return { checked: n };
  }
  /** One post per gift, only after Solana has confirmed the payment, and only while it's still news. */
  async announce(s: Settings) {
    if (!this.e.x || !s.xPosts) return;
    const due = await this.db.q(`select ${COLUMNS} from clk.drawings where status='paid' and paid_at > $1::timestamptz - interval '20 minutes' order by id`, [iso(this.e.now())]);
    for (const d of due) await this.job("xpost", `xpost:${d.id}`, async () => {
      const post = await this.e.x!.poster();
      if (!post) return { skipped: "X isn't connected" };
      const text = winnerPost({ sol: sol(d.gift_lamports), winner: d.winner_wallet, payout: d.payout_signature, entries: Number(d.entry_count), round: Number(d.id), link: s.xLinks });
      try { return { post: await post(text) }; }
      catch (err) { if (/^X said/.test((err as Error).message)) throw err; return { unsure: (err as Error).message }; } // No answer may still mean it was posted, so it isn't sent twice.
    });
  }
  /** One post the owner asked for, to check the connection. It waits until the account is connected and goes out once. */
  async testPost() {
    const t = await this.get<{ id: string; text: string }>("x_test");
    if (!t || !this.e.x) return;
    const post = await this.e.x.poster();
    if (post) await this.job("xtest", `xtest:${t.id}`, async () => {
      try { return { post: await post(t.text) }; }
      catch (err) { if (/^X said/.test((err as Error).message)) throw err; return { unsure: (err as Error).message }; }
    });
  }
  private reload = async (id: unknown) => (await this.db.q(`select ${COLUMNS} from clk.drawings where id=$1`, [id]))[0];
  private async void_(id: unknown, reason: string) {
    await this.db.q("update clk.drawings set status='void', void_reason=$2, reserved_lamports=0 where id=$1 and status in ('open','committed')", [id, reason]);
    return this.reload(id);
  }

  /** Locks the list of wallets and publishes its fingerprint before the randomness exists. */
  async commit(d: Row, s: Settings): Promise<Row> {
    const deadline = timeOfRound(Number(d.drand_round)) * 1000 - COMMIT_MARGIN_MS;
    const late = () => this.void_(d.id, "The wallet list couldn't be published in time");
    if (this.e.now() >= deadline) return late();
    const wallets = await this.eligible(s, new Date(d.closes_at).toISOString());
    if (!wallets.length) return this.void_(d.id, "No eligible wallets");
    if (this.e.now() >= deadline) return late();
    const commitment = commitmentOf(String(d.id), wallets);
    await this.db.q("update clk.drawings set status='committed', entry_list=string_to_array($2, ','), entry_count=$3, commitment=$4, committed_at=$5 where id=$1 and status='open'",
      [d.id, wallets.join(","), wallets.length, commitment, iso(this.e.now())]);
    // A copy on Solana, as a public timestamp. Nice to have: the round is valid without it.
    if (this.e.livePayouts) try {
      const memo = await this.e.chain.signMemo(`clock2027 round:${d.id} drand:${d.drand_round} sha256:${commitment}`);
      await this.e.chain.send(memo.raw);
      await this.db.q("update clk.drawings set memo_signature=$2 where id=$1 and status='committed'", [d.id, memo.signature]);
    } catch (err) { console.warn("memo skipped", (err as Error).message); }
    return this.reload(d.id);
  }
  private list = async (id: unknown) => (await this.db.q("select entry_list from clk.drawings where id=$1", [id]))[0].entry_list as string[];

  async draw(d: Row): Promise<Row> {
    const round = Number(d.drand_round), signature = await this.e.feeds.beacon(round);
    const randomness = verifyBeacon(round, signature); // throws on a forged value, and the job retries
    const list = await this.list(d.id), i = selectIndex(String(d.id), d.commitment, randomness, list.length);
    await this.db.q("update clk.drawings set status='drawn', drand_signature=$2, randomness=$3, winner_index=$4, winner_wallet=$5, drawn_at=$6 where id=$1 and status='committed'",
      [d.id, signature, randomness, i, list[i], iso(this.e.now())]);
    return this.reload(d.id);
  }

  // --- payouts ------------------------------------------------------------------------------------------------------
  /** The only path that sends SOL out. It takes a round, never an address or an amount, and re-derives both. */
  async pay(d: Row, s: Settings): Promise<void> {
    const live = (await this.db.q("select * from clk.payouts where drawing_id=$1 and status in ('signed','finalized')", [d.id]))[0];
    if (live) return this.settle(live, d, s);
    if (s.paused || !this.e.livePayouts) return;
    if (this.e.signerAddress !== s.treasury) throw new Error("The signer doesn't match the payout wallet");
    const amount = big(d.gift_lamports);
    if (amount <= 0n || amount > MAX_PAYOUT) throw new Error("The gift is outside the payout limit");
    const checks = verifyDrawing({ id: Number(d.id), drandRound: Number(d.drand_round), entries: await this.list(d.id), commitment: d.commitment, drandSignature: d.drand_signature, winnerIndex: d.winner_index, winner: d.winner_wallet });
    if (checks.length !== 3 || !checks.every((c) => c.ok)) throw new Error("The draw doesn't verify, so it won't be paid");
    if (!this.e.chain.isWallet(d.winner_wallet)) throw new Error("The recipient isn't a normal wallet");
    const { lamports } = await this.e.chain.balance(s.treasury!);
    if (lamports < amount + RENT_MINIMUM + 50_000n) throw new Error("The payout wallet can't cover this gift and its network fee right now");
    const attempt = (await this.db.q("select coalesce(max(attempt),0)::int as n from clk.payouts where drawing_id=$1", [d.id]))[0].n + 1;
    const base = `clock2027-gift-${d.id}`;
    // Before a second attempt, look on the chain itself for a payment our records might have missed.
    if (attempt > 1) { const hit = await this.findPaid(base, s, d); if (hit) return this.markPaid(d, hit.signature, hit.slot, s); }
    const tx = await this.e.chain.signPayout({ to: d.winner_wallet, lamports: amount, memo: `${base}-${attempt}` });
    // Saved before it is sent. If anything dies after this line, we still know exactly what to look for.
    await this.db.q("insert into clk.payouts(id,drawing_id,attempt,recipient,lamports,signature,raw_tx,last_valid_block_height,status) values ($1,$2,$3,$4,$5,$6,$7,$8,'signed')",
      [`gift-${d.id}-${attempt}`, d.id, attempt, d.winner_wallet, amount, tx.signature, tx.raw, tx.lastValidBlockHeight]);
    await this.db.q("update clk.drawings set status='paying' where id=$1 and status='drawn'", [d.id]);
    await this.e.chain.send(tx.raw);
  }
  private async findPaid(base: string, s: Settings, d: Row) {
    for (const x of await this.e.chain.recentSignatures(s.treasury!)) {
      if (!new RegExp(`${base}-\\d+(\\D|$)`).test(x.memo ?? "")) continue;
      const t = await this.e.chain.transfer(x.signature, s.treasury!, d.winner_wallet);
      if (t && t.lamports === big(d.gift_lamports)) return { signature: x.signature, slot: t.slot };
    }
    return null;
  }
  /** Finds out what happened to a sent payment. It never makes a new one while the old one could still land. */
  private async settle(p: Row, d: Row, s: Settings): Promise<void> {
    const st = await this.e.chain.status(p.signature);
    const set = (status: string, error?: string) => this.db.q("update clk.payouts set status=$2, error=$3, updated_at=$4 where id=$1", [p.id, status, error ?? null, iso(this.e.now())]);
    if (st.state === "finalized") {
      const t = await this.e.chain.transfer(p.signature, s.treasury!, d.winner_wallet);
      if (!t) return; // Finalized but not readable yet. Check again shortly.
      if (t.lamports !== big(d.gift_lamports)) throw new Error("The payment on-chain doesn't match the gift. A person needs to look at it");
      await set("finalized");
      return this.markPaid(d, p.signature, t.slot, s);
    }
    if (st.state === "failed") return void (await set("failed", st.error)); // It landed and moved nothing, so a new attempt is safe.
    if (st.state === "pending") return;
    if ((await this.e.chain.finalizedBlockHeight()) > Number(p.last_valid_block_height) + 150) {
      // Its blockhash is dead and finalized history has no trace of it. Look once more before giving up on it.
      if ((await this.e.chain.status(p.signature)).state === "unknown") return void (await set("expired"));
      return;
    }
    if (!s.paused) await this.e.chain.send(p.raw_tx); // Same signed payment again, which can only land once.
  }
  private async markPaid(d: Row, signature: string, slot: number, s: Settings) {
    await this.db.q("update clk.drawings set status='paid', reserved_lamports=0, payout_signature=$2, payout_slot=$3, paid_at=$4 where id=$1 and status in ('drawn','paying')", [d.id, signature, slot, iso(this.e.now())]);
    await this.snapshot(s).catch(() => {});
  }

  /** A practice round: the real wallets, balance and public randomness, the real choice of winner, and no transfer. */
  async rehearse() {
    const s = await this.current(), notes: string[] = [];
    let wallets: string[] = [], available: bigint | null = null;
    try { wallets = await this.eligible(s, iso(this.e.now() + 1)); } catch (e) { notes.push((e as Error).message); }
    if (s.treasury) try { const l = (await this.e.chain.balance(s.treasury)).lamports - (await this.held(s)) - RENT_MINIMUM - (await this.reserved()); available = l > 0n ? l : 0n; } catch { notes.push("The payout wallet's balance can't be read"); }
    const gift = available === null ? 0n : ((available < s.cap ? available : s.cap) / 100_000n) * 100_000n;
    if (gift < s.minGift) notes.push(`A real round would be skipped: ${sol(available ?? 0n, 4)} SOL available, ${sol(s.minGift)} SOL needed`);
    let winner: string | null = null; const round = roundAt(Math.floor(this.e.now() / 1000)) - 2;
    if (wallets.length) { const r = verifyBeacon(round, await this.e.feeds.beacon(round)); winner = wallets[selectIndex("test", commitmentOf("test", wallets), r, wallets.length)]; }
    else notes.push("No eligible wallets yet");
    const result = jsonSafe({ sent: false, wallets: wallets.length, available, cap: s.cap, gift, winner, drandRound: round, notes, blockers: this.blockers(s) });
    await this.db.q("insert into clk.tests(result) values ($1::text::jsonb)", [JSON.stringify(result)]);
    return result;
  }

  async cleanup() {
    const now = iso(this.e.now());
    await this.db.q("delete from clk.nonces where expires_at < $1::timestamptz - interval '1 day'", [now]);
    await this.db.q("delete from clk.sessions where expires_at < $1", [now]);
    await this.db.q("delete from clk.rate_limits where resets_at < $1", [now]);
    await this.db.q("delete from clk.jobs where status='done' and started_at < $1::timestamptz - interval '2 days'", [now]);
    await this.db.q("delete from clk.snapshots where taken_at < $1::timestamptz - interval '7 days'", [now]);
  }
}
