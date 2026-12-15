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

  async function downloadSample(index, totalBytes) {
    const started = performance.now();
    const response = await fetch(`${file}?sample=${Date.now()}-${index}`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Test file returned HTTP ${response.status}`);
    const reader = response.body?.getReader();
    if (!reader) {
      const data = await response.arrayBuffer();
      return { bytes: data.byteLength, seconds: (performance.now() - started) / 1000 };
    }
    let bytes = 0;
    while (true) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      bytes += chunk.byteLength;
      const elapsed = (performance.now() - started) / 1000;
      const current = bytes * 8 / Math.max(elapsed, .01) / 1e6;
      setSpeed(current);
      $('progressBar').style.width = `${Math.min(94, (bytes / totalBytes) * 100)}%`;
      await new Promise(requestAnimationFrame);
    }
    return { bytes, seconds: (performance.now() - started) / 1000 };
  }

  function uploadSample(extended) {
    return new Promise((resolve, reject) => {
      const uploadBytes = (extended ? 16 : 8) * 1024 * 1024;
      const payload = new Uint8Array(uploadBytes);
      for (let offset = 0; offset < payload.length; offset += 65536) {
        crypto.getRandomValues(payload.subarray(offset, Math.min(offset + 65536, payload.length)));
      }
      const started = performance.now();
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/upload');
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      xhr.upload.onprogress = event => {
        if (!event.lengthComputable) return;
        $('testMetric').textContent = 'UPLOAD SPEED';
        status.textContent = 'MEASURING UPLOAD';
        $('speedSub').textContent = 'Upload speed';
        setSpeed(event.loaded * 8 / Math.max((performance.now() - started) / 1000, .01) / 1e6);
        $('uploadPreview').textContent = `${format(event.loaded * 8 / Math.max((performance.now() - started) / 1000, .01) / 1e6)} Mbps`;
        $('progressBar').style.width = `${event.loaded / event.total * 100}%`;
      };
      xhr.onerror = () => reject(new Error('Upload failed. Check the Nginx upload endpoint.'));
      xhr.onload = () => {
        if (xhr.status < 200 || xhr.status >= 300) return reject(new Error(`Upload endpoint returned HTTP ${xhr.status}`));
        resolve({ bytes: payload.byteLength, seconds: (performance.now() - started) / 1000 });
      };
      xhr.send(payload);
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
    let results = [];
    try {
      // Three fresh requests smooth out short-lived TCP/TLS startup effects.
      const probe = await fetch(`${file}?size=${Date.now()}`, { method: 'HEAD', cache: 'no-store' });
      if (!probe.ok) throw new Error('Could not reach the test file.');
      const size = Number(probe.headers.get('content-length')) || 8 * 1024 * 1024;
      const samples = extended ? 6 : 3;
      for (let i = 0; i < samples; i++) results.push(await downloadSample(i, size * samples));
      const totalBytes = results.reduce((n, r) => n + r.bytes, 0);
      const totalSeconds = results.reduce((n, r) => n + r.seconds, 0);
      const final = totalBytes * 8 / totalSeconds / 1e6;
      setSpeed(final);
      status.textContent = 'MEASURING UPLOAD';
      $('speedSub').textContent = 'Upload speed';
      $('progressBar').style.width = '0%';
      const upload = await uploadSample(extended);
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
