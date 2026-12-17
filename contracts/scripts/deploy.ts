import { ethers, artifacts, network, run } from "hardhat";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import type { BaseContract } from "ethers";

/**
 * Deploys the whole demo stack to whichever network is selected and records the
 * result for the frontend. Safe to re-run on a local node; on a public network it
 * refuses to overwrite an existing deployment unless FORCE_DEPLOY=1.
 */

const USDC = (n: bigint) => n * 10n ** 6n;

const POOL_APR_BPS = 800n; // 8% per simulated year, paid to suppliers
// Real seconds that count as one simulated year. Five minutes means a deposit
// visibly earns while someone is watching the screen.
const SECONDS_PER_YEAR = 300n;
const PERFORMANCE_FEE_BPS = 1_000n; // 10% of profit
const DEPOSIT_CAP = USDC(1_000_000n);
// Interest is paid out of this. A compressed year burns through it quickly, so
// the demo starts with far more than a real pool would need.
const POOL_RESERVE = USDC(5_000_000n);
const DEMO_FUNDING = USDC(50_000n); // handed to each demo wallet

async function main() {
  const isLocal = network.name === "localhost" || network.name === "hardhat";
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  const outFile = join(__dirname, "..", "deployments", `${network.name}.json`);

  if (!isLocal && existsSync(outFile) && process.env.FORCE_DEPLOY !== "1") {
    throw new Error(
      `${network.name} already has a deployment at ${outFile}.\n` +
        `Re-run with FORCE_DEPLOY=1 to deploy a fresh set of contracts.`,
    );
  }

  const signers = await ethers.getSigners();
  const deployer = signers[0];
  if (!deployer) throw new Error("No signer. Set PRIVATE_KEY in the project's .env file.");

  const expected = process.env.OWNER_ADDRESS;
  if (expected && expected.toLowerCase() !== deployer.address.toLowerCase()) {
    console.warn(`Warning: OWNER_ADDRESS is ${expected} but PRIVATE_KEY signs as ${deployer.address}.`);
  }

  // Locally there are plenty of accounts; on a testnet the deployer is all we have.
  const treasury = isLocal ? signers[9] ?? deployer : deployer;

  const balance = await ethers.provider.getBalance(deployer.address);
  console.log(`Network:  ${network.name} (chain ${chainId})`);
  console.log(`Deployer: ${deployer.address}  ${ethers.formatEther(balance)} ETH`);
  console.log(`Treasury: ${treasury.address}\n`);
  if (balance === 0n) throw new Error("The deployer has no ETH for gas.");

  // Some RPC providers allow only one in-flight transaction from a delegated
  // (EIP-7702) account, so give each deployment a moment to clear.
  const pause = async () => {
    if (!isLocal) await new Promise((resolve) => setTimeout(resolve, 6_000));
  };

  const deployedAt: Record<string, string> = {};
  const record = async <T extends BaseContract>(name: string, contract: T) => {
    const address = await contract.getAddress();
    deployedAt[name] = contract.deploymentTransaction()?.hash ?? "";
    console.log(`${name.padEnd(16)} ${address}`);
    return address;
  };

  // 1. The asset. Owner-mintable so the demo can hand out test funds.
  //    REUSE_TOKEN=1 keeps the token already deployed on this network, so the
  //    address in the README and in people's wallets stays valid when only the
  //    vault's own code has changed.
  const previous = existsSync(outFile) ? JSON.parse(readFileSync(outFile, "utf8")) : null;
  const reuseToken = process.env.REUSE_TOKEN === "1" && previous?.contracts?.USDCToken?.address;
  const usdc = reuseToken
    ? await ethers.getContractAt("USDCToken", previous.contracts.USDCToken.address)
    : await ethers.deployContract("USDCToken", [deployer.address, deployer.address]);
  await usdc.waitForDeployment();
  const usdcAddress = await usdc.getAddress();
  if (reuseToken) console.log(`${"USDCToken".padEnd(16)} ${usdcAddress}  (kept)`);
  else await record("USDCToken", usdc);

  // 2. Yield source, standing in for Aave V3.
  await pause();
  const pool = await ethers.deployContract("MockLendingPool", [
    usdcAddress,
    POOL_APR_BPS,
    SECONDS_PER_YEAR,
    deployer.address,
  ]);
  await pool.waitForDeployment();
  const poolAddress = await record("MockLendingPool", pool);

  // 3. The vault.
  await pause();
  const vault = await ethers.deployContract("YieldVault", [
    usdcAddress,
    "Yield USDC",
    "yUSDC",
    deployer.address,
    treasury.address,
    PERFORMANCE_FEE_BPS,
    DEPOSIT_CAP,
  ]);
  await vault.waitForDeployment();
  const vaultAddress = await record("YieldVault", vault);

  // 4. Strategy, bound to the vault it serves.
  await pause();
  const strategy = await ethers.deployContract("LendingStrategy", [vaultAddress, poolAddress]);
  await strategy.waitForDeployment();
  const strategyAddress = await record("LendingStrategy", strategy);

  console.log("");
  const startBlock = (await vault.deploymentTransaction()?.getTransaction())?.blockNumber ?? 0;

  await pause();
  await (await vault.setStrategy(strategyAddress)).wait();
  console.log("Vault pointed at strategy");

  // 5. Fund the reserve the interest is paid from.
  // The reserve is funded from the deployer's own balance. Earlier pools on this
  // network have already taken theirs, so top up first: the deployer owns this
  // test token and the reserve is what makes simulated interest payable.
  const held = await usdc.balanceOf(deployer.address);
  if (held < POOL_RESERVE) {
    await pause();
    await (await usdc.mint(deployer.address, POOL_RESERVE - held)).wait();
    console.log(`Minted ${fmt(POOL_RESERVE - held)} USDC to cover the reserve`);
  }
  await pause();
  await (await usdc.approve(poolAddress, POOL_RESERVE)).wait();
  await pause();
  await (await pool.fundReserve(POOL_RESERVE)).wait();
  console.log(`Pool reserve funded with ${fmt(POOL_RESERVE)} USDC`);
  console.log(`One simulated year = ${SECONDS_PER_YEAR} seconds of real time`);

  // 6. Hand out test funds. Locally every Hardhat account; elsewhere DEMO_WALLETS.
  const demoWallets = isLocal
    ? signers.slice(1, 4).map((s) => s.address)
    : (process.env.DEMO_WALLETS ?? "")
        .split(",")
        .map((a) => a.trim())
        .filter((a) => ethers.isAddress(a));

  for (const wallet of demoWallets) {
    await (await usdc.mint(wallet, DEMO_FUNDING)).wait();
    console.log(`Minted ${fmt(DEMO_FUNDING)} USDC to ${wallet}`);
  }
  if (!isLocal && demoWallets.length === 0) {
    console.log("No DEMO_WALLETS set. Use the admin page to send test USDC to any address.");
  }

  // Funding the reserve empties the deployer's balance, so leave it enough to
  // run a demo from the same wallet without a separate mint.
  const deployerHolds = await usdc.balanceOf(deployer.address);
  if (deployerHolds < DEMO_FUNDING) {
    await pause();
    await (await usdc.mint(deployer.address, DEMO_FUNDING - deployerHolds)).wait();
    console.log(`Minted ${fmt(DEMO_FUNDING - deployerHolds)} USDC to the deployer for demos`);
  }

  // 7. Record it, keyed by chain, so the frontend can serve both networks.
  const abi = async (name: string) => (await artifacts.readArtifact(name)).abi;
  const deployment = {
    chainId,
    network: network.name,
    deployedAt: new Date().toISOString(),
    startBlock,
    explorer: isLocal ? null : "https://sepolia.etherscan.io",
    deployer: deployer.address,
    treasury: treasury.address,
    transactions: deployedAt,
    contracts: {
      USDCToken: { address: usdcAddress, abi: await abi("USDCToken") },
      MockLendingPool: { address: poolAddress, abi: await abi("MockLendingPool") },
      YieldVault: { address: vaultAddress, abi: await abi("YieldVault") },
      LendingStrategy: { address: strategyAddress, abi: await abi("LendingStrategy") },
    },
  };

  if (reuseToken && previous?.transactions?.USDCToken) {
    deployment.transactions.USDCToken = previous.transactions.USDCToken;
  }
  mkdirSync(join(outFile, ".."), { recursive: true });
  writeFileSync(outFile, JSON.stringify(deployment, null, 2));
  console.log(`\nWrote ${outFile}`);

  const webFile = join(__dirname, "..", "..", "web", "src", "contracts.json");
  // Keyed by chain id, so deploying to one network leaves the other alone.
  const existing = existsSync(webFile) ? JSON.parse(readFileSync(webFile, "utf8")) : {};
  const keyedByChain = Object.keys(existing).every((key) => /^\d+$/.test(key));
  const all = keyedByChain ? existing : {};
  all[String(chainId)] = deployment;
  mkdirSync(join(webFile, ".."), { recursive: true });
  writeFileSync(webFile, JSON.stringify(all, null, 2));
  console.log(`Wrote ${webFile} (chains: ${Object.keys(all).join(", ")})`);

  // 8. Locally, mine on a timer so interest accrues while the UI is open.
  if (network.name === "localhost") {
    await network.provider.send("evm_setIntervalMining", [1000]);
    console.log("\nInterval mining on: 1 block/second");
  }

  if (!isLocal) {
    console.log("\nWaiting for confirmations before verifying on Etherscan...");
    await vault.deploymentTransaction()?.wait(5);
    if (!reuseToken) await verify(usdcAddress, [deployer.address, deployer.address]);
    await verify(poolAddress, [usdcAddress, POOL_APR_BPS, SECONDS_PER_YEAR, deployer.address]);
    await verify(vaultAddress, [
      usdcAddress,
      "Yield USDC",
      "yUSDC",
      deployer.address,
      treasury.address,
      PERFORMANCE_FEE_BPS,
      DEPOSIT_CAP,
    ]);
    await verify(strategyAddress, [vaultAddress, poolAddress]);
  }

  console.log("\nDone. Share price:", fmt(await vault.sharePrice()), "USDC");
}

/** Verification failing must not lose a successful deployment. */
async function verify(address: string, constructorArguments: unknown[]) {
  try {
    await run("verify:verify", { address, constructorArguments });
    console.log(`Verified ${address}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/already verified/i.test(message)) console.log(`Already verified ${address}`);
    else console.warn(`Could not verify ${address}: ${message.split("\n")[0]}`);
  }
}

const fmt = (value: bigint) => (Number(value) / 1e6).toLocaleString("en-US");

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
