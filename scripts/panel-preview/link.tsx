import type { ComponentProps } from "react";

export default function PreviewLink(props: ComponentProps<"a"> & { onNavigate?: (event: { preventDefault: () => void }) => void; prefetch?: boolean | null }) {
  const anchor = { ...props };
  delete anchor.prefetch;
  delete anchor.onNavigate;
  return <a {...anchor} />;
}
