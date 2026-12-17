import { ethers, network } from "hardhat";
import { readFileSync } from "fs";
import { join } from "path";
/**
 * Prints the live state of a deployment. Handy before and after a demo, and the
 * quickest way to confirm a network is in a clean state.
 *
 *   npm run state:local    npm run state:sepolia
 */
const f = JSON.parse(readFileSync(join(__dirname,"..","deployments",`${network.name}.json`), "utf8"));
async function main() {
  const [d] = await ethers.getSigners();
  const vault = await ethers.getContractAt("YieldVault", f.contracts.YieldVault.address);
  const pool = await ethers.getContractAt("MockLendingPool", f.contracts.MockLendingPool.address);
  const strat = await ethers.getContractAt("LendingStrategy", f.contracts.LendingStrategy.address);
  console.log("totalAssets", (await vault.totalAssets()).toString());
  console.log("totalSupply", (await vault.totalSupply()).toString());
  console.log("sharePrice ", (await vault.sharePrice()).toString());
  console.log("grossAssets", (await vault.grossAssets()).toString());
  console.log("invested   ", (await strat.investedAssets()).toString());
  console.log("apr / year ", (await pool.aprBps()).toString(), (await pool.secondsPerYear()).toString());
  console.log("reserve    ", (await pool.availableLiquidity()).toString());
  console.log("shortfall  ", (await pool.reserveShortfall()).toString());
  console.log("paused     ", await vault.paused());
  console.log("fee bps    ", (await vault.performanceFeeBps()).toString());
  console.log("cap        ", (await vault.depositCap()).toString());
  console.log("admin shares", (await vault.balanceOf(d.address)).toString());
}
main();
