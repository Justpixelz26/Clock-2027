# 2027 Clock

A New Year's countdown set by Solana's Clock sysvar, and a giveaway that sends SOL from $CLOCK creator fees to one random wallet every 10 minutes.

| Page | What it is |
|---|---|
| `/` | Public site |
| `/stream` | Broadcast page, filmed by StreamLite (Live Host) |
| `/admin` | Owner controls, wallet sign-in |

`server/` runs the rounds, `shared/` holds the draw and limits, `db/` the Supabase schema `clk`. Supabase calls `/api/cron` once a minute. `npm test` runs every payout path on a simulated chain.

Environment: `DATABASE_URL`, `CRON_SECRET`, `ADMIN_WALLETS`, `SOLANA_RPC_URL` (Helius mainnet), `TREASURY_SECRET_KEY`, `LIVE_PAYOUTS` (`true` allows real transfers), optional `SITE_ORIGIN`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`. Never commit any of them.
