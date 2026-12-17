import { ethers, network } from "hardhat";
import { readFileSync } from "fs";
import { join } from "path";

/// Walks the full demo flow against an already-deployed local stack:
/// deposit -> time passes -> harvest -> withdraw.
/// Run `npm run node`, then `npm run deploy:local`, then this.

const DEPOSIT = 10_000n * 10n ** 6n;
const DAYS = 30;

async function main() {
  const file = join(__dirname, "..", "deployments", `${network.name}.json`);
  const { contracts } = JSON.parse(readFileSync(file, "utf8"));

  const [, alice] = await ethers.getSigners();
  const usdc = await ethers.getContractAt("USDCToken", contracts.USDCToken.address);
  const pool = await ethers.getContractAt("MockLendingPool", contracts.MockLendingPool.address);
  const vault = await ethers.getContractAt("YieldVault", contracts.YieldVault.address);

  const treasury = await vault.treasury();

  console.log(`User: ${alice.address}`);
  console.log(`APR:  ${Number(await pool.aprBps()) / 100}%`);
  console.log(`Fee:  ${Number(await vault.performanceFeeBps()) / 100}% of profit\n`);

  // 1. Deposit
  await (await usdc.connect(alice).approve(await vault.getAddress(), DEPOSIT)).wait();
  await (await vault.connect(alice).deposit(DEPOSIT, alice.address)).wait();
  console.log(`Deposited      ${fmt(DEPOSIT)} USDC`);
  console.log(`Shares         ${fmtShares(await vault.balanceOf(alice.address))} yUSDC`);
  console.log(`Share price    ${fmt(await vault.sharePrice())} USDC\n`);

  // 2. Let interest accrue. The pool's own clock moves, so this works on a
  //    public testnet as well as locally.
  await (await pool.advanceTime(DAYS * 24 * 60 * 60)).wait();
  console.log(`--- ${DAYS} days pass ---\n`);
  console.log(`Vault TVL      ${fmt(await vault.totalAssets())} USDC`);
  console.log(`Pending profit ${fmt(await vault.pendingProfit())} USDC`);
  console.log(`Pending fee    ${fmt(await vault.pendingFee())} USDC`);
  console.log(`Share price    ${fmt(await vault.sharePrice())} USDC\n`);

  // 3. Harvest the platform's cut
  await (await vault.harvest()).wait();
  console.log(`Harvested. Treasury holds ${fmt(await usdc.balanceOf(treasury))} USDC`);
  console.log(`Position value ${fmt(await vault.maxWithdraw(alice.address))} USDC\n`);

  // 4. Exit
  const before = await usdc.balanceOf(alice.address);
  const shares = await vault.balanceOf(alice.address);
  await (await vault.connect(alice).redeem(shares, alice.address, alice.address)).wait();
  const after = await usdc.balanceOf(alice.address);
  console.log(`Withdrew       ${fmt(after - before)} USDC`);
  console.log(`Net yield      ${fmt(after - before - DEPOSIT)} USDC`);
}

const fmt = (v: bigint) => (Number(v) / 1e6).toFixed(6);
const fmtShares = (v: bigint) => (Number(v) / 1e18).toFixed(6);

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
