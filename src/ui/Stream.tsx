/** The broadcast page. StreamLite opens it in a browser on a small server and films it, so it has to look after itself for days. */
import { useEffect, useRef, useState } from "react";
import { SITE, TARGET, sol } from "../../shared/config";
import { serverNow, useChain, useSite, type Round } from "../api";
import { hms, ms, short } from "../lib";
import { Burst } from "./Burst";
import { Digits } from "./Digits";
import { ChainStatus, giftLine } from "./bits";
const SHOW = 30_000;
export default function Stream() {
  const { chain, now } = useChain(), { site: s, down } = useSite(5000), left = TARGET - now, newYear = left <= 0, born = useRef(Date.now());
  const [win, setWin] = useState<Round | null>(null), seen = useRef(0), [party, setParty] = useState(false), before = useRef(!newYear), real = chain.state === "live" || chain.state === "stale";
  useEffect(() => { document.body.classList.add("onair"); document.title = `${SITE.name} live`; }, []);
  // Only a payment that Solana has confirmed is ever announced, once, while it's news.
  useEffect(() => { const d = s?.latest; if (!d?.payout || !d.paidAt || d.id <= seen.current) return; seen.current = d.id; if (serverNow() - +new Date(d.paidAt) > 180_000) return; setWin(d); }, [s]);
  useEffect(() => { if (!win) return; const i = setTimeout(() => setWin(null), SHOW); return () => clearTimeout(i); }, [win]);
  useEffect(() => { if (newYear && real && (before.current || left > -60_000)) setParty(true); before.current = !newYear; }, [newYear, real]);
  const next = s?.nextAt ? s.nextAt - serverNow() : null, running = s?.stage === "live" && next !== null, closing = !newYear && left < 60_000, takeover = win && !closing && !(newYear && left > -45_000);
  // A fresh page now and then, never near a draw, a winner or midnight.
  useEffect(() => { const i = setInterval(() => { const n = s?.nextAt ? s.nextAt - serverNow() : 300_000; if (Date.now() - born.current > 6 * 3_600_000 && Math.abs(TARGET - now) > 1_800_000 && n > 180_000 && n < 420_000 && navigator.onLine && !down) location.reload(); }, 30_000); return () => clearInterval(i); });
  const paid = (s?.history ?? []).filter((d) => d.status === "paid").slice(0, 4), sec = Math.ceil(Math.max(0, left) / 1000) % 60;
  return (
    <div className="air" data-closing={closing} data-win={Boolean(takeover)} data-new={newYear}>
      {party && <Burst seconds={90} />}
      <header><img src="/logo.png" width={480} height={120} alt="2027 Clock" /><ChainStatus chain={chain} /></header>
      <div className="stage">
        <Digits value={newYear ? "20:27" : hms(left)} />
        <div className="seconds" aria-hidden="true">{Array.from({ length: 60 }, (_, i) => <i key={i} className={newYear || i < (sec || 60) ? "on" : ""} />)}</div>
        <p>{newYear ? "Happy New Year" : "until 2027, by Solana’s clock"}</p>
      </div>
      {takeover && <div className="win" key={win.id} role="status"><Digits value={sol(win.gift, 4)} /><h1>SOL sent to</h1><p className="wallet"><span>{win.winner!.slice(0, 22)}</span><span>{win.winner!.slice(22)}</span></p><p>Round {win.id}, picked from {win.entries!.toLocaleString("en-US")} {win.entries === 1 ? "wallet" : "wallets"}. Payment confirmed on Solana.</p></div>}
      <footer>
        <div className="nx"><h2>Next gift</h2><Digits value={running ? ms(next!) : "--:--"} /><p>{giftLine(s, down)}</p></div>
        <dl><div><dt>This gift</dt><dd className="green" data-wait={!(running && s.funds?.enough)}>{running && s.funds?.enough ? `${sol(s.funds.estimate, 4)} SOL` : "Pending"}</dd></div><div><dt>Given away so far</dt><dd data-wait={!s}>{s ? `${sol(s.totals.distributed, 4)} SOL` : "Pending"}</dd></div></dl>
        <div className="log"><h2>{paid.length ? "Latest winners" : "Free to enter"}</h2>{paid.length ? <ol>{paid.map((d) => <li key={d.id}><span>{short(d.winner!)}</span><b>{sol(d.gift, 4)} SOL</b></li>)}</ol> : <p>Sign up once at {location.host} and you’re in every round. No purchase needed.</p>}</div>
      </footer>
      <p className="where">Enter free at <b>{location.host}</b>{s?.mint && s.launched && <code>{s.mint}</code>}</p>
    </div>
  );
}
