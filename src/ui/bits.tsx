import { useState } from "react";
import { sol } from "../../shared/config";
import type { Chain, State } from "../api";
import { ago } from "../lib";
export function ChainStatus({ chain }: { chain: Chain }) {
  const slot = chain.slot?.toLocaleString("en-US");
  return <p className="chain" data-state={chain.state} role="status"><i aria-hidden="true" />{chain.state === "live" ? <span>Synced with Solana, slot&nbsp;<b>{slot}</b></span> : chain.state === "stale" ? <span>Solana isn’t answering. Counting on from its last reading, {ago(chain.age)} ago</span> : chain.state === "none" ? <span>Solana’s clock is unavailable. Showing this device’s time</span> : <span>Connecting to Solana…</span>}</p>;
}
/** What is happening with gifts right now, in one line */
export function giftLine(s: State | null, down: boolean): string {
  if (down) return "Gift data isn’t loading. Reconnecting…"; if (!s) return "Loading gifts…";
  if (s.stage === "ended") return "The giveaway has ended. Every past gift is listed below.";
  if (s.stage === "setup") return s.launched ? "Gifts are being switched on. No round is running yet." : "Gifts start once $CLOCK is live on Pump.fun.";
  if (s.stage === "paused") return "Gifts are paused. Unused fees stay in the payout wallet.";
  const c = s.current.find((d) => +new Date(d.selectsAt) === s.nextAt), paying = s.current.find((d) => d.status === "paying" || d.status === "drawn");
  if (paying) return `Round ${paying.id} is drawn. Waiting for Solana to confirm the payment.`;
  if (c?.status === "committed") return `Round ${c.id} is locked with ${c.entries!.toLocaleString("en-US")} wallets.`;
  if (c) return `Round ${c.id} is open and holds ${sol(c.gift)} SOL.`;
  if (s.funds && !s.funds.enough) return `Not enough creator fees yet. Rounds are skipped below ${sol(s.minGift)} SOL, and what’s there rolls over.`;
  return "One wallet is drawn at the end of this countdown.";
}
/** The contract address in the header: the full address, one tap to copy. */
export function TopCA({ mint }: { mint: string }) {
  const [ok, setOk] = useState(false), copy = async () => { try { await navigator.clipboard.writeText(mint); setOk(true); setTimeout(() => setOk(false), 1800); } catch { setOk(false); } };
  return <button className="topca" onClick={copy} aria-label={`Copy contract address ${mint}`}><span>CA</span><code>{mint}</code><b aria-live="polite">{ok ? "Copied" : "Copy"}</b></button>;
}
