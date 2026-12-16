import { toMbps } from './format.js';

// Turns a running byte count into a live speed, sampled on a fixed interval.
// Timing uses performance.now(), so a throttled timer only lowers the sample
// rate; it never inflates the speed or the elapsed time.
export class RateSampler {
    constructor({ intervalMs, windowSeconds, onSample }) {
        this.intervalMs = intervalMs;
        this.windowMs = windowSeconds * 1000;
        this.onSample = onSample;
        this.bytes = 0;
        this.timer = undefined;
    }

    add(count) {
        if (count > 0) this.bytes += count;
    }

    start() {
        this.stop();
        this.bytes = 0;
        this.startedAt = performance.now();
        this.history = [{ at: this.startedAt, bytes: 0 }];
        this.timer = setInterval(() => this.sample(), this.intervalMs);
    }

    sample() {
        const now = performance.now();
        this.history.push({ at: now, bytes: this.bytes });
        // Use the newest entry that is about one window old as the baseline.
        const minimumAge = this.windowMs - this.intervalMs / 2;
        while (this.history.length > 2 && now - this.history[1].at >= minimumAge) this.history.shift();
        const base = this.history[0];
        const mbps = toMbps(this.bytes - base.bytes, Math.max(0.01, (now - base.at) / 1000));
        this.onSample({ elapsedSeconds: (now - this.startedAt) / 1000, mbps });
    }

    stop() {
        clearInterval(this.timer);
        this.timer = undefined;
    }
}
