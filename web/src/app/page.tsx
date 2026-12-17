"use client";

import { useAccount } from "wagmi";
import { ActivityPanel } from "@/components/ActivityPanel";
import { ChainNotice } from "@/components/ChainNotice";
import { DepositWithdraw } from "@/components/DepositWithdraw";
import { PositionPanel } from "@/components/PositionPanel";
import { VaultSummary } from "@/components/VaultSummary";
import { useActivity } from "@/hooks/useActivity";
import { useDeployment } from "@/hooks/useDeployment";
import { useVaultData } from "@/hooks/useVault";

export default function VaultPage() {
  const { address } = useAccount();
  const { chainId, deployment, unsupported } = useDeployment();
  const data = useVaultData(deployment);
  const activity = useActivity(deployment);

  return (
    <>
      <h1 className="sr-only">USDC yield vault</h1>
      {data.unreachable || unsupported ? (
        <ChainNotice chainId={chainId} unsupported={unsupported} />
      ) : null}
      <div className="mt-8 flex flex-col gap-5 lg:grid lg:grid-cols-[1.35fr_1fr] lg:items-start">
        {/* Two independent columns on desktop; one sequence, activity last, on a phone. */}
        <div className="contents lg:block lg:space-y-5">
          <VaultSummary data={data} />
          <div className="order-last">
            <ActivityPanel
              entries={activity.data?.entries}
              deployment={deployment}
              loading={activity.isPending && !activity.isError}
              unavailable={activity.isError}
            />
          </div>
        </div>
        <div className="contents lg:block lg:space-y-5">
          <DepositWithdraw data={data} deployment={deployment} />
          <PositionPanel data={data} connected={Boolean(address)} />
        </div>
      </div>
    </>
  );
}
