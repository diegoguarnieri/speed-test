(() => {
    const $ = id => document.getElementById(id);
    const button = $('startButton');
    const gauge = $('gauge');
    const status = $('status');
    const value = $('speedValue');
    const file = 'speedtest.bin';
    const format = n => n < 10 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : Math.round(n).toString();
    let running = false;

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
        let bytes = 0;
        let requestIndex = 0;
        let activeController;
        const abortTimer = setTimeout(() => activeController?.abort(), durationMs);
        try {
            while (performance.now() - started < durationMs) {
                activeController = new AbortController();
                try {
                    const response = await fetch(`${file}?sample=${Date.now()}-${requestIndex++}`, { cache: 'no-store', signal: activeController.signal });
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
                    if (!activeController.signal.aborted) throw error;
                }
            }
        } finally {
            clearTimeout(abortTimer);
        }
        const seconds = (performance.now() - started) / 1000;
        return { bytes, seconds };
    }

    function timedUpload(durationSeconds, extended) {
        return new Promise((resolve, reject) => {
            const uploadBytes = (extended ? 16 : 8) * 1024 * 1024;
            const payload = new Uint8Array(uploadBytes);
            for (let offset = 0; offset < payload.length; offset += 65536) {
                crypto.getRandomValues(payload.subarray(offset, Math.min(offset + 65536, payload.length)));
            }
            const started = performance.now();
            const durationMs = durationSeconds * 1000;
            let bytes = 0;
            let activeXhr;
            let settled = false;
            const finish = () => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve({ bytes, seconds: (performance.now() - started) / 1000 });
            };
            const fail = error => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                reject(error);
            };
            const timer = setTimeout(() => activeXhr ? activeXhr.abort() : finish(), durationMs);

            function sendNext() {
                if (performance.now() - started >= durationMs) return finish();
                const xhr = new XMLHttpRequest();
                activeXhr = xhr;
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
                xhr.onabort = finish;
                xhr.onload = () => {
                    if (xhr.status < 200 || xhr.status >= 300) return fail(new Error(`Upload endpoint returned HTTP ${xhr.status}`));
                    countSent(payload.byteLength);
                    sendNext();
                };
                xhr.send(payload);
            }

            sendNext();
        });
    }

    async function run() {
        if (running) return;
        running = true;
        const extended = $('extendedTest').checked;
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
            const upload = await timedUpload(durationSeconds, extended);
            const uploadMbps = upload.bytes * 8 / upload.seconds / 1e6;
            $('uploadPreview').textContent = `${format(uploadMbps)} Mbps`;
            setSpeed(uploadMbps);
            status.textContent = 'TEST COMPLETE';
            $('speedSub').textContent = 'Average upload speed';
            $('progressBar').style.width = '100%';
            const params = new URLSearchParams({ down: format(final), up: format(uploadMbps), latency: latency == null ? '—' : Math.round(latency), jitter: jitter == null ? '—' : Math.round(jitter), bytes: totalBytes, seconds: totalSeconds.toFixed(2), upbytes: upload.bytes, upseconds: upload.seconds.toFixed(2), host: location.host || 'local preview' });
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

    button.addEventListener('click', run);
    $('againButton').addEventListener('click', run);
})();
