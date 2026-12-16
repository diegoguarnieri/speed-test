export function formatMbps(mbps) {
    if (mbps < 10) return mbps.toFixed(2);
    if (mbps < 100) return mbps.toFixed(1);
    return Math.round(mbps).toString();
}

export function formatMiB(bytes) {
    return Number.isFinite(bytes) ? `${(bytes / 1048576).toFixed(1)} MiB` : '—';
}

export function toMbps(bytes, seconds) {
    return seconds > 0 ? bytes * 8 / seconds / 1e6 : 0;
}
