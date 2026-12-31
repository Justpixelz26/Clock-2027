import { sol } from "../../shared/config";
import type { State } from "../api";
import { short, solscan, when } from "../lib";
const NAME = { creator_fee: "Creator fees in", gift: "Gift sent", deposit: "Deposit", network: "Network cost", other: "Other transfer" };
export function Money({ s }: { s: State | null }) {
  const f = s?.funds, rows: [string, string][] = f ? [["In the payout wallet", `${sol(f.wallet, 4)} SOL`], ["Ready to give", `${sol(f.ready, 4)} SOL`], ["Fees waiting on Pump.fun", f.pending === null ? "Pending" : `${sol(f.pending, 4)} SOL`], ["Held back, not used for gifts", `${sol(f.reserve, 3)} SOL`], ["Creator fees so far", `${sol(f.feesIn, 4)} SOL`], ["Given away", `${sol(s!.totals.distributed, 4)} SOL`]] : [];
  return (
    <section id="money" className="wrap money">
      <div><h2>Follow every SOL</h2><p className="lede">Pump.fun pays $CLOCK’s creator a small fee on each trade. Those fees go to one public wallet, and the gifts come out of it.</p>
        {s?.treasury && <p className="addr"><span>Payout wallet</span><a href={solscan("account", s.treasury)} target="_blank" rel="noreferrer">{s.treasury}</a></p>}</div>
      <div>{f ? <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : <p>Loading the wallet…</p>}</div>
      <div className="flow"><h3>Latest transactions</h3>{s?.transactions.length ? <ul>{s.transactions.map((t) => <li key={t.signature}><span>{NAME[t.type]}</span><b data-in={t.direction === "in"}>{t.direction === "in" ? "+" : "−"}{sol(t.lamports, 6)} SOL</b><span>{t.at ? when(t.at) : ""}</span><a href={solscan("tx", t.signature)} target="_blank" rel="noreferrer">{short(t.signature)}</a></li>)}</ul> : <p>None yet. Each fee claim and gift appears here with its link on Solana.</p>}</div>
    </section>
  );
}
