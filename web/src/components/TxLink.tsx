/** Links a transaction to the block explorer, when the network has one. */
export function TxLink({ href }: { href: string | null }) {
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="ml-1 font-medium text-mint underline decoration-mint/40 underline-offset-2 hover:decoration-mint"
    >
      View on Etherscan
    </a>
  );
}
