import assert from "node:assert/strict";
import test from "node:test";
import { JsonRpcProvider } from "ethers";
import { createCounterReader } from "./counter-chain.js";

const submitted = "0x" + "ab".repeat(32);
const unrelated = "0x" + "cd".repeat(32);

function fixtureReader(context, replies) {
  const calls = [];
  // 拦截现有 RPC 读取入口；测试不连接钱包，不广播交易，也不访问真实网络。
  context.mock.method(JsonRpcProvider.prototype, "getTransactionReceipt", async (hash) => {
    calls.push(hash);
    assert.ok(replies.length, "Unexpected receipt request");
    return replies.shift();
  });
  const reader = createCounterReader();
  context.after(() => reader.close());
  return { reader, calls };
}

test("manual receipt checks reject a successful receipt for another transaction", async (context) => {
  const { reader, calls } = fixtureReader(context, [{ hash: unrelated, status: 1 }]);
  await assert.rejects(reader.getReceipt(submitted), /does not match the submitted transaction/);
  assert.deepEqual(calls, [submitted]);
});

test("receipt watching ignores unrelated results until the submitted transaction appears", async (context) => {
  const expected = { hash: submitted, status: 1 };
  const { reader, calls } = fixtureReader(context, [{ hash: unrelated, status: 1 }, expected]);
  const receipt = await reader.waitForReceipt(submitted);
  assert.equal(receipt, expected);
  assert.deepEqual(calls, [submitted, submitted]);
});

test("pending, matching success and matching revert receipts retain their existing behavior", async (context) => {
  const confirmed = { hash: submitted, status: 1 };
  const reverted = { hash: "0x" + "AB".repeat(32), status: 0 };
  const { reader } = fixtureReader(context, [null, confirmed, reverted]);
  assert.equal(await reader.getReceipt(submitted), null);
  assert.equal(await reader.getReceipt(submitted), confirmed);
  assert.equal(await reader.getReceipt(submitted), reverted);
});
