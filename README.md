# DeFi Yield Platform — demo

An ERC-4626 vault. Deposit test USDC, it is lent out at a simulated rate, yield
accrues into the share price, and the platform takes a performance fee on profit.
Runs on a local Hardhat node and on Ethereum Sepolia.

This is a demo, not a production platform. The lending pool is a stand-in for Aave:
its rate is a dial the admin turns, and interest is paid from a pre-funded reserve.
The token is a test USDC that the owner can mint. See `ARCHITECTURE.md` for the
design and `VALIDATION.md` for what has been tested.

**A year takes five minutes here.** The pool treats 300 seconds of block time as
one year, so a deposit earns its whole yearly rate while you watch. Every rate on
screen is therefore an annual-equivalent figure for the demo, not a real
annualised APY. The admin can set that period to one minute, five, ten, thirty,
an hour, or a real 365 days.

The dashboard reads like a yield aggregator's: a Portfolio and Platform strip
across the top, network chips, and a vault list. The one vault opens in place to
show the deposit form, your position, the vault's details and its activity.

## Live on Sepolia

| Contract | Address |
| --- | --- |
| Test USDC | [`0xF5B285617B7C4FbE87f13162D7AA7F545724BDE1`](https://sepolia.etherscan.io/address/0xF5B285617B7C4FbE87f13162D7AA7F545724BDE1#code) |
| Mock lending pool | [`0xa525b8e53EAfF3b9050D1445be946e89a860D4BA`](https://sepolia.etherscan.io/address/0xa525b8e53EAfF3b9050D1445be946e89a860D4BA#code) |
| Yield vault | [`0xEbe0a69BB5672e4bC96413b3703A9Bb39F6C6fC8`](https://sepolia.etherscan.io/address/0xEbe0a69BB5672e4bC96413b3703A9Bb39F6C6fC8#code) |
| Lending strategy | [`0xD7f52096B90fAf41184118f819D8CC070c2692Fb`](https://sepolia.etherscan.io/address/0xD7f52096B90fAf41184118f819D8CC070c2692Fb#code) |

All four are verified on Etherscan. Owner and treasury:
`0x1DE6383befD31A8700ba4EC3bAfc1aA4356FB00B`. Deployed at block 12,350,756.

The token has kept its address since the first deployment; the other three were
replaced when the pool gained its configurable year and the vault started
recording each depositor's cost basis.

## Setup

```bash
cd contracts && npm install
cd ../web && npm install
```

Copy `.env.example` to `.env` in the project root and fill it in. That file holds
the deployer key and is git-ignored — never commit it.

## Running against Sepolia

Nothing to deploy; the contracts above are already live.

```bash
cd web && npm run dev      # http://localhost:3000
```

Connect MetaMask on Sepolia. The frontend reads whichever network your wallet is
on and falls back to the picker in the header when no wallet is connected.

Optionally copy `web/.env.example` to `web/.env.local` and set
`NEXT_PUBLIC_SEPOLIA_RPC_URL` to your own provider. Without it the app uses
Sepolia's public RPC, which rate-limits and makes the dashboard stall. That value
is bundled into the browser, so only use a key you are willing to expose.

## Running locally

Three commands, in two terminals:

```bash
cd contracts && npm run node          # terminal 1, leave running
cd contracts && npm run deploy:local  # terminal 2, once per node start
cd web && npm run dev                 # terminal 2
```

`npm run node` prints twenty funded accounts. In MetaMask, import:

- **Account #0** — owns the contracts, so the admin page unlocks for it.
- **Account #1** — a user, holding 50,000 test USDC.

Those keys are public and are printed by every Hardhat node. Never send real funds
to them.

### Adding the local network to MetaMask

| Field | Value |
| --- | --- |
| Network name | Hardhat local |
| RPC URL | `http://127.0.0.1:8545` |
| Chain ID | `31337` |
| Currency | ETH |

Restarting the node resets the chain. Deploy again, then in MetaMask use
Settings → Advanced → Clear activity tab data for each imported account, or the
next transaction will fail on a stale nonce.

## How yield is generated

At a real 8% a year, 10,000 USDC earns about 2 USDC a day — too slow to show
anyone. So the pool compresses the year. It holds a growth index, the way Aave
holds its liquidity index, and advances it from `block.timestamp` alone:

```
index += index × rate × elapsed_seconds / (10000 × secondsPerYear)
```

With `secondsPerYear` at its default of 300, five minutes of block time is a full
year of interest. Nobody has to press anything: open the dashboard, leave it, and
the figures climb. 1,000 USDC at 10% earns 100 USDC gross in five minutes.

**Demo speed**, on the admin page, sets that period — one minute, five minutes,
ten, thirty, an hour, or a real year. Changing it settles the interest already
earned at the old setting first, so the past is never rewritten and nothing is
counted twice. Changing the lending rate works the same way.

**Move time forward** (1 day, 30 days, 1 year) is still there as a second
control. It adds to an on-chain offset rather than calling an RPC method, so it
works on Sepolia exactly as it does locally. Both routes pay interest out of the
pool's pre-funded reserve, so no money is invented. The admin page shows what the
pool owes against what it holds, and offers a top-up if it ever falls short.

## A demo run

1. On the admin page, send yourself test USDC.
2. On the vault page, deposit. The vault row is open already; if it is closed,
   click it. The first deposit needs an approval, so it is two transactions.
3. Watch. **Yield earned** starts moving within a block and keeps going, with no
   further transactions. On a five-minute year, 1,000 USDC gains roughly 0.27
   USDC a second.
4. Optionally change **Demo speed** to one minute and watch it move five times
   faster, or use **Move time forward** for a longer jump.
5. On the admin page, harvest. The fee moves to the treasury, and the share price
   does not move, because it already allowed for the fee.
6. Back on the vault page, withdraw. **Use all** redeems your shares rather than a
   fixed amount, so the interest that lands while the transaction is in flight
   comes with it.

## Commands

| In `contracts/` | What it does |
| --- | --- |
| `npm test` | 44 contract tests |
| `npm run node` | Local chain, mining once a second |
| `npm run deploy:local` | Deploy and fund the local chain |
| `npm run deploy:sepolia` | Deploy and verify on Sepolia (refuses to overwrite; set `FORCE_DEPLOY=1`) |
| `npm run verify:sepolia` | Re-run Etherscan verification |
| `npm run e2e:local` / `e2e:sepolia` | Full lifecycle with two users and the admin, checking the numbers |
| `npm run demo:local` / `demo:sepolia` | Scripted walkthrough that prints each step |
| `npm run state:local` / `state:sepolia` | Print the live state of a deployment |
| `npm run migrate:local` / `migrate:sepolia` | Swap in a new pool and strategy, keeping the vault and everyone's shares |

| In `web/` | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 3000 |
| `npm run build` | Production build |

## When contracts change

| Changed | Redeploy | Effect on positions |
| --- | --- | --- |
| `MockLendingPool` | pool + strategy (`npm run migrate:sepolia`) | None. `setStrategy` divests the old pool and invests in the new one in a single transaction, so share balances and the share price carry over. |
| `LendingStrategy` | strategy only, same route | None, for the same reason. |
| `YieldVault` | vault + strategy, and in practice the pool too | Shares live in the vault, so a new vault starts empty. Exit every position first, or accept that the old vault keeps them. |
| `USDCToken` | nothing, normally | Pass `REUSE_TOKEN=1` to `deploy:sepolia` to keep the token address, so wallets that have imported it and the links above stay valid. |

`deploy:sepolia` refuses to overwrite an existing deployment unless you pass
`FORCE_DEPLOY=1`.

## Known limits

The activity feed reads the vault's event log directly, and some RPC plans cap
`eth_getLogs` to a handful of blocks — the free tier of the endpoint used here
allows ten. Where that happens the panel says so, and nothing else is affected:
every figure on the dashboard comes from contract reads, including the yield a
position has earned, which the vault records as `principalOf`.

## What is deliberately missing

Real Aave or Compound, multiple vaults, a vault factory, automated keepers, a
backend or indexer, governance, and a security audit. The contracts have not been
audited and hold no real value.
