/** Everything about the project that isn't a secret. The contract address and links are set in /admin. */
export const SITE = { name: "2027 Clock", ticker: "CLOCK", tagline: "Every second counts. Every 10 minutes, we give back." };
/** The contract address. A different one saved in /admin takes over. */
export const MINT = "9ofZs4KvBsKgUCxKtAwoADpnDbK6oLpm4CH5nwNNpump";
/** The only X account the site will post to */
export const X_HANDLE = "2027_Clock";
/** January 1, 2027, 00:00:00 UTC */
export const TARGET = Date.UTC(2027, 0, 1);

export const SOL = 1_000_000_000n;
/** The payout cap starts at 0.1 SOL and only the owner can raise it, never above 1 SOL. */
export const MIN_CAP = SOL / 10n;
export const MAX_PAYOUT = SOL;
/** Kept back for network costs, on top of the rent minimum every Solana account needs. */
export const RENT_MINIMUM = 890_880n;
export const RULES_VERSION = "2026-12-31.1";

/** Milliseconds before a draw that its gift may open, and that the list of wallets locks. */
export const OPEN_LEAD = 270_000, CLOSE_LEAD = 120_000;
/** Most wallets one internet connection can sign up */
export const SIGNUPS_PER_CONNECTION = 3;

/** Countries where entry is blocked. */
export const BLOCKED_COUNTRIES = ["CU", "IR", "KP", "SY"];
export const BLOCKED_REGIONS = ["UA-43", "UA-40", "UA-14", "UA-09"];

/** Exact SOL text from lamports. No floating point. */
export function sol(lamports: bigint | string | number, maxDecimals = 9): string {
  let v = BigInt(lamports);
  const neg = v < 0n; if (neg) v = -v;
  const frac = (v % SOL).toString().padStart(9, "0").slice(0, maxDecimals).replace(/0+$/, "");
  return `${neg ? "-" : ""}${(v / SOL).toLocaleString("en-US")}${frac ? "." + frac : ""}`;
}
/** Whole coins from the smallest unit. */
export const coins = (v: bigint | string) => (BigInt(v) / 1_000_000n).toLocaleString("en-US");
/** The next draw after a moment. Draws sit on round clock times, so every 10 minutes means :00, :10, :20 and so on. */
export function nextDraw(now: number, minutes: number, startsAt: number | null = null, endsAt: number | null = null): number | null {
  const step = minutes * 60_000, from = Math.max(now, (startsAt ?? 0) - 1), at = (Math.floor(from / step) + 1) * step;
  return endsAt !== null && at > endsAt ? null : at;
}
