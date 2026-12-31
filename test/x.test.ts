import { expect, it } from "vitest";
import { createApp } from "../server/http.js";
import { XAccount, winnerPost } from "../server/x.js";
import { SOL, world } from "./fake.js";
async function rig(username = "2027_Clock") {
  const w = await world(), calls: { url: string; body: string }[] = [], s = { name: username, status: 201 }; let n = 0;
  const http = (async (url: string, o: any) => { const body = String(o.body ?? ""), j = (c: number, v: unknown) => new Response(JSON.stringify(v), { status: c }); calls.push({ url, body });
    if (url.endsWith("/oauth2/token")) { n++; return j(200, { access_token: `a${n}`, refresh_token: `r${n}`, expires_in: 7200 }); } if (url.endsWith("/users/me")) return j(200, { data: { username: s.name } }); return s.status === 201 ? j(201, { data: { id: "99" } }) : j(s.status, { detail: "no credits" }); }) as typeof fetch;
  const x = new XAccount(w.db, { id: "client", secret: "shh" }, "2027_Clock", () => w.clock.t, http); w.engine.e.x = x;
  const site = createApp({ engine: w.engine, x, origin: "https://2027clock.com", cronSecret: null, adminWallets: [], turnstileSecret: null, turnstileSiteKey: null }), get = (p: string) => site(new Request(`https://2027clock.com/api/${p}`), p.split("?")[0]);
  const approve = async () => { const to = new URL((await get("x/connect")).headers.get("location")!); return { to, html: await (await get(`x/callback?code=c&state=${to.searchParams.get("state")}`)).text() }; };
  const sent = () => calls.filter((c) => c.url.endsWith("/2/tweets")).map((c) => JSON.parse(c.body).text as string); w.chain.bal = SOL; for (const a of w.wallets) await w.sign(a);
  return { ...w, x, s, get, approve, sent };
}
it("posts each paid winner once, with the wallet and the payment link", async () => {
  const r = await rig(), a = await r.approve(); expect(a.html).toContain("@2027_Clock is connected"); expect(a.to.searchParams.get("redirect_uri")).toBe("https://2027clock.com/api/x/callback");
  await r.run(21); const d = await r.rounds(), t = r.sent(); expect(t).toHaveLength(2); expect(t[0]).toContain(d[0].winner_wallet); expect(t[0]).toContain(`https://solscan.io/tx/${d[0].payout_signature}`); expect(t[0]).toContain("0.1 SOL"); expect(t[0]).toContain("from $CLOCK creator fees");
  await r.set("xLinks", false); await r.run(10); expect(r.sent()[2]).not.toContain("http"); await r.set("xPosts", false); await r.run(10); expect(r.sent()).toHaveLength(3);
  expect(JSON.stringify(await (await r.get("state")).json())).not.toMatch(/x_tokens|"a1"/);
});
it("never posts a gift that isn't confirmed, and X problems never touch payments", async () => {
  const r = await rig(); await r.approve(); await r.run(9); r.chain.mode = "drop"; await r.run(1); expect(r.sent()).toHaveLength(0); r.chain.mode = "land"; r.s.status = 402; await r.run(1); expect((await r.rounds())[0].status).toBe("paid"); r.s.status = 201; await r.run(1); expect(r.sent().length).toBeGreaterThan(1); const n = r.sent().length; await r.run(3); expect(r.sent()).toHaveLength(n);
});
it("only accepts the project's own account", async () => { const r = await rig("someone_else"); expect((await r.approve()).html).toContain("different X account"); expect(await r.x.connected()).toBe(false); });
it("fits in one post", () => { const p = winnerPost({ sol: "0.9999", winner: "x".repeat(44), payout: "y".repeat(88), entries: 100_000, round: 9999, link: true }); expect(p.replace(/https:\S+/, "z".repeat(23)).length).toBeLessThanOrEqual(280); });
it("sends the owner's test post once, only after the account is connected", async () => {
  const r = await rig(); await r.engine.put("x_test", { id: "1", text: "Hello" }); await r.run(2); expect(r.sent()).toHaveLength(0);
  await r.approve(); await r.run(3); expect(r.sent()).toEqual(["Hello"]);
});
