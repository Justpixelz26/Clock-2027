import { useEffect, useState } from "react";
import { TARGET } from "../shared/config";
export type Round = { id: number; status: "open" | "committed" | "drawn" | "paying" | "paid" | "void" | "skipped"; reason: string | null; gift: string; closesAt: string; selectsAt: string; drandRound: number; entries: number | null; commitment: string | null; memo: string | null; winner: string | null; winnerIndex: number | null; payout: string | null; paidAt: string | null };
export type State = {
  now: number; stage: "setup" | "live" | "paused" | "ended"; mint: string | null; launched: boolean; treasury: string | null; xUrl: string | null; streamUrl: string | null; rulesVersion: string; sponsor: { name: string; contact: string } | null;
  turnstileSiteKey: string | null; signupOpen: boolean; intervalMinutes: number; nextAt: number | null; endsAt: number | null; cap: string; minGift: string; holderMinimum: string;
  funds: { wallet: string; reserve: string; feesIn: string; network: string; ready: string; pending: string | null; estimate: string; enough: boolean; takenAt: string; stale: boolean } | null; feeRoute: { ok: boolean; locked: boolean } | null;
  eligible: number; signups: number; holders: { count: number; entered: number; at: string } | null; transactions: { signature: string; direction: "in" | "out"; lamports: string; type: "creator_fee" | "gift" | "deposit" | "network" | "other"; at: string | null }[]; totals: { gifts: number; distributed: string }; current: Round[]; history: Round[]; latest: Round | null;
};
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/${path}`, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw new Error(j?.error ?? "The server didn’t answer. Try again in a minute.");
  return j as T;
}
/** The server's clock runs the gift schedule, so a wrong device clock can't show the wrong round. */
let skew = 0;
export const serverNow = () => Date.now() + skew;
export function useSite(every = 10_000) {
  const [site, setSite] = useState<State | null>(null), [down, setDown] = useState(false);
  useEffect(() => {
    let on = true, timer = 0, fails = 0;
    const load = async () => {
      clearTimeout(timer);
      try {
        const t = Date.now(), r = await fetch("/api/state", { signal: AbortSignal.timeout(12_000) }); if (!r.ok) throw 0;
        const s = (await r.json()) as State; if (!on) return;
        skew = s.now + Number(r.headers.get("age") ?? 0) * 1000 + (Date.now() - t) / 2 - Date.now(); setSite(s); setDown(false); fails = 0;
      } catch { if (++fails > 1 && on) setDown(true); }
      if (on) timer = window.setTimeout(load, fails ? Math.min(30_000, 3000 * fails) : document.hidden ? 60_000 : every);
    };
    load(); const wake = () => { if (!document.hidden) load(); }; document.addEventListener("visibilitychange", wake); addEventListener("online", load);
    return () => { on = false; clearTimeout(timer); document.removeEventListener("visibilitychange", wake); removeEventListener("online", load); };
  }, [every]);
  return { site, down };
}

export type Chain = { state: "waiting" | "live" | "stale" | "none"; slot: number | null; age: number };
/** Solana's clock. Each reading moves our offset; between readings the device only counts the seconds that pass.
 *  Clock timestamps are whole seconds, so the furthest-ahead of the last few readings is the closest one. */
const readings: number[] = []; let offset: number | null = null, slot: number | null = null, moved = 0, began = Date.now();
export const chainNow = () => (offset === null ? Date.now() : Date.now() + offset);
async function readChain() {
  const t = Date.now(), r = await fetch("/api/clock", { signal: AbortSignal.timeout(8_000) }); if (!r.ok) throw new Error("no clock");
  const c = (await r.json()) as { unix: number; slot: number; age: number }, trip = Date.now() - t;
  if (slot !== null && c.slot <= slot) return; // Same block as before: nothing new was learned.
  slot = c.slot; moved = Date.now(); readings.push(c.unix * 1000 + c.age + Number(r.headers.get("age") ?? 0) * 1000 + trip / 2 - Date.now()); if (readings.length > 6) readings.shift(); offset = Math.max(...readings);
}
export function useChain() {
  const [, beat] = useState(0);
  useEffect(() => {
    let on = true, timer = 0, n = 0;
    const loop = async () => { let ok = true; try { await readChain(); } catch { ok = false; } n++; if (on) timer = window.setTimeout(loop, !ok ? 4000 : n < 4 ? 1500 : TARGET - chainNow() < 90_000 && TARGET > chainNow() ? 5000 : document.hidden ? 60_000 : 15_000); };
    loop(); const i = setInterval(() => beat((x) => x + 1), 100), wake = () => { if (!document.hidden) { clearTimeout(timer); loop(); } }; document.addEventListener("visibilitychange", wake);
    return () => { on = false; clearTimeout(timer); clearInterval(i); document.removeEventListener("visibilitychange", wake); };
  }, []);
  const age = moved ? Date.now() - moved : Infinity;
  const chain: Chain = { slot, age, state: offset === null ? (Date.now() - began < 6000 ? "waiting" : "none") : age > (document.hidden ? 120_000 : 45_000) ? "stale" : "live" };
  return { chain, now: chainNow() };
}
