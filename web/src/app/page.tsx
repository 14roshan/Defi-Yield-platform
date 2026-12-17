"use client";

import { useState } from "react";
import { useAccount } from "wagmi";
import { ActivityPanel } from "@/components/ActivityPanel";
import { ChainNotice } from "@/components/ChainNotice";
import { DepositWithdraw } from "@/components/DepositWithdraw";
import { PositionPanel } from "@/components/PositionPanel";
import { StatsBar } from "@/components/StatsBar";
import { VaultSummary } from "@/components/VaultSummary";
import { VaultTable } from "@/components/VaultTable";
import { useActivity } from "@/hooks/useActivity";
import { useDeployment } from "@/hooks/useDeployment";
import { useMounted } from "@/hooks/useMounted";
import { useVaultData } from "@/hooks/useVault";

export default function VaultPage() {
  const { address } = useAccount();
  const { chainId, deployment, unsupported } = useDeployment();
  // A wallet can reconnect from storage before the page hydrates, so what it
  // holds only reaches the markup once the client and the server agree.
  const connected = useMounted() && Boolean(address);
  const data = useVaultData(deployment);
  const activity = useActivity(deployment);
  // The list opens on load: with one vault, hiding the way in helps nobody.
  const [open, setOpen] = useState(true);

  return (
    <>
      <h1 className="sr-only">USDC yield vault</h1>
      {data.unreachable || unsupported ? (
        <ChainNotice chainId={chainId} unsupported={unsupported} />
      ) : null}

      <StatsBar data={data} connected={connected} />

      <VaultTable
        data={data}
        connected={connected}
        open={open}
        onToggle={() => setOpen((v) => !v)}
      >
        <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
          <div className="space-y-4">
            <DepositWithdraw data={data} deployment={deployment} />
            <ActivityPanel
              entries={activity.data?.entries}
              deployment={deployment}
              loading={activity.isPending && !activity.isError}
              unavailable={activity.isError}
            />
          </div>
          <div className="space-y-4">
            <PositionPanel data={data} connected={connected} />
            <VaultSummary data={data} />
          </div>
        </div>
      </VaultTable>
    </>
  );
}
