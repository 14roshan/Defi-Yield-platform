import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";

const USDC = (n: number | bigint) => BigInt(n) * 10n ** 6n;
const SHARES = (n: number | bigint) => BigInt(n) * 10n ** 18n;

const APR_BPS = 800n; // 8% per simulated year
const FEE_BPS = 1_000n; // 10% of profit
const CAP = USDC(1_000_000);
const YEAR = 365 * 24 * 60 * 60;
// Most tests keep a real-length year so the arithmetic reads plainly. The demo
// default is a five-minute year; the "accelerated yield" block covers that.
const FIVE_MINUTES = 300;

async function deployFixture() {
  const [deployer, alice, bob, treasury] = await ethers.getSigners();

  const usdc = await ethers.deployContract("USDCToken", [deployer.address, deployer.address]);
  const pool = await ethers.deployContract("MockLendingPool", [
    await usdc.getAddress(),
    APR_BPS,
    YEAR,
    deployer.address,
  ]);
  const vault = await ethers.deployContract("YieldVault", [
    await usdc.getAddress(),
    "Yield USDC",
    "yUSDC",
    deployer.address,
    treasury.address,
    FEE_BPS,
    CAP,
  ]);
  const strategy = await ethers.deployContract("LendingStrategy", [
    await vault.getAddress(),
    await pool.getAddress(),
  ]);

  await vault.setStrategy(await strategy.getAddress());

  // Reserve the interest is paid from.
  await usdc.approve(await pool.getAddress(), USDC(500_000));
  await pool.fundReserve(USDC(500_000));

  // Test funds + approvals.
  for (const user of [alice, bob]) {
    await usdc.mint(user.address, USDC(100_000));
    await usdc.connect(user).approve(await vault.getAddress(), ethers.MaxUint256);
  }

  return { usdc, pool, vault, strategy, deployer, alice, bob, treasury };
}

