import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import test from "node:test";
import { Contract, JsonRpcProvider, WebSocketProvider } from "ethers";
import counterAbi from "../abis/Counter.json" with { type: "json" };

// 从ethers自己的解析路径加载ws，覆盖实际被修补的传输依赖，不增加直接依赖。
const sdkRequire = createRequire(createRequire(import.meta.url).resolve("ethers"));
const { WebSocketServer } = sdkRequire("ws");
const mockCounter = "0x1111111111111111111111111111111111111111";

function rpcReply(request, observed) {
  observed.add(request.method);
  const envelope = { jsonrpc: "2.0", id: request.id };
  switch (request.method) {
    case "eth_chainId":
      return { ...envelope, result: "0x940" };
    case "eth_blockNumber":
      return { ...envelope, result: "0x2a" };
    case "eth_call":
      return { ...envelope, result: "0x" + "0".repeat(63) + "7" };
    case "fixture_error":
      return { ...envelope, error: { code: -32000, message: "fixture unavailable" } };
    default:
      return { ...envelope, error: { code: -32601, message: "unsupported fixture method" } };
  }
}

function replyTo(payload, observed) {
  return Array.isArray(payload)
    ? payload.map((request) => rpcReply(request, observed))
    : rpcReply(payload, observed);
}

function parsePayload(raw, observed) {
  try {
    return { ok: true, payload: JSON.parse(raw) };
  } catch {
    observed.add("parse_error");
    return { ok: false, payload: null };
  }
}

function parseErrorReply() {
  return { jsonrpc: "2.0", id: null, error: { code: -32700, message: "invalid JSON payload" } };
}

async function checkCounterReads(provider, observed) {
  assert.equal((await provider.getNetwork()).chainId, 2368n);
  assert.equal(await provider.getBlockNumber(), 42);
  const counter = new Contract(mockCounter, counterAbi, provider);
  assert.equal(await counter.getCount(), 7n);
  await assert.rejects(provider.send("fixture_error", []), /fixture unavailable/);
  assert.deepEqual([...observed].sort(), ["eth_blockNumber", "eth_call", "eth_chainId", "fixture_error"]);
}

test("locked ethers transport reads the counter and propagates errors over HTTP", { timeout: 10000 }, async (t) => {
  const observed = new Set();
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const parsed = parsePayload(body, observed);
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(parsed.ok ? replyTo(parsed.payload, observed) : parseErrorReply()));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const provider = new JsonRpcProvider(`http://127.0.0.1:${server.address().port}`);
  t.after(async () => {
    await provider.destroy();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  await checkCounterReads(provider, observed);
});

test("overridden ethers WebSocket transport reads, answers ping and releases connections", { timeout: 10000 }, async (t) => {
  // 只在回环地址交换少量模拟RPC和一个ping，不签名、不广播、不访问Kite网络。
  const observed = new Set();
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  const pong = new Promise((resolve) => {
    server.on("connection", (client) => {
      client.once("pong", () => resolve(true));
      client.on("message", (message) => {
        const parsed = parsePayload(message.toString(), observed);
        client.send(JSON.stringify(parsed.ok ? replyTo(parsed.payload, observed) : parseErrorReply()));
      });
      client.ping("counter-transport-fixture");
    });
  });
  await once(server, "listening");
  const provider = new WebSocketProvider(`ws://127.0.0.1:${server.address().port}`);
  t.after(async () => {
    await provider.destroy();
    for (const client of server.clients) client.terminate();
    await new Promise((resolve) => server.close(resolve));
  });
  await checkCounterReads(provider, observed);
  assert.equal(await pong, true);
});

test("HTTP fixture rejects malformed JSON-RPC payloads without crashing", { timeout: 10000 }, async (t) => {
  const observed = new Set();
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const parsed = parsePayload(body, observed);
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(parsed.ok ? replyTo(parsed.payload, observed) : parseErrorReply()));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  const response = await fetch(`http://127.0.0.1:${server.address().port}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{not-json",
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), parseErrorReply());
  assert.deepEqual([...observed], ["parse_error"]);
});
