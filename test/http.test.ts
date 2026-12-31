import { expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import nacl from "tweetnacl";
import bs58 from "bs58";
import { createApp } from "../server/http.js";
import { RULES_VERSION } from "../shared/config.js";
import { SOL, world } from "./fake.js";
async function site() {
  const w = await world(), boss = Keypair.generate(); w.engine.e.insiders = [boss.publicKey.toBase58()];
  const app = createApp({ engine: w.engine, origin: "https://c.test", cronSecret: "s3cret", adminWallets: [boss.publicKey.toBase58()], turnstileSecret: null, turnstileSiteKey: null });
  const call = async (m: string, p: string, body?: unknown, headers: Record<string, string> = {}) => { const r = await app(new Request(`https://c.test/api/${p}`, { method: m, body: body ? JSON.stringify(body) : undefined, headers: { "content-type": "application/json", ...headers } }), p.split("?")[0]); return { status: r.status, body: (await r.json()) as any, cookie: r.headers.get("set-cookie")?.split(";")[0] ?? "" }; };
  const signIn = async (k: Keypair) => { const wallet = k.publicKey.toBase58(), n = (await call("GET", `nonce?wallet=${wallet}`)).body, req = { wallet, nonce: n.nonce, signature: bs58.encode(nacl.sign.detached(new TextEncoder().encode(n.message), k.secretKey)) }; return { req, ...(await call("POST", "session", req)) }; };
  return { ...w, boss, call, signIn };
}
const accept = { adult: true, rules: RULES_VERSION };
it("free entry: sign in, enter once, stay in, leave", async () => {
  const s = await site(), k = Keypair.generate(), me = await s.signIn(k), c = { cookie: me.cookie }; expect((await s.call("POST", "session", me.req)).status).toBe(401);
  expect((await s.call("POST", "enter", { rules: RULES_VERSION }, c)).status).toBe(400); expect((await s.call("POST", "enter", accept, { ...c, "x-vercel-ip-country": "KP" })).status).toBe(403);
  s.chain.history = false; expect((await s.call("POST", "enter", accept, c)).body.error).toMatch(/too new/); s.chain.history = true;
  expect((await s.call("POST", "enter", accept, c)).body.already).toBe(false); expect((await s.call("POST", "enter", accept, c)).body.already).toBe(true); expect((await s.call("GET", "state")).body.eligible).toBe(1);
  s.chain.bal = SOL; await s.run(20); const st = (await s.call("GET", "state")).body; expect(st.totals).toEqual({ gifts: 2, distributed: "200000000" }); expect(st.latest.winner).toBe(k.publicKey.toBase58());
  expect((await s.call("GET", "round?id=1")).body.wallets).toEqual([k.publicKey.toBase58()]); expect(JSON.stringify(st)).not.toMatch(/consent|country|holder_list/);
  s.clock.t += 1000; await s.call("POST", "leave", {}, c); expect((await s.call("GET", "state")).body.eligible).toBe(0);
});
it("three sign-ups per connection", async () => { const s = await site(), got: number[] = []; for (let i = 0; i < 4; i++) { s.clock.t += 61_000; const me = await s.signIn(Keypair.generate()); got.push((await s.call("POST", "enter", accept, { cookie: me.cookie, "x-real-ip": "1.2.3.4" })).status); } expect(got).toEqual([200, 200, 200, 429]); });
it("admin is private, limited and logged", async () => {
  const s = await site(), guest = await s.signIn(Keypair.generate()), boss = await s.signIn(s.boss), set = (key: string, value: unknown, c = boss.cookie) => s.call("POST", "admin/set", { key, value }, { cookie: c });
  for (const p of ["admin"]) { expect((await s.call("GET", p)).status).toBe(403); expect((await s.call("GET", p, undefined, { cookie: guest.cookie })).status).toBe(403); } expect((await set("paused", true, guest.cookie)).status).toBe(403); expect((await s.call("POST", "admin/test", {}, { cookie: guest.cookie })).status).toBe(403);
  expect((await s.call("GET", "cron")).status).toBe(401); expect((await s.call("GET", "cron", undefined, { authorization: "Bearer s3cret" })).status).toBe(200);
  expect((await set("cap", "1000000000")).status).toBe(200); for (const [k, v] of [["cap", "1000000001"], ["cap", "99999999"], ["xUrl", "https://evil.test/x"], ["xUrl", "javascript:alert(1)"], ["toString", "1"], ["intervalMinutes", 1]] as const) expect((await set(k, v)).status).toBe(400);
  const a = (await s.call("GET", "admin", undefined, { cookie: boss.cookie })).body; expect(a.log[0].detail.key).toBe("cap"); expect((await s.call("POST", "admin/test", {}, { cookie: boss.cookie })).body.sent).toBe(false);
  expect((await s.call("POST", "session", {}, { origin: "https://evil.test" })).status).toBe(403);
});
it("serves chain time, and an error instead of local time when Solana is down", async () => { const s = await site(); expect((await s.call("GET", "clock")).body.unix).toBe(1_798_750_000); const d = await site(); d.chain.rpcDown = true; expect((await d.call("GET", "clock")).status).toBe(503); });
