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
    document.getElementById('downloadThreads').textContent = get('downloadThreads');
    const upbytes = Number(get('upbytes'));
    document.getElementById('upbytes').textContent = Number.isFinite(upbytes) ? `${(upbytes / 1048576).toFixed(1)} MiB` : '—';
    document.getElementById('upduration').textContent = `${get('upseconds')} s`;
    document.getElementById('uploadThreads').textContent = get('threads');
    const saveStatus = document.getElementById('saveStatus');
    const saved = p.get('saved') === '1';
    saveStatus.textContent = saved
            ? 'Result metrics saved to this server’s SQLite database.'
        : 'The test finished, but the result could not be saved to the database.';
    saveStatus.classList.toggle('save-failed', !saved);
})();
