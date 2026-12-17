# Review and validation report

Covers the contract review, what was tested and how, the bugs found, and what
still needs a person. Written for the developer taking this on.

## 1. Contract review

Reviewed `YieldVault`, `LendingStrategy`, `MockLendingPool` and the supplied
`USDCToken`.

| Checked | Finding |
| --- | --- |
| ERC-4626 compliance | OpenZeppelin v5 `ERC4626`; `deposit`, `mint`, `withdraw`, `redeem` and all preview/convert functions behave per standard |
| Share and asset conversion | Correct. `_decimalsOffset()` of 12 gives virtual shares, OpenZeppelin's inflation-attack defence; a test proves a donation cannot rob the next depositor |
| `totalAssets` covers deployed capital | Yes: `grossAssets()` is idle plus the strategy's position, and `totalAssets()` is that less the fee owed |
| Yield and harvesting | Interest accrues inside the pool from `block.timestamp`, so the share price rises with no transaction at all. `harvest()` only moves the platform's cut |
| Accrual arithmetic | One RAY-scaled growth index with per-supplier scaled balances, as Aave does it. `_settle()` pins the index before any rate or period change, so elapsed time is always priced at the setting in force and nothing is double-counted |
| Configurable year | `secondsPerYear`, owner-only, bounded 60 seconds to 365 days. Changing it settles first |
| Performance fee | Taken on profit only, capped at 30%, and collected on every deposit, withdrawal, fee change and harvest |
| New depositors inheriting old yield | Cannot happen. A baseline moves with deposits and shrinks proportionally on withdrawal; two tests cover it |
| Partial and full withdrawal | Both work. Rounding dust is swept when the last holder leaves, so the share price returns to exactly 1 |
| Decimals | Asset 6, shares 18. No mixing found |
| Deposit cap, pause, emergency exit | All enforced. Pause stops deposits only; withdrawals stay open |
| Access control | `Ownable` on both admin surfaces; the strategy accepts calls only from its vault |
| Yield backed by real funds | Yes. The pool pays from a 5,000,000 USDC reserve funded at deploy, sized for a compressed year. `reserveShortfall()` reports any gap and the admin page offers a top-up |
| Cost basis | `principalOf` is reporting only. Shares alone decide ownership, so it cannot affect accounting |

No critical vulnerability was found that affects the demo. The contracts are
**not audited** and are not safe for real funds.

## 2. Bugs found and fixed

Three were found in earlier sessions by writing tests against the fee logic:

1. **Fees could be dodged.** Withdrawing before a harvest escaped the performance
   fee entirely. Fees are now collected on deposits and withdrawals too.
2. **Emergency exit leaked funds back.** The first withdrawal after an emergency
   exit re-invested the remaining holders' money into the pool it had just left.
3. **Share price wrong after full exit.** It read 2.00 once the last holder left,
   because rounding dust stayed behind with no shares against it.

Found and fixed while preparing for Sepolia:

4. **Time travel was local-only.** Yield was advanced with `evm_increaseTime`,
   which does not exist on a public network. The pool now owns a clock the owner
   can move with `advanceTime`, so the same control works on both networks.
5. **Event scan started at genesis.** The activity feed asked for logs from block
   0, which a public RPC refuses or crawls. It now starts at the deployment block.
6. **Frontend was single-network.** Addresses were one flat file. They are now
   keyed by chain id, with network detection and a switcher.
7. **The app hammered the RPC.** Sepolia's public endpoint returned HTTP 429
   during testing. Requests are now batched, polling is per-chain, and the event
   scan runs on a timer instead of every block.
8. **Position value lagged.** "Worth now" was fed by the slow event scan, so it
   showed a stale value for up to 30 seconds after a transaction. It now comes
   from the per-block read.
9. **Deploy overwrote a live deployment.** Re-running against a public network
   silently replaced the recorded addresses. It now refuses unless `FORCE_DEPLOY=1`.

Found while making yield accrue from real time:

10. **A full exit could revert by a few units.** The vault pulled its fee out of
    the strategy in one call and the payout in another. Each pool withdrawal
    rounds the supplier's scaled balance in the pool's favour, so the second call
    came up two to four units short of what the exit had been quoted and reverted
    `InsufficientLiquidity`. Caught in the browser on a chain whose share price
    had grown to 12.25 after a long run. Both now come out in a single call;
    three tests cover full exits, split exits and the last holder leaving.
