# DeFi Yield Platform – Demo Architecture

Goal: a working, clickable demo of a yield vault (deposit → earn → withdraw, with a platform fee and an admin panel). Not production-grade. No audit-level hardening.

## Demo decisions (cut for speed)

| Topic | Demo choice | Production later |
|---|---|---|
| Network | Local Hardhat node (31337) and Ethereum Sepolia (11155111) | Base or mainnet + Aave V3 |
| Asset | `USDCToken` (supplied by the client: ERC20, 6 decimals, `mint` is owner-only, has permit) | Real USDC |
| Yield source | MockLendingPool accruing from block time at a set rate, with a compressible year and an owner-movable clock | Aave V3 strategy |
| Time | A year is 5 minutes of block time by default, so yield is visible in a sitting | A year is a year |
| Vaults | One vault, one strategy | Factory + registry + many vaults |
| Backend / DB / indexer | None. The frontend reads the chain directly | Node + Postgres + indexer |
| Keeper | None. Admin "Harvest" button | Gelato / own keeper |
| Admin security | Single owner | Safe multisig + timelock |
| Explorer | Verified on Sepolia Etherscan | same |
| Auth | Wallet connect only | same |

## System diagram

```
 Browser (Next.js + wagmi/viem)
   ├─ User page:  deposit / withdraw / my position / APY / TVL
   └─ Admin page: harvest, set fee, pause, "simulate yield", mint test USDC
            │  JSON-RPC
            ▼
 Hardhat local node
   ├─ USDCToken           (client's ERC20, 6 decimals, owner mints test funds)
   ├─ YieldVault          (ERC-4626, shares = yUSDC, perf fee, deposit cap, pause)
   │       │ deposit/withdraw
   │       ▼
   ├─ LendingStrategy     (holds funds, supplies to pool, reports totalAssets)
   │       │ supply/withdraw
   │       ▼
   └─ MockLendingPool     (growth index advanced from block.timestamp; stands in for Aave)
```

## Contracts (Solidity 0.8.24, OpenZeppelin v5, Hardhat)

1. **USDCToken** (given): ERC20 + Burnable + Permit, 6 decimals, 10,000,000 minted to the deployer, `mint(to, amount)` restricted to the owner. The deploy script keeps the deployer as owner so the admin page can hand out test funds.
2. **MockLendingPool**: `supply`, `withdraw`, `balanceOf(account)`. Interest is paid from a reserve the deploy script funds.

   **Accrual.** The pool keeps one growth index, scaled by 1e27, the way Aave keeps its liquidity index, and each supplier holds a *scaled* balance. `currentIndex()` reads the clock and extrapolates:

   ```
   index + index × aprBps × elapsed / (10000 × secondsPerYear)
   ```

   so `balanceOf` grows from `block.timestamp` alone, with no transaction and no keeper. One index write settles every supplier at once, which is what makes the rate and the year length safe to change: `_settle()` runs first, pinning the index to the time the old setting was actually in force. Nothing is counted twice and nothing is retroactively repriced. A per-account accrual would have needed unbounded iteration to do the same.

   **The compressed year.** `secondsPerYear` is how much real time counts as one year — 300 by default, bounded to between 60 seconds and a real 365 days, owner-only via `setYieldPeriod`. At 300, 1,000 USDC at 8% earns 80 USDC every five minutes. This is the headline demo mechanism; the frontend labels every rate as an annual *equivalent* because of it.

   **The manual clock.** `advanceTime(seconds)` (owner-only, max one year a call) adds to an on-chain `timeOffset` that `currentTime()` includes. It survives as a second control for longer jumps, and because it is on-chain rather than an RPC method it works on Sepolia as well as locally — `evm_increaseTime` does not exist on a public testnet.

   **Reserve.** `totalSupplied()` and `reserveShortfall()` report what the pool owes against what it holds. A compressed year drains a reserve quickly, so the deploy script funds 5,000,000 test USDC and the admin page warns and offers a top-up if it ever runs short.
