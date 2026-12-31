import { useState } from "react";
import { sol } from "../../shared/config";
import { api, type Round, type State } from "../api";
import { short, solscan, when } from "../lib";
type Full = Round & { drand: { signature: string | null }; wallets: string[] | null };
function Check({ id }: { id: number }) {
  const [r, setR] = useState<{ ok: boolean; text: string }[] | null>(null), [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { const [d, { verifyDrawing }] = await Promise.all([api<Full>(`round?id=${id}`), import("../../shared/draw")]);
    const c = verifyDrawing({ id: d.id, drandRound: d.drandRound, entries: d.wallets!, commitment: d.commitment!, drandSignature: d.drand.signature!, winnerIndex: d.winnerIndex!, winner: d.winner! }), all = c.every((x) => x.ok);
    setR([{ ok: all, text: all ? `Verified in your browser: ${d.wallets!.length.toLocaleString("en-US")} wallets were locked before the random number existed, and it picks this one.` : "This draw doesn’t verify." }]); } catch (e) { setR([{ ok: false, text: (e as Error).message }]); } setBusy(false); };
  return r ? <p className={r[0].ok ? "yes fine" : "bad fine"} role="status">{r[0].text}</p> : <button className="plain" disabled={busy} onClick={go}>{busy ? "Checking…" : "Verify the draw"}</button>;
}
const STATUS: Record<Round["status"], string> = { open: "Open", committed: "Wallets locked", drawn: "Drawn, not paid yet", paying: "Confirming on Solana", paid: "Paid", void: "Cancelled", skipped: "Skipped" };
export function History({ s }: { s: State | null }) {
  const [older, setOlder] = useState<Round[]>([]), [end, setEnd] = useState(false), base = [...(s?.current.filter((d) => d.winner) ?? []), ...(s?.history ?? [])], seen = new Set(base.map((d) => d.id)), all = [...base, ...older.filter((d) => !seen.has(d.id))];
  const more = async () => { const next = await api<Round[]>(`history?before=${all.at(-1)!.id}`).catch(() => null); if (!next) return; setOlder([...older, ...next]); if (next.length < 30) setEnd(true); };
  return (
    <section id="gifts" className="wrap history">
      <h2>Every gift so far</h2>
      {!all.length ? <p>No rounds yet. The first one shows up here with its payment on Solana.</p> : <>
        <table><thead><tr><th>Round</th><th>Wallet</th><th>SOL</th><th>Time</th><th>Status</th></tr></thead><tbody>
          {all.map((d) => <tr key={d.id} data-status={d.status}>
            <td data-l="Round">{d.id}</td>
            <td data-l="Wallet">{d.winner ? <a href={solscan("account", d.winner)} target="_blank" rel="noreferrer"><span className="full">{d.winner}</span><span className="cut">{short(d.winner)}</span></a> : <span className="why">{d.reason}</span>}</td>
            <td data-l="SOL" className="sum">{d.winner ? sol(d.gift) : "0"}</td>
            <td data-l="Time">{when(d.paidAt ?? d.selectsAt)}</td>
            <td data-l="Status">{STATUS[d.status]}{d.payout && <> <a href={solscan("tx", d.payout)} target="_blank" rel="noreferrer">View payment</a></>}{d.winner && <Check id={d.id} />}</td>
          </tr>)}
        </tbody></table>
        {!end && all.length >= 20 && <button className="plain" onClick={more}>Show older rounds</button>}
      </>}
    </section>
  );
}
