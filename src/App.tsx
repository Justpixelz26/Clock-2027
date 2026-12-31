import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { SITE, TARGET, sol } from "../shared/config";
import { serverNow, useChain, useSite } from "./api";
import { hms, ms } from "./lib";
import { Burst } from "./ui/Burst";
import { Digits } from "./ui/Digits";
import { Enter } from "./ui/Enter";
import { History } from "./ui/History";
import { Rules } from "./ui/Rules";
import { CA, ChainStatus, giftLine } from "./ui/bits";

/** The big clock is one object. Scrolling carries it from the first screen into the header, and back. */
function useTravel() {
  const slot = useRef<HTMLDivElement>(null), dock = useRef<HTMLDivElement>(null), face = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    let raf = 0;
    const place = () => {
      raf = 0; const a = slot.current!, b = dock.current!.getBoundingClientRect(), r = a.getBoundingClientRect(), top = r.top + scrollY, reach = Math.max(1, top + r.height * 0.55 - b.top), p = Math.min(1, scrollY / reach), e = p * p * (3 - 2 * p);
      const w = r.width + (b.width - r.width) * e, x = r.left + (b.left - r.left) * e, y = Math.max(b.top, r.top + (b.top - r.top) * e);
      face.current!.style.width = `${r.width}px`; face.current!.style.transform = `translate(${x}px,${y}px) scale(${w / r.width})`; document.documentElement.style.setProperty("--docked", String(e)); document.body.classList.toggle("docked", p >= 1);
    };
    const go = () => { raf ||= requestAnimationFrame(place); }; place();
    const ro = new ResizeObserver(go); ro.observe(slot.current!); ro.observe(document.body); addEventListener("scroll", go, { passive: true }); addEventListener("resize", go);
    return () => { ro.disconnect(); cancelAnimationFrame(raf); removeEventListener("scroll", go); removeEventListener("resize", go); };
  }, []);
  return { slot, dock, face };
}

export default function App() {
  const { chain, now } = useChain(), { site: s, down } = useSite(), t = useTravel(), left = TARGET - now, newYear = left <= 0;
  const [party, setParty] = useState(false), before = useRef(!newYear);
  // Fireworks belong to the moment itself: you were here for it, or arrived within a minute. Never on the device's own clock.
  const real = chain.state === "live" || chain.state === "stale";
  useEffect(() => { if (newYear && real && (before.current || left > -60_000)) setParty(true); before.current = !newYear; }, [newYear, real]);
  const face = newYear ? "20:27" : hms(left), sec = Math.ceil(Math.max(0, left) / 1000) % 60;
  const next = s?.nextAt ? s.nextAt - serverNow() : null, running = s?.stage === "live" && next !== null, step = (s?.intervalMinutes ?? 10) * 60_000, bars = 60, lit = running ? Math.ceil((next! / step) * bars) : 0;
  return (
    <>
      <a className="skip" href="#next">Skip to the next gift</a>
      {party && <Burst />}
      <header className="bar"><a className="brand" href="#top" aria-label="2027 Clock, back to top"><img src="/logo.png" width={480} height={120} alt="" /></a><div ref={t.dock} className="dock" aria-hidden="true" /><nav aria-label="Links">{s?.streamUrl && <a href={s.streamUrl} target="_blank" rel="noreferrer">Livestream</a>}{s?.xUrl && <a href={s.xUrl} target="_blank" rel="noreferrer">X</a>}</nav></header>
      <div ref={t.face} className="face" aria-hidden="true"><Digits value={face} /></div>
      <main id="top">
        <section className="hero wrap" data-new={newYear}>
          <div ref={t.slot} className="slot" style={{ aspectRatio: newYear ? "278 / 100" : "433 / 100" }} role="timer" aria-label={newYear ? "It is 2027" : "Countdown to 2027"} />
          <div className="seconds" aria-hidden="true">{Array.from({ length: 60 }, (_, i) => <i key={i} className={newYear || i < (sec || 60) ? "on" : ""} />)}</div>
          <div className="under"><p className="until">{newYear ? "Happy New Year. It’s 2027 in UTC." : "until January 1, 2027, 00:00:00 UTC"}</p><ChainStatus chain={chain} /></div>
          <div className="pitch">
            <h1>{newYear ? "The countdown is done. The gifts aren’t." : "A New Year’s countdown that gives away SOL"}</h1>
            <p>Every {s?.intervalMinutes ?? 10} minutes, creator fees from ${SITE.ticker} pay a gift to one random wallet. It’s free to enter, and you don’t need the coin.</p>
            <a className="main" href="#enter">Enter giveaway</a>
          </div>
          <CA mint={s?.mint ?? null} launched={Boolean(s?.launched)} />
        </section>

        <section id="next" className="next wrap">
          <div className="when"><h2>Next gift</h2><Digits value={running ? ms(next!) : "--:--"} label={running ? `Next gift in ${ms(next!)}` : "No round is scheduled"} /><div className="track" aria-hidden="true">{Array.from({ length: bars }, (_, i) => <i key={i} className={i < lit ? "on" : ""} />)}</div><p role="status">{giftLine(s, down)}</p></div>
          <dl>
            <div><dt>Estimated gift</dt><dd className="green" data-wait={!s?.funds || s.stage === "setup"}>{s?.funds && s.stage !== "setup" ? (s.funds.enough ? `${sol(s.funds.estimate, 4)} SOL` : "0 SOL") : "Pending"}</dd></div>
            <div><dt>Most a gift can be right now</dt><dd>{s ? `${sol(s.cap)} SOL` : "Pending"}</dd></div>
            <div><dt>SOL given away</dt><dd>{s ? `${sol(s.totals.distributed, 4)} SOL` : "Pending"}</dd></div>
            <div><dt>Gifts delivered</dt><dd>{s ? s.totals.gifts.toLocaleString("en-US") : "Pending"}</dd></div>
            <div><dt>Wallets entered</dt><dd>{s ? s.eligible.toLocaleString("en-US") : "Pending"}</dd></div>
          </dl>
        </section>
        <Enter s={s} down={down} />
        <History s={s} />
        <Rules s={s} />
      </main>
      <footer className="wrap"><p>{SITE.tagline}</p><p>${SITE.ticker} is a memecoin. It can lose all its value.</p></footer>
    </>
  );
}