3. **LendingStrategy** (`IStrategy`): `invest()`, `divest(amount)`, `divestAll()`, `totalAssets()` (idle plus pool balance) and `liquidAssets()`. Vault-only. Holds no yield logic of its own — interest accrues inside the pool, so no harvest transaction is needed to earn.
4. **YieldVault** (OZ `ERC4626`, `Ownable`, `Pausable`, `ReentrancyGuard`):
   - `_decimalsOffset()` = 12, OpenZeppelin's virtual shares/assets defence against the inflation attack. Shares are 18 decimals, so 1 yUSDC starts at 1.000000 USDC.
   - `grossAssets()` = idle + `strategy.totalAssets()`. `totalAssets()` is that less `pendingFee()`, so the share price is always net of the platform's cut. Deposits go straight to the strategy; withdrawals divest whatever idle doesn't cover.
   - **Fee accounting:** `lastTotalAssets` is a baseline, so `pendingProfit() = grossAssets() - lastTotalAssets`. The fee is collected in USDC on every deposit, withdrawal, fee change and `harvest()`, so leaving before a harvest does not avoid it and harvesting never moves the share price. Anyone may call `harvest()`.
   - **Cost basis:** `principalOf[owner]` records what a holder has put in, less a proportional share on each exit. It is reporting only — shares alone decide ownership — and it is what lets the dashboard price the yield a position has earned from contract reads, without replaying the event log.
   - A withdrawal pulls the payout and the fee out of the strategy in **one** call. Two calls would each round the pool's scaled balance in the pool's favour, and the second would come up a unit or two short of what the exit was quoted, reverting a full exit.
   - When the last holder exits, rounding dust is swept to the treasury so the next share price starts at 1 again.
   - Admin: `setStrategy` (migrates funds), `setPerformanceFee` (max 30%), `setTreasury`, `setDepositCap`, `pause`/`unpause` (deposits only — exits stay open) and `emergencyExit` (pause and pull everything back to the vault).
   - `maxWithdraw`/`maxRedeem` are capped by `strategy.liquidAssets()`, so the vault reports honestly when the yield source is short.

## Frontend (Next.js 16 App Router, TypeScript, Tailwind 4, wagmi 3 + viem)

- `/`: a vault-list dashboard, laid out the way yield aggregators lay one out. A **Portfolio / Platform** strip across the top (deposited, yield earned, daily yield, net rate; TVL, vaults, demo speed), then network chips, an **All vaults / My vault** filter, and the vault row itself — wallet, deposited, APY, daily, TVL, status. Opening the row reveals deposit (approve, then deposit) and withdraw, your position with the yield it has earned climbing every block, the vault's details and its activity. A note spells out that the figures are annual equivalents under a compressed year, not a real annualised APY.
- `/admin`: revenue and harvest; **demo speed** (1 min / 5 min / 10 min / 30 min / 1 hour / real year) with what the pool owes against what it holds; move time forward; lending rate, fee, deposit cap; send test USDC; pause; emergency exit. Settings unlock only for the owner account.
- Addresses are keyed by chain id in `web/src/contracts.json`, so one build serves both networks. The connected wallet picks the network; a header selector picks it when disconnected, and an unsupported chain says so rather than showing broken figures.
- No RainbowKit: it needs a WalletConnect project id. A browser wallet (MetaMask) connects directly, which also works offline.
- Every figure is a contract read, re-read on each new block, so accrual is visible without reloading. Local polls every second; Sepolia every twelve, batched, to stay inside RPC limits.
- The yield a position has earned is `maxWithdraw − principalOf`, both from the same per-block batch. It used to come from the event log; some RPC plans cap `eth_getLogs` to ten blocks and refuse anything wider, which left the figure blank on Sepolia.
- The activity feed still reads the event log and says plainly when the endpoint will not serve it. Nothing else depends on it.
- Rates are shown as simple yearly rates, not APY: the pool's index does not compound by itself, and under a compressed year an annualised figure would be meaningless. The strip calls the figure a *net rate per simulated year*, and the row's tag names the length of that year.
- Dark theme on an indigo ground (`#0b0d1a`), one mint accent for yield and safe actions, amber for a rate, coral for the platform's cut; Be Vietnam Pro throughout, with tabular figures so a ticking number never jitters. Tokens live in `web/src/app/globals.css`.
- Chain reads and wallet state are gated behind `useMounted()`. The header and the page read the same batch and the header commits first, so without the gate a figure could reach the client's first render but not the server's, and hydration would fail.

## Repo layout