11. **Admin actions gave no confirmation locally.** The "Done." note was keyed on
    the explorer link, which is null on a chain that has no explorer, so every
    admin action on the local node completed silently. It is keyed on the
    transaction hash now, with the link added only where there is one.
12. **The yield figure was blank on Sepolia.** It was derived from the vault's
    event log, and the RPC plan in use caps `eth_getLogs` to a ten-block range
    and refuses anything wider, so it never arrived. The vault now records
    `principalOf` and the dashboard reads it, making the figure independent of
    log access and instant rather than waiting on a 30-second scan. The activity
    feed still uses logs and now says plainly when the endpoint will not serve
    them.
13. **Deployment broke on a delegated account.** The RPC allows one in-flight
    transaction for EIP-7702 delegated accounts and briefly counts a confirmed
    one as pending. Deployments are now spaced out and the e2e script retries
    that specific error.
14. **The deployer ended up with no test USDC.** Funding the 5,000,000 reserve
    emptied its balance, so a demo from the deploying wallet could not deposit.
    The script now mints what the reserve needs and leaves 50,000 behind.
15. **Hydration failed after the redesign.** The header and the page read the
    same batch of contract calls, and the header's segment commits first, so a
    read could land between the server's render and the page's hydration — the
    client then drew a figure the server never sent. A wallet reconnecting from
    storage did the same to the portfolio figures. Chain reads and wallet state
    are now gated behind `useMounted()`, built on `useSyncExternalStore` so the
    server and the first client render always agree.

## 3. Contract tests

`npm test` in `contracts/` — **44 passing**. Groups: setup, deposit, yield,
harvest, withdrawal, admin, accelerated yield, cost basis, exiting in full, yield
period changes, the demo clock, strategy access control, and the inflation attack.

The seventeen added this round cover what the brief asked for:

| Case | What it asserts |
| --- | --- |
| A full simulated year in five real minutes | 1,000 USDC at 10% earns exactly 100 gross, 90 net, with no transaction in between |
| Accrual from block time alone | A minute of a five-minute year earns a fifth of the rate, no admin action involved |
| Two depositors | 1,000 and 3,000 earn 72 and 216 after the fee — strictly in proportion |
| A late depositor | Arrives after a year has accrued and gets none of it |
| Withdrawing accelerated yield | The full 72 lands in the wallet and the vault empties |
| Changing the period | Interest earned at the old setting survives; the new one applies only from the change |
| Changing the rate | Dropping to 0% keeps what was earned at 8% |
| Settling repeatedly | Five settlements in a row add only the seconds that actually passed |
| Period bounds and access | Owner-only, and refused below 60 seconds or above 365 days |
| Reserve honesty | `reserveShortfall()` is zero and the reserve covers what is owed |
| Cost basis | Recorded on deposit, reduced proportionally on exit, zero after a full exit, separate per holder, and priced against `maxWithdraw` |
| Exiting in full | Survives ten harvest cycles and a share price over 2.0; works split across two withdrawals; the last holder out leaves the strategy empty and the price back at 1 |

## 4. End-to-end on-chain validation

`npm run e2e:sepolia` and `npm run e2e:local` run the scenario with two user
wallets and the admin, and assert each figure. **25 checks, all passing on both
networks.** The script is repeatable and restores settings afterwards.

It sets a one-minute year, deposits, then **waits in real time without sending a
single transaction**, and prices the result off the block timestamps:

| | Sepolia result |
| --- | --- |
| User 1 deposit | 1,000 USDC, 1,000 shares, all of it reaching the strategy |
| Real time waited | 72 seconds = 1.20 simulated years |
| Interest accrued, no transactions | 120.000000 USDC, matching the elapsed seconds exactly |
| Performance fee at 10% | 12.000000 |
| Share price | 1.107999 |
| User 1 redemption | up 107.999998 net of the 1,000 deposited |
| User 2, depositing after the yield | 999.999999 — none of it |
| Manual clock jump, 84 simulated seconds | 142.399999 gross, of which the depositor received 128.160000 |

