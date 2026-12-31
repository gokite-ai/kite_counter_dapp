import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { sendCounterTransaction } from "./counter-chain.js";
import { createRevisionGuard } from "./wallet-session.js";

const account = "0x" + "1".repeat(40);
const hash = "0x" + "ab".repeat(32);
const pending = Symbol("pending");

function fixture(t, stalledMethod) {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 100_000 });
  const guard = createRevisionGuard();
  const revision = guard.capture();
  const calls = [];
  const replies = { eth_accounts: [account], eth_chainId: "0x940", eth_sendTransaction: hash };
  const stalled = {};
  const session = {
    account,
    signal: guard.signal,
    isActive: () => guard.isCurrent(revision),
    provider: {
      async request({ method }) {
        calls.push(method);
        if (method === stalledMethod && !stalled.resume) {
          return new Promise((resolve, reject) => {
            stalled.resume = () => resolve(replies[method]);
            stalled.reject = reject;
          });
        }
        return replies[method];
      },
    },
  };
  const sends = () => calls.filter(method => method === "eth_sendTransaction").length;
  return { session, stalled, sends, guard };
}

// Let wallet promises settle without advancing the fake clock or blocking on a stalled lookup.
function inspect(result) {
  return Promise.race([result, setImmediate(pending)]);
}

for (const method of ["eth_accounts", "eth_chainId"]) {
  test(`stalled ${method} times out before submission and only the explicit retry sends`, async t => {
    const { session, stalled, sends } = fixture(t, method);
    const first = sendCounterTransaction(session, "increment");
    t.mock.timers.tick(9_999);
    assert.equal(await inspect(first), pending);
    t.mock.timers.tick(1);
    await assert.rejects(inspect(first), error => {
      assert.match(error.message, /timed out/i);
      assert.notEqual(error.transactionUncertain, true);
      return true;
    });
    assert.equal(sends(), 0);

    assert.equal(await sendCounterTransaction(session, "decrement"), hash);
    assert.equal(sends(), 1);
    if (method === "eth_accounts") stalled.resume();
    else stalled.reject(new Error("late network error"));
    await setImmediate();
    assert.equal(sends(), 1);
  });
}

test("a reply at the deadline cannot send even if the timer callback is delayed", async t => {
  const { session, stalled, sends } = fixture(t, "eth_chainId");
  const result = sendCounterTransaction(session, "increment");
  t.mock.timers.setTime(Date.now() + 10_000);
  stalled.resume();
  await assert.rejects(result, /timed out/i);
  assert.equal(sends(), 0);
});

test("session invalidation releases a stalled preflight immediately and ignores late access", async t => {
  const { session, guard, stalled, sends } = fixture(t, "eth_accounts");
  const result = sendCounterTransaction(session, "increment");
  guard.invalidate();
  await assert.rejects(inspect(result), error => {
    assert.match(error.message, /account or network changed/);
    assert.notEqual(error.transactionUncertain, true);
    return true;
  });
  assert.equal(guard.signal.aborted, false);
  stalled.resume();
  await setImmediate();
  assert.equal(sends(), 0);
});

test("the preflight deadline and session invalidation never cancel a dispatched wallet request", async t => {
  const { session, guard, stalled, sends } = fixture(t, "eth_sendTransaction");
  const result = sendCounterTransaction(session, "increment");
  await setImmediate();
  assert.equal(sends(), 1);
  guard.invalidate();
  t.mock.timers.tick(60_000);
  assert.equal(await inspect(result), pending);
  stalled.resume();
  assert.equal(await result, hash);
  assert.equal(sends(), 1);
});
