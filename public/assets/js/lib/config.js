// Test parameters. If you change sizes, durations or paths, also update
// deploy/nginx/speed-test-site.conf and README.md (see AGENTS.md).

export const ENDPOINTS = Object.freeze({
    testFile: 'speedtest.bin',
    upload: '/upload',
    results: '/api/results'
});

export const DURATION_SECONDS = Object.freeze({ standard: 15, extended: 30 });

export const LATENCY = Object.freeze({
    probes: 5,
    probeTimeoutMs: 750,
    maxFailedProbes: 2
});

export const DOWNLOAD = Object.freeze({
    streams: 6,
    fileCheckTimeoutMs: 4000
});

const MiB = 1024 * 1024;

export const UPLOAD = Object.freeze({
    streams: { desktop: 6, mobile: 3 },
    // Bytes per request. Nginx accepts up to 16 MiB; the largest payload is 8 MiB.
    payloadBytes: {
        desktop: { standard: 4 * MiB, extended: 8 * MiB },
        mobile: { standard: 1 * MiB, extended: 2 * MiB }
    },
    // Requests still in flight at the deadline may finish within this grace period.
    drainTimeoutMs: 5000
});

export const SAMPLING = Object.freeze({
    intervalMs: 300,
    // Mobile uploads count bytes only on completion, so they average over a wider window.
    windowSeconds: { default: 0.3, mobileUpload: 1.5 }
});

export const GAUGE_FULL_SCALE_MBPS = 500;
export const PHASE_GAP_MS = 300;
export const SAVE_TIMEOUT_MS = 3000;
export const RESULTS_PAGE_SIZE = 25;
