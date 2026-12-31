import type { Wallet } from "@wallet-standard/base";
import { useCallback, useEffect, useState } from "react";
import { sol } from "../../shared/config";
import { api } from "../api";
import { short, solscan } from "../lib";
import { listWallets, openIn, signIn, watchWallets, type Me } from "../wallet";
type Data = { settings: Record<string, any>; blockers: string[]; signer: string | null; robotCheck: boolean; xAccount: "off" | "keys" | "connected"; feeRoute: { ok: boolean; reason?: string; locked: boolean } | null; balance: any; jobs: any[]; log: any[]; payouts: any[]; txs: any[]; tests: any[] };
const lam = (v: string) => { if (!/^\d+(\.\d{1,9})?$/.test(v)) throw new Error("Type an amount like 0.25"); const [a, b = ""] = v.split("."); return (BigInt(a) * 1_000_000_000n + BigInt(b.padEnd(9, "0"))).toString(); };
const local = (t: number | null) => (t ? new Date(t - new Date(t).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : "");
export default function Admin() {
  const [wallets, setWallets] = useState<Wallet[]>([]), [me, setMe] = useState<Me | null>(null), [d, setD] = useState<Data | null>(null), [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { const f = () => setWallets([...listWallets()]); f(); api<Me>("me").then(setMe).catch(() => setMe({ wallet: null })); return watchWallets(f); }, []);
  const load = useCallback(() => api<Data>("admin").then(setD).catch((e) => setMsg(e.message)), []);
  useEffect(() => { if (!me?.admin) return; load(); const i = setInterval(load, 30_000); return () => clearInterval(i); }, [me, load]);
  const act = async (f: () => Promise<unknown>, ok: string) => { setMsg("Working…"); try { await f(); setMsg(ok); await load(); } catch (e) { setMsg((e as Error).message); } };
  const set = (key: string, value: () => unknown) => act(async () => api("admin/set", { key, value: value() }), "Saved. It applies from the next round.");
  const join = async (w: Wallet) => { setBusy(true); setMsg(`Check ${w.name} for a message to approve…`); try { setMe(await signIn(w)); setMsg(""); } catch (e) { setMsg(/reject|cancel|denied/i.test((e as Error).message) ? "You cancelled the request in your wallet." : (e as Error).message || "That didn’t work. Try again."); } setBusy(false); };
  if (!me) return <main className="admin wrap"><h1>Admin</h1><p>Loading…</p></main>;
  if (!me.wallet) return <main className="admin wrap"><h1>Admin</h1><p>Sign in with the owner wallet.</p>{wallets.map((w) => <button key={w.name} className="main" disabled={busy} onClick={() => join(w)}>{busy ? "Waiting for your wallet…" : `Connect ${w.name}`}</button>)}
    {!wallets.length && <><a className="main" href={openIn("phantom", "/admin")}>Open in Phantom</a><p>Nothing happened? Open the Phantom app yourself, go to its browser (the search or globe icon), and enter:</p><p><b>{location.host}/admin</b> <button className="plain" onClick={() => navigator.clipboard.writeText(`https://${location.host}/admin`).then(() => setMsg("Copied. Paste it into Phantom’s browser."), () => setMsg("Copying is blocked here. Type the address instead."))}>Copy</button></p></>}<p role="status" className="yes">{msg}</p></main>;
  const out = () => api("logout", {}).then(() => { setMe({ wallet: null }); setD(null); setMsg("Signed out. Switch wallets in your wallet app, then connect again."); }).catch((e) => setMsg(e.message));
  if (!me.admin) return <main className="admin wrap"><h1>Admin</h1><p>You’re signed in as {me.wallet}, which isn’t an owner wallet.</p><button className="main" onClick={out}>Sign out and switch wallet</button><p role="status">{msg}</p></main>;
  if (!d) return <main className="admin wrap"><h1>Admin</h1><p>{msg || "Loading…"}</p></main>;
  const s = d.settings, b = d.balance, T = d.tests[0]?.result;
  return (
    <main className="admin wrap">
      <h1>Admin</h1><p className="fine">Signed in as {short(me.wallet)}. <button className="plain" onClick={out}>Sign out</button></p><p role="status" className="msg">{msg}</p>
      <section><h2>{d.blockers.length ? "Before gifts can start" : s.paused ? "Gifts are paused" : "Gifts are live"}</h2>{d.blockers.length > 0 && <ul>{d.blockers.map((x) => <li key={x}>{x}</li>)}</ul>}<button className={s.paused ? "main" : "main stop"} onClick={() => set("paused", () => !s.paused)}>{s.paused ? "Resume gifts" : "Pause all gifts"}</button></section>
      <section><h2>Creator fees</h2><dl><div><dt>In the payout wallet</dt><dd>{b ? `${sol(b.confirmed_lamports)} SOL` : "Pending"}</dd></div><div><dt>Waiting on Pump.fun</dt><dd>{b?.pending_lamports != null ? `${sol(b.pending_lamports)} SOL` : "Unknown"}</dd></div><div><dt>Ready to give</dt><dd>{b ? `${sol(b.spendable_lamports)} SOL` : "Pending"}</dd></div><div><dt>Fee route</dt><dd>{d.feeRoute ? (d.feeRoute.ok ? `100% to the payout wallet${d.feeRoute.locked ? ", locked" : ""}` : d.feeRoute.reason) : "Not checked yet"}</dd></div></dl></section>
      <section><h2>Test a round</h2><p>Uses the real wallets, balance and random number. Never sends SOL.</p><button className="main" onClick={() => act(() => api("admin/test", {}), "Test round finished. No SOL was sent.")}>Run a test round</button>{T && <p>{T.winner ? <>Would send <b>{sol(T.gift)} SOL</b> to {T.winner}, picked from {T.wallets} wallets.</> : "No winner."} {T.notes.join(". ")}</p>}</section>
      <section><h2>Payout cap</h2><Field label="SOL, from 0.1 to 1" value={sol(s.cap)} save={(v) => set("cap", () => lam(v))} /><Field label="Skip rounds below (SOL)" value={sol(s.minGift)} save={(v) => set("minGift", () => lam(v))} /></section>
      <section><h2>Schedule</h2><Field label="Minutes between gifts" value={String(s.intervalMinutes)} save={(v) => set("intervalMinutes", () => Number(v))} /><Field type="datetime-local" label="Start, your time (empty: right away)" value={local(s.startsAt)} save={(v) => set("startsAt", () => (v ? +new Date(v) : null))} /><Field type="datetime-local" label="End, your time (empty: until paused)" value={local(s.endsAt)} save={(v) => set("endsAt", () => (v ? +new Date(v) : null))} /></section>
      <section><h2>Coin and links</h2>{[["mint", "$CLOCK contract address"], ["treasury", "Payout wallet (public address)"], ["xUrl", "X link"], ["streamUrl", "Pump.fun livestream link (empty: the coin’s page)"], ["sponsorName", "Giveaway sponsor"], ["sponsorContact", "Sponsor contact"]].map(([k, l]) => <Field key={k} label={l} value={s[k] ?? ""} save={(v) => set(k, () => v || null)} />)}<label className="agree"><input type="checkbox" checked={s.rulesApproved} onChange={(e) => { const v = e.target.checked; set("rulesApproved", () => v); }} /><span>I’ve read the giveaway rules, checked that I may run this giveaway, and approve them</span></label></section>
      <section><h2>Winner posts on X</h2><p>{d.xAccount === "connected" ? `Connected. Winners are ${s.xPosts ? "posted automatically" : "not being posted"}.` : d.xAccount === "keys" ? "The keys are in. Connect @2027_Clock to start." : "Add X_CLIENT_ID and X_CLIENT_SECRET in Vercel first."}</p>
        {d.xAccount === "keys" && <a className="main" href="/api/x/connect">Connect @2027_Clock</a>}
        <label className="agree"><input type="checkbox" checked={s.xPosts} onChange={(e) => { const v = e.target.checked; set("xPosts", () => v); }} /><span>Post every winner</span></label>
        <label className="agree"><input type="checkbox" checked={s.xLinks} onChange={(e) => { const v = e.target.checked; set("xLinks", () => v); }} /><span>Include the payment link. X charges about $0.20 a post with a link and $0.015 without</span></label></section>
      <section><h2>Payouts</h2>{d.payouts.length ? <ul>{d.payouts.map((p) => <li key={p.id}>Round {p.round}: {sol(p.lamports)} SOL to {short(p.recipient)}, {p.status} <a href={solscan("tx", p.signature)} target="_blank" rel="noreferrer">View</a></li>)}</ul> : <p>None yet.</p>}</section>
      <section><h2>Transactions</h2>{d.txs.length ? <ul>{d.txs.map((p) => <li key={p.signature}>{p.block_time && new Date(p.block_time).toLocaleString()} {p.type.replace("_", " ")} {p.direction} {sol(p.lamports)} SOL <a href={solscan("tx", p.signature)} target="_blank" rel="noreferrer">View</a></li>)}</ul> : <p>None yet.</p>}</section>
      <section><h2>Background jobs</h2>{d.jobs.length ? <ul>{d.jobs.map((j) => <li key={j.idempotency_key}>{j.job_type} {j.status}: {j.error}</li>)}</ul> : <p>Nothing has failed.</p>}</section>
      <section><h2>Change log</h2><ul>{d.log.map((l) => <li key={l.id}>{new Date(l.at).toLocaleString()} {l.action} {l.detail && `${l.detail.key}: ${l.detail.value}`}</li>)}</ul></section>
    </main>
  );
}
function Field({ label, value, save, type = "text" }: { label: string; value: string; save(v: string): void; type?: string }) {
  const [v, setV] = useState(value); useEffect(() => setV(value), [value]);
  return <form className="fld" onSubmit={(e) => { e.preventDefault(); save(v.trim()); }}><label><span>{label}</span><input type={type} value={v} onChange={(e) => setV(e.target.value)} spellCheck={false} autoComplete="off" /></label><button disabled={v === value}>Save</button></form>;
}
