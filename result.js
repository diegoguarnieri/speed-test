(() => {
    const p = new URLSearchParams(location.hash.slice(1));
    const get = key => p.get(key) || '—';
    document.getElementById('down').textContent = get('down');
    document.getElementById('up').textContent = get('up');
    document.getElementById('latency').textContent = get('latency') === '—' ? 'Unavailable' : `${get('latency')} ms`;
    document.getElementById('jitter').textContent = get('jitter') === '—' ? 'Unavailable' : `${get('jitter')} ms`;
    document.getElementById('host').textContent = get('host');
    const bytes = Number(get('bytes'));
    document.getElementById('bytes').textContent = Number.isFinite(bytes) ? `${(bytes / 1048576).toFixed(1)} MiB` : '—';
    document.getElementById('duration').textContent = `${get('seconds')} s`;
    const upbytes = Number(get('upbytes'));
    document.getElementById('upbytes').textContent = Number.isFinite(upbytes) ? `${(upbytes / 1048576).toFixed(1)} MiB` : '—';
    document.getElementById('upduration').textContent = `${get('upseconds')} s`;
})();
