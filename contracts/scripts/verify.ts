import { artifacts, network, run } from "hardhat";
import { readFileSync } from "fs";
import { join } from "path";

/** Re-runs Etherscan verification for an existing deployment. */
async function main() {
  const file = join(__dirname, "..", "deployments", `${network.name}.json`);
  const deployment = JSON.parse(readFileSync(file, "utf8"));
  const { contracts, deployer, treasury } = deployment;

  const args: Record<string, unknown[]> = {
    USDCToken: [deployer, deployer],
    MockLendingPool: [contracts.USDCToken.address, 800n, 300n, deployer],
    YieldVault: [
      contracts.USDCToken.address,
      "Yield USDC",
      "yUSDC",
      deployer,
      treasury,
      1_000n,
      1_000_000n * 10n ** 6n,
    ],
    LendingStrategy: [contracts.YieldVault.address, contracts.MockLendingPool.address],
  };

  for (const [name, { address }] of Object.entries(contracts) as [string, { address: string }][]) {
    try {
      await run("verify:verify", { address, constructorArguments: args[name] });
      console.log(`Verified ${name} ${address}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/already verified/i.test(message)) console.log(`Already verified ${name} ${address}`);
      else console.warn(`Failed ${name} ${address}: ${message.split("\n")[0]}`);
    }
  }
  void artifacts;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
