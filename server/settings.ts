import { MAX_PAYOUT, MINT, MIN_CAP, SOL } from "../shared/config.js";
import type { Db } from "./db.js";

export type Settings = {
  mint: string | null; treasury: string | null; paused: boolean; xPosts: boolean; xLinks: boolean; xUrl: string | null; streamUrl: string | null;
  sponsorName: string | null; sponsorContact: string | null; rulesApproved: boolean;
  cap: bigint; minGift: bigint; feeReserve: bigint; collectThreshold: bigint; holderMinimum: bigint;
  intervalMinutes: number; startsAt: number | null; endsAt: number | null;
};
const lamports = (lo: bigint, hi: bigint, name: string) => (v: unknown) => {
  if (typeof v !== "string" || !/^\d{1,18}$/.test(v)) throw new Error("Amounts must be whole lamports, as text");
  const n = BigInt(v); if (n < lo || n > hi) throw new Error(name); return n;
};
const text = (v: unknown) => { if (v === null || v === "") return null; if (typeof v !== "string" || v.length > 200) throw new Error("Text up to 200 characters"); return v.trim(); };
const address = (v: unknown) => { if (v === null || v === "") return null; if (typeof v !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v)) throw new Error("Not a Solana address"); return v; };
const bool = (v: unknown) => { if (typeof v !== "boolean") throw new Error("Must be on or off"); return v; };
const time = (v: unknown) => { if (v === null) return null; if (!Number.isSafeInteger(v) || (v as number) < 1_700_000_000_000) throw new Error("Not a date"); return v as number; };
const link = (hosts: RegExp) => (v: unknown) => {
  if (v === null || v === "") return null;
  let u: URL; try { u = new URL(String(v)); } catch { throw new Error("Paste the full link, starting with https://"); }
  if (u.protocol !== "https:" || !hosts.test(u.hostname)) throw new Error("That link is for a different site");
  return u.href;
};
/** What the owner may change, and the limits on each. Changes never reach a gift that is already announced. */
export const FIELDS: Record<keyof Settings, (v: any) => unknown> = {
  mint: address, treasury: address, paused: bool, xPosts: bool, xLinks: bool, xUrl: link(/^(www\.)?(x|twitter)\.com$/), streamUrl: link(/^(www\.)?pump\.fun$/),
  sponsorName: text, sponsorContact: text, rulesApproved: bool,
  cap: lamports(MIN_CAP, MAX_PAYOUT, "The cap must be 0.1 to 1 SOL"),
  minGift: lamports(1_000_000n, MIN_CAP, "The smallest gift must be 0.001 to 0.1 SOL"),
  feeReserve: lamports(5_000_000n, SOL / 2n, "The reserve must be 0.005 to 0.5 SOL"),
  collectThreshold: lamports(1_000_000n, SOL, "Must be 0.001 to 1 SOL"), holderMinimum: lamports(1n, 10n ** 15n, "Must be above zero"),
  intervalMinutes: (v) => { if (![5, 10, 15, 20, 30, 60].includes(v)) throw new Error("Choose 5, 10, 15, 20, 30 or 60 minutes"); return v; },
  startsAt: time, endsAt: time,
};
export const DEFAULT_SETTINGS: Settings = {
  mint: null, treasury: null, paused: false, xPosts: true, xLinks: true, xUrl: null, streamUrl: null, sponsorName: null, sponsorContact: null, rulesApproved: false,
  cap: MIN_CAP, minGift: 10_000_000n, feeReserve: 20_000_000n, collectThreshold: 10_000_000n, holderMinimum: 100_000_000_000n,
  intervalMinutes: 10, startsAt: null, endsAt: null,
};
export const jsonSafe = (v: unknown): any => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)));

export async function loadSettings(db: Db): Promise<Settings> {
  const s: any = { ...DEFAULT_SETTINGS, mint: MINT };
  for (const { key, value } of await db.q("select key, value from clk.config where key not in ('holder_list','x_tokens')")) if (key in FIELDS) s[key] = FIELDS[key as keyof Settings](value);
  return s;
}
export async function saveSetting(db: Db, wallet: string, key: string, value: unknown) {
  if (!Object.hasOwn(FIELDS, key)) throw new Error("Unknown setting");
  FIELDS[key as keyof Settings](value);
  // Swapping these mid-round would strand an announced gift.
  if ((key === "mint" || key === "treasury") && (await db.q("select 1 from clk.drawings where status in ('open','committed','drawn','paying') limit 1")).length) throw new Error("Wait until the current round is finished");
  await db.q("insert into clk.admin_log(wallet, action, detail) values ($1, 'set', $2::text::jsonb)", [wallet, JSON.stringify({ key, value })]);
  await db.q("insert into clk.config(key, value) values ($1, $2::text::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now()", [key, JSON.stringify(value)]);
}