The expected interest is computed from the blocks the transactions landed in
rather than hard-coded, because a testnet adds a block or two of real time to any
wait — which is itself more simulated years. Early versions of these checks
failed for exactly that reason, and the contract was right each time.

Also asserted: harvest does not move the share price, a non-owner cannot set the
fee, pause or move the clock, deposits are refused while paused, and emergency
exit empties the strategy.

## 5. Browser validation

Driven in headless Chrome with a wallet injected at `window.ethereum` that signs
with a real private key against the real network. Transactions are genuine and
appear on Etherscan. **This is not the MetaMask extension UI** — see section 7.

Re-run in full after the dashboard was rebuilt as a vault list; the figures
below are from that run.

Local (chain 31337) — **18 checks, all passing**:
- The dashboard names the compressed year ("One simulated year: 5 minutes"),
  labels the rate as per simulated year, and states that these are not a real
  annualised APY
- Approve and deposit 5,000 USDC
- **Then nothing is touched.** Yield earned climbs 3.60 → 28.80 and Worth now
  climbs with it, at 1.26 USDC a second against an expected 1.33
- Admin panel shows the demo speed controls and the pool's position, with no
  reserve shortfall
- Switching to a one-minute year takes effect on the user page without a reload,
  and accrual goes to 6.05 USDC a second — five times faster, as it should be
- Restoring the five-minute year is reflected on both pages
- **Use all** withdraws the whole position, interest included, and the position
  reads zero afterwards

Sepolia (chain 11155111) — passing:
- The five-minute year shows on the live deployment
- Deposit 100 USDC
  ([transaction](https://sepolia.etherscan.io/tx/0x4aa64e1008e72726fd59ea3517bd508c16c7f7d6ea392ec07cc913a45e8a00ea))
- Yield earned climbs 0.288 → 1.440 over a minute with no transaction sent
- Full withdrawal; position returns to zero

The rebuilt dashboard was also checked at 390px wide (no horizontal overflow,
the vault row stacks into labelled pairs) and on the admin page, and the console
is clean on both, including after a reload with a wallet already connected.

Earlier runs also checked: a wallet on an unsupported chain (mainnet) gets a clear
notice rather than broken figures; at 375px wide there is no horizontal overflow
on either page; the network picker switches back to local. No console errors in
any run.

## 6. Deviations from the brief

- **The frontend uses wagmi 3 and viem 2, not Ethers.js v6.** It was already
  built that way, works with MetaMask, and viem is what wagmi uses underneath.
  Rewriting it would have added risk for no functional gain. The contract
  scripts do use Ethers v6.
- **Etherscan verification** went through hardhat-verify 2.1.4, which bundles the
  V2 endpoint. Version 3 conflicts with the installed Hardhat toolbox.
- **The treasury on Sepolia is the deployer**, since only one funded key was
  available. Locally it is a separate account, which makes revenue easier to read.

## 7. What still needs a person

1. **A run in the real MetaMask extension.** Everything above used a programmatic
   wallet. The approval popups, network-switch prompt and rejection handling
   should be clicked through once by hand before presenting.
2. **A second real wallet** for the two-user story in the browser. The scripted
   e2e covers it on-chain, but not through the UI.
3. **Keep the deployer funded.** It pays for every admin action and holds the
   test USDC supply. It had 0.6 Sepolia ETH at the time of writing.
4. **The project is not a git repository.** Nothing is under version control yet.
5. **An RPC plan that serves log queries**, if the activity feed matters for the
   presentation. The current endpoint caps `eth_getLogs` at ten blocks, so the
   panel says it cannot read the history. Every other figure is unaffected.

## 8. Completion

- **Local demo: complete.** Contracts, tests, deployment, both dashboards, full
  lifecycle verified in a browser.
- **Sepolia demo: complete.** Deployed, verified, lifecycle checked on-chain and
  through the UI, with yield generating itself from block time. Outstanding: the
  manual MetaMask pass in section 7.
- **Production platform: roughly a third.** The vault logic and interfaces are
  sound, but real protocol integration, multiple vaults, keepers, an indexer and
  an audit are all still ahead.
