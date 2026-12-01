import { ownsAnchor } from "./anchor.mjs";

/** The caller's terminals, nearest first; null when the probe could not run. */
function callerTerminals(caller) {
  if (caller === null) return null;
  return Array.isArray(caller) ? caller : [caller];
}

/** A restored terminal keeps its device even when its session address changes. */
export function resolveOwnership(anchor, { explicit, caller, status, find }) {
  if (explicit) {
    if (!status.exists) throw new Error(`the explicit pane address ${anchor} has expired`);
    return { anchor, status };
  }
  const terminals = callerTerminals(caller);
  if (
    status.exists &&
    (terminals === null || terminals.some((tty) => ownsAnchor(tty, status.tty)))
  ) {
    return { anchor, status };
  }
  if (terminals) {
    for (const tty of terminals) {
      if (!tty) continue;
      const actual = find(tty);
      if (actual.exists && actual.session && ownsAnchor(tty, actual.tty)) {
        return { anchor: actual.session, status: actual };
      }
    }
  }
  throw new Error(
    "the command executor could not verify its current terminal; its inherited tab address " +
    (status.exists ? "belongs to another terminal" : "has expired") +
    ". A visible session can remain open after its address changes. No tab was guessed.",
  );
}
