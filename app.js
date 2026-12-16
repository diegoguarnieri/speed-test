(() => {
    const $ = id => document.getElementById(id);
    const button = $('startButton');
    const gauge = $('gauge');
    const status = $('status');
    const value = $('speedValue');
    const file = 'speedtest.bin';
    const format = n => n < 10 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : Math.round(n).toString();
    let running = false;
    let phaseBytes = 0;
    let sampleTimer;
    let sampleStarted = 0;
    let sampleDuration = 15;
    let sampleWindowSeconds = 0.3;
    let byteHistory = [];
    let chartSamples = [];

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

    function recordBytes(count) {
        if (count > 0) phaseBytes += count;
    }

    function drawChart() {
        const width = 300;
        const height = 66;
        const max = Math.max(10, ...chartSamples.map(sample => sample.speed)) * 1.12;
        const points = chartSamples.map(sample => {
            const x = Math.min(width, sample.elapsed / sampleDuration * width);
            const y = height - Math.min(height, sample.speed / max * height);
            return [x, y];
        });
        const line = points.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
        const lastX = points.length ? points[points.length - 1][0] : 0;
        $('chartLine').setAttribute('d', line);
        $('chartArea').setAttribute('d', points.length ? `${line} L${lastX.toFixed(1)} ${height} L0 ${height} Z` : '');
    }

    // windowSeconds smooths the live rate. Mobile uploads count bytes only when a
    // request completes, so they use a wider window to avoid a jagged 0/peak chart.
    function startSpeedSampling(label, durationSeconds, windowSeconds = 0.3) {
        clearInterval(sampleTimer);
        phaseBytes = 0;
        chartSamples = [];
        sampleStarted = performance.now();
        byteHistory = [{ at: sampleStarted, bytes: 0 }];
        sampleWindowSeconds = windowSeconds;
        sampleDuration = durationSeconds;
        chartSamples.push({ elapsed: 0, speed: 0 });
        $('liveChart').hidden = false;
        $('chartLabel').textContent = label;
        $('chartDuration').textContent = `${durationSeconds} s`;
        $('chartCurrent').textContent = '0 Mbps';
        $('chartLine').setAttribute('d', '');
        $('chartArea').setAttribute('d', '');
        sampleTimer = setInterval(() => {
            const now = performance.now();
            const elapsed = Math.max(0.5, (now - sampleStarted) / 1000);
            byteHistory.push({ at: now, bytes: phaseBytes });
            // Keep the newest entry at least one window old as the rate baseline.
            while (byteHistory.length > 2 && now - byteHistory[1].at >= sampleWindowSeconds * 1000 - 150) byteHistory.shift();
            const base = byteHistory[0];
            const sampleSeconds = Math.max(0.01, (now - base.at) / 1000);
            const instantMbps = (phaseBytes - base.bytes) * 8 / sampleSeconds / 1e6;
            chartSamples.push({ elapsed: (now - sampleStarted) / 1000, speed: instantMbps });
            if (chartSamples.length > Math.ceil(sampleDuration / 0.3) + 1) chartSamples.shift();
            setSpeed(instantMbps);
            $('chartCurrent').textContent = `${format(instantMbps)} Mbps`;
            if (label === 'UPLOAD SPEED') $('uploadPreview').textContent = `${format(instantMbps)} Mbps`;
            $('progressBar').style.width = `${Math.min(99, elapsed / sampleDuration * 100)}%`;
            drawChart();
        }, 300);
    }

    function stopSpeedSampling() {
        clearInterval(sampleTimer);
        sampleTimer = undefined;
    }

    async function latencyProbe() {
        const times = [];
        let failedProbes = 0;
        for (let i = 0; i < 5; i++) {
            status.textContent = `CHECKING LATENCY ${i + 1}/5`;
            const start = performance.now();
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 750);
            try {
                const response = await fetch(`${file}?ping=${Date.now()}-${i}`, {
                    method: 'HEAD',
                    cache: 'no-store',
                    signal: controller.signal
                });
                if (!response.ok) continue;
                times.push(performance.now() - start);
            } catch {
                // Latency is optional; continue to the download check if this probe stalls.
                failedProbes++;
                if (failedProbes >= 2) break;
            } finally {
                clearTimeout(timeout);
            }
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
                let reader;
                // Some mobile WebKit builds keep a body stream open after abort; cancel it
                // explicitly so the connection is released before the upload phase.
                controller.signal.addEventListener('abort', () => reader?.cancel().catch(() => {}), { once: true });
                try {
                    const response = await fetch(`${file}?sample=${Date.now()}-${requestIndex++}`, { cache: 'no-store', signal: controller.signal });
                    if (!response.ok) throw new Error(`Test file returned HTTP ${response.status}`);
                    reader = response.body?.getReader();
                    if (!reader) {
                        const data = await response.arrayBuffer();
                        bytes += data.byteLength;
                        recordBytes(data.byteLength);
                    } else {
                        while (true) {
                            const { done, value: chunk } = await reader.read();
                            if (done) break;
                            bytes += chunk.byteLength;
                            recordBytes(chunk.byteLength);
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
            const threadCount = mobile ? 3 : 6;
            // Mobile requests are smaller so completed requests arrive often enough
            // to drive the live chart.
            const uploadBytes = (extended ? 8 : 4) * 1024 * 1024 / (mobile ? 4 : 1);
            // iOS WebKit reports the whole body as sent as soon as it is buffered, then
            // goes quiet until the response. On mobile, count bytes only on completion.
            const useProgress = !mobile;
            const payloads = Array.from({ length: threadCount }, () => {
                const payload = new Uint8Array(uploadBytes);
                for (let offset = 0; offset < payload.length; offset += 65536) {
                    crypto.getRandomValues(payload.subarray(offset, Math.min(offset + 65536, payload.length)));
                }
                return new Blob([payload], { type: 'application/octet-stream' });
            });
            const started = performance.now();
            const durationMs = durationSeconds * 1000;
            let bytes = 0;
            const activeXhrs = new Set();
            let settled = false;
            let stopping = false;
            let stoppedAt = 0;
            let stopFallback;
            const finish = () => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                clearTimeout(stopFallback);
                resolve({ bytes, seconds: ((stoppedAt || performance.now()) - started) / 1000, threads: threadCount });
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
                stoppedAt = performance.now();
                if (activeXhrs.size === 0) {
                    finish();
                    return;
                }
                stopFallback = setTimeout(() => {
                    for (const xhr of Array.from(activeXhrs)) xhr.abort();
                    setTimeout(finish, 250);
                }, 5000);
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
                    recordBytes(delta);
                };
                xhr.open('POST', '/upload');
                xhr.setRequestHeader('Content-Type', 'application/octet-stream');
                if (useProgress) xhr.upload.onprogress = event => countSent(event.loaded);
                xhr.onerror = () => fail(new Error('Upload failed. Check the Nginx upload endpoint.'));
                xhr.ontimeout = () => fail(new Error('Upload timed out before the server confirmed the request.'));
                xhr.onabort = () => {
                    activeXhrs.delete(xhr);
                    if (stopping && activeXhrs.size === 0) finish();
                };
                xhr.onload = () => {
                    activeXhrs.delete(xhr);
                    if (xhr.status < 200 || xhr.status >= 300) return fail(new Error(`Upload endpoint returned HTTP ${xhr.status}`));
                    bytes += payload.size;
                    countSent(payload.size);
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
        button.innerHTML = 'Measuring...';
        $('againButton').hidden = true;
        $('progressBar').style.width = '4%';
        $('liveChart').hidden = true;
        $('testMetric').textContent = 'DOWNLOAD SPEED';
        status.textContent = 'CHECKING LATENCY';
        value.innerHTML = `—<span>Mbps</span>`;
        try {
            const { latency, jitter } = await latencyProbe();
            if (latency != null) {
                $('latencyValue').innerHTML = `${Math.round(latency)} <small>ms</small>`;
                $('jitterValue').innerHTML = `${Math.round(jitter)} <small>ms</small>`;
            }
            status.textContent = 'MEASURING DOWNLOAD';
            const probeController = new AbortController();
            const probeTimeout = setTimeout(() => probeController.abort(), 4000);
            let probe;
            try {
                probe = await fetch(`${file}?size=${Date.now()}`, {
                    method: 'HEAD',
                    cache: 'no-store',
                    signal: probeController.signal
                });
            } catch {
                throw new Error('The server did not respond to the test-file check.');
            } finally {
                clearTimeout(probeTimeout);
            }
            if (!probe.ok) throw new Error('Could not reach the test file.');
            const durationSeconds = extended ? 30 : 15;
            startSpeedSampling('DOWNLOAD SPEED', durationSeconds);
            const download = await timedDownload(durationSeconds);
            stopSpeedSampling();
            // Give the browser a moment to close download connections before uploading.
            await new Promise(resolve => setTimeout(resolve, 300));
            const totalBytes = download.bytes;
            const totalSeconds = download.seconds;
            const final = totalBytes * 8 / totalSeconds / 1e6;
            setSpeed(final);
            $('testMetric').textContent = 'UPLOAD SPEED';
            status.textContent = 'MEASURING UPLOAD';
            $('speedSub').textContent = 'Upload speed';
            $('progressBar').style.width = '0%';
            startSpeedSampling('UPLOAD SPEED', durationSeconds, deviceType === 'mobile' ? 1.5 : 0.3);
            const upload = await timedUpload(durationSeconds, extended, deviceType);
            stopSpeedSampling();
            if (upload.bytes === 0) throw new Error('No upload request finished. The upload may be blocked or too slow to measure.');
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
            const params = new URLSearchParams({ down: final.toFixed(2), up: uploadMbps.toFixed(2), latency: latency == null ? '—' : Math.round(latency), jitter: jitter == null ? '—' : Math.round(jitter), bytes: totalBytes, seconds: totalSeconds.toFixed(2), downloadThreads: download.threads, upbytes: upload.bytes, upseconds: upload.seconds.toFixed(2), threads: upload.threads, host: location.host || 'local preview', saved: saved ? '1' : '0' });
            // The URL fragment stays in the browser and is not included in the HTTP request.
            location.href = `result.html#${params.toString()}`;
        } catch (error) {
            stopSpeedSampling();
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
