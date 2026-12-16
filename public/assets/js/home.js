// Speed test page: wires the measurement engine to the gauge, chart and controls.
import { saveResult } from './lib/api.js';
import { LiveChart } from './lib/chart.js';
import { DURATION_SECONDS, GAUGE_FULL_SCALE_MBPS, PHASE_GAP_MS, SAMPLING } from './lib/config.js';
import { collectClientInfo, getDeviceType } from './lib/device.js';
import { formatMbps, toMbps } from './lib/format.js';
import { checkTestFile, measureDownload, measureLatency, measureUpload } from './lib/measure.js';
import { RateSampler } from './lib/sampler.js';

const $ = id => document.getElementById(id);
const ui = {
    startButton: $('startButton'),
    againButton: $('againButton'),
    extended: $('extendedTest'),
    gauge: $('gauge'),
    status: $('status'),
    value: $('speedValue'),
    sub: $('speedSub'),
    metric: $('testMetric'),
    progress: $('progressBar'),
    latency: $('latencyValue'),
    jitter: $('jitterValue'),
    uploadPreview: $('uploadPreview'),
    chart: $('liveChart'),
    chartLabel: $('chartLabel'),
    chartCurrent: $('chartCurrent'),
    chartDuration: $('chartDuration')
};
const chart = new LiveChart({ line: $('chartLine'), area: $('chartArea') });
let running = false;

function showSpeed(mbps) {
    ui.value.innerHTML = `${formatMbps(mbps)}<span>Mbps</span>`;
    const degrees = Math.min(280, Math.max(0, mbps / GAUGE_FULL_SCALE_MBPS * 280));
    ui.gauge.style.setProperty('--progress', `${degrees}deg`);
}

function showEmptySpeed() {
    ui.value.innerHTML = '—<span>Mbps</span>';
    ui.gauge.style.setProperty('--progress', '0deg');
}

function showMs(element, ms) {
    element.innerHTML = `${Math.round(ms)} <small>ms</small>`;
}

function setProgress(percent) {
    ui.progress.style.width = `${percent}%`;
}

// Runs one direction of the test with live sampling into the gauge and chart.
async function runPhase({ label, durationSeconds, windowSeconds, onLive, measure }) {
    ui.chart.hidden = false;
    ui.chartLabel.textContent = label;
    ui.chartDuration.textContent = `${durationSeconds} s`;
    ui.chartCurrent.textContent = '0 Mbps';
    chart.reset(durationSeconds);
    const sampler = new RateSampler({
        intervalMs: SAMPLING.intervalMs,
        windowSeconds,
        onSample: ({ elapsedSeconds, mbps }) => {
            chart.push({ elapsedSeconds, mbps });
            showSpeed(mbps);
            ui.chartCurrent.textContent = `${formatMbps(mbps)} Mbps`;
            onLive?.(mbps);
            setProgress(Math.min(99, Math.max(0.5, elapsedSeconds) / durationSeconds * 100));
        }
    });
    sampler.start();
    try {
        return await measure(count => sampler.add(count));
    } finally {
        sampler.stop();
    }
}

function setRunning(isRunning) {
    running = isRunning;
    ui.extended.disabled = isRunning;
    ui.startButton.disabled = isRunning;
    ui.startButton.innerHTML = isRunning ? 'Measuring...' : 'Start Test <span>→</span>';
    ui.againButton.hidden = isRunning;
}

async function run() {
    if (running) return;
    setRunning(true);
    const extended = ui.extended.checked;
    const deviceType = getDeviceType();
    const durationSeconds = extended ? DURATION_SECONDS.extended : DURATION_SECONDS.standard;

    setProgress(4);
    ui.chart.hidden = true;
    ui.metric.textContent = 'DOWNLOAD SPEED';
    ui.status.textContent = 'CHECKING LATENCY';
    ui.sub.textContent = 'Your download speed';
    showEmptySpeed();

    try {
        const { latency, jitter } = await measureLatency({
            onProbe: (index, total) => { ui.status.textContent = `CHECKING LATENCY ${index}/${total}`; }
        });
        if (latency != null) showMs(ui.latency, latency);
        if (jitter != null) showMs(ui.jitter, jitter);

        ui.status.textContent = 'MEASURING DOWNLOAD';
        await checkTestFile();
        const download = await runPhase({
            label: 'DOWNLOAD SPEED',
            durationSeconds,
            windowSeconds: SAMPLING.windowSeconds.default,
            measure: onBytes => measureDownload({ durationSeconds, onBytes })
        });
        const downloadMbps = toMbps(download.bytes, download.seconds);
        showSpeed(downloadMbps);
        // Give the browser a moment to release download connections.
        await new Promise(resolve => setTimeout(resolve, PHASE_GAP_MS));

        ui.metric.textContent = 'UPLOAD SPEED';
        ui.status.textContent = 'MEASURING UPLOAD';
        ui.sub.textContent = 'Upload speed';
        setProgress(0);
        const upload = await runPhase({
            label: 'UPLOAD SPEED',
            durationSeconds,
            windowSeconds: deviceType === 'mobile' ? SAMPLING.windowSeconds.mobileUpload : SAMPLING.windowSeconds.default,
            onLive: mbps => { ui.uploadPreview.textContent = `${formatMbps(mbps)} Mbps`; },
            measure: onBytes => measureUpload({ durationSeconds, extended, deviceType, onBytes })
        });
        if (upload.bytes === 0) {
            throw new Error('No upload request finished. The upload may be blocked or too slow to measure.');
        }
        const uploadMbps = toMbps(upload.bytes, upload.seconds);
        ui.uploadPreview.textContent = `${formatMbps(uploadMbps)} Mbps`;
        showSpeed(uploadMbps);
        ui.sub.textContent = 'Average upload speed';
        setProgress(100);

        ui.status.textContent = 'SAVING RESULT';
        const saved = await saveResult({
            download_mbps: downloadMbps,
            upload_mbps: uploadMbps,
            latency_ms: latency,
            jitter_ms: jitter,
            downloaded_bytes: download.bytes,
            uploaded_bytes: upload.bytes,
            download_seconds: download.seconds,
            upload_seconds: upload.seconds,
            extended,
            device_type: deviceType,
            download_threads: download.streams,
            upload_threads: upload.streams,
            client: collectClientInfo()
        });

        const params = new URLSearchParams({
            down: downloadMbps.toFixed(0),
            up: uploadMbps.toFixed(0),
            latency: latency == null ? '—' : Math.round(latency),
            jitter: jitter == null ? '—' : Math.round(jitter),
            bytes: download.bytes,
            seconds: download.seconds.toFixed(2),
            downloadThreads: download.streams,
            upbytes: upload.bytes,
            upseconds: upload.seconds.toFixed(2),
            threads: upload.streams,
            host: location.host || 'local preview',
            saved: saved ? '1' : '0'
        });
        // The URL fragment stays in the browser and is not sent in the HTTP request.
        location.href = `result.html#${params}`;
    } catch (error) {
        ui.status.textContent = 'TEST COULD NOT COMPLETE';
        showEmptySpeed();
        ui.sub.textContent = error.message || 'Check the Nginx setup and try again.';
        setProgress(0);
    } finally {
        setRunning(false);
        ui.againButton.textContent = 'Test Again';
    }
}

$('serverHost').textContent = location.host || 'local preview';
ui.startButton.addEventListener('click', run);
ui.againButton.addEventListener('click', run);
