"use client";
import { createContext, useContext, type RefObject } from "react";

/** In-memory only: background refreshes must yield to a requested page change. */
export const WorkspaceNavigationPending = createContext<RefObject<boolean> | null>(null);
export function useWorkspaceNavigationPending() {
  return useContext(WorkspaceNavigationPending);
}
