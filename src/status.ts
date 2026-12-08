import type { TailscaleStatus } from "./tailscale";

export const toneOf = (s: TailscaleStatus["state"]) =>
  s === "running" ? "var(--k-positive)"
  : s === "needs-login" || s === "needs-approval" ? "var(--k-warning)"
  : s === "error" ? "var(--k-negative)"
  : s === "starting" ? "var(--k-accent)"
  : "var(--k-text-subtle)";

export const labelOf: Record<TailscaleStatus["state"], string> = {
  off: "Off",
  loading: "Starting",
  "needs-login": "Needs login",
  "needs-approval": "Needs approval",
  starting: "Connecting",
  running: "Connected",
  stopped: "Stopped",
  error: "Error",
};
