import { MODES_META, type PracticeMode } from '@/core/domain/practice';
import type { TimerPreset } from '@/core/domain/settings';

export class PracticeTimer {
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private remaining = 0;
  private duration = 0;
  private startedAt = 0;
  private running = false;

  getDurationForMode(mode: PracticeMode, preset: TimerPreset): number {
    if (preset === 'relaxed') return 0;
    if (preset === 'fast') return 15;
    return MODES_META[mode]?.defaultSec || 30;
  }

  start(
    seconds: number,
    onTick: (remaining: number | null, percent: number) => void,
    onTimeout: () => void
  ): void {
    this.stop();
    this.duration = seconds;
    this.remaining = seconds;
    this.startedAt = performance.now();
    this.running = true;

    if (seconds <= 0) {
      onTick(null, 100);
      return;
    }

    onTick(this.remaining, 100);
    this.intervalId = setInterval(() => {
      if (!this.running) return;
      const elapsed = (performance.now() - this.startedAt) / 1000;
      this.remaining = Math.max(0, this.duration - elapsed);
      onTick(this.remaining, (this.remaining / this.duration) * 100);
      if (this.remaining <= 0) {
        this.stop();
        onTimeout();
      }
    }, 100);
  }

  stop(): number {
    this.running = false;
    if (this.intervalId !== null) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    return this.startedAt ? performance.now() - this.startedAt : 0;
  }
}

export const practiceTimer = new PracticeTimer();
