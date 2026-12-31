import { useEffect, useRef, useState } from "react";
import { SITE, TARGET, sol } from "../shared/config";
import { serverNow, useChain, useSite } from "./api";
import { calm, hms, ms } from "./lib";
import type { Clock3D, Stop } from "./scene/clock3d";
import { Burst } from "./ui/Burst";
import { Digits } from "./ui/Digits";
import { Enter } from "./ui/Enter";
import { History } from "./ui/History";
import { XIcon } from "./ui/Icons";
import { Money } from "./ui/Money";
import { Rules } from "./ui/Rules";
import { ChainStatus, TopCA, giftLine } from "./ui/bits";
const STOPS: [string, Stop][] = [["top", "clock"], ["next", "gift"], ["enter", "field"], ["gifts", "total"], ["end", "end"]];

export default function App() {
  const { chain, now } = useChain(), { site: s, down } = useSite(), left = TARGET - now, newYear = left <= 0, canvas = useRef<HTMLCanvasElement>(null), three = useRef<Clock3D | null>(null);
  const [mode, setMode] = useState<"flat" | "solid">("flat"), [party, setParty] = useState(false), [past, setPast] = useState(false), before = useRef(!newYear), real = chain.state === "live" || chain.state === "stale";
  // Fireworks belong to the moment itself: you were here for it, or arrived within a minute. Never on the device's own clock.
  useEffect(() => { if (newYear && real && (before.current || left > -60_000)) setParty(true); before.current = !newYear; }, [newYear, real]);
  const next = s?.nextAt ? s.nextAt - serverNow() : null, running = s?.stage === "live" && next !== null, step = (s?.intervalMinutes ?? 10) * 60_000, face = newYear ? "20:27" : hms(left), sec = Math.ceil(Math.max(0, left) / 1000) % 60, given = Number(s?.totals.distributed ?? 0) / 1e9;
  const total = given < 10 ? given.toFixed(2) : given < 1000 ? given.toFixed(1) : String(Math.floor(given));

  useEffect(() => {
    let gone = false, stop = () => {};
    // The page works at once with flat digits. The real clock loads behind them and takes over when its first frame is ready.
    import("./scene/clock3d").then(({ Clock3D, canDraw3D }) => {
      if (gone || !canDraw3D()) return; let c: Clock3D;
      try { c = three.current = new Clock3D(canvas.current!, STOPS.map((x) => x[1]), calm()); } catch { return; }
      let tops: number[] = [], sizes: number[] = [];
      const measure = () => { const at = STOPS.map(([id]) => document.getElementById(id)!); tops = at.map((e) => e.getBoundingClientRect().top + scrollY); sizes = at.map((e) => e.offsetHeight); }, ro = new ResizeObserver(measure); ro.observe(document.body); measure();
      c.where = () => {
        const y = scrollY, h = innerHeight; let i = 0; while (i < tops.length - 1 && y + h * 0.22 >= tops[i + 1]) i++;
        if (i >= tops.length - 1) return i; const end = tops[i + 1] - h * 0.22, reach = Math.min(h * 0.66, sizes[i] * 0.62); return i + Math.min(1, Math.max(0, (y - end + reach) / reach));
      };
      const io = new IntersectionObserver(([e]) => c.cover(e.isIntersecting && e.boundingClientRect.top <= 0 && e.boundingClientRect.bottom >= innerHeight), { threshold: Array.from({ length: 41 }, (_, i) => i / 40) }); io.observe(document.getElementById("solid")!);
      c.onReady = () => setMode("solid"); c.onLost = () => setMode("flat"); stop = () => { ro.disconnect(); io.disconnect(); c.dispose(); three.current = null; };
    }).catch(() => {});
    return () => { gone = true; stop(); };
  }, []);
  useEffect(() => { const foot = document.querySelector<HTMLElement>(".foot")!, f = () => { setPast(scrollY > innerHeight * 0.6); foot.style.opacity = String(Math.max(0, 1 - Math.max(0, scrollY - innerHeight * 0.08) / (innerHeight * 0.34))); }; f(); addEventListener("scroll", f, { passive: true }); return () => removeEventListener("scroll", f); }, []);
  if (three.current) three.current.feed = { clock: face, gift: running ? ms(next!) : "--:--", giftLeft: running ? next! / step : 0, total, newYear, second: sec };

  return (
    <div data-mode={mode}>
      <a className="skip" href="#next">Skip to the next gift</a>
      <canvas ref={canvas} id="stage" aria-hidden="true" />
      {party && <Burst soft />}
      <header className="bar" data-past={past}>
        <a className="brand" href="#top" aria-label="2027 Clock, back to top"><img src="/logo.png" width={480} height={120} alt="" /></a>
        <div className="mini" aria-hidden="true"><Digits value={face} /></div>
        <nav aria-label="Main"><a href="#next">Next gift</a><a href="#enter">Enter</a><a href="#gifts">Winners</a><a href="#money">Money</a><a href="#rules">Rules</a>{s?.xUrl && <a className="x" href={s.xUrl} target="_blank" rel="noreferrer" aria-label="2027 Clock on X"><XIcon /></a>}</nav>
        {s?.mint && <TopCA mint={s.mint} />}
      </header>
      <main>
        <section id="top" className="hero wrap">
          <div className="flat2d"><Digits value={face} /></div>
          <p className="sr" role="timer">{newYear ? "It is 2027" : `${Math.floor(left / 3_600_000)} hours and ${Math.floor(left / 60_000) % 60} minutes until 2027`}</p>
          <div className="foot">
            <div className="words"><h1>{newYear ? "It’s 2027. The gifts keep going" : "A New Year’s countdown that gives away SOL"}</h1><p>Every {s?.intervalMinutes ?? 10} minutes, creator fees from ${SITE.ticker} pay a gift to one random wallet. It’s free to enter, and you don’t need the coin.</p>
              <div className="acts"><a className="main" href="#enter">Enter giveaway</a>{s?.streamUrl && <a className="link" href={s.streamUrl} target="_blank" rel="noreferrer">Watch the stream</a>}</div></div>
            <div className="sync"><p>{newYear ? "Happy New Year" : "January 1, 2027, 00:00:00 UTC"}</p><ChainStatus chain={chain} />{s?.mint && !s.launched && <p className="soft">$CLOCK hasn’t launched yet. The address at the top of this page is the only real one.</p>}{!s?.mint && <p className="soft">$CLOCK isn’t live yet. The contract address will appear at the top of this page.</p>}</div>
          </div>
        </section>

        <section id="next" className="scene wrap">
          <div className="panel">
            <h2>{running && s?.funds?.enough ? <>{sol(s.funds.estimate, 4)} SOL goes out next</> : "The next gift"}</h2>
            <p className="lede" role="status">{giftLine(s, down)}</p>
            <div className="flat2d small"><Digits value={running ? ms(next!) : "--:--"} label={running ? `Next gift in ${ms(next!)}` : "No round is scheduled"} /></div>
            <dl>
              <div><dt>Estimated gift</dt><dd className="green" data-wait={!s?.funds || s.stage === "setup"}>{s?.funds && s.stage !== "setup" ? (s.funds.enough ? `${sol(s.funds.estimate, 4)} SOL` : "0 SOL") : "Pending"}</dd></div>
              <div><dt>Most a gift can be right now</dt><dd>{s ? `${sol(s.cap)} SOL` : "Pending"}</dd></div>
              <div><dt>Wallets in the draw</dt><dd>{s ? s.eligible.toLocaleString("en-US") : "Pending"}</dd></div>
              <div><dt>Given away so far</dt><dd>{s ? `${sol(s.totals.distributed, 4)} SOL` : "Pending"}</dd></div>
              <div><dt>Gifts delivered</dt><dd>{s ? s.totals.gifts.toLocaleString("en-US") : "Pending"}</dd></div>
            </dl>
          </div>
        </section>

        <section id="enter" className="scene wrap right"><Enter s={s} down={down} /></section>

        <section id="gifts" className="scene wrap short">
          <div className="panel"><h2>{s?.totals.gifts ? `SOL given away in ${s.totals.gifts.toLocaleString("en-US")} ${s.totals.gifts === 1 ? "gift" : "gifts"}` : "SOL given away so far"}</h2><p className="lede">{s?.totals.gifts ? "Each one is listed below with its payment on Solana. You can check any draw yourself." : "This number starts moving with the first gift. Every payment will be listed below with its link on Solana."}</p><div className="flat2d small"><Digits value={total} label={`${total} SOL given away`} /></div></div>
        </section>

        <div id="solid" className="solid">
          <History s={s} /><Money s={s} /><Rules s={s} />
        </div>

        <section id="end" className="end wrap">
          <div className="words"><h2>{SITE.tagline}</h2><a className="main" href="#enter">Enter giveaway</a></div>
          <footer><p>${SITE.ticker} is a memecoin on Solana. It can lose all its value.</p>{s?.xUrl && <p><a href={s.xUrl} target="_blank" rel="noreferrer">@{s.xUrl.split("/").pop()}</a></p>}</footer>
        </section>
      </main>
    </div>
  );
}
