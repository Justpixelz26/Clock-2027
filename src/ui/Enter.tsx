import type { Wallet } from "@wallet-standard/base";
import { useEffect, useRef, useState } from "react";
import { coins, sol } from "../../shared/config";
import { api, type State } from "../api";
import { short } from "../lib";
import { listWallets, openIn, signIn, watchWallets, type Me } from "../wallet";
declare global { interface Window { turnstile?: { render(el: HTMLElement, o: object): string } } }
function Robot({ siteKey, onToken }: { siteKey: string; onToken(t: string): void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const go = () => ref.current && !ref.current.childElementCount && window.turnstile?.render(ref.current, { sitekey: siteKey, theme: "dark", callback: onToken, "expired-callback": () => onToken("") });
    if (window.turnstile) return void go();
    const s = document.createElement("script"); s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; s.async = true; s.onload = go; document.head.append(s);
  }, [siteKey, onToken]);
  return <div ref={ref} />;
}
export function Enter({ s, down }: { s: State | null; down: boolean }) {
  const [wallets, setWallets] = useState<Wallet[]>([]), [me, setMe] = useState<Me | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), [agree, setAgree] = useState(false), [token, setToken] = useState("");
  useEffect(() => { const f = () => setWallets([...listWallets()]); f(); return watchWallets(f); }, []);
  useEffect(() => { api<Me>("me").then(setMe).catch(() => {}); }, []);
  const run = async (f: () => Promise<void>) => { setBusy(true); setError(""); try { await f(); } catch (e) { const m = (e as Error).message ?? ""; setError(/reject|cancel|denied/i.test(m) ? "You cancelled the request in your wallet." : m || "That didn’t work. Try again."); } setBusy(false); };
  const refresh = async () => setMe(await api<Me>("me"));
  const min = s ? coins(s.holderMinimum) : "100,000", auto = Boolean(me?.holds && !me.left), isIn = Boolean(me?.signedUp || auto), needRobot = Boolean(s?.turnstileSiteKey) && !token;
  return (
    <div className="panel">
      <h2>Every wallet gets one bar</h2>
      <p className="lede">Sign a free message once and you’re in every round. You don’t need the coin. Holding more of it doesn’t get you more bars.</p>
      {s && <dl className="counts"><div><dt>Wallets in the next draw</dt><dd>{s.eligible.toLocaleString("en-US")}</dd></div><div><dt>Signed up free</dt><dd>{s.signups.toLocaleString("en-US")}</dd></div><div><dt>In by holding $CLOCK</dt><dd>{s.holders ? s.holders.entered.toLocaleString("en-US") : "After launch"}</dd></div></dl>}
      <div className="desk">
        {me?.admin ? <><p>This is an owner wallet, so it can’t enter or win.</p><a className="main" href="/admin">Open admin</a></> : me?.wallet && isIn ? <>
          <p className="yes">{me.signedUp ? "You’re entered in every round from now on." : `You’re in automatically while this wallet holds ${min} $CLOCK.`}</p>
          {me.wins?.map((w) => <p key={w.round} className="yes">You won round {w.round}: {sol(w.gift)} SOL. {w.status === "paid" ? "It’s in your wallet." : "Payment is on its way."}</p>)}
          <button className="plain" disabled={busy} onClick={() => run(async () => { await api("leave", {}); setAgree(false); await refresh(); })}>Take my wallet out</button>
        </> : down ? <p>Sign-up isn’t loading. This page keeps trying.</p> : !s ? <p>Loading…</p> : !s.signupOpen ? <p>Sign-up opens as soon as the giveaway rules are final. Check back shortly.</p> : !me?.wallet ? <>
          {wallets.map((w) => <button key={w.name} className="main" disabled={busy} onClick={() => run(async () => setMe(await signIn(w)))}><img src={w.icon} alt="" width={22} height={22} />{busy ? "Check your wallet…" : `Connect ${w.name}`}</button>)}
          {!wallets.length && <><a className="main" href={openIn("phantom")}>Open in Phantom</a><a className="plain" href={openIn("solflare")}>Open in Solflare</a><p className="fine">This browser has no Solana wallet. These links open this page inside your wallet app.</p></>}
        </> : <>
          {me.left && <p>Your wallet is out of future rounds. Enter again to come back.</p>}
          <label className="agree"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /><span>I’m 18 or older, I may enter where I live, and I accept the <a href="#rules">giveaway rules</a>.</span></label>
          {s.turnstileSiteKey && <Robot siteKey={s.turnstileSiteKey} onToken={setToken} />}
          <button className="main" disabled={!agree || busy || needRobot} onClick={() => run(async () => { await api("enter", { adult: true, rules: s.rulesVersion, turnstile: token }); setToken(""); await refresh(); })}>{busy ? "Entering…" : "Enter giveaway"}</button>
        </>}
        {error && <p className="bad" role="alert">{error}</p>}
        {me?.wallet && <p className="fine">Connected as {short(me.wallet)}. <button className="plain" onClick={() => run(async () => { await api("logout", {}); setMe({ wallet: null }); })}>Sign out</button></p>}
      </div>
      {!isIn && <p className="fine">Wallets holding {min} $CLOCK or more are entered automatically, with the same odds.</p>}
    </div>
  );
}
