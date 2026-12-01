import { execFileSync } from "node:child_process";

/**
 * The terminals the calling process is really on, nearest first.
 *
 * A tool-running agent starts its commands without a controlling terminal, so
 * the answer is almost never on the process itself. It is on an ancestor that
 * has one: the agent, or the shell that was typed into. A wrapper that gives
 * its commands a terminal of their own, such as a coding agent's command
 * executor, puts that device first; the terminal of the tab the wrapper runs
 * in is further up. Walking up until the init process accepts an agent's shape
 * and still refuses a detached process, whose walk finds no terminal at all.
 */
export function parseProcessTable(text) {
  const table = new Map();
  for (const line of String(text || "").split("\n")) {
    const row = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)$/);
    if (row) table.set(Number(row[1]), { ppid: Number(row[2]), tty: row[3] });
  }
  return table;
}

export function nearestTty(table, pid, limit = 64) {
  let current = Number(pid);
  for (let step = 0; step < limit; step += 1) {
    const row = table.get(current);
    if (!row) return "";
    if (row.tty !== "??" && row.tty !== "-") return row.tty;
    if (row.ppid === current || row.ppid < 1) return "";
    current = row.ppid;
  }
  return "";
}

/**
 * Every terminal from the caller up to the init process, nearest first.
 *
 * One terminal used by several consecutive processes is listed once: an agent
 * and the shell that typed it share one. An empty list is how a detached
 * caller reads.
 */
export function ancestorTtys(table, pid, limit = 64) {
  const terminals = [];
  const seen = new Set();
  let current = Number(pid);
  for (let step = 0; step < limit; step += 1) {
    if (!seen.add(current)) return terminals;
    const row = table.get(current);
    if (!row) return terminals;
    if (row.tty !== "??" && row.tty !== "-" && !terminals.includes(row.tty)) {
      terminals.push(row.tty);
    }
    if (row.ppid === current || row.ppid < 1) return terminals;
    current = row.ppid;
  }
  return terminals;
}

/**
 * The process table, or null when the probe could not run.
 *
 * A sandbox that denies process information makes `ps` fail outright. That is
 * not the same as finding no terminal, and the caller decides what to do
 * about it: reading a denied probe as "no terminal" would refuse every caller
 * inside one, including the agents this tool is mostly used by.
 */
function processTable() {
  try {
    const listing = execFileSync("ps", ["-Ao", "pid=,ppid=,tty="], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5_000,
    });
    return parseProcessTable(listing);
  } catch {
    return null;
  }
}

/** The nearest terminal, `""` when the walk found none, or null when denied. */
export function callerTty(pid = process.pid) {
  const table = processTable();
  return table === null ? null : nearestTty(table, pid);
}

/** Every ancestor terminal, `[]` when there is none, or null when denied. */
export function callerTtyChain(pid = process.pid) {
  const table = processTable();
  return table === null ? null : ancestorTtys(table, pid);
}
