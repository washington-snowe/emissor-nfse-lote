import type { ComponentProps } from "react";
export default function Link(props: ComponentProps<"a"> & { onNavigate?: (event: { preventDefault: () => void }) => void; prefetch?: boolean | "auto" | null }) {
  const anchor = { ...props };
  delete anchor.prefetch;
  delete anchor.onNavigate;
  return <a {...anchor} />;
}
