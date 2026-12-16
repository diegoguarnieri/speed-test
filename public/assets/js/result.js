// Result page: reads values from the URL fragment, which never reaches the server.
import { formatMiB } from './lib/format.js';

const params = new URLSearchParams(location.hash.slice(1));
const get = key => params.get(key) || '—';
const set = (id, text) => { document.getElementById(id).textContent = text; };
const msOrUnavailable = key => get(key) === '—' ? 'Unavailable' : `${get(key)} ms`;

set('down', get('down'));
set('up', get('up'));
set('latency', msOrUnavailable('latency'));
set('jitter', msOrUnavailable('jitter'));
set('host', get('host'));
set('bytes', formatMiB(Number(get('bytes'))));
set('duration', `${get('seconds')} s`);
set('downloadThreads', get('downloadThreads'));
set('upbytes', formatMiB(Number(get('upbytes'))));
set('upduration', `${get('upseconds')} s`);
set('uploadThreads', get('threads'));

const saved = params.get('saved') === '1';
const saveStatus = document.getElementById('saveStatus');
saveStatus.textContent = saved
    ? 'Result and device details saved to this server’s database.'
    : 'The test finished, but the result could not be saved to the database.';
saveStatus.classList.toggle('save-failed', !saved);
