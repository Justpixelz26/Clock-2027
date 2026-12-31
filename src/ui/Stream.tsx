/** The broadcast page. StreamLite opens it in a browser on a small server and films it, so it has to look after itself for days.
 *  Each round is a small show: the rules, the timer, the draw, then the wallet that got the gift. */
import { useEffect, useRef, useState } from "react";
import { SITE, TARGET, coins, sol } from "../../shared/config";
import { serverNow, useChain, useSite, type Round, type State } from "../api";
import { hms, ms, short } from "../lib";
import { Burst } from "./Burst";
import { Digits } from "./Digits";
import { ChainStatus, giftLine } from "./bits";
const SHOW = 60_000, SLIDE = 9_000, SLIDES = 5, RULES = SLIDE * SLIDES, FINAL = 180_000, FROM = 120_000;
type Scene = "rules" | "clock" | "final" | "draw" | "won";

/** Each rule is told by one number on the clock. */
function rule(i: number, s: State | null): { n: string; title: string; text: string } {
  const every = s?.intervalMinutes ?? 10, min = s?.holderMinimum ?? "100000000000", host = location.host;
  return [
    { n: `${String(every).padStart(2, "0")}:00`, title: `Every ${every} minutes, one wallet gets SOL`, text: `Creator fees from $${SITE.ticker} pay for it. Each gift is up to ${sol(s?.cap ?? "100000000")} SOL.` },
    { n: "0.00", title: "It’s free to enter", text: `Go to ${host}, connect a Solana wallet and sign a free message. Do it once and you’re in every round. No purchase needed.` },
    { n: String(BigInt(min) / 1_000_000n), title: `Or hold ${coins(min)} $${SITE.ticker}`, text: "Those wallets are entered automatically. The odds are exactly the same as entering free." },
    { n: "1", title: "One entry per wallet", text: "The winner is picked by a public random number. Anyone can check any draw on the site." },
    { n: "18", title: "You must be 18 or older", text: `Void where prohibited. Winners never have to pay or share a key. Full rules at ${host}.` },
  ][i];
}
export default function Stream() {
  const { chain, now } = useChain(), { site: s, down } = useSite(4000), left = TARGET - now, newYear = left <= 0, born = useRef(Date.now());
  const [win, setWin] = useState<{ round: Round; at: number } | null>(null), seen = useRef(0), [party, setParty] = useState(false), before = useRef(!newYear), real = chain.state === "live" || chain.state === "stale";
  useEffect(() => { document.body.classList.add("onair"); document.title = `${SITE.name} live`; }, []);
  // Only a payment that Solana has confirmed is ever announced, once, while it's news.
  useEffect(() => { const d = s?.latest; if (!d?.payout || !d.paidAt || d.id <= seen.current) return; seen.current = d.id; if (serverNow() - +new Date(d.paidAt) < 180_000) setWin({ round: d, at: Date.now() }); }, [s]);
  useEffect(() => { if (newYear && real && (before.current || left > -60_000)) setParty(true); before.current = !newYear; }, [newYear, real]);

  const step = (s?.intervalMinutes ?? 10) * 60_000, next = s?.nextAt ? s.nextAt - serverNow() : null, running = s?.stage === "live" && next !== null, t = Date.now(), open = t - born.current;
  const closing = !newYear && left < 60_000, moment = closing || (newYear && left > -45_000), current = s?.current.find((d) => +new Date(d.selectsAt) === s.nextAt);
  const pending = s?.current.find((d) => ["committed", "drawn", "paying"].includes(d.status) && +new Date(d.selectsAt) <= serverNow() && serverNow() - +new Date(d.selectsAt) < 5 * 60_000);
  // The rules play when the stream starts, and again in every round once the last winner has been shown.
  const since = running ? step - (next! > 0 ? next! : 0) : (serverNow() % 300_000), again = since - FROM, rules = open < RULES ? open : again >= 0 && again < RULES ? again : -1, near = left > 0 && left < 5 * 60_000;
  const scene: Scene = moment ? "clock" : pending ? "draw" : win && t - win.at < SHOW ? "won" : rules >= 0 && !near && !(running && next! < 60_000) ? "rules" : running && next! < FINAL && current ? "final" : "clock";
  const slide = Math.min(SLIDES - 1, Math.floor(Math.max(0, rules) / SLIDE)), r = rule(slide, s);
  // A fresh page now and then, never near a draw, a winner or midnight.
  useEffect(() => { const i = setInterval(() => { if (Date.now() - born.current > 6 * 3_600_000 && Math.abs(TARGET - now) > 1_800_000 && scene === "clock" && (next ?? 300_000) > FINAL + 30_000 && navigator.onLine && !down) location.reload(); }, 30_000); return () => clearInterval(i); });
  const paid = (s?.history ?? []).filter((d) => d.status === "paid").slice(0, 4), sec = Math.ceil(Math.max(0, left) / 1000) % 60, w = win?.round.winner ?? "", gifts = scene === "final" || scene === "draw";
  return (
    <div className="air" data-closing={closing} data-scene={scene} data-new={newYear}>
      {party && <Burst seconds={90} />}
      <header><img src="/logo.png" width={480} height={120} alt="2027 Clock" /><ChainStatus chain={chain} /></header>
      <div className="stage">
        <Digits value={newYear ? "20:27" : hms(left)} />
        <div className="seconds" aria-hidden="true">{Array.from({ length: 60 }, (_, i) => <i key={i} className={newYear || i < (sec || 60) ? "on" : ""} />)}</div>
        <p>{newYear ? "Happy New Year" : "until 2027, by Solana’s clock"}</p>
      </div>
      {scene === "rules" && <><div className="cover rule" key={`r${slide}`}><div className="fig" data-wide={r.n.length > 4}><Digits value={r.n} /></div><div className="say"><h1>{r.title}</h1><p>{r.text}</p></div></div><div className="steps5" aria-hidden="true">{Array.from({ length: SLIDES }, (_, i) => <i key={i} className={i < slide ? "done" : i === slide ? "now" : ""} />)}</div></>}
      {scene === "final" && <div className="cover final" key="final"><h1><b>{sol(current!.gift, 4)} SOL</b> goes to one wallet in</h1><Digits value={ms(next!)} /><div className="seconds" aria-hidden="true">{Array.from({ length: 60 }, (_, i) => <i key={i} className={i < (next! / FINAL) * 60 ? "on" : ""} />)}</div><p>{current!.status === "committed" ? `${current!.entries!.toLocaleString("en-US")} ${current!.entries === 1 ? "wallet is" : "wallets are"} locked in` : `Enter free at ${location.host} before the list locks`}</p></div>}
      {scene === "draw" && <div className="cover final" key="draw"><h1>{pending!.winner ? "A wallet has been picked" : "Picking a wallet"}</h1><Digits value="00:00" /><p>{pending!.winner ? `${sol(pending!.gift, 4)} SOL is on its way. Waiting for Solana to confirm it.` : `${(pending!.entries ?? 0).toLocaleString("en-US")} wallets are in this draw`}</p></div>}
      {scene === "won" && <div className="cover won" key={win!.round.id} role="status"><h1>{sol(win!.round.gift, 4)} SOL sent to</h1><p className="wallet"><span><em>{w.slice(0, 4)}</em>{w.slice(4, 22)}</span><span>{w.slice(22, -4)}<em>{w.slice(-4)}</em></span></p><p>Round {win!.round.id}, picked from {win!.round.entries!.toLocaleString("en-US")} {win!.round.entries === 1 ? "wallet" : "wallets"}. The payment is confirmed on Solana.</p></div>}
      <footer>
        <div className="nx"><h2>{gifts ? (newYear ? "It’s 2027" : "Until 2027") : "Next gift"}</h2><Digits value={gifts ? (newYear ? "20:27" : hms(left)) : running ? ms(next!) : "--:--"} />{!gifts && <p>{giftLine(s, down)}</p>}</div>
        <dl><div><dt>This gift</dt><dd className="green" data-wait={!(running && s.funds?.enough)}>{running && s.funds?.enough ? `${sol(s.funds.estimate, 4)} SOL` : "Pending"}</dd></div><div><dt>Given away so far</dt><dd data-wait={!s}>{s ? `${sol(s.totals.distributed, 4)} SOL` : "Pending"}</dd></div></dl>
        <div className="log"><h2>{paid.length ? "Latest winners" : "Free to enter"}</h2>{paid.length ? <ol>{paid.map((d) => <li key={d.id}><span>{short(d.winner!)}</span><b>{sol(d.gift, 4)} SOL</b></li>)}</ol> : <p>Sign up once at {location.host} and you’re in every round. No purchase needed.</p>}</div>
      </footer>
      <p className="where">Enter free at <b>{location.host}</b>{s?.mint && s.launched && <code>{s.mint}</code>}</p>
    </div>
  );
}
