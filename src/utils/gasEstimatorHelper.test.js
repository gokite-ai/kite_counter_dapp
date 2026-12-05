import assert from "node:assert/strict";
import test from "node:test";
import { estimateEip1559Gas } from "./gasEstimatorHelper.ts";

test("default tip, buffer and gas units remain compatible", () => {
  assert.deepEqual(estimateEip1559Gas({ baseFeePerGas: 100n }), {
    maxFeePerGas: 1500000115n,
    maxPriorityFeePerGas: 1500000000n,
    suggestedGasLimit: 60000n,
    formattedMaxGwei: "1.5000",
  });
});

test("explicit zero priority fee is retained", () => {
  const result = estimateEip1559Gas({ baseFeePerGas: 100n, maxPriorityFeePerGas: 0n });
  assert.equal(result.maxPriorityFeePerGas, 0n);
  assert.equal(result.maxFeePerGas, 115n);
});

test("decimal buffer does not add a floating-point rounding wei", () => {
  const result = estimateEip1559Gas({ baseFeePerGas: 100n, maxPriorityFeePerGas: 17n, bufferMultiplier: 1.1 });
  assert.equal(result.maxFeePerGas, 127n);
});

test("base fee above the safe Number range keeps every wei", () => {
  const result = estimateEip1559Gas({ baseFeePerGas: 9007199254740993n, maxPriorityFeePerGas: 7n, bufferMultiplier: 1 });
  assert.equal(result.maxFeePerGas, 9007199254741000n);
  const large = (1n << 200n) + 17n;
  // 独立的3/2整数上取整作为已知数学结果，不经浮点数计算预期值。
  assert.equal(estimateEip1559Gas({ baseFeePerGas: large, maxPriorityFeePerGas: 7n, bufferMultiplier: 1.5 }).maxFeePerGas, (large * 3n + 1n) / 2n + 7n);
});

test("gas units above the safe Number range round the twenty percent buffer up", () => {
  const result = estimateEip1559Gas({ baseFeePerGas: 1n, maxPriorityFeePerGas: 7n, bufferMultiplier: 1 }, 9007199254740993n);
  assert.equal(result.suggestedGasLimit, 10808639105689192n);
});

test("large gwei display retains the decimal digits and four-place rounding", () => {
  const result = estimateEip1559Gas({ baseFeePerGas: 9007199254740993123456788n, maxPriorityFeePerGas: 1n, bufferMultiplier: 1 });
  assert.equal(result.formattedMaxGwei, "9007199254740993.1235");
});

test("gwei display handles below-half, half and decimal carry boundaries", () => {
  for (const [amount, expected] of [[49999n, "0.0000"], [50000n, "0.0001"], [999950000n, "1.0000"]]) {
    assert.equal(estimateEip1559Gas({ baseFeePerGas: amount - 1n, maxPriorityFeePerGas: 1n, bufferMultiplier: 1 }).formattedMaxGwei, expected);
  }
});

test("positive scientific-notation multipliers remain supported", () => {
  assert.equal(estimateEip1559Gas({ baseFeePerGas: 100000001n, maxPriorityFeePerGas: 7n, bufferMultiplier: 1e-7 }).maxFeePerGas, 18n);
  assert.equal(estimateEip1559Gas({ baseFeePerGas: 1n, maxPriorityFeePerGas: 7n, bufferMultiplier: 1e21 }).maxFeePerGas, 1000000000000000000007n);
});

test("invalid buffer factors cannot silently fall back to the default", () => {
  for (const bufferMultiplier of [NaN, Infinity, -Infinity, 0, -1]) {
    assert.throws(() => estimateEip1559Gas({ baseFeePerGas: 100n, bufferMultiplier }));
  }
});

test("negative or non-bigint fee and gas inputs are rejected", () => {
  for (const [input, units] of [
    [{ baseFeePerGas: -1n }, 50000n],
    [{ baseFeePerGas: 100n, maxPriorityFeePerGas: -1n }, 50000n],
    [{ baseFeePerGas: 100n }, -1n],
    [{ baseFeePerGas: 100 }, 50000n],
    [{ baseFeePerGas: 100n }, 50000],
  ]) assert.throws(() => estimateEip1559Gas(input, units));
});

test("estimation does not mutate caller input and preserves zero gas units", () => {
  const input = Object.freeze({ baseFeePerGas: 100n, maxPriorityFeePerGas: 3n, bufferMultiplier: 2 });
  const result = estimateEip1559Gas(input, 0n);
  assert.equal(result.maxFeePerGas, 203n);
  assert.equal(result.suggestedGasLimit, 0n);
  assert.deepEqual(input, { baseFeePerGas: 100n, maxPriorityFeePerGas: 3n, bufferMultiplier: 2 });
});
