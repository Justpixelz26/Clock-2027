import { createRequire } from "node:module";
import { Keypair } from "@solana/web3.js";
import { SolanaChain } from "./chain.js";
import { X_HANDLE } from "../shared/config.js";
import { connect } from "./db.js";
import { Engine } from "./engine.js";
import { feeds } from "./feeds.js";
import { createApp } from "./http.js";
import { XAccount, xApp } from "./x.js";
const require = createRequire(import.meta.url);

/** Accepts the text Phantom exports (base58) or the Solana CLI's number list. The value is never logged. */
export function readKey(text: string | undefined): Keypair | null {
  if (!text?.trim()) return null;
  try {
    const bs58 = require("bs58"), t = text.trim();
    return Keypair.fromSecretKey(t.startsWith("[") ? Uint8Array.from(JSON.parse(t)) : (bs58.default ?? bs58).decode(t));
  } catch { throw new Error("TREASURY_SECRET_KEY isn't a readable Solana key"); }
}
let app: Promise<ReturnType<typeof createApp>> | undefined;
export function getApp() {
  app ??= (async () => {
    const env = process.env;
    if (!env.DATABASE_URL) throw new Error("DATABASE_URL is missing");
    const signer = readKey(env.TREASURY_SECRET_KEY), rpc = env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";
    const adminWallets = (env.ADMIN_WALLETS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    const db = connect(env.DATABASE_URL), keys = xApp(env), x = keys ? new XAccount(db, keys, X_HANDLE) : null;
    const engine = new Engine({
      x, db, chain: new SolanaChain(rpc, signer), feeds, now: Date.now, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), insiders: adminWallets,
      helius: /^https:\/\/[^/]*mainnet[^/]*helius/.test(rpc), livePayouts: env.LIVE_PAYOUTS === "true", signerAddress: signer ? signer.publicKey.toBase58() : null,
    });
    return createApp({ engine, x, origin: env.SITE_ORIGIN || null, cronSecret: env.CRON_SECRET || null, adminWallets, turnstileSecret: env.TURNSTILE_SECRET_KEY || null, turnstileSiteKey: env.TURNSTILE_SITE_KEY || null });
  })().catch((e) => { app = undefined; throw e; });
  return app;
}
