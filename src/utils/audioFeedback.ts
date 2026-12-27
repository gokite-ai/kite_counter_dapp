// 一个页面复用一个上下文；每次链上确认只创建短音节点，不累积系统音频资源。
let audioContext: AudioContext | undefined;

function getAudioContext(): AudioContext | undefined {
  if (!audioContext || audioContext.state === 'closed') {
    const AudioCtx = window.AudioContext ||
      (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return undefined;
    audioContext = new AudioCtx();
  }
  return audioContext;
}

function playTone(ctx: AudioContext, frequency: number, duration: number): void {
  let osc: OscillatorNode | undefined;
  let gain: GainNode | undefined;
  const release = () => {
    osc?.disconnect();
    gain?.disconnect();
  };
  try {
    osc = ctx.createOscillator();
    gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequency, ctx.currentTime);

    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.onended = release;
    osc.start();
    osc.stop(ctx.currentTime + duration);
  } catch {
    // 部分初始化或调度失败也要释放节点，提示音故障不能影响已确认的交易。
    try { osc?.stop(); } catch { /* 节点可能尚未启动或已停止。 */ }
    release();
  }
}

export function playCounterClick(frequency = 587.33, duration = 0.08): void {
  if (typeof window === 'undefined') return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state !== 'running') {
      // 自动播放被阻止时不提前积累振荡器；恢复失败保持静默，不产生未处理的 Promise。
      void ctx.resume().then(() => {
        if (ctx.state === 'running') playTone(ctx, frequency, duration);
      }).catch(() => {});
      return;
    }
    playTone(ctx, frequency, duration);
  } catch {
    // 浏览器不支持音频或上下文不可用时保持原有的非阻塞行为。
  }
}
