export interface GasEstimateInput {
  baseFeePerGas: bigint;
  maxPriorityFeePerGas?: bigint;
  bufferMultiplier?: number;
}

export interface GasEstimateOutput {
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  suggestedGasLimit: bigint;
  formattedMaxGwei: string;
}

// 数字乘数按其十进制文本解释；金额不转成Number，避免1.1的浮点误差多算一wei。
function multiplyCeil(value: bigint, multiplier: number): bigint {
  const [coefficient = '0', exponent = '0'] = multiplier.toString().split('e');
  const [whole = '0', fraction = ''] = coefficient.split('.');
  const numerator = BigInt(whole + fraction);
  const scale = fraction.length - Number(exponent);
  if (scale <= 0) return value * numerator * 10n ** BigInt(-scale);
  const denominator = 10n ** BigInt(scale);
  return (value * numerator + denominator - 1n) / denominator;
}

function validateGasEstimateInputs(
  baseFee: bigint,
  priorityFee: bigint,
  estimatedUnits: bigint,
  multiplier: number
): void {
  if (typeof baseFee !== 'bigint' || baseFee < 0n ||
      typeof priorityFee !== 'bigint' || priorityFee < 0n ||
      typeof estimatedUnits !== 'bigint' || estimatedUnits < 0n) {
    throw new RangeError('Gas fees and units must be nonnegative bigints');
  }
  if (!Number.isFinite(multiplier) || multiplier <= 0) {
    throw new RangeError('Gas buffer multiplier must be finite and positive');
  }
}

export function estimateEip1559Gas(
  input: GasEstimateInput,
  estimatedUnits: bigint = BigInt(50000)
): GasEstimateOutput {
  // 每个输入只读取一次；零小费是明确配置，不能被默认值覆盖。
  const baseFee = input.baseFeePerGas;
  const priorityFee = input.maxPriorityFeePerGas ?? 1500000000n;
  const multiplier = input.bufferMultiplier ?? 1.15;
  validateGasEstimateInputs(baseFee, priorityFee, estimatedUnits, multiplier);

  const bufferedBase = multiplyCeil(baseFee, multiplier);
  const maxFee = bufferedBase + priorityFee;
  const gasLimit = (estimatedUnits * 6n + 4n) / 5n;

  // 四位Gwei小数对应100000wei，非负整数在半刻度处向上舍入，不经浮点显示。
  const roundedGwei = (maxFee + 50000n) / 100000n;
  const formattedMaxGwei = `${roundedGwei / 10000n}.${(roundedGwei % 10000n).toString().padStart(4, '0')}`;

  return {
    maxFeePerGas: maxFee,
    maxPriorityFeePerGas: priorityFee,
    suggestedGasLimit: gasLimit,
    formattedMaxGwei,
  };
}

export default estimateEip1559Gas;
