/** Links a transaction to the block explorer, when the network has one. */
export function TxLink({ href }: { href: string | null }) {
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="ml-1 text-engrave underline decoration-rule underline-offset-2 hover:decoration-engrave"
    >
      View on Etherscan
    </a>
  );
}
