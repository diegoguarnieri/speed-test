// Result page: shows the test this tab just finished. The test page hands the
// values over through sessionStorage (see lib/handoff.js), so the URL stays clean.
import { formatMiB } from './lib/format.js';
import { readLastResult } from './lib/handoff.js';

const $ = id => document.getElementById(id);
const set = (id, text) => { $(id).textContent = text; };
const ms = value => value == null ? 'Unavailable' : `${Math.round(value)} ms`;
const seconds = value => Number.isFinite(value) ? `${value.toFixed(2)} s` : '—';

const result = readLastResult();

if (!result) {
    $('resultCard').hidden = true;
    $('saveStatus').hidden = true;
    $('eyebrowText').textContent = 'NO RECENT TEST';
    $('emptyState').hidden = false;
} else {
    set('down', result.downloadMbps.toFixed(0));
    set('up', result.uploadMbps.toFixed(0));
    set('latency', ms(result.latencyMs));
    set('jitter', ms(result.jitterMs));
    set('host', result.host);
    set('bytes', formatMiB(result.downloadBytes));
    set('duration', seconds(result.downloadSeconds));
    set('downloadThreads', String(result.downloadStreams));
    set('upbytes', formatMiB(result.uploadBytes));
    set('upduration', seconds(result.uploadSeconds));
    set('uploadThreads', String(result.uploadStreams));

    const saved = result.id != null;
    const saveStatus = $('saveStatus');
    saveStatus.textContent = saved
        ? 'Result and device details saved to this server’s database. It now appears on the open results page.'
        : 'The test finished, but the result could not be saved to the database.';
    saveStatus.classList.toggle('save-failed', !saved);
}
