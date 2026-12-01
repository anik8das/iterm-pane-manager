import assert from "node:assert/strict";
import test from "node:test";

import {
  ancestorTtys,
  callerTty,
  callerTtyChain,
  nearestTty,
  parseProcessTable,
} from "../../src/node/caller.mjs";

const LISTING = `
  4100  4090 ??
  4090  4080 ??
  4080  4001 ttys012
  4001     1 ttys012
     1     0 ??
  5000     1 ??
`;

// A command executor inside a tab: it gives its commands a terminal of their
// own, and the tab's terminal is further up the same chain.
const WRAPPED = `
  4300  4200 ttys099
  4200  4100 ttys099
  4100  4090 ??
  4090  4080 ttys012
  4080  4001 ttys012
  4001     1 ttys012
     1     0 ??
`;

test("a process listing becomes a parent and terminal lookup", () => {
  const table = parseProcessTable(LISTING);
  assert.equal(table.size, 6);
  assert.deepEqual(table.get(4090), { ppid: 4080, tty: "??" });
});

test("the terminal is taken from the nearest ancestor that has one", () => {
  // A tool-running agent starts commands without a terminal of their own.
  assert.equal(nearestTty(parseProcessTable(LISTING), 4100), "ttys012");
});

test("a process that has its own terminal answers for itself", () => {
  assert.equal(nearestTty(parseProcessTable(LISTING), 4080), "ttys012");
});

test("a detached process reaches the init process without finding one", () => {
  assert.equal(nearestTty(parseProcessTable(LISTING), 5000), "");
});

test("an unknown process has no terminal", () => {
  assert.equal(nearestTty(parseProcessTable(LISTING), 9999), "");
});

test("a parent cycle cannot spin forever", () => {
  const table = parseProcessTable("  10  11 ??\n  11  10 ??\n");
  assert.equal(nearestTty(table, 10), "");
});

test("a wrapper's own terminal is followed by the tab terminal it runs in", () => {
  // A coding agent's command executor gives its commands a terminal that is
  // not the tab's. The tab's own terminal is the next one up.
  assert.deepEqual(ancestorTtys(parseProcessTable(WRAPPED), 4300), ["ttys099", "ttys012"]);
});

test("one terminal shared by consecutive processes is listed once", () => {
  assert.deepEqual(ancestorTtys(parseProcessTable(LISTING), 4100), ["ttys012"]);
});

test("a detached process has no ancestor terminals", () => {
  assert.deepEqual(ancestorTtys(parseProcessTable(LISTING), 5000), []);
});

test("an unknown process has no ancestor terminals", () => {
  assert.deepEqual(ancestorTtys(parseProcessTable(LISTING), 9999), []);
});

test("a parent cycle stops at the terminals already found", () => {
  const table = parseProcessTable("  10  11 ttys001\n  11  10 ttys002\n");
  assert.deepEqual(ancestorTtys(table, 10), ["ttys001", "ttys002"]);
});

test("the live chain answers with terminals or with nothing", () => {
  const chain = callerTtyChain();
  assert.ok(
    chain === null || (Array.isArray(chain) && chain.every((tty) => typeof tty === "string")),
  );
});

test("a chain lookup that cannot run reports null, never an empty chain", () => {
  const saved = process.env.PATH;
  process.env.PATH = "";
  try {
    assert.equal(callerTtyChain(), null);
  } finally {
    process.env.PATH = saved;
  }
});

test("garbage lines are ignored rather than trusted", () => {
  const table = parseProcessTable("not a row\n\n  7  6 ttys003\n");
  assert.deepEqual([...table.keys()], [7]);
});

test("the live lookup answers with a terminal or with nothing", () => {
  // It must never throw. Either it places the call or it reports that it
  // could not, and both are answers a caller can act on.
  const answer = callerTty();
  assert.ok(answer === null || typeof answer === "string");
});

test("a lookup that cannot run reports null, never \"no terminal\"", () => {
  // A sandbox that denies process information makes the lookup fail outright.
  // Reading that as "no terminal" would refuse every caller inside one.
  const saved = process.env.PATH;
  process.env.PATH = "";
  try {
    assert.equal(callerTty(), null);
  } finally {
    process.env.PATH = saved;
  }
});
