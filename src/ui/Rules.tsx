import { SITE, coins, sol } from "../../shared/config";
import type { State } from "../api";
import { solscan } from "../lib";
const DRAND = "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971";
export function Rules({ s }: { s: State | null }) {
  const every = s?.intervalMinutes ?? 10, min = coins(s?.holderMinimum ?? "100000000000"), cap = sol(s?.cap ?? "100000000"), low = sol(s?.minGift ?? "10000000");
  return (<>
    <section id="how" className="wrap how">
      <h2>What happens every {every} minutes</h2>
      <ol className="steps">
        <li><h3>Collect</h3><p>Waiting creator fees are claimed from Pump.fun into the payout wallet, once there’s enough to be worth the network cost.</p></li>
        <li><h3>Size</h3><p>The gift is whatever’s available, up to {cap} SOL. Below {low} SOL the round is skipped and the fees roll over. Once a gift is announced, its size can’t change.</p></li>
        <li><h3>Lock</h3><p>Two minutes before the draw, the list of wallets is locked and its fingerprint is published. Nobody can join, leave or be removed after that.</p></li>
        <li><h3>Draw</h3><p>drand, a public randomness network, releases a number that didn’t exist when the list was locked. A fixed formula turns it into one wallet.</p></li>
        <li><h3>Pay</h3><p>The SOL goes straight to that wallet. It only shows as paid here once Solana has finalised it and the amount and wallet have been checked.</p></li>
      </ol>
    </section>
    <section className="wrap owner">
      <h2>What the owner can and can’t do</h2>
      <div className="pair">
        <div><h3>Can</h3><ul><li>Pause gifts and payments</li><li>Raise or lower the cap between 0.1 and 1 SOL</li><li>Change the schedule and set an end</li><li>Move SOL out of the payout wallet, because the project holds its key</li></ul></div>
        <div><h3>Can’t, from this site</h3><ul><li>Pick or change a winner</li><li>Edit a locked list or redo a draw</li><li>Change a gift after it’s announced</li><li>Mark a gift as paid without a payment on Solana</li></ul></div>
      </div>
      <p className="lede">The wallet is public, so any transfer out shows up above. Pump.fun can also redirect a coin’s fees through its own takeover process.</p>
    </section>
    <section className="wrap asks">
      <h2>Questions</h2>
      <div>
        <details><summary>Is the clock really on Solana?</summary><p>Yes. Solana keeps time in an account called the Clock sysvar. This site reads it every few seconds and corrects the countdown to it. It’s the network’s own estimate, in whole seconds, so it can differ slightly from an atomic clock. If Solana can’t be reached, the site says so.</p></details>
        <details><summary>Does owning $CLOCK improve my odds?</summary><p>No. Free entry and holding both give one entry per wallet, with the same odds.</p></details>
        <details><summary>Can one person use many wallets?</summary><p>It’s one entry per wallet, not per person, so someone with several wallets can have several entries. To limit that, a wallet that signs up needs a transaction older than a day, and each internet connection can sign up three.</p></details>
        <details><summary>What do winners have to do?</summary><p>Nothing. The SOL arrives by itself. Nobody from this project will ever ask you to pay, connect again or share a key.</p></details>
        <details><summary>How do I check a draw?</summary><p>Choose “Verify the draw” beside any gift. Your own browser repeats the whole draw from public data and compares the result.</p></details>
        <details><summary>How do I leave?</summary><p>Connect the same wallet under Enter and choose “Take my wallet out”. It counts from the next list that locks.</p></details>
        <details><summary>What happens after the countdown?</summary><p>The clock changes to 20:27, and the gifts carry on while there are fees to give.</p></details>
      </div>
    </section>
    <section id="rules" className="wrap rules">
      <h2>Giveaway rules</h2>
      <ul>
        <li><b>No purchase necessary.</b> Buying or holding $CLOCK doesn’t improve your odds. Free entry has the same odds as holding.</li>
        <li><b>Who can enter.</b> People aged 18 or older, where giveaways like this are legal. Void where prohibited, and in Cuba, Iran, North Korea, Syria and the occupied regions of Ukraine.</li>
        <li><b>How to enter.</b> Sign a free message with a Solana wallet once, or hold {min} $CLOCK or more when a round locks. Either way you’re in every later round until you take your wallet out.</li>
        <li><b>One entry per wallet, not per person.</b> To limit abuse, a wallet that signs up needs a transaction older than a day, and each internet connection can sign up three.</li>
        <li><b>Odds.</b> One in the number of eligible wallets in that round, which is published with it.</li>
        <li><b>Who can’t win.</b> The project’s own wallets, liquidity pools and other program accounts.</li>
        <li><b>Prizes.</b> SOL, sent straight to the winning wallet. There’s nothing to claim. Winners handle their own taxes.</li>
        <li><b>Schedule.</b> {s?.endsAt ? `Rounds end ${new Date(s.endsAt).toUTCString()}.` : "Rounds run until the project ends them, and may be paused."} Rounds are skipped when there aren’t enough fees.</li>
        <li><b>What’s public.</b> Wallet addresses in each round, and every payment. Your country and consent are stored privately with your sign-up.</li>
        <li><b>Sponsor.</b> {s?.sponsor ? `${s.sponsor.name}. Contact: ${s.sponsor.contact}.` : "To be announced before the first gift."} Pump.fun and Solana don’t sponsor or run this giveaway.</li>
      </ul>
      <dl className="addrs">
        {s?.launched && s.mint && <div><dt>{SITE.name} coin</dt><dd><a href={solscan("token", s.mint)} target="_blank" rel="noreferrer">{s.mint}</a></dd></div>}
        {s?.treasury && <div><dt>Payout wallet</dt><dd><a href={solscan("account", s.treasury)} target="_blank" rel="noreferrer">{s.treasury}</a></dd></div>}
        <div><dt>Solana clock account</dt><dd><a href={solscan("account", "SysvarC1ock11111111111111111111111111111111")} target="_blank" rel="noreferrer">SysvarC1ock11111111111111111111111111111111</a></dd></div>
        <div><dt>drand quicknet</dt><dd><a href={`https://api.drand.sh/${DRAND}/info`} target="_blank" rel="noreferrer">{DRAND}</a></dd></div>
      </dl>
    </section>
  </>);
}
