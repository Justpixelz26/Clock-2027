/** Connects any wallet that follows the Wallet Standard. Nothing here can ask for a transaction, only for a signed message. */
import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import bs58 from "bs58";
import { api } from "./api";
export type Me = { wallet: string | null; admin?: boolean; signedUp?: boolean; left?: boolean; holds?: boolean; wins?: { round: number; gift: string; status: string }[] };

export function listWallets() { return getWallets().get().filter((w) => "standard:connect" in w.features && "solana:signMessage" in w.features); }
export function watchWallets(cb: () => void) { const w = getWallets(), a = w.on("register", cb), b = w.on("unregister", cb); return () => { a(); b(); }; }

export async function signIn(wallet: Wallet): Promise<Me> {
  // Some wallets never answer when their window was closed or blocked. Say so instead of waiting forever.
  const quiet = new Promise<never>((_, no) => setTimeout(() => no(new Error(`${wallet.name} didn’t answer. Unlock ${wallet.name}, reload this page and try again.`)), 25_000));
  const { accounts } = wallet.accounts.length ? wallet : await Promise.race([(wallet.features["standard:connect"] as { connect(): Promise<{ accounts: readonly WalletAccount[] }> }).connect(), quiet]);
  const account = accounts.find((a) => a.chains.some((c) => c.startsWith("solana:")));
  if (!account) throw new Error(`${wallet.name} didn't share a Solana account.`);
  const { nonce, message } = await api<{ nonce: string; message: string }>(`nonce?wallet=${account.address}`);
  const [{ signature }] = await (wallet.features["solana:signMessage"] as { signMessage(i: { account: WalletAccount; message: Uint8Array }): Promise<{ signature: Uint8Array }[]> }).signMessage({ account, message: new TextEncoder().encode(message) });
  await api("session", { wallet: account.address, nonce, signature: bs58.encode(signature) });
  return api<Me>("me");
}
export const openIn = (app: "phantom" | "solflare", path = "/#enter") => {
  const here = encodeURIComponent(location.origin + path), ref = encodeURIComponent(location.origin);
  return app === "phantom" ? `https://phantom.app/ul/browse/${here}?ref=${ref}` : `https://solflare.com/ul/v1/browse/${here}?ref=${ref}`;
};