```
Defi Yield Platform/
├─ ARCHITECTURE.md
├─ contracts/            # Hardhat project (Hardhat 2.30, solc 0.8.24/cancun, OZ 5.6)
│   ├─ contracts/
│   │   ├─ MockUSDC.sol              # client-supplied asset
│   │   ├─ YieldVault.sol
│   │   ├─ interfaces/IStrategy.sol
│   │   ├─ strategies/LendingStrategy.sol
│   │   └─ mocks/MockLendingPool.sol
│   ├─ test/YieldVault.test.ts   # 24 tests
│   ├─ scripts/deploy.ts         # deploys all, writes addresses + ABIs for the frontend
│   ├─ scripts/demo.ts           # scripted walkthrough: deposit → 30 days → harvest → exit
│   └─ deployments/              # written by deploy.ts, per network
└─ web/                  # Next.js app
    └─ src/contracts.json        # written by deploy.ts
```

Demo parameters live at the top of `scripts/deploy.ts`: 8% pool APR per simulated year,
a 300-second year, 10% performance fee, 1,000,000 USDC cap, 5,000,000 USDC pool reserve,
50,000 USDC handed to the first three accounts. The reserve is large because a
five-minute year pays out quickly. Treasury is account #9 locally, kept separate so
platform revenue is easy to read; on Sepolia it is the deployer.

Note: `ts-node` cannot run under TypeScript 7, so TypeScript is pinned to 5.9 here.

## Build steps

1. Scaffold `contracts/` (Hardhat + TS + OpenZeppelin). **Done.**
2. Write the contracts, tests and deploy script. **Done** — 44 tests pass.
3. Scaffold `web/`, wire wagmi to the chain, load addresses and ABIs from the deploy output. **Done.**
4. Build the user page, then the admin page. **Done**, and the full flow was run in a browser.
5. Sepolia deployment, Etherscan verification, and a multi-network frontend. **Done.**
6. Yield that accrues from real block time, with a configurable year. **Done** — verified on both networks.

## Running the demo

```bash
cd contracts && npm run node           # terminal 1, leave running
cd contracts && npm run deploy:local   # terminal 2, once per node start
cd web && npm run dev                  # terminal 2, then open http://localhost:3000
```

In MetaMask, import two of the private keys that `npm run node` prints:
account #0 is the owner (admin page), account #1 is a user holding 50,000 USDC.
The app offers to add and switch to the local chain (id 31337).
If you restart the node, deploy again and clear MetaMask's activity data for the
account, or it will reuse old nonces. These keys are public: never send real funds to them.

See `README.md` for how to run everything and `VALIDATION.md` for what has been tested.

## Demo walkthrough

Mint test USDC → deposit → **wait**: the position's yield climbs every block, a
full year's interest every five minutes, with nothing pressed → optionally change
the demo speed to one minute and watch it move five times faster → harvest, and
the treasury takes its 10% while the share price holds steady → **Use all** and
withdraw, interest included.

## Migrating a deployment

`setStrategy` divests the old strategy and invests into the new one in a single
transaction, so a new pool or strategy costs nothing: shares and the share price
carry over. `npm run migrate:sepolia` does exactly that. A new *vault* is a
different matter — shares live there, so a replacement starts empty and positions
must be exited first. `REUSE_TOKEN=1` keeps the token address across a redeploy so
imported wallets and published links stay valid.

## Out of scope for the demo (say so when presenting)

Real Aave/Uniswap integration, multi-vault factory, keeper automation, indexer and history charts, multisig and timelock, audit, multichain.

Known simplifications in the contracts, worth naming if anyone technical asks:

- The pool's APR is a dial, not a rate set by borrower demand, and interest comes from a pre-funded reserve.
- A single strategy per vault, swapped by the owner with no timelock.
- No slippage or minimum-output arguments, since no swaps happen yet. A DEX strategy would need them.
- `harvest()` is called by hand from the admin page rather than by a keeper.
- The pool's year is compressed to minutes and its clock can be moved forward by the owner. Obvious demo scaffolding, and the first things to delete for production: set `secondsPerYear` to 365 days and remove `advanceTime`.
- Rates on screen are annual *equivalents* under that compressed year, not measured APY.

## Upgrade path after the demo

Swap `MockLendingPool` for an `AaveV3Strategy` (same strategy interface) and test on a Base fork. Then add the factory, keeper and indexer.
