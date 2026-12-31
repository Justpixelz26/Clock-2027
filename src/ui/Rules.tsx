import { coins, sol } from "../../shared/config";
import type { State } from "../api";
import { solscan } from "../lib";
export function Rules({ s }: { s: State | null }) {
  const every = s?.intervalMinutes ?? 10, min = coins(s?.holderMinimum ?? "100000000000");
  return (
    <section id="rules" className="wrap rules">
      <h2>How it works</h2>
      <div className="cols">
        <div><h3>The clock</h3><p>Solana keeps its own time in an account called the Clock sysvar. This site reads it every few seconds and counts down to January 1, 2027, 00:00:00 UTC. That time is the network’s estimate, in whole seconds, so it can differ slightly from an atomic clock.</p></div>
        <div><h3>The money</h3><p>Creator fees from $CLOCK trades on Pump.fun go to a payout wallet. {s?.treasury ? <a href={solscan("account", s.treasury)} target="_blank" rel="noreferrer">See it on Solscan</a> : "Its address appears here once it’s set"}. The project’s server controls that wallet, so payouts depend on the project running it as described.</p></div>
        <div><h3>The gift</h3><p>Every {every} minutes one wallet gets what’s available, up to {sol(s?.cap ?? "100000000")} SOL. Below {sol(s?.minGift ?? "10000000")} SOL the round is skipped and the fees roll over. The cap may be raised later, never above 1 SOL.</p></div>
        <div><h3>The draw</h3><p>Two minutes before each draw the list of wallets is locked and its fingerprint published. The winner comes from a public random number by drand that doesn’t exist until after the lock. Anyone can re-check it with “Verify the draw”.</p></div>
      </div>
      <h2>Giveaway rules</h2>
      <ul>
        <li><b>No purchase necessary.</b> Buying or holding $CLOCK doesn’t improve your odds. Free entry has the same odds as holding.</li>
        <li><b>Who can enter.</b> People aged 18 or older, where giveaways like this are legal. Void where prohibited, and in Cuba, Iran, North Korea, Syria and the occupied regions of Ukraine.</li>
        <li><b>How to enter.</b> Sign a free message with a Solana wallet once, or hold {min} $CLOCK or more when a round locks. Either way you’re in every later round until you take your wallet out.</li>
        <li><b>One entry per wallet, not per person.</b> Someone with several wallets can have several entries. To limit abuse, a wallet that signs up needs a transaction older than a day, and each internet connection can sign up three.</li>
        <li><b>Odds.</b> One in the number of eligible wallets in that round, which is published with it.</li>
        <li><b>Who can’t win.</b> The project’s own wallets, liquidity pools and other program accounts.</li>
        <li><b>Prizes.</b> SOL, sent straight to the winning wallet. There’s nothing to claim, and nobody will ever ask you to pay or share a key. Winners handle their own taxes.</li>
        <li><b>Schedule.</b> {s?.endsAt ? `Rounds end ${new Date(s.endsAt).toUTCString()}.` : "Rounds run until the project ends them, and may be paused."} Rounds are skipped when there aren’t enough fees.</li>
        <li><b>What’s public.</b> Wallet addresses in each round, and every payment. Your country and consent are stored privately with your sign-up.</li>
        <li><b>Sponsor.</b> {s?.sponsor ? `${s.sponsor.name}. Contact: ${s.sponsor.contact}` : "To be announced before the first gift."} Pump.fun and Solana don’t sponsor or run this giveaway.</li>
      </ul>
    </section>
  );
}