describe("YieldVault", () => {
  describe("setup", () => {
    it("starts empty with a share price of 1 USDC", async () => {
      const { vault } = await loadFixture(deployFixture);

      expect(await vault.decimals()).to.equal(18); // 6 asset decimals + 12 offset
      expect(await vault.totalAssets()).to.equal(0);
      expect(await vault.sharePrice()).to.equal(USDC(1));
    });

    it("rejects a strategy built for another vault", async () => {
      const { vault, pool, deployer } = await loadFixture(deployFixture);
      const foreign = await ethers.deployContract("LendingStrategy", [
        deployer.address,
        await pool.getAddress(),
      ]);

      await expect(vault.setStrategy(await foreign.getAddress())).to.be.revertedWithCustomError(
        vault,
        "VaultMismatch",
      );
    });
  });

  describe("deposit", () => {
    it("mints shares and forwards the assets to the lending pool", async () => {
      const { vault, pool, strategy, alice } = await loadFixture(deployFixture);

      await vault.connect(alice).deposit(USDC(10_000), alice.address);

      expect(await vault.balanceOf(alice.address)).to.equal(SHARES(10_000));
      expect(await vault.totalAssets()).to.equal(USDC(10_000));
      expect(await vault.lastTotalAssets()).to.equal(USDC(10_000));
      // Nothing idle: it all went to the pool.
      expect(await strategy.idleAssets()).to.equal(0);
      expect(await pool.balanceOf(await strategy.getAddress())).to.equal(USDC(10_000));
    });

    it("refuses deposits past the cap", async () => {
      const { vault, alice } = await loadFixture(deployFixture);
      await vault.setDepositCap(USDC(5_000));

      await expect(
        vault.connect(alice).deposit(USDC(5_001), alice.address),
      ).to.be.revertedWithCustomError(vault, "ERC4626ExceededMaxDeposit");

      await vault.connect(alice).deposit(USDC(5_000), alice.address);
      expect(await vault.maxDeposit(alice.address)).to.equal(0);
    });
  });

  describe("yield", () => {
    it("raises the share price by the yield net of the fee", async () => {
      const { vault, alice } = await loadFixture(deployFixture);
      await vault.connect(alice).deposit(USDC(10_000), alice.address);
      await time.increase(YEAR);

      // 8% on 10,000 is 800 of profit; 80 of it is the platform's.
      expect(await vault.grossAssets()).to.be.closeTo(USDC(10_800), USDC(1));
      expect(await vault.pendingProfit()).to.be.closeTo(USDC(800), USDC(1));
      expect(await vault.pendingFee()).to.be.closeTo(USDC(80), USDC(1));
      expect(await vault.sharePrice()).to.be.closeTo(1_072_000n, 100n);
      expect(await vault.maxWithdraw(alice.address)).to.be.closeTo(USDC(10_720), USDC(1));
    });

    it("splits yield between depositors in proportion to shares", async () => {
      const { vault, alice, bob } = await loadFixture(deployFixture);
      await vault.connect(alice).deposit(USDC(10_000), alice.address);
      await vault.connect(bob).deposit(USDC(30_000), bob.address);
      await time.increase(YEAR);

      expect(await vault.maxWithdraw(alice.address)).to.be.closeTo(USDC(10_720), USDC(2));
      expect(await vault.maxWithdraw(bob.address)).to.be.closeTo(USDC(32_160), USDC(2));
    });

    it("does not count a later deposit as profit, or let it dilute earlier yield", async () => {
      const { usdc, vault, alice, bob, treasury } = await loadFixture(deployFixture);
      await vault.connect(alice).deposit(USDC(10_000), alice.address);
      await time.increase(YEAR);

      await vault.connect(bob).deposit(USDC(50_000), bob.address);

      expect(await usdc.balanceOf(treasury.address)).to.be.closeTo(USDC(80), USDC(1));
      expect(await vault.pendingProfit()).to.be.lessThan(USDC(1));
      expect(await vault.maxWithdraw(alice.address)).to.be.closeTo(USDC(10_720), USDC(1));
      expect(await vault.maxWithdraw(bob.address)).to.be.closeTo(USDC(50_000), USDC(1));
    });

    it("leaves the remaining holder's value intact when someone exits", async () => {
      const { vault, alice, bob } = await loadFixture(deployFixture);
      await vault.connect(alice).deposit(USDC(10_000), alice.address);
      await vault.connect(bob).deposit(USDC(10_000), bob.address);
      await time.increase(YEAR);

      const before = await vault.maxWithdraw(bob.address);
      await vault.connect(alice).redeem(await vault.balanceOf(alice.address), alice.address, alice.address);

      expect(await vault.maxWithdraw(bob.address)).to.be.closeTo(before, 10_000n);
    });
  });

  describe("harvest", () => {
    it("sends the performance fee to the treasury and leaves the rest with depositors", async () => {
      const { usdc, vault, alice, treasury } = await loadFixture(deployFixture);
      await vault.connect(alice).deposit(USDC(10_000), alice.address);
      await time.increase(YEAR);

      const profit = await vault.pendingProfit();
      const expectedFee = (profit * FEE_BPS) / 10_000n;

      await expect(vault.harvest()).to.emit(vault, "Harvested");

      expect(await usdc.balanceOf(treasury.address)).to.be.closeTo(expectedFee, USDC(1));
      expect(await vault.totalFeesCollected()).to.be.closeTo(expectedFee, USDC(1));
      expect(await vault.pendingProfit()).to.equal(0);

      // Alice keeps the other 90% — roughly 10,720 on a 10,000 deposit.
      expect(await vault.maxWithdraw(alice.address)).to.be.closeTo(USDC(10_720), USDC(2));
    });

    it("does not move the share price", async () => {
      const { vault, alice } = await loadFixture(deployFixture);
      await vault.connect(alice).deposit(USDC(10_000), alice.address);
      await time.increase(YEAR);

      const before = await vault.sharePrice();
      await vault.harvest();

      expect(await vault.sharePrice()).to.be.closeTo(before, 1n);
    });

    it("applies a new fee rate only to profit earned after the change", async () => {
      const { usdc, vault, alice, treasury } = await loadFixture(deployFixture);
      await vault.connect(alice).deposit(USDC(10_000), alice.address);
      await time.increase(YEAR);

      await vault.setPerformanceFee(3_000);

      expect(await usdc.balanceOf(treasury.address)).to.be.closeTo(USDC(80), USDC(1));
      expect(await vault.maxWithdraw(alice.address)).to.be.closeTo(USDC(10_720), USDC(1));
    });

    it("is a no-op when there is no profit", async () => {
      const { usdc, pool, vault, alice, treasury } = await loadFixture(deployFixture);
      await pool.setApr(0); // otherwise a second or two of interest accrues between blocks
      await vault.connect(alice).deposit(USDC(10_000), alice.address);

      await time.increase(YEAR);
      await vault.harvest();

      expect(await vault.pendingProfit()).to.equal(0);
      expect(await usdc.balanceOf(treasury.address)).to.equal(0);
      expect(await vault.maxWithdraw(alice.address)).to.equal(USDC(10_000));
    });

    it("charges nothing once the fee is set to zero", async () => {
      const { usdc, vault, alice, treasury } = await loadFixture(deployFixture);
      await vault.setPerformanceFee(0);
      await vault.connect(alice).deposit(USDC(10_000), alice.address);
      await time.increase(YEAR);

      await vault.harvest();

      expect(await usdc.balanceOf(treasury.address)).to.equal(0);
      expect(await vault.maxWithdraw(alice.address)).to.be.closeTo(USDC(10_800), USDC(1));
    });
  });

  describe("withdraw", () => {
    it("returns principal plus net yield", async () => {
      const { usdc, vault, alice } = await loadFixture(deployFixture);
      const before = await usdc.balanceOf(alice.address);

      await vault.connect(alice).deposit(USDC(10_000), alice.address);
      await time.increase(YEAR);
      await vault.harvest();
      await vault.connect(alice).redeem(await vault.balanceOf(alice.address), alice.address, alice.address);

      const after = await usdc.balanceOf(alice.address);
      expect(after - before).to.be.closeTo(USDC(720), USDC(2)); // 800 profit less the 80 fee
      expect(await vault.balanceOf(alice.address)).to.equal(0);
      expect(await vault.totalAssets()).to.be.closeTo(0, 10n);
    });

    it("collects the fee even if the holder leaves before any harvest", async () => {
      const { usdc, vault, alice, treasury } = await loadFixture(deployFixture);
      await vault.connect(alice).deposit(USDC(10_000), alice.address);
      await time.increase(YEAR);

      await vault.connect(alice).redeem(await vault.balanceOf(alice.address), alice.address, alice.address);

      expect(await usdc.balanceOf(treasury.address)).to.be.closeTo(USDC(80), USDC(1));
      expect(await usdc.balanceOf(alice.address)).to.be.closeTo(USDC(100_720), USDC(1));
    });

    it("returns to a clean 1 USDC share price once everyone has left", async () => {
      const { vault, alice } = await loadFixture(deployFixture);
      await vault.connect(alice).deposit(USDC(10_000), alice.address);
      await time.increase(YEAR);
      await vault.connect(alice).redeem(await vault.balanceOf(alice.address), alice.address, alice.address);

      expect(await vault.grossAssets()).to.equal(0);
      expect(await vault.lastTotalAssets()).to.equal(0);
      expect(await vault.sharePrice()).to.equal(USDC(1));
    });

    it("pulls funds back out of the pool on demand", async () => {
      const { pool, vault, strategy, alice } = await loadFixture(deployFixture);
      await vault.connect(alice).deposit(USDC(10_000), alice.address);

      await vault.connect(alice).withdraw(USDC(4_000), alice.address, alice.address);

      expect(await pool.balanceOf(await strategy.getAddress())).to.be.closeTo(USDC(6_000), USDC(1));
    });
  });

  describe("admin", () => {
    it("blocks deposits while paused but still allows exits", async () => {
      const { vault, alice } = await loadFixture(deployFixture);
      await vault.connect(alice).deposit(USDC(10_000), alice.address);

      await vault.pause();

      expect(await vault.maxDeposit(alice.address)).to.equal(0);
      await expect(
        vault.connect(alice).deposit(USDC(1), alice.address),
      ).to.be.revertedWithCustomError(vault, "ERC4626ExceededMaxDeposit");

      await expect(vault.connect(alice).withdraw(USDC(1_000), alice.address, alice.address)).to.not.be
        .reverted;
    });

    it("caps the performance fee at 30%", async () => {
      const { vault } = await loadFixture(deployFixture);

      await expect(vault.setPerformanceFee(3_001)).to.be.revertedWithCustomError(vault, "FeeTooHigh");
      await expect(vault.setPerformanceFee(3_000)).to.not.be.reverted;
    });

    it("only lets the owner change settings", async () => {
      const { vault, alice } = await loadFixture(deployFixture);

      await expect(vault.connect(alice).setPerformanceFee(500)).to.be.revertedWithCustomError(
        vault,
        "OwnableUnauthorizedAccount",
      );
      await expect(vault.connect(alice).pause()).to.be.revertedWithCustomError(
        vault,
        "OwnableUnauthorizedAccount",
      );
    });

    it("brings every asset home on an emergency exit", async () => {
      const { usdc, vault, strategy, alice } = await loadFixture(deployFixture);
      await vault.connect(alice).deposit(USDC(10_000), alice.address);
      await time.increase(YEAR);

      await vault.emergencyExit();

      expect(await vault.paused()).to.equal(true);
      expect(await strategy.totalAssets()).to.equal(0);
      expect(await usdc.balanceOf(await vault.getAddress())).to.be.closeTo(USDC(10_800), USDC(1));

      // A partial exit must not send what is left back into the pool.
      await vault.connect(alice).withdraw(USDC(1_000), alice.address, alice.address);
      expect(await strategy.totalAssets()).to.equal(0);

      // Holders can still get out.
      await vault.connect(alice).redeem(await vault.balanceOf(alice.address), alice.address, alice.address);
      expect(await vault.balanceOf(alice.address)).to.equal(0);
    });

    it("moves funds across when the strategy is swapped", async () => {
      const { vault, pool, alice } = await loadFixture(deployFixture);
      await vault.connect(alice).deposit(USDC(10_000), alice.address);

      const next = await ethers.deployContract("LendingStrategy", [
        await vault.getAddress(),
        await pool.getAddress(),
      ]);
      await vault.setStrategy(await next.getAddress());

      expect(await vault.strategy()).to.equal(await next.getAddress());
      expect(await next.totalAssets()).to.be.closeTo(USDC(10_000), USDC(1));
      expect(await vault.totalAssets()).to.be.closeTo(USDC(10_000), USDC(1));
    });
  });

  describe("accelerated yield", () => {
    it("pays a full simulated year after five real minutes", async () => {
      const { pool, vault, alice } = await loadFixture(deployFixture);
      await pool.setYieldPeriod(FIVE_MINUTES);
      await pool.setApr(1_000); // 10% per simulated year
      await vault.connect(alice).deposit(USDC(1_000), alice.address);

      await time.increase(FIVE_MINUTES);

      // The brief's example: 1,000 USDC at 10% earns 100 gross in five minutes,
      // with nobody touching the contracts in between.
      expect(await vault.pendingProfit()).to.be.closeTo(USDC(100), USDC(1) / 100n);
      expect(await vault.pendingFee()).to.be.closeTo(USDC(10), USDC(1) / 100n);
      expect(await vault.maxWithdraw(alice.address)).to.be.closeTo(USDC(1_090), USDC(1) / 100n);
    });

    it("accrues from block time alone, with no admin transaction", async () => {
      const { pool, vault, alice } = await loadFixture(deployFixture);
      await pool.setYieldPeriod(FIVE_MINUTES);
      await vault.connect(alice).deposit(USDC(1_000), alice.address);

      const before = await vault.grossAssets();
      await time.increase(60); // one minute: a fifth of a simulated year
      const after = await vault.grossAssets();

      expect(after - before).to.be.closeTo(USDC(16), USDC(1)); // 8% / 5
    });

    it("shares accelerated yield correctly between two depositors", async () => {
      const { pool, vault, alice, bob } = await loadFixture(deployFixture);
      await pool.setYieldPeriod(FIVE_MINUTES);
      await vault.connect(alice).deposit(USDC(1_000), alice.address);
      await vault.connect(bob).deposit(USDC(3_000), bob.address);

      await time.increase(FIVE_MINUTES);

      // 8% of each stake per simulated year, less the 10% fee.
      expect(await vault.maxWithdraw(alice.address)).to.be.closeTo(USDC(1_072), USDC(1));
      expect(await vault.maxWithdraw(bob.address)).to.be.closeTo(USDC(3_216), USDC(1));
    });

    it("does not hand a late depositor the yield earned before they arrived", async () => {
      const { pool, vault, alice, bob } = await loadFixture(deployFixture);
      await pool.setYieldPeriod(FIVE_MINUTES);
      await vault.connect(alice).deposit(USDC(1_000), alice.address);
      await time.increase(FIVE_MINUTES);

      await vault.connect(bob).deposit(USDC(1_000), bob.address);

      expect(await vault.maxWithdraw(bob.address)).to.be.closeTo(USDC(1_000), USDC(1));
      expect(await vault.maxWithdraw(alice.address)).to.be.closeTo(USDC(1_072), USDC(1));
    });

    it("withdraws the accelerated yield in full", async () => {
      const { usdc, pool, vault, alice } = await loadFixture(deployFixture);
      await pool.setYieldPeriod(FIVE_MINUTES);
      const before = await usdc.balanceOf(alice.address);

      await vault.connect(alice).deposit(USDC(1_000), alice.address);
      await time.increase(FIVE_MINUTES);
      await vault.connect(alice).redeem(await vault.balanceOf(alice.address), alice.address, alice.address);

      // 80 of yield less the 8 fee.
      expect((await usdc.balanceOf(alice.address)) - before).to.be.closeTo(USDC(72), USDC(1));
      expect(await vault.totalAssets()).to.be.closeTo(0, 10n);
    });
  });

  describe("cost basis", () => {
    it("records what a holder put in", async () => {
      const { vault, alice } = await loadFixture(deployFixture);
      await vault.connect(alice).deposit(USDC(1_000), alice.address);
      await vault.connect(alice).deposit(USDC(250), alice.address);
      expect(await vault.principalOf(alice.address)).to.equal(USDC(1_250));
    });

    it("prices the yield a position has earned", async () => {
      const { pool, vault, alice } = await loadFixture(deployFixture);
      await pool.setYieldPeriod(FIVE_MINUTES);
      await vault.connect(alice).deposit(USDC(1_000), alice.address);
      await time.increase(FIVE_MINUTES);

      // What the dashboard shows: worth now, less what went in.
      const earned = (await vault.maxWithdraw(alice.address)) - (await vault.principalOf(alice.address));
      expect(earned).to.be.closeTo(USDC(72), USDC(1)); // 8% less the 10% fee
    });

    it("takes the same share off the basis as off the position", async () => {
      const { vault, alice } = await loadFixture(deployFixture);
      await vault.connect(alice).deposit(USDC(1_000), alice.address);

      // Half the shares out means half the basis goes with them.
      await vault.connect(alice).redeem((await vault.balanceOf(alice.address)) / 2n, alice.address, alice.address);
      expect(await vault.principalOf(alice.address)).to.be.closeTo(USDC(500), USDC(1) / 100n);

      await vault.connect(alice).redeem(await vault.balanceOf(alice.address), alice.address, alice.address);
      expect(await vault.principalOf(alice.address)).to.equal(0);
    });

    it("keeps each holder's basis separate", async () => {
      const { pool, vault, alice, bob } = await loadFixture(deployFixture);
      await pool.setYieldPeriod(FIVE_MINUTES);
      await vault.connect(alice).deposit(USDC(1_000), alice.address);
      await time.increase(FIVE_MINUTES);
      await vault.connect(bob).deposit(USDC(1_000), bob.address);

      expect(await vault.principalOf(alice.address)).to.equal(USDC(1_000));
      expect(await vault.principalOf(bob.address)).to.equal(USDC(1_000));
      // Only one of them has earned anything.
      expect((await vault.maxWithdraw(alice.address)) - USDC(1_000)).to.be.greaterThan(USDC(50));
      expect((await vault.maxWithdraw(bob.address)) - USDC(1_000)).to.be.lessThan(USDC(1) / 100n);
    });
  });

  describe("exiting in full", () => {
    it("redeems everything after a long run of accrual", async () => {
      const { pool, vault, alice } = await loadFixture(deployFixture);
      await pool.setYieldPeriod(FIVE_MINUTES);
      await vault.connect(alice).deposit(USDC(1_000), alice.address);

      // Let the share price climb a long way. The fee comes out of the pool in
      // one withdrawal and the depositor is paid in a second, so the pool must
      // still be able to hand over every unit it says the strategy holds.
      for (let i = 0; i < 10; i++) {
        await time.increase(FIVE_MINUTES);
        await vault.harvest();
      }
      expect(await vault.sharePrice()).to.be.greaterThan(USDC(1) * 2n);

      const shares = await vault.balanceOf(alice.address);
      await expect(vault.connect(alice).redeem(shares, alice.address, alice.address)).to.not.be
        .reverted;
      expect(await vault.balanceOf(alice.address)).to.equal(0);
      expect(await vault.totalAssets()).to.be.lessThan(10n);
    });

    it("lets a depositor withdraw the balance the pool reports, in two goes", async () => {
      const { pool, vault, alice } = await loadFixture(deployFixture);
      await pool.setYieldPeriod(FIVE_MINUTES);
      await vault.connect(alice).deposit(USDC(1_000), alice.address);
      await time.increase(FIVE_MINUTES);

      // Half now, the rest after: the second call must not be short-changed by
      // the rounding on the first.
      const worth = await vault.maxWithdraw(alice.address);
      await vault.connect(alice).withdraw(worth / 2n, alice.address, alice.address);
      const shares = await vault.balanceOf(alice.address);
      await expect(vault.connect(alice).redeem(shares, alice.address, alice.address)).to.not.be
        .reverted;
      expect(await vault.balanceOf(alice.address)).to.equal(0);
    });

    it("empties the strategy when the last holder leaves", async () => {
      const { pool, vault, strategy, alice, bob } = await loadFixture(deployFixture);
      await pool.setYieldPeriod(FIVE_MINUTES);
      await vault.connect(alice).deposit(USDC(1_000), alice.address);
      await vault.connect(bob).deposit(USDC(2_500), bob.address);
      await time.increase(FIVE_MINUTES);

      await vault.connect(alice).redeem(await vault.balanceOf(alice.address), alice.address, alice.address);
      await vault.connect(bob).redeem(await vault.balanceOf(bob.address), bob.address, bob.address);

      expect(await vault.totalSupply()).to.equal(0);
      expect(await strategy.totalAssets()).to.be.lessThan(10n);
      // The share price resets rather than reading as runaway growth.
      expect(await vault.sharePrice()).to.equal(USDC(1));
    });
  });

  describe("yield period changes", () => {
    it("settles interest at the old period before switching", async () => {
      const { pool, vault, alice } = await loadFixture(deployFixture);
      await pool.setYieldPeriod(FIVE_MINUTES);
      await vault.connect(alice).deposit(USDC(1_000), alice.address);
      await time.increase(FIVE_MINUTES);

      // Back to a real year. The 8% already earned must survive the change.
      await pool.setYieldPeriod(YEAR);
      const earned = await vault.grossAssets();
      expect(earned).to.be.closeTo(USDC(1_080), USDC(1));

      // And the new, far slower rate applies from here: five more minutes at a
      // real-length year is worth a fraction of a cent.
      await time.increase(FIVE_MINUTES);
      expect(await vault.grossAssets()).to.be.closeTo(earned, USDC(1) / 100n);
    });

    it("settles interest at the old rate before the rate changes", async () => {
      const { pool, vault, alice } = await loadFixture(deployFixture);
      await pool.setYieldPeriod(FIVE_MINUTES);
      await vault.connect(alice).deposit(USDC(1_000), alice.address);
      await time.increase(FIVE_MINUTES);

      // 8% has been earned. Dropping the rate to zero must not erase it.
      await pool.setApr(0);

      expect(await vault.grossAssets()).to.be.closeTo(USDC(1_080), USDC(1));
      await time.increase(FIVE_MINUTES);
      expect(await vault.grossAssets()).to.be.closeTo(USDC(1_080), USDC(1));
    });

    it("counts no interest twice when settled repeatedly", async () => {
      const { pool, vault, alice } = await loadFixture(deployFixture);
      await pool.setYieldPeriod(FIVE_MINUTES);
      await vault.connect(alice).deposit(USDC(1_000), alice.address);
      await time.increase(FIVE_MINUTES);

      const once = await vault.grossAssets();
      expect(once).to.be.closeTo(USDC(1_080), USDC(1));

      // Five settlements in a row add only the handful of seconds that actually
      // passed between them, never another full period each.
      for (let i = 0; i < 5; i++) await pool.setApr(APR_BPS);

      const after = await vault.grossAssets();
      expect(after).to.be.greaterThanOrEqual(once);
      expect(after - once).to.be.lessThan(USDC(3)); // ~0.27 per second, 5 blocks
    });

    it("only lets the owner set the period, and only within range", async () => {
      const { pool, alice } = await loadFixture(deployFixture);

      await expect(pool.connect(alice).setYieldPeriod(FIVE_MINUTES)).to.be.revertedWithCustomError(
        pool,
        "OwnableUnauthorizedAccount",
      );
      await expect(pool.setYieldPeriod(59)).to.be.revertedWithCustomError(
        pool,
        "YieldPeriodOutOfRange",
      );
      await expect(pool.setYieldPeriod(YEAR + 1)).to.be.revertedWithCustomError(
        pool,
        "YieldPeriodOutOfRange",
      );
      await expect(pool.setYieldPeriod(60)).to.not.be.reverted;
    });

    it("keeps the reserve honest about what it owes", async () => {
      const { pool, vault, alice } = await loadFixture(deployFixture);
      await pool.setYieldPeriod(FIVE_MINUTES);
      await vault.connect(alice).deposit(USDC(1_000), alice.address);
      await time.increase(FIVE_MINUTES);

      // The reserve covers the 1,080 owed many times over.
      expect(await pool.reserveShortfall()).to.equal(0);
      expect(await pool.totalSupplied()).to.be.closeTo(USDC(1_080), USDC(1));
      expect(await pool.availableLiquidity()).to.be.greaterThan(await pool.totalSupplied());
    });
  });

  describe("demo clock", () => {
    it("brings interest forward without waiting", async () => {
      const { pool, vault, alice } = await loadFixture(deployFixture);
      await vault.connect(alice).deposit(USDC(10_000), alice.address);

      // No real time passes here: the pool's own clock moves instead, which is
      // what the testnet demo uses in place of evm_increaseTime.
      await pool.advanceTime(YEAR);

      expect(await vault.grossAssets()).to.be.closeTo(USDC(10_800), USDC(1));
      expect(await vault.maxWithdraw(alice.address)).to.be.closeTo(USDC(10_720), USDC(1));
    });

    it("pays the advanced interest out of the reserve on withdrawal", async () => {
      const { usdc, pool, vault, alice } = await loadFixture(deployFixture);
      const before = await usdc.balanceOf(alice.address);
      await vault.connect(alice).deposit(USDC(10_000), alice.address);
      await pool.advanceTime(YEAR);

      await vault.connect(alice).redeem(await vault.balanceOf(alice.address), alice.address, alice.address);

      expect((await usdc.balanceOf(alice.address)) - before).to.be.closeTo(USDC(720), USDC(1));
    });

    it("only lets the owner move the clock, and not by more than a year", async () => {
      const { pool, alice } = await loadFixture(deployFixture);

      await expect(pool.connect(alice).advanceTime(1)).to.be.revertedWithCustomError(
        pool,
        "OwnableUnauthorizedAccount",
      );
      await expect(pool.advanceTime(YEAR + 1)).to.be.revertedWithCustomError(pool, "TimeJumpTooLarge");
      await expect(pool.advanceTime(0)).to.be.revertedWithCustomError(pool, "TimeJumpTooLarge");
    });
  });

  describe("strategy access control", () => {
    it("rejects calls from anyone but the vault", async () => {
      const { strategy, alice } = await loadFixture(deployFixture);

      await expect(strategy.connect(alice).invest()).to.be.revertedWithCustomError(
        strategy,
        "OnlyVault",
      );
      await expect(strategy.connect(alice).divest(1)).to.be.revertedWithCustomError(
        strategy,
        "OnlyVault",
      );
      await expect(strategy.connect(alice).divestAll()).to.be.revertedWithCustomError(
        strategy,
        "OnlyVault",
      );
    });
  });

  describe("inflation attack", () => {
    it("does not let a donation steal a later depositor's funds", async () => {
      const { usdc, vault, alice, bob, deployer } = await loadFixture(deployFixture);

      // Attacker deposits the smallest possible amount...
      await vault.connect(alice).deposit(1n, alice.address);
      // ...then donates to inflate the share price.
      await usdc.connect(deployer).transfer(await vault.getAddress(), USDC(10_000));

      // The victim deposits and must still get a fair share back.
      await vault.connect(bob).deposit(USDC(10_000), bob.address);

      const bobValue = await vault.convertToAssets(await vault.balanceOf(bob.address));
      expect(bobValue).to.be.closeTo(USDC(10_000), USDC(1));
    });
  });
});
