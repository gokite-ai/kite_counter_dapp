import test from "node:test";
import assert from "node:assert/strict";
import { sendCounterTransaction } from "./counter-chain.js";

const account = "0x" + "1".repeat(40);
const hash = "0x" + "ab".repeat(32);

// 在真实提交边界替换EIP-1193响应，不连接钱包、不创建密钥、不广播交易。
function fixture({ result = hash, sendError, accessError, accounts = [account] } = {}) {
  const calls = [];
  const session = {
    account,
    isActive: () => true,
    provider: { request: async ({ method }) => {
      calls.push(method);
      if (method === "eth_accounts") {
        if (accessError) throw accessError;
        return accounts;
      }
      if (method === "eth_chainId") return "0x940";
      assert.equal(method, "eth_sendTransaction");
      if (sendError) throw sendError;
      return result;
    } },
  };
  return { session, sends: () => calls.filter(method => method === "eth_sendTransaction").length };
}

for (const [name, result] of [
  ["null", null],
  ["short", "0x1234"],
  ["non-hex", "0x" + "zz".repeat(32)],
  ["object", { hash }],
]) {
  test(name + " hash leaves a dispatched transaction outcome uncertain", async () => {
    const { session, sends } = fixture({ result });
    await assert.rejects(sendCounterTransaction(session, "increment"), error => {
      assert.equal(error.transactionUncertain, true);
      assert.match(error.message, /did not return a transaction hash/);
      return true;
    });
    assert.equal(sends(), 1);
  });
}

for (const sendError of [new Error("synthetic transport timeout"), { code: -32603, message: "synthetic internal error" }]) {
  test("ambiguous submission error preserves uncertainty: " + sendError.message, async () => {
    const { session, sends } = fixture({ sendError });
    await assert.rejects(sendCounterTransaction(session, "decrement"), error => {
      assert.equal(error.transactionUncertain, true);
      assert.equal(error.cause, sendError);
      return true;
    });
    assert.equal(sends(), 1);
  });
}

test("a valid hash is returned without retry", async () => {
  const { session, sends } = fixture();
  assert.equal(await sendCounterTransaction(session, "increment"), hash);
  assert.equal(sends(), 1);
});

test("explicit wallet rejection retains the original error and permits normal recovery", async () => {
  const sendError = Object.assign(new Error("synthetic rejection"), { code: 4001 });
  const { session, sends } = fixture({ sendError });
  await assert.rejects(sendCounterTransaction(session, "increment"), error => {
    assert.equal(error, sendError);
    assert.notEqual(error.transactionUncertain, true);
    return true;
  });
  assert.equal(sends(), 1);
});

test("account lookup errors occur before submission", async () => {
  const accessError = new Error("synthetic lookup failure");
  const { session, sends } = fixture({ accessError });
  await assert.rejects(sendCounterTransaction(session, "increment"), error => {
    assert.equal(error, accessError);
    assert.notEqual(error.transactionUncertain, true);
    return true;
  });
  assert.equal(sends(), 0);
});

test("an account mismatch remains a preflight failure", async () => {
  const { session, sends } = fixture({ accounts: ["0x" + "2".repeat(40)] });
  await assert.rejects(sendCounterTransaction(session, "decrement"), error => {
    assert.match(error.message, /account or network changed/);
    assert.notEqual(error.transactionUncertain, true);
    return true;
  });
  assert.equal(sends(), 0);
});
