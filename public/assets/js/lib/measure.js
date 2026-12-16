// Latency, download and upload measurements against the serving origin.
// These functions do not touch the DOM; progress is reported via callbacks.
import { DOWNLOAD, ENDPOINTS, LATENCY, UPLOAD } from './config.js';

function cacheBust(tag) {
    return `${ENDPOINTS.testFile}?${tag}=${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function headWithTimeout(url, timeoutMs) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { method: 'HEAD', cache: 'no-store', signal: controller.signal });
    } finally {
        clearTimeout(timeout);
    }
}

// Median round trip of small HEAD requests, plus jitter as the mean difference
// between consecutive probes. Returns nulls when no probe succeeds.
export async function measureLatency({ onProbe } = {}) {
    const times = [];
    let failed = 0;
    for (let i = 0; i < LATENCY.probes; i++) {
        onProbe?.(i + 1, LATENCY.probes);
        const started = performance.now();
        try {
            const response = await headWithTimeout(cacheBust('ping'), LATENCY.probeTimeoutMs);
            if (response.ok) times.push(performance.now() - started);
        } catch {
            // Latency is optional; stop probing after repeated stalls.
            if (++failed >= LATENCY.maxFailedProbes) break;
        }
    }
    // Jitter compares probes in the order they were taken, so compute it before sorting.
    const jitter = times.length > 1
        ? times.slice(1).reduce((sum, t, i) => sum + Math.abs(t - times[i]), 0) / (times.length - 1)
        : null;
    const sorted = [...times].sort((a, b) => a - b);
    const latency = sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
    return { latency, jitter };
}

export async function checkTestFile() {
    let response;
    try {
        response = await headWithTimeout(cacheBust('size'), DOWNLOAD.fileCheckTimeoutMs);
    } catch {
        throw new Error('The server did not respond to the test-file check.');
    }
    if (!response.ok) throw new Error('Could not reach the test file.');
}

// Downloads the test file on parallel streams until the deadline.
export async function measureDownload({ durationSeconds, onBytes }) {
    const started = performance.now();
    const streams = DOWNLOAD.streams;
    const active = new Set();
    let bytes = 0;
    let stopping = false;
    const stopAll = () => {
        stopping = true;
        for (const controller of active) controller.abort();
    };
    const deadline = setTimeout(stopAll, durationSeconds * 1000);
    const count = n => {
        bytes += n;
        onBytes?.(n);
    };

    async function worker() {
        while (!stopping) {
            const controller = new AbortController();
            active.add(controller);
            let reader;
            // Cancel the body stream explicitly; some mobile WebKit builds otherwise keep
            // the connection busy after abort and delay the upload phase.
            controller.signal.addEventListener('abort', () => reader?.cancel().catch(() => {}), { once: true });
            try {
                const response = await fetch(cacheBust('sample'), { cache: 'no-store', signal: controller.signal });
                if (!response.ok) throw new Error(`Test file returned HTTP ${response.status}`);
                reader = response.body?.getReader();
                if (!reader) {
                    count((await response.arrayBuffer()).byteLength);
                    continue;
                }
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    count(value.byteLength);
                }
            } catch (error) {
                if (!controller.signal.aborted) {
                    stopAll();
                    throw error;
                }
            } finally {
                active.delete(controller);
            }
        }
    }

    try {
        await Promise.all(Array.from({ length: streams }, worker));
    } finally {
        clearTimeout(deadline);
        stopAll();
    }
    return { bytes, seconds: (performance.now() - started) / 1000, streams };
}

function randomPayload(size) {
    const payload = new Uint8Array(size);
    // getRandomValues fills at most 64 KiB per call.
    for (let offset = 0; offset < size; offset += 65536) {
        crypto.getRandomValues(payload.subarray(offset, Math.min(offset + 65536, size)));
    }
    return new Blob([payload], { type: 'application/octet-stream' });
}

// Uploads random bytes on parallel streams until the deadline. Only requests the
// server confirms count toward the returned total.
export function measureUpload({ durationSeconds, extended, deviceType, onBytes }) {
    const streams = UPLOAD.streams[deviceType];
    const size = UPLOAD.payloadBytes[deviceType][extended ? 'extended' : 'standard'];
    // iOS WebKit reports the whole body as sent once buffered, then goes quiet until
    // the response. On mobile, count live bytes only when a request completes.
    const useProgressEvents = deviceType !== 'mobile';
    const payloads = Array.from({ length: streams }, () => randomPayload(size));

    return new Promise((resolve, reject) => {
        const started = performance.now();
        const durationMs = durationSeconds * 1000;
        const active = new Set();
        let bytes = 0;
        let settled = false;
        let stopping = false;
        let stoppedAt = 0;
        let drainTimer;

        const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(deadline);
            clearTimeout(drainTimer);
            resolve({ bytes, seconds: ((stoppedAt || performance.now()) - started) / 1000, streams });
        };
        const fail = error => {
            if (settled) return;
            settled = true;
            clearTimeout(deadline);
            clearTimeout(drainTimer);
            for (const xhr of active) xhr.abort();
            reject(error);
        };
        const stop = () => {
            if (stopping || settled) return;
            stopping = true;
            stoppedAt = performance.now();
            if (active.size === 0) return finish();
            drainTimer = setTimeout(() => {
                for (const xhr of Array.from(active)) xhr.abort();
                setTimeout(finish, 250);
            }, UPLOAD.drainTimeoutMs);
        };
        const deadline = setTimeout(stop, durationMs);

        function send(index) {
            if (stopping || performance.now() - started >= durationMs) return stop();
            const payload = payloads[index];
            const xhr = new XMLHttpRequest();
            let counted = 0;
            const countTo = loaded => {
                const delta = loaded - counted;
                if (delta > 0) {
                    counted = loaded;
                    onBytes?.(delta);
                }
            };
            active.add(xhr);
            xhr.open('POST', ENDPOINTS.upload);
            xhr.setRequestHeader('Content-Type', 'application/octet-stream');
            if (useProgressEvents) xhr.upload.onprogress = event => countTo(event.loaded);
            xhr.onerror = () => fail(new Error('Upload failed. Check the Nginx upload endpoint.'));
            xhr.ontimeout = () => fail(new Error('Upload timed out before the server confirmed the request.'));
            xhr.onabort = () => {
                active.delete(xhr);
                if (stopping && active.size === 0) finish();
            };
            xhr.onload = () => {
                active.delete(xhr);
                if (xhr.status < 200 || xhr.status >= 300) {
                    fail(new Error(`Upload endpoint returned HTTP ${xhr.status}`));
                    return;
                }
                bytes += payload.size;
                countTo(payload.size);
                if (stopping) {
                    if (active.size === 0) finish();
                } else {
                    send(index);
                }
            };
            xhr.send(payload);
        }

        for (let index = 0; index < streams; index++) send(index);
    });
}
