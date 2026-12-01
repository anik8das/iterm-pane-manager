import assert from "node:assert/strict";
import test from "node:test";
import { resolveOwnership } from "../../src/node/ownership.mjs";

const neverFind = () => { throw new Error("must not resolve another terminal"); };
test("an expired explicit address is refused even when another terminal is known", () => {
  assert.throws(() => resolveOwnership("expired", { explicit: true, caller: "ttys001", status: { exists: false }, find: neverFind }), /explicit.*expired/);
});
test("a restored foreground terminal is recovered by its unique verified device", () => {
  const actual = { exists: true, session: "restored", tty: "/dev/ttys004" };
  const result = resolveOwnership("before-restart", { explicit: false, caller: "ttys004", status: { exists: false }, find: () => actual });
  assert.equal(result.anchor, "restored");
});
test("a stale address for a different live tab cannot redirect a foreground caller", () => {
  const result = resolveOwnership("other-tab", { caller: "ttys004", status: { exists: true, tty: "/dev/ttys005" }, find: () => ({ exists: true, session: "own-tab", tty: "/dev/ttys004" }) });
  assert.equal(result.anchor, "own-tab");
});
test("detached, ambiguous, and mismatched callers cannot claim a live tab", () => {
  for (const [caller, found] of [["", null], ["ttys004", { exists: false, ambiguous: true }], ["ttys004", { exists: true, session: "wrong", tty: "ttys005" }]]) {
    assert.throws(() => resolveOwnership("expired", { caller, status: { exists: false }, find: () => found }), /could not verify/);
  }
});
test("a denied process probe retains the existing valid-address policy without recovering an expired one", () => {
  assert.equal(resolveOwnership("known", { caller: null, status: { exists: true }, find: neverFind }).anchor, "known");
  assert.throws(() => resolveOwnership("expired", { caller: null, status: { exists: false }, find: neverFind }), /could not verify/);
});
test("a wrapper whose own terminal differs still owns the tab further up", () => {
  const status = { exists: true, tty: "/dev/ttys012" };
  const result = resolveOwnership("tab", { caller: ["ttys099", "ttys012"], status, find: neverFind });
  assert.equal(result.anchor, "tab");
});
test("a wrapper resolves a stale address to the tab it really runs in", () => {
  const result = resolveOwnership("stale", {
    caller: ["ttys099", "ttys004"],
    status: { exists: true, tty: "/dev/ttys005" },
    find: (tty) => tty === "ttys004"
      ? { exists: true, session: "own-tab", tty: "/dev/ttys004" }
      : { exists: false },
  });
  assert.equal(result.anchor, "own-tab");
});
test("a chain with no iTerm-owned terminal cannot claim an expired tab", () => {
  assert.throws(
    () => resolveOwnership("expired", { caller: ["ttys099"], status: { exists: false }, find: () => ({ exists: false }) }),
    /could not verify/,
  );
});
test("an empty chain is detached and cannot claim a live tab", () => {
  assert.throws(
    () => resolveOwnership("live", { caller: [], status: { exists: true, tty: "/dev/ttys012" }, find: neverFind }),
    /could not verify/,
  );
});
