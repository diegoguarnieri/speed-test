(() => {
    const report = {};
    const put = (group, key, val) => { (report[group] ||= {})[key] = val ?? 'Unavailable'; };
    const display = val => val === undefined || val === null || val === '' ? 'Unavailable' : String(val);
    function row(group, label, value) {
        const section = document.getElementById(group);
        const item = document.createElement('div'); item.className = 'data-row';
        const key = document.createElement('span'); key.textContent = label;
        const val = document.createElement('strong'); val.textContent = display(value);
        item.append(key, val); section.append(item);
    }
    function add(group, label, value) { put(group, label, value); row(group, label, value); }
    function render() {
        for (const id of ['connection','browser','device','runtime','graphics','capabilities']) document.getElementById(id).replaceChildren();
        Object.keys(report).forEach(key => delete report[key]);
        const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        add('connection','Online',navigator.onLine ? 'Yes' : 'No');
        add('connection','Connection type',c?.type); add('connection','Effective type',c?.effectiveType);
        add('connection','Estimated downlink',c?.downlink == null ? null : `${c.downlink} Mbps`);
        add('connection','Estimated RTT',c?.rtt == null ? null : `${c.rtt} ms`); add('connection','Data saver',c?.saveData == null ? null : c.saveData ? 'Enabled' : 'Disabled');
        add('connection','Current page protocol',location.protocol); add('connection','Origin',location.origin);
        add('browser','User agent',navigator.userAgent); add('browser','Platform',navigator.userAgentData?.platform || navigator.platform);
        add('browser','Language',navigator.language); add('browser','Languages',navigator.languages?.join(', '));
        add('browser','Cookies enabled',navigator.cookieEnabled ? 'Yes' : 'No'); add('browser','Do Not Track',navigator.doNotTrack);
        add('browser','PDF viewer',navigator.pdfViewerEnabled == null ? null : navigator.pdfViewerEnabled ? 'Yes' : 'No');
        add('device','Logical CPU cores',navigator.hardwareConcurrency); add('device','Device memory',navigator.deviceMemory == null ? null : `${navigator.deviceMemory} GB (approx.)`);
        add('device','Touch points',navigator.maxTouchPoints); add('device','Screen',`${screen.width} × ${screen.height}`);
        add('device','Available screen',`${screen.availWidth} × ${screen.availHeight}`); add('device','Color depth',`${screen.colorDepth}-bit`);
        add('device','Pixel ratio',window.devicePixelRatio); add('device','Viewport',`${innerWidth} × ${innerHeight}`);
        add('device','Timezone',Intl.DateTimeFormat().resolvedOptions().timeZone); add('device','Local time',new Date().toString());
        add('runtime','JavaScript', 'Enabled'); add('runtime','Web workers',typeof Worker !== 'undefined' ? 'Supported' : 'Unavailable');
        add('runtime','Service workers', 'serviceWorker' in navigator ? 'Supported' : 'Unavailable');
        add('runtime','WebAssembly',typeof WebAssembly !== 'undefined' ? 'Supported' : 'Unavailable');
        add('runtime','Secure context',isSecureContext ? 'Yes' : 'No');
        add('runtime','Heap used',performance.memory ? `${(performance.memory.usedJSHeapSize / 1048576).toFixed(1)} MB` : null);
        add('runtime','Heap limit',performance.memory ? `${(performance.memory.jsHeapSizeLimit / 1048576).toFixed(0)} MB` : null);
        try { add('runtime','localStorage',`${localStorage.length} keys`); } catch { add('runtime','localStorage','Blocked'); }
        try { add('runtime','sessionStorage',`${sessionStorage.length} keys`); } catch { add('runtime','sessionStorage','Blocked'); }
        const canvas = document.createElement('canvas'); const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
        if (gl) {
            const ext = gl.getExtension('WEBGL_debug_renderer_info');
            add('graphics','WebGL',gl.getParameter(gl.VERSION)); add('graphics','GLSL',gl.getParameter(gl.SHADING_LANGUAGE_VERSION));
            add('graphics','Vendor',ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR));
            add('graphics','Renderer',ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
            add('graphics','Max texture size',gl.getParameter(gl.MAX_TEXTURE_SIZE));
        } else add('graphics','WebGL','Unavailable or disabled');
        const caps = { 'Fetch API':typeof fetch !== 'undefined','Streams API':typeof ReadableStream !== 'undefined','WebSocket':typeof WebSocket !== 'undefined','WebRTC':typeof RTCPeerConnection !== 'undefined','WebGPU':'gpu' in navigator,'Clipboard API':!!navigator.clipboard,'Battery API':'getBattery' in navigator,'Network Information API':!!c,'Performance observer':typeof PerformanceObserver !== 'undefined','Compression streams':typeof CompressionStream !== 'undefined' };
        for (const [name, available] of Object.entries(caps)) add('capabilities',name,available ? 'Available' : 'Unavailable');
        if (navigator.getBattery) navigator.getBattery().then(b => { add('device','Battery',`${Math.round(b.level * 100)}%${b.charging ? ' · charging' : ''}`); }).catch(()=>{});
        document.getElementById('copyStatus').textContent = '';
    }
    document.getElementById('refresh').addEventListener('click',render);
    document.getElementById('copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(JSON.stringify(report,null,2));document.getElementById('copyStatus').textContent='Report copied to clipboard.';}catch{document.getElementById('copyStatus').textContent='Clipboard access unavailable in this browser.';}});
    render();
})();
