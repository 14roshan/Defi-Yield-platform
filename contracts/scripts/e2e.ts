import { ethers, network } from "hardhat";
import { readFileSync } from "fs";
import { join } from "path";
import type { Signer } from "ethers";

/**
 * Walks the whole lifecycle on whichever network is selected, with two user
 * wallets and the admin, and checks the numbers against what they should be.
 * Works identically on a local node and on Sepolia.
 */

const USDC = (n: bigint) => n * 10n ** 6n;
const DEPOSIT = USDC(1_000n);
const APR_BPS = 1_000n; // 10% per simulated year: 100 USDC on a 1,000 deposit
// The demo default is a five-minute year. This script uses a one-minute year so
// it can wait out a full simulated year of real time without a long pause.
const YEAR_SECONDS = 60n;
const DEMO_YEAR_SECONDS = 300n; // restored at the end

let failures = 0;

async function main() {
  const isLocal = network.name === "localhost" || network.name === "hardhat";
  const file = join(__dirname, "..", "deployments", `${network.name}.json`);
  const { contracts, treasury } = JSON.parse(readFileSync(file, "utf8"));

  const [admin] = await ethers.getSigners();
  const usdc = await ethers.getContractAt("USDCToken", contracts.USDCToken.address);
  const pool = await ethers.getContractAt("MockLendingPool", contracts.MockLendingPool.address);
  const vault = await ethers.getContractAt("YieldVault", contracts.YieldVault.address);
  const strategy = await ethers.getContractAt("LendingStrategy", contracts.LendingStrategy.address);

  const [alice, bob] = await userWallets(isLocal, admin);
  console.log(`Network ${network.name}\nAdmin   ${admin.address}\nUser 1  ${alice.address}\nUser 2  ${bob.address}\n`);

  // --- Set up a controlled scenario -------------------------------------
  await tx("Set the year to one minute", () => pool.connect(admin).setYieldPeriod(YEAR_SECONDS));
  await tx("Set lending rate to 10%", () => pool.connect(admin).setApr(APR_BPS));
  for (const user of [alice, bob]) {
    await tx(`Send 1,000 test USDC to ${short(user.address)}`, () => usdc.connect(admin).mint(user.address, DEPOSIT));
    await tx(`Approve the vault from ${short(user.address)}`, () => usdc.connect(user).approve(contracts.YieldVault.address, DEPOSIT));
  }

  // --- User 1 deposits ---------------------------------------------------
  const treasuryStart = await usdc.balanceOf(treasury);
  const aliceStart = await usdc.balanceOf(alice.address);
  // Cumulative across runs, so compare the change rather than the total.
  const feesStart = await vault.totalFeesCollected();
  const depositedAt = await tx("User 1 deposits 1,000 USDC", () => vault.connect(alice).deposit(DEPOSIT, alice.address));
  check("Shares minted to user 1", await vault.balanceOf(alice.address), 1_000n * 10n ** 18n, 10n ** 15n);
  check("Capital sent to the strategy", await pool.balanceOf(contracts.LendingStrategy.address), DEPOSIT, USDC(1n));
  check("Vault holds nothing idle", await usdc.balanceOf(contracts.YieldVault.address), 0n, 0n);

  // --- Yield from nothing but elapsed time -------------------------------
  // No transaction of any kind during this wait: the pool reads the clock.
  console.log(`\n  Waiting ${YEAR_SECONDS} seconds of real time: one simulated year...`);
  await sleep(Number(YEAR_SECONDS) * 1_000 + 5_000);

  // Freeze the rate so the remaining checks have stable numbers to compare
  // against. Setting the rate settles what has already accrued first.
  const frozenAt = await tx("Freeze the rate at 0% to settle the year", () => pool.connect(admin).setApr(0));

  // The deposit and the freeze are the only two settlements, so interest over
  // the gap is exactly linear. Work out what it should be from the blocks
  // themselves: on a testnet the freeze takes a couple more blocks to mine, so
  // rather more than one simulated year goes by.
  const t0 = (await ethers.provider.getBlock(depositedAt))!.timestamp;
  const t1 = (await ethers.provider.getBlock(frozenAt))!.timestamp;
  const elapsed = BigInt(t1 - t0);
  const supplied = await pool.balanceOf(contracts.LendingStrategy.address, { blockTag: depositedAt });
  const expectedProfit = (supplied * APR_BPS * elapsed) / (10_000n * YEAR_SECONDS);
  const years = Number(elapsed) / Number(YEAR_SECONDS);
  console.log(`  ${elapsed}s of real time = ${years.toFixed(2)} simulated years, no transactions`);

  const gross = await vault.grossAssets();
  const profit = gross - DEPOSIT;
  check("A full simulated year or more went by", elapsed, YEAR_SECONDS + elapsed / 2n, elapsed / 2n);
  check("Interest accrued with no transaction at all", profit, expectedProfit, USDC(1n) / 100n);
  const fee = profit / 10n; // the 10% performance fee
  const aliceWorth = gross - fee;
  console.log(`  Earned ${fmt(profit)} USDC gross, ${fmt(profit - fee)} after the fee\n`);

  check("Profit before fees", await vault.pendingProfit(), profit, 0n);
  check("Fee owed to the platform", await vault.pendingFee(), fee, 0n);
  check("Share price reflects the profit", await vault.sharePrice(), (aliceWorth * 10n ** 6n) / DEPOSIT, 2_000n);
  check("User 1 can withdraw their share", await vault.maxWithdraw(alice.address), aliceWorth, USDC(1n) / 100n);

  // --- User 2 must not inherit that yield --------------------------------
  await tx("User 2 deposits 1,000 USDC", () => vault.connect(bob).deposit(DEPOSIT, bob.address));
  check("User 2 can withdraw only their own deposit", await vault.maxWithdraw(bob.address), DEPOSIT, USDC(1n));
  check("User 1 keeps their yield", await vault.maxWithdraw(alice.address), aliceWorth, USDC(1n) / 100n);
  check(
    "Fee collected on the deposit",
    (await usdc.balanceOf(treasury)) - treasuryStart,
    fee,
    USDC(1n) / 100n,
  );

  // --- Harvest -----------------------------------------------------------
  const beforeHarvest = await vault.sharePrice();
  await tx("Admin harvests", () => vault.connect(admin).harvest());
  check("Harvest does not move the share price", await vault.sharePrice(), beforeHarvest, 2_000n);
  check("Fees collected this run", (await vault.totalFeesCollected()) - feesStart, fee, USDC(1n) / 100n);

  // --- Withdrawals -------------------------------------------------------
  const aliceBefore = await usdc.balanceOf(alice.address);
  await tx("User 1 withdraws 500 USDC", () => vault.connect(alice).withdraw(USDC(500n), alice.address, alice.address));
  check("User 1 received 500", (await usdc.balanceOf(alice.address)) - aliceBefore, USDC(500n), 0n);

  const shares = await vault.balanceOf(alice.address);
  await tx("User 1 redeems the rest", () => vault.connect(alice).redeem(shares, alice.address, alice.address));
  // Measured as a change, because a local test wallet starts with funds already.
  check(
    "User 1 is up their yield less the fee",
    (await usdc.balanceOf(alice.address)) - aliceStart,
    profit - fee,
    USDC(1n) / 100n,
  );
  check("User 1 holds no shares", await vault.balanceOf(alice.address), 0n, 0n);
  check("User 2 still holds 1,000", await vault.maxWithdraw(bob.address), DEPOSIT, USDC(1n));

  // --- The manual clock still works as a second control ------------------
  // Both rate changes settle the pool, so these two blocks bracket the jump
  // exactly. Read the position at those blocks rather than at whatever block is
  // current: with a one-minute year, a single Sepolia block is worth ~20 USDC,
  // so reading a block late would look like a discrepancy.
  const opened = await tx("Restore 10% and jump a simulated year", () => pool.connect(admin).setApr(APR_BPS));
  await tx("Move the pool clock forward 60 seconds", () => pool.connect(admin).advanceTime(Number(YEAR_SECONDS)));
  const closed = await tx("Freeze the rate again", () => pool.connect(admin).setApr(0));

  const bobBefore = await vault.maxWithdraw(bob.address, { blockTag: opened });
  const bobAfter = await vault.maxWithdraw(bob.address, { blockTag: closed });
  const poolBefore = await pool.balanceOf(contracts.LendingStrategy.address, { blockTag: opened });
  const poolAfter = await pool.balanceOf(contracts.LendingStrategy.address, { blockTag: closed });
  const jumpGross = poolAfter - poolBefore;
  const jumpFrom = (await ethers.provider.getBlock(opened))!.timestamp;
  const jumpTo = (await ethers.provider.getBlock(closed))!.timestamp;
  console.log(`  Clock moved ${BigInt(jumpTo - jumpFrom) + YEAR_SECONDS}s: ${fmt(jumpGross)} USDC of interest\n`);

  // Roughly a year's worth: the jump itself, plus the real seconds it took to
  // mine three transactions, which on a testnet is a block or two more.
  check("The clock jump produced about a year of interest", jumpGross, USDC(100n), USDC(60n));
  // And the vault passed all of it but the fee straight to the only depositor.
  check(
    "User 2 received the pool's interest less the fee",
    bobAfter - bobBefore,
    jumpGross - jumpGross / 10n,
    USDC(1n) / 100n,
  );

  // --- Admin controls ----------------------------------------------------
  await expectRevert("A non-owner cannot set the fee", vault.connect(alice).setPerformanceFee(500));
  await expectRevert("A non-owner cannot pause", vault.connect(alice).pause());
  await expectRevert("A non-owner cannot move the clock", pool.connect(alice).advanceTime(1));

  await tx("Admin pauses deposits", () => vault.connect(admin).pause());
  await expectRevert("Deposits refused while paused", vault.connect(bob).deposit(1n, bob.address));
  await tx("Admin resumes deposits", () => vault.connect(admin).unpause());
  await tx("Admin sets the deposit cap to 2,000", () => vault.connect(admin).setDepositCap(USDC(2_000n)));
  await tx("Admin sets the fee to 15%", () => vault.connect(admin).setPerformanceFee(1_500));
  await tx("Admin runs the emergency exit", () => vault.connect(admin).emergencyExit());
  check("Strategy emptied", await strategy.totalAssets(), 0n, 0n);

  // --- Leave it as it was ------------------------------------------------
  const bobShares = await vault.balanceOf(bob.address);
  await tx("User 2 exits", () => vault.connect(bob).redeem(bobShares, bob.address, bob.address));
  await tx("Resume deposits", () => vault.connect(admin).unpause());
  await tx("Restore the fee to 10%", () => vault.connect(admin).setPerformanceFee(1_000));
  await tx("Restore the cap", () => vault.connect(admin).setDepositCap(USDC(1_000_000n)));
  await tx("Restore the rate to 8%", () => pool.connect(admin).setApr(800));
  await tx("Restore the five-minute demo year", () => pool.connect(admin).setYieldPeriod(DEMO_YEAR_SECONDS));
  await tx("Put the strategy back", () => vault.connect(admin).setStrategy(contracts.LendingStrategy.address));

  console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) FAILED.`);
  if (failures > 0) process.exitCode = 1;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const fmt = (v: bigint) => (Number(v) / 1e6).toFixed(2);

/** Two throwaway wallets, derived so repeat runs reuse the same ones. */
async function userWallets(isLocal: boolean, admin: Signer & { address: string }) {
  if (isLocal) {
    const signers = await ethers.getSigners();
    return [signers[1], signers[2]];
  }
  const wallets = [1, 2].map((i) => {
    const key = ethers.keccak256(ethers.toUtf8Bytes(`${admin.address}:demo-user-${i}`));
    return new ethers.Wallet(key, ethers.provider);
  });
  for (const wallet of wallets) {
    const balance = await ethers.provider.getBalance(wallet.address);
    if (balance < ethers.parseEther("0.003")) {
      await tx(
        `Fund ${short(wallet.address)} with gas`,
        () => admin.sendTransaction({ to: wallet.address, value: ethers.parseEther("0.01") }),
      );
    }
  }
  return wallets;
}

/** Sends a transaction, waits for it, and hands back the block it landed in. */
async function tx(
  label: string,
  pending: () => Promise<{ wait: () => Promise<{ blockNumber: number } | null>; hash: string }>,
) {
  const sent = await send(pending, label);
  const receipt = await sent.wait();
  console.log(`  ${label}  ${sent.hash}`);
  return receipt?.blockNumber ?? 0;
}

/**
 * Some RPC providers cap how many transactions an EIP-7702 delegated account may
 * have in flight, and briefly count a confirmed one as still pending. Wait and
 * try again rather than failing the run over it.
 */
async function send<T>(attempt: () => Promise<T>, label: string): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await attempt();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/in-flight transaction limit|replacement fee too low|nonce/i.test(message) || tries >= 6) {
        throw error;
      }
      console.log(`  (${label}: ${message.slice(0, 60)}; retrying in 6s)`);
      await sleep(6_000);
    }
  }
}

function check(label: string, actual: bigint, expected: bigint, tolerance: bigint) {
  const diff = actual > expected ? actual - expected : expected - actual;
  const ok = diff <= tolerance;
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}: ${actual}${ok ? "" : ` (expected ${expected} ±${tolerance})`}`);
}

async function expectRevert(label: string, pending: Promise<unknown>) {
  try {
    const sent = (await pending) as { wait: () => Promise<unknown> };
    await sent.wait();
    failures++;
    console.log(`FAIL  ${label}: it was allowed`);
  } catch {
    console.log(`PASS  ${label}`);
  }
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
