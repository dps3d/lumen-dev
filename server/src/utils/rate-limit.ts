import { HttpException, HttpStatus } from '@nestjs/common';

export class RateLimiter {
  private attempts = new Map<string, number[]>();

  constructor(
    private readonly maxAttempts: number,
    private readonly windowMs: number,
  ) {}

  assertAllowed(key: string): void {
    const now = Date.now();
    const recent = this.getRecent(key, now);
    if (recent.length >= this.maxAttempts) {
      throw new HttpException('Too many attempts, please try again later', HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  recordFailure(key: string): void {
    const now = Date.now();
    const recent = this.getRecent(key, now);
    recent.push(now);
    this.attempts.set(key, recent);
    this.pruneIfNeeded(now);
  }

  reset(key: string): void {
    this.attempts.delete(key);
  }

  private getRecent(key: string, now: number): number[] {
    const timestamps = this.attempts.get(key);
    if (!timestamps) {
      return [];
    }

    const cutoff = now - this.windowMs;
    const recent = timestamps.filter((ts) => ts > cutoff);
    if (recent.length === 0) {
      this.attempts.delete(key);
    } else if (recent.length !== timestamps.length) {
      this.attempts.set(key, recent);
    }
    return recent;
  }

  private pruneIfNeeded(now: number): void {
    if (this.attempts.size <= 10_000) {
      return;
    }

    const cutoff = now - this.windowMs;
    for (const [key, timestamps] of this.attempts) {
      if (timestamps.every((ts) => ts <= cutoff)) {
        this.attempts.delete(key);
      }
    }
  }
}
