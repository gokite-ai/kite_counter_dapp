import { useState, useCallback, useMemo } from 'react';

export interface BatchStep {
  id: string;
  action: 'increment' | 'decrement' | 'reset';
  delta: number;
}

export interface SimulationResult {
  projectedCount: number;
  estimatedGasUnits: number;
  isValid: boolean;
  warnings: string[];
}

/** 本地number预览只支持非负安全整数；固定Gas启发值不代表RPC执行或链上成功。 */
export function useBatchCounterSimulation(initialCount: number = 0) {
  const [steps, setSteps] = useState<BatchStep[]>([]);

  const addStep = useCallback((action: 'increment' | 'decrement' | 'reset', delta: number = 1) => {
    const newStep: BatchStep = {
      id: `step-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      action,
      // 保留原有有限数取整/最小步长；非有限输入交给模拟器报警，不能把-Infinity钳成1。
      delta: Number.isFinite(delta) ? Math.max(1, Math.floor(delta)) : delta,
    };
    setSteps((prev) => [...prev, newStep]);
  }, []);

  const clearSteps = useCallback(() => setSteps([]), []);

  const simulation = useMemo<SimulationResult>(() => {
    const validInitial = isNonNegativeSafeInteger(initialCount);
    let projected = validInitial ? initialCount : 0;
    let gas = 21000;
    const warnings: string[] = validInitial ? [] : ['Initial count must be a non-negative safe integer'];

    for (const step of steps) {
      gas += 15000;
      // reset不使用delta，保持旧语义；先前无效步骤的报警仍保留，不能被reset洗成有效批次。
      if (step.action === 'reset') {
        projected = 0;
        gas += 5000;
        continue;
      }
      if (!isPositiveSafeInteger(step.delta)) {
        warnings.push(`Step ${step.id} requires a positive safe integer delta`);
        continue;
      }
      if (step.action === 'increment') {
        const next = projected + step.delta;
        if (!Number.isSafeInteger(next)) {
          // 不发布已丢失精度的值；无效结果仅保留最后可表示的部分预览。
          warnings.push(`Step ${step.id} exceeds the safe integer preview range`);
          continue;
        }
        projected = next;
      } else if (step.action === 'decrement') {
        if (projected - step.delta < 0) {
          warnings.push(`Step ${step.id} causes underflow below zero`);
        }
        projected = Math.max(0, projected - step.delta);
      }
    }

    return {
      projectedCount: projected,
      estimatedGasUnits: gas,
      isValid: warnings.length === 0,
      warnings,
    };
  }, [initialCount, steps]);

  return {
    steps,
    addStep,
    clearSteps,
    simulation,
  };
}

function isNonNegativeSafeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function isPositiveSafeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 1;
}

export default useBatchCounterSimulation;
