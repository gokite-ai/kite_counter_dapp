// 一个页面复用一个上下文；每次链上确认只创建短音节点，不累积系统音频资源。
let audioContext: AudioContext | undefined;
const pendingTones = new WeakMap<AudioContext, { frequency: number; duration: number; attempts: number }>();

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
    if (!audioContext || audioContext.state === 'closed') {
      const AudioCtx = window.AudioContext ||
        (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      audioContext = new AudioCtx();
    }
    const ctx = audioContext;
    if (ctx.state !== 'running') {
      // 每次确认仍可尝试恢复，但同一批恢复只播放最近的一次提示音。
      const tone = pendingTones.get(ctx) ?? { frequency, duration, attempts: 0 };
      tone.frequency = frequency;
      tone.duration = duration;
      tone.attempts++;
      pendingTones.set(ctx, tone);

      const settle = (resumed: boolean) => {
        if (pendingTones.get(ctx) !== tone) return;
        tone.attempts--;
        if (resumed && ctx === audioContext && ctx.state === 'running') {
          pendingTones.delete(ctx);
          playTone(ctx, tone.frequency, tone.duration);
        } else if (tone.attempts === 0) {
          pendingTones.delete(ctx);
        }
      };
      try {
        void ctx.resume().then(() => settle(true)).catch(() => settle(false));
      } catch {
        settle(false);
      }
      return;
    }
    pendingTones.delete(ctx);
    playTone(ctx, frequency, duration);
  } catch {
    // 浏览器不支持音频或上下文不可用时保持原有的非阻塞行为。
  }
}
