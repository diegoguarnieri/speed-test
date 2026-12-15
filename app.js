(() => {
    const $ = id => document.getElementById(id);
    const button = $('startButton');
    const gauge = $('gauge');
    const status = $('status');
    const value = $('speedValue');
    const file = 'speedtest.bin';
    const format = n => n < 10 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : Math.round(n).toString();
    let running = false;

    function getDeviceType() {
        const ipad = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
        const mobile = navigator.userAgentData?.mobile || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || ipad;
        return mobile ? 'mobile' : 'desktop';
    }

    $('serverHost').textContent = location.host || 'local preview';

    function setSpeed(mbps) {
        value.innerHTML = `${format(mbps)}<span>Mbps</span>`;
        gauge.style.setProperty('--progress', `${Math.min(280, Math.max(0, mbps / 500 * 280))}deg`);
    }

    async function latencyProbe() {
        const times = [];
        for (let i = 0; i < 7; i++) {
            const start = performance.now();
            try {
                await fetch(`${file}?ping=${Date.now()}-${i}`, { method: 'HEAD', cache: 'no-store' });
                times.push(performance.now() - start);
            } catch { /* download attempt below will show a useful error */ }
        }
        times.sort((a, b) => a - b);
        const median = times.length ? times[Math.floor(times.length / 2)] : null;
        const jitter = times.length > 1 ? times.slice(1).reduce((sum, t, i) => sum + Math.abs(t - times[i]), 0) / (times.length - 1) : null;
        return { latency: median, jitter };
    }

    async function timedDownload(durationSeconds) {
        const started = performance.now();
        const durationMs = durationSeconds * 1000;
        const threadCount = 6;
        let bytes = 0;
        let requestIndex = 0;
        let stopping = false;
        const activeControllers = new Set();
        const abortTimer = setTimeout(() => {
            stopping = true;
            for (const controller of activeControllers) controller.abort();
        }, durationMs);

        async function downloadWorker() {
            while (!stopping) {
                const controller = new AbortController();
                activeControllers.add(controller);
                try {
                    const response = await fetch(`${file}?sample=${Date.now()}-${requestIndex++}`, { cache: 'no-store', signal: controller.signal });
                    if (!response.ok) throw new Error(`Test file returned HTTP ${response.status}`);
                    const reader = response.body?.getReader();
                    if (!reader) {
                        const data = await response.arrayBuffer();
                        bytes += data.byteLength;
                    } else {
                        while (true) {
                            const { done, value: chunk } = await reader.read();
                            if (done) break;
                            bytes += chunk.byteLength;
                            const elapsed = (performance.now() - started) / 1000;
                            setSpeed(bytes * 8 / Math.max(elapsed, .01) / 1e6);
                            $('progressBar').style.width = `${Math.min(99, elapsed / durationSeconds * 100)}%`;
                            await new Promise(requestAnimationFrame);
                        }
                    }
                } catch (error) {
                    if (!controller.signal.aborted) {
                        stopping = true;
                        for (const activeController of activeControllers) activeController.abort();
                        throw error;
                    }
                } finally {
                    activeControllers.delete(controller);
                }
            }
        }

        try {
            await Promise.all(Array.from({ length: threadCount }, () => downloadWorker()));
        } catch (error) {
            stopping = true;
            for (const controller of activeControllers) controller.abort();
            throw error;
        } finally {
            clearTimeout(abortTimer);
        }
        const seconds = (performance.now() - started) / 1000;
        return { bytes, seconds, threads: threadCount };
    }

    function timedUpload(durationSeconds, extended, deviceType) {
        return new Promise((resolve, reject) => {
            const mobile = deviceType === 'mobile';
            const threadCount = 6;
            const uploadBytes = (extended ? 8 : 4) * 1024 * 1024 / (mobile ? 2 : 1);
            const payloads = Array.from({ length: threadCount }, () => {
                const payload = new Uint8Array(uploadBytes);
                for (let offset = 0; offset < payload.length; offset += 65536) {
                    crypto.getRandomValues(payload.subarray(offset, Math.min(offset + 65536, payload.length)));
                }
                return payload;
            });
            const started = performance.now();
            const durationMs = durationSeconds * 1000;
            let bytes = 0;
            const activeXhrs = new Set();
            let settled = false;
            let stopping = false;
            const finish = () => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve({ bytes, seconds: (performance.now() - started) / 1000, threads: threadCount });
            };
            const fail = error => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                for (const xhr of activeXhrs) xhr.abort();
                reject(error);
            };
            const stop = () => {
                if (stopping || settled) return;
                stopping = true;
                if (activeXhrs.size === 0) {
                    finish();
                    return;
                }
                for (const xhr of Array.from(activeXhrs)) xhr.abort();
            };
            const timer = setTimeout(stop, durationMs);

            function sendNext(workerIndex) {
                if (stopping || performance.now() - started >= durationMs) {
                    stop();
                    return;
                }
                const xhr = new XMLHttpRequest();
                const payload = payloads[workerIndex];
                activeXhrs.add(xhr);
                let counted = 0;
                const countSent = loaded => {
                    const delta = Math.max(0, loaded - counted);
                    counted = Math.max(counted, loaded);
                    bytes += delta;
                    const elapsed = (performance.now() - started) / 1000;
                    const current = bytes * 8 / Math.max(elapsed, .01) / 1e6;
                    setSpeed(current);
                    $('uploadPreview').textContent = `${format(current)} Mbps`;
                    $('progressBar').style.width = `${Math.min(99, elapsed / durationSeconds * 100)}%`;
                };
                xhr.open('POST', '/upload');
                xhr.setRequestHeader('Content-Type', 'application/octet-stream');
                xhr.upload.onprogress = event => {
                    $('testMetric').textContent = 'UPLOAD SPEED';
                    status.textContent = 'MEASURING UPLOAD';
                    $('speedSub').textContent = 'Upload speed';
                    if (event.lengthComputable) countSent(event.loaded);
                };
                xhr.onerror = () => fail(new Error('Upload failed. Check the Nginx upload endpoint.'));
                xhr.onabort = () => {
                    activeXhrs.delete(xhr);
                    if (stopping && activeXhrs.size === 0) finish();
                };
                xhr.onload = () => {
                    activeXhrs.delete(xhr);
                    if (xhr.status < 200 || xhr.status >= 300) return fail(new Error(`Upload endpoint returned HTTP ${xhr.status}`));
                    countSent(payload.byteLength);
                    if (stopping) {
                        if (activeXhrs.size === 0) finish();
                    } else if (performance.now() - started >= durationMs) stop();
                    else sendNext(workerIndex);
                };
                xhr.send(payload);
            }

            for (let workerIndex = 0; workerIndex < threadCount; workerIndex++) sendNext(workerIndex);
        });
    }

    async function run() {
        if (running) return;
        running = true;
        const extended = $('extendedTest').checked;
        const deviceType = getDeviceType();
        $('extendedTest').disabled = true;
        button.disabled = true;
        button.innerHTML = 'Measuring… <span>· · ·</span>';
        $('againButton').hidden = true;
        $('progressBar').style.width = '4%';
        $('testMetric').textContent = 'DOWNLOAD SPEED';
        status.textContent = 'CHECKING LATENCY';
        value.innerHTML = `—<span>Mbps</span>`;
        const { latency, jitter } = await latencyProbe();
        if (latency != null) {
            $('latencyValue').innerHTML = `${Math.round(latency)} <small>ms</small>`;
            $('jitterValue').innerHTML = `${Math.round(jitter)} <small>ms</small>`;
        }
        status.textContent = 'MEASURING DOWNLOAD';
        try {
            const probe = await fetch(`${file}?size=${Date.now()}`, { method: 'HEAD', cache: 'no-store' });
            if (!probe.ok) throw new Error('Could not reach the test file.');
            const durationSeconds = extended ? 30 : 15;
            const download = await timedDownload(durationSeconds);
            const totalBytes = download.bytes;
            const totalSeconds = download.seconds;
            const final = totalBytes * 8 / totalSeconds / 1e6;
            setSpeed(final);
            status.textContent = 'MEASURING UPLOAD';
            $('speedSub').textContent = 'Upload speed';
            $('progressBar').style.width = '0%';
            const upload = await timedUpload(durationSeconds, extended, deviceType);
            const uploadMbps = upload.bytes * 8 / upload.seconds / 1e6;
            $('uploadPreview').textContent = `${format(uploadMbps)} Mbps`;
            setSpeed(uploadMbps);
            status.textContent = 'TEST COMPLETE';
            $('speedSub').textContent = 'Average upload speed';
            $('progressBar').style.width = '100%';
            const result = {
                download_mbps: final,
                upload_mbps: uploadMbps,
                latency_ms: latency,
                jitter_ms: jitter,
                downloaded_bytes: totalBytes,
                uploaded_bytes: upload.bytes,
                download_seconds: totalSeconds,
                upload_seconds: upload.seconds,
                extended,
                device_type: deviceType,
                download_threads: download.threads,
                upload_threads: upload.threads
            };
            status.textContent = 'SAVING RESULT';
            const saved = await saveResult(result);
            const params = new URLSearchParams({ down: format(final), up: format(uploadMbps), latency: latency == null ? '—' : Math.round(latency), jitter: jitter == null ? '—' : Math.round(jitter), bytes: totalBytes, seconds: totalSeconds.toFixed(2), downloadThreads: download.threads, upbytes: upload.bytes, upseconds: upload.seconds.toFixed(2), threads: upload.threads, host: location.host || 'local preview', saved: saved ? '1' : '0' });
            // The URL fragment stays in the browser and is not included in the HTTP request.
            location.href = `result.html#${params.toString()}`;
        } catch (error) {
            status.textContent = 'TEST COULD NOT COMPLETE';
            value.innerHTML = `—<span>Mbps</span>`;
            $('speedSub').textContent = error.message || 'Check the Nginx setup and try again.';
            $('progressBar').style.width = '0%';
        } finally {
            running = false;
            $('extendedTest').disabled = false;
            button.disabled = false;
            button.innerHTML = 'Start test <span>→</span>';
            $('againButton').hidden = false;
            $('againButton').textContent = 'Test again';
        }
    }

    async function saveResult(result) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3000);
        try {
            const response = await fetch('/api/results', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(result),
                cache: 'no-store',
                signal: controller.signal
            });
            return response.ok;
        } catch {
            return false;
        } finally {
            clearTimeout(timeout);
        }
    }

    button.addEventListener('click', run);
    $('againButton').addEventListener('click', run);
})();
