import { ethers, artifacts, network, run } from "hardhat";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";

/**
 * Swaps in a new lending pool and strategy without touching the token or the
 * vault, so every share balance and the share price survive the change.
 *
 * The vault's setStrategy pulls everything out of the old strategy and pushes it
 * into the new one in the same transaction, which is what makes this safe. Run
 * it when the pool's own code changes:
 *
 *   npx hardhat run scripts/migrate-pool.ts --network sepolia
 */

const USDC = (n: bigint) => n * 10n ** 6n;

const POOL_APR_BPS = 800n;
const SECONDS_PER_YEAR = 300n; // five-minute demo year
const POOL_RESERVE = USDC(5_000_000n);

async function main() {
  const isLocal = network.name === "localhost" || network.name === "hardhat";
  const outFile = join(__dirname, "..", "deployments", `${network.name}.json`);
  if (!existsSync(outFile)) throw new Error(`No deployment recorded at ${outFile}.`);
  const deployment = JSON.parse(readFileSync(outFile, "utf8"));

  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error("No signer. Set PRIVATE_KEY in the project's .env file.");

  const usdcAddress = deployment.contracts.USDCToken.address;
  const vaultAddress = deployment.contracts.YieldVault.address;
  const usdc = await ethers.getContractAt("USDCToken", usdcAddress);
  const vault = await ethers.getContractAt("YieldVault", vaultAddress);

  const owner = await vault.owner();
  if (owner.toLowerCase() !== deployer.address.toLowerCase()) {
    throw new Error(`The vault is owned by ${owner}, but this key signs as ${deployer.address}.`);
  }

  const assetsBefore = await vault.totalAssets();
  const priceBefore = await vault.sharePrice();
  const sharesBefore = await vault.totalSupply();
  console.log(`Network:  ${network.name}`);
  console.log(`Vault:    ${vaultAddress}`);
  console.log(`Before:   ${fmt(assetsBefore)} USDC held, ${fmt(priceBefore)} per share\n`);

  console.log(`Old pool      ${deployment.contracts.MockLendingPool.address}`);
  console.log(`Old strategy  ${deployment.contracts.LendingStrategy.address}\n`);

  const pause = async () => {
    if (!isLocal) await new Promise((resolve) => setTimeout(resolve, 6_000));
  };

  const pool = await ethers.deployContract("MockLendingPool", [
    usdcAddress,
    POOL_APR_BPS,
    SECONDS_PER_YEAR,
    deployer.address,
  ]);
  await pool.waitForDeployment();
  const poolAddress = await pool.getAddress();
  console.log(`New pool      ${poolAddress}`);

  await pause();
  const strategy = await ethers.deployContract("LendingStrategy", [vaultAddress, poolAddress]);
  await strategy.waitForDeployment();
  const strategyAddress = await strategy.getAddress();
  console.log(`New strategy  ${strategyAddress}\n`);

  // Fund the reserve before the switch, so the pool can pay interest from the
  // moment the vault's capital arrives.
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
  await (await pool.fundReserve(POOL_RESERVE)).wait();
  console.log(`Reserve funded with ${fmt(POOL_RESERVE)} USDC`);

  // One transaction: divest the old strategy, point at the new one, invest again.
  await pause();
  await (await vault.setStrategy(strategyAddress)).wait();
  console.log("Vault pointed at the new strategy");

  const assetsAfter = await vault.totalAssets();
  const priceAfter = await vault.sharePrice();
  console.log(`\nAfter:    ${fmt(assetsAfter)} USDC held, ${fmt(priceAfter)} per share`);
  console.log(`Shares:   ${sharesBefore === (await vault.totalSupply()) ? "unchanged" : "CHANGED"}`);
  console.log(`Invested: ${fmt(await strategy.investedAssets())} USDC in the new pool`);
  if (priceAfter < priceBefore) console.warn("Warning: the share price fell during the migration.");

  // Record it. Only the two addresses and their ABIs change.
  const abi = async (name: string) => (await artifacts.readArtifact(name)).abi;
  deployment.contracts.MockLendingPool = { address: poolAddress, abi: await abi("MockLendingPool") };
  deployment.contracts.LendingStrategy = {
    address: strategyAddress,
    abi: await abi("LendingStrategy"),
  };
  deployment.contracts.YieldVault.abi = await abi("YieldVault");
  deployment.contracts.USDCToken.abi = await abi("USDCToken");
  deployment.migratedAt = new Date().toISOString();
  deployment.transactions = {
    ...deployment.transactions,
    MockLendingPool: pool.deploymentTransaction()?.hash ?? "",
    LendingStrategy: strategy.deploymentTransaction()?.hash ?? "",
  };
  writeFileSync(outFile, JSON.stringify(deployment, null, 2));
  console.log(`\nWrote ${outFile}`);

  const webFile = join(__dirname, "..", "..", "web", "src", "contracts.json");
  const all = existsSync(webFile) ? JSON.parse(readFileSync(webFile, "utf8")) : {};
  all[String(deployment.chainId)] = deployment;
  writeFileSync(webFile, JSON.stringify(all, null, 2));
  console.log(`Wrote ${webFile} (chains: ${Object.keys(all).join(", ")})`);

  if (!isLocal) {
    console.log("\nWaiting for confirmations before verifying on Etherscan...");
    await strategy.deploymentTransaction()?.wait(5);
    await verify(poolAddress, [usdcAddress, POOL_APR_BPS, SECONDS_PER_YEAR, deployer.address]);
    await verify(strategyAddress, [vaultAddress, poolAddress]);
  }
}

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
