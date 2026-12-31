import { describe, expect, it } from "vitest";
import { nextDraw } from "../shared/config.js";
import { verifyDrawing } from "../shared/draw.js";
import { decodeClock } from "../server/chain.js";
import { SOL, START, TREASURY, world } from "./fake.js";
const KEEP = 20_890_880n; // reserve + rent
const go = async (bal: bigint) => { const w = await world(); w.chain.bal = KEEP + bal; for (const x of w.wallets) await w.sign(x); return w; };

describe("a normal round", () => {
  it("opens, locks, draws on the ten minute mark, pays once and can be re-checked", async () => {
    const w = await go(SOL / 2n); await w.run(10); const [d] = await w.rounds();
    expect(d.status).toBe("paid"); expect(+new Date(d.selects_at) % 600_000).toBe(0); expect(d.gift_lamports).toBe(SOL / 10n);
    expect(w.chain.paidTo(d.winner_wallet)).toBe(SOL / 10n); expect(+new Date(d.committed_at)).toBeLessThan(+new Date(d.selects_at));
    expect(+new Date(d.paid_at) - +new Date(d.selects_at)).toBeLessThan(60_000);
    const ok = (entries: string[]) => verifyDrawing({ id: Number(d.id), drandRound: Number(d.drand_round), entries, commitment: d.commitment, drandSignature: d.drand_signature, winnerIndex: d.winner_index, winner: d.winner_wallet }).every((c) => c.ok);
    expect(ok(d.entry_list)).toBe(true); expect(ok(d.entry_list.slice(1))).toBe(false);
  });
  it("runs every ten minutes, exactly one payment each, and never gives more than there is", async () => {
    const w = await go(SOL / 4n); await w.run(60); const r = await w.rounds();
    expect(r.map((d) => [d.status, d.gift_lamports])).toEqual([["paid", SOL / 10n], ["paid", SOL / 10n], ["paid", expect.any(BigInt)], ["skipped", 0n], ["skipped", 0n], ["skipped", 0n]]);
    expect(r[2].gift_lamports).toBeLessThan(SOL / 20n); expect(r[2].gift_lamports % 100_000n).toBe(0n); expect(r[3].void_reason).toMatch(/Not enough creator fees/);
    expect((await w.db.q("select * from clk.payouts"))).toHaveLength(3); expect(w.chain.bal).toBeGreaterThanOrEqual(KEEP - 200_000n);
  });
  it("rolls unused fees over and collects new ones", async () => {
    const w = await go(0n); await w.run(10); expect((await w.rounds())[0].status).toBe("skipped");
    w.chain.pending = SOL / 5n; await w.run(10); expect((await w.rounds())[1].status).toBe("paid"); expect(w.chain.pending).toBe(0n);
  });
  it("follows a raised cap, and only for rounds not announced yet", async () => {
    const w = await go(5n * SOL); await w.run(6); expect(await w.rounds()).toHaveLength(1); await w.set("cap", String(SOL)); await w.run(14);
    expect((await w.rounds()).map((d) => d.gift_lamports)).toEqual([SOL / 10n, SOL]);
  });
});
describe("only creator fees become gifts", () => {
  it("never gives away what the owner sent in, and still pays from fees", async () => {
    const w = await go(-KEEP); w.chain.deposit(SOL / 2n); await w.run(10); expect((await w.rounds())[0].status).toBe("skipped"); expect((await w.engine.rehearse()).gift).toBe("0");
    w.chain.pending = SOL / 20n; await w.run(10); const d = (await w.rounds())[1]; expect(d.status).toBe("paid"); expect(d.gift_lamports).toBeLessThanOrEqual(SOL / 20n); expect(d.gift_lamports).toBeGreaterThan(SOL / 25n); expect(w.chain.bal).toBeGreaterThanOrEqual(SOL / 2n);
    w.chain.deposit(SOL); await w.run(10); expect((await w.rounds())[2].status).toBe("skipped"); expect(w.chain.bal).toBeGreaterThanOrEqual((SOL * 3n) / 2n);
  });
});
describe("who takes part", () => {
  it("one entry per wallet, however many coins, without pools, the owner, the payout wallet or people who left", async () => {
    const w = await world(); w.chain.bal = SOL; const [both, whale, dust, pool, gone] = w.wallets, FULL = 100_000_000_000n; w.engine.e.insiders = [w.wallets[4]];
    await w.sign(both); w.chain.held.set(both, FULL).set(whale, FULL * 900n).set(dust, FULL - 1n).set(pool, FULL * 9n).set(TREASURY, FULL).set(gone, FULL); w.chain.pools.add(pool);
    await w.run(10); expect((await w.rounds())[0].entry_list).toEqual([both, whale].sort());
    await w.db.q("insert into clk.signups(wallet,registered_at,left_at) values ($1,now(),now())", [whale]); await w.run(10); expect((await w.rounds())[1].entry_list).toEqual([both]);
  });
  it("voids a round with nobody in it and frees the money", async () => { const w = await world(); w.chain.bal = SOL; await w.run(10); const [d] = await w.rounds(); expect(d.status).toBe("void"); expect(d.reserved_lamports).toBe(0n); });
  it("waits rather than drawing without the holders", async () => { const w = await go(SOL); w.chain.holdersDown = true; await w.run(10); expect((await w.rounds())[0].status).toBe("void"); });
});
describe("control", () => {
  it("pauses, resumes and records why", async () => { const w = await go(SOL); await w.set("paused", true); await w.run(10); expect((await w.rounds())[0].void_reason).toBe("Gifts are paused"); await w.set("paused", false); await w.run(10); expect((await w.rounds())[1].status).toBe("paid"); });
  it("a pause between lock and payment holds the money until resumed", async () => { const w = await go(SOL); await w.run(8); await w.set("paused", true); await w.run(4); expect((await w.rounds())[0].status).toBe("drawn"); expect(w.chain.bal).toBeGreaterThan(SOL); await w.set("paused", false); await w.run(1); expect((await w.rounds())[0].status).toBe("paid"); });
  it("does nothing while payouts are off", async () => { const w = await go(SOL); w.engine.e.livePayouts = false; await w.run(20); expect(await w.rounds()).toHaveLength(0); expect(w.chain.txs.size).toBe(0); });
  it("ends on time", async () => { const w = await go(SOL); await w.set("endsAt", START - 1500 + 1_200_000); await w.run(45); expect(await w.rounds()).toHaveLength(2); });
  it("a practice round picks a winner and sends nothing", async () => { const w = await go(SOL); const r = await w.engine.rehearse(); expect(w.wallets).toContain(r.winner); expect(r.gift).toBe("100000000"); expect(w.chain.txs.size).toBe(0); expect(await w.rounds()).toHaveLength(0); });
  it("stops if the creator fees go elsewhere", async () => { const w = await go(SOL); w.chain.route = { ok: false, treasuryBps: 0, locked: false, creator: "y", graduated: false, reason: "Creator fees go to a different wallet" }; await w.run(10); expect((await w.rounds())[0].void_reason).toMatch(/different wallet/); });
});
describe("when things break", () => {
  it("late randomness is waited for, forged randomness is refused", async () => { const w = await go(SOL); w.feed.forged = true; await w.run(11); expect((await w.rounds())[0].winner_wallet).toBeNull(); w.feed.forged = false; w.feed.down = true; await w.run(1); w.feed.down = false; await w.run(1); expect((await w.rounds())[0].status).toBe("paid"); });
  it("an unclear payment is never replaced while it could still land", async () => {
    const w = await go(SOL); await w.run(9); w.chain.mode = "drop"; await w.run(1); const h = w.chain.height; for (let i = 0; i < 3; i++) { w.clock.t += 60_000; w.chain.height = h; await w.engine.tick(); }
    expect(await w.db.q("select * from clk.payouts")).toHaveLength(1); w.chain.mode = "land"; await w.run(1); const [d] = await w.rounds(); expect(d.status).toBe("paid"); expect(w.chain.paidTo(d.winner_wallet)).toBe(SOL / 10n);
  });
  it("retries only after the first payment is provably dead", async () => {
    const w = await go(SOL); await w.run(9); w.chain.mode = "drop"; await w.run(5); w.chain.mode = "land"; await w.run(3); const p = await w.db.q("select status from clk.payouts where drawing_id=1 order by attempt");
    expect(p.length).toBeGreaterThan(1); expect(p.slice(0, -1).every((x) => x.status === "expired")).toBe(true); expect(w.chain.paidTo((await w.rounds())[0].winner_wallet)).toBe(SOL / 10n);
  });
  it("finds a payment its own records missed", async () => {
    const w = await go(SOL); await w.run(9); w.chain.mode = "drop"; await w.run(1); const t = [...w.chain.txs.values()].find((x) => x.to)!; await w.db.q("update clk.payouts set status='expired'"); t.status = "finalized"; t.slot = w.chain.slot; w.chain.mode = "land"; await w.run(2);
    const [d] = await w.rounds(); expect(d.status).toBe("paid"); expect(w.chain.paidTo(d.winner_wallet)).toBe(SOL / 10n);
  });
  it("two workers at once, and a worker that was off, never pay twice", async () => {
    const w = await go(SOL); await w.run(9); w.clock.t = (Math.floor(w.clock.t / 60_000) + 1) * 60_000 + 1500; await Promise.all([w.engine.tick(), w.engine.tick()]); w.clock.t += 1_800_000; await w.engine.tick(); await w.run(2);
    const [d] = await w.rounds(); expect(d.status).toBe("paid"); expect(w.chain.paidTo(d.winner_wallet)).toBe(SOL / 10n);
  });
  it("an outage skips the round and says so", async () => { const w = await go(SOL); await w.run(4); w.chain.rpcDown = true; await w.run(5); w.chain.rpcDown = false; await w.run(1); expect((await w.rounds())[0].void_reason).toMatch(/couldn't be reached/); });
  it("history can't be rewritten", async () => { const w = await go(SOL); await w.run(10); await expect(w.db.q("update clk.drawings set winner_wallet='x'")).rejects.toThrow(); await expect(w.db.q("delete from clk.drawings")).rejects.toThrow(); });
});
it("reads the Clock sysvar layout", () => { const b = new Uint8Array(40), v = new DataView(b.buffer); v.setBigUint64(0, 390_000_000n, true); v.setBigInt64(32, 1_798_761_600n, true); expect(decodeClock(b)).toEqual({ unix: 1_798_761_600, slot: 390_000_000 }); expect(() => decodeClock(new Uint8Array(40))).toThrow(); });
it("puts draws on the clock", () => { const t = Date.UTC(2026, 11, 31, 23, 50); expect(nextDraw(t, 10)).toBe(t + 600_000); expect(nextDraw(t - 1, 10)).toBe(t); expect(nextDraw(t, 10, t + 3_600_000)).toBe(t + 3_600_000); expect(nextDraw(t, 10, null, t + 1)).toBeNull(); });
