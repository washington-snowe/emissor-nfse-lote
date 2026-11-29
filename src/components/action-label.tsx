import type { ReactNode } from "react";

/** Keep the idle label in the layout so async feedback never moves nearby controls. */
export function ActionLabel({ pending, idle, busy }: { pending: boolean; idle: ReactNode; busy: string }) {
  return <span className="action-label" data-pending={pending}>
    <span className="action-label-idle" aria-hidden={pending || undefined}>{idle}</span>
    <span className="action-label-progress" aria-hidden="true"><span className="action-spinner" /></span>
    {pending && <span className="sr-only">{busy}</span>}
  </span>;
}
