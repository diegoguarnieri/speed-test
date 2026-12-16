// Open results page: lists the newest results from GET /api/results.
// The API returns public fields only; values are inserted as text, never HTML.
import { fetchResults } from './lib/api.js';
import { RESULTS_PAGE_SIZE } from './lib/config.js';
import { formatMbps } from './lib/format.js';
import { readLastResult } from './lib/handoff.js';

const $ = id => document.getElementById(id);
const body = $('resultsBody');
const statusLine = $('resultsStatus');
const loadMore = $('loadMore');
const refresh = $('refresh');
const ownResultId = readLastResult()?.id ?? null;

let loaded = [];
let nextBefore = null;
let loading = false;

const absoluteTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const relativeTime = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

function formatWhen(iso) {
    const date = new Date(iso);
    const minutes = Math.round((date - Date.now()) / 60000);
    if (minutes > -1) return 'Just now';
    if (minutes > -60) return relativeTime.format(minutes, 'minute');
    if (minutes > -24 * 60) return relativeTime.format(Math.round(minutes / 60), 'hour');
    return absoluteTime.format(date);
}

function median(values) {
    const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
    if (!sorted.length) return null;
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function cell(row, label, text, className) {
    const td = document.createElement('td');
    td.dataset.label = label;
    td.textContent = text;
    if (className) td.className = className;
    row.append(td);
    return td;
}

function renderRow(result) {
    const row = document.createElement('tr');
    if (result.id === ownResultId) row.className = 'own-result';
    const when = cell(row, 'When', formatWhen(result.created_at), 'when');
    when.title = absoluteTime.format(new Date(result.created_at));
    if (result.id === ownResultId) {
        const badge = document.createElement('span');
        badge.className = 'badge';
        badge.textContent = 'Your test';
        when.append(' ', badge);
    }
    cell(row, 'Download', `${formatMbps(result.download_mbps)} Mbps`, 'num speed');
    cell(row, 'Upload', `${formatMbps(result.upload_mbps)} Mbps`, 'num speed');
    cell(row, 'Latency', result.latency_ms == null ? '—' : `${Math.round(result.latency_ms)} ms`, 'num');
    cell(row, 'Jitter', result.jitter_ms == null ? '—' : `${Math.round(result.jitter_ms)} ms`, 'num');
    cell(row, 'Device', result.device_type === 'mobile' ? 'Mobile' : 'Desktop');
    cell(row, 'Platform', result.platform || '—');
    cell(row, 'Test', result.extended ? 'Extended' : 'Standard');
    return row;
}

function renderSummary() {
    const down = median(loaded.map(result => result.download_mbps));
    const up = median(loaded.map(result => result.upload_mbps));
    const latency = median(loaded.map(result => result.latency_ms ?? NaN));
    $('summaryCount').textContent = String(loaded.length);
    $('summaryDown').textContent = down == null ? '—' : `${formatMbps(down)} Mbps`;
    $('summaryUp').textContent = up == null ? '—' : `${formatMbps(up)} Mbps`;
    $('summaryLatency').textContent = latency == null ? '—' : `${Math.round(latency)} ms`;
}

async function load({ append }) {
    if (loading) return;
    loading = true;
    refresh.disabled = true;
    loadMore.disabled = true;
    statusLine.textContent = 'Loading results…';
    statusLine.hidden = false;
    try {
        const page = await fetchResults({ limit: RESULTS_PAGE_SIZE, before: append ? nextBefore : null });
        if (!append) {
            loaded = [];
            body.replaceChildren();
        }
        loaded.push(...page.results);
        body.append(...page.results.map(renderRow));
        nextBefore = page.next_before;
        loadMore.hidden = nextBefore == null;
        renderSummary();
        statusLine.hidden = loaded.length > 0;
        statusLine.textContent = 'No tests yet. Run the first one.';
    } catch {
        statusLine.textContent = 'Results could not be loaded. Try again in a moment.';
    } finally {
        loading = false;
        refresh.disabled = false;
        loadMore.disabled = false;
    }
}

refresh.addEventListener('click', () => load({ append: false }));
loadMore.addEventListener('click', () => load({ append: true }));
load({ append: false });
