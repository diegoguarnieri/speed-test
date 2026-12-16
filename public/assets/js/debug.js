// Diagnostics page: reads browser details locally. Nothing here is sent to the
// server; the report is copied to the clipboard only when the user asks.
import { getConnectionInfo } from './lib/device.js';

const SECTIONS = ['connection', 'browser', 'device', 'runtime', 'graphics', 'capabilities'];
const report = {};
const display = value => value === undefined || value === null || value === '' ? 'Unavailable' : String(value);
const yesNo = value => value == null ? null : value ? 'Yes' : 'No';
const supported = value => value ? 'Supported' : 'Unavailable';

function add(group, label, value) {
    (report[group] ||= {})[label] = display(value);
    const row = document.createElement('div');
    row.className = 'data-row';
    const key = document.createElement('span');
    key.textContent = label;
    const val = document.createElement('strong');
    val.textContent = display(value);
    row.append(key, val);
    document.getElementById(group).append(row);
}

function addConnection() {
    const c = getConnectionInfo();
    add('connection', 'Online', yesNo(navigator.onLine));
    add('connection', 'Connection type', c?.type);
    add('connection', 'Effective type', c?.effectiveType);
    add('connection', 'Estimated downlink', c?.downlink == null ? null : `${c.downlink} Mbps`);
    add('connection', 'Estimated RTT', c?.rtt == null ? null : `${c.rtt} ms`);
    add('connection', 'Data saver', c?.saveData == null ? null : c.saveData ? 'Enabled' : 'Disabled');
    add('connection', 'Current page protocol', location.protocol);
    add('connection', 'Origin', location.origin);
}

function addBrowser() {
    add('browser', 'User agent', navigator.userAgent);
    add('browser', 'Platform', navigator.userAgentData?.platform || navigator.platform);
    add('browser', 'Language', navigator.language);
    add('browser', 'Languages', navigator.languages?.join(', '));
    add('browser', 'Cookies enabled', yesNo(navigator.cookieEnabled));
    add('browser', 'Do Not Track', navigator.doNotTrack);
    add('browser', 'PDF viewer', yesNo(navigator.pdfViewerEnabled));
}

function addDevice() {
    add('device', 'Logical CPU cores', navigator.hardwareConcurrency);
    add('device', 'Device memory', navigator.deviceMemory == null ? null : `${navigator.deviceMemory} GB (approx.)`);
    add('device', 'Touch points', navigator.maxTouchPoints);
    add('device', 'Screen', `${screen.width} × ${screen.height}`);
    add('device', 'Available screen', `${screen.availWidth} × ${screen.availHeight}`);
    add('device', 'Color depth', `${screen.colorDepth}-bit`);
    add('device', 'Pixel ratio', window.devicePixelRatio);
    add('device', 'Viewport', `${innerWidth} × ${innerHeight}`);
    add('device', 'Timezone', Intl.DateTimeFormat().resolvedOptions().timeZone);
    add('device', 'Local time', new Date().toString());
    navigator.getBattery?.()
        .then(battery => add('device', 'Battery', `${Math.round(battery.level * 100)}%${battery.charging ? ' · charging' : ''}`))
        .catch(() => {});
}

function storageKeys(getStorage) {
    try {
        return `${getStorage().length} keys`;
    } catch {
        return 'Blocked';
    }
}

function addRuntime() {
    const memory = performance.memory;
    add('runtime', 'JavaScript', 'Enabled');
    add('runtime', 'Web workers', supported(typeof Worker !== 'undefined'));
    add('runtime', 'Service workers', supported('serviceWorker' in navigator));
    add('runtime', 'WebAssembly', supported(typeof WebAssembly !== 'undefined'));
    add('runtime', 'Secure context', yesNo(isSecureContext));
    add('runtime', 'Heap used', memory ? `${(memory.usedJSHeapSize / 1048576).toFixed(1)} MB` : null);
    add('runtime', 'Heap limit', memory ? `${(memory.jsHeapSizeLimit / 1048576).toFixed(0)} MB` : null);
    add('runtime', 'localStorage', storageKeys(() => localStorage));
    add('runtime', 'sessionStorage', storageKeys(() => sessionStorage));
}

function addGraphics() {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) {
        add('graphics', 'WebGL', 'Unavailable or disabled');
        return;
    }
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    add('graphics', 'WebGL', gl.getParameter(gl.VERSION));
    add('graphics', 'GLSL', gl.getParameter(gl.SHADING_LANGUAGE_VERSION));
    add('graphics', 'Vendor', gl.getParameter(info ? info.UNMASKED_VENDOR_WEBGL : gl.VENDOR));
    add('graphics', 'Renderer', gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    add('graphics', 'Max texture size', gl.getParameter(gl.MAX_TEXTURE_SIZE));
}

function addCapabilities() {
    const capabilities = {
        'Fetch API': typeof fetch !== 'undefined',
        'Streams API': typeof ReadableStream !== 'undefined',
        'WebSocket': typeof WebSocket !== 'undefined',
        'WebRTC': typeof RTCPeerConnection !== 'undefined',
        'WebGPU': 'gpu' in navigator,
        'Clipboard API': !!navigator.clipboard,
        'Battery API': 'getBattery' in navigator,
        'Network Information API': !!getConnectionInfo(),
        'Performance observer': typeof PerformanceObserver !== 'undefined',
        'Compression streams': typeof CompressionStream !== 'undefined'
    };
    for (const [name, available] of Object.entries(capabilities)) {
        add('capabilities', name, available ? 'Available' : 'Unavailable');
    }
}

function render() {
    for (const id of SECTIONS) document.getElementById(id).replaceChildren();
    for (const key of Object.keys(report)) delete report[key];
    addConnection();
    addBrowser();
    addDevice();
    addRuntime();
    addGraphics();
    addCapabilities();
    document.getElementById('copyStatus').textContent = '';
}

async function copyReport() {
    const status = document.getElementById('copyStatus');
    try {
        await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
        status.textContent = 'Report copied to clipboard.';
    } catch {
        status.textContent = 'Clipboard access unavailable in this browser.';
    }
}

document.getElementById('refresh').addEventListener('click', render);
document.getElementById('copy').addEventListener('click', copyReport);
render();
