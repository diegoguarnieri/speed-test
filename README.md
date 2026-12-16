# Northstar speed test

A browser-based download and upload speed test served by Nginx. A small localhost-only Python service stores test metrics in SQLite; Python's standard library is sufficient. There are no analytics or cookies. The diagnostics page reads browser details locally and copies them only when requested.

## Privacy and measurement scope

The test measures download speed and request latency/jitter between the browser and the Nginx host serving this site. A standard run measures download and upload for at least 15 seconds each. Extended runs measure each direction for at least 30 seconds. Downloads use six concurrent streams, matching OpenSpeedTest's default thread count. Desktop uploads use six concurrent 4 MiB requests (8 MiB for Extended); mobile uploads use three concurrent 1 MiB requests (2 MiB for Extended) so completed requests arrive often enough to drive the live chart. Upload totals count only requests confirmed by the Nginx response; requests already in progress at the 15/30 second mark can finish for up to five more seconds. Nginx buffers uploads and proxies them to a localhost-only location that returns an empty 200 response. It does not retain the payload as a result.

Each completed test stores its timestamp, speed, latency, jitter, byte counts, durations, Extended setting, a mobile/desktop label, and both stream counts in SQLite. The live chart samples transfer progress every 0.3 seconds. It does not store the client's IP address or full user-agent. The `/upload` and `/api/results` routes have access logging disabled; ordinary static requests follow the global Nginx logging configuration. The upload buffer is configured for up to 16 MiB per request.

The test file is hosted on the same server, so results reflect the path to this Nginx host and its capacity. For a representative ISP result, the host should have enough bandwidth and be geographically appropriate for its users.

The home page offers an optional Extended test: 30 seconds per direction instead of the standard 15 seconds. Actual data transferred depends on connection speed. iOS Safari reports an upload body as sent as soon as it is buffered, which shows up as a false spike. On mobile, the live upload chart counts bytes only when Nginx confirms a request and averages over the last 1.5 seconds. If no upload request finishes, the test reports an error instead of saving a 0 Mbps result.

## Deploy with Nginx

Your main Nginx config can remain unchanged. It already includes `/etc/nginx/sites-enabled/*` inside `http {}`, so deploy this site as a separate virtual host:

1. Create `/var/www/speed-test` and copy these files there: `index.html`, `debug.html`, `result.html`, `styles.css`, `debug.css`, `result.css`, `app.js`, `debug.js`, and `result.js`.
2. Generate the download payload there:

   ```sh
   sudo openssl rand -out /var/www/speed-test/speedtest.bin 8388608
   ```

   Keep the generated file uncompressed. It is intentionally not committed to the repository.
3. Install the results service and create its private database directory:

   ```sh
   sudo install -d -o root -g root -m 0755 /opt/speed-test
   sudo install -o root -g root -m 0644 results-server.py /opt/speed-test/results-server.py
   sudo install -d -o www-data -g www-data -m 0750 /var/lib/speed-test
   sudo install -o root -g root -m 0644 speed-test-results.service /etc/systemd/system/speed-test-results.service
   sudo systemctl daemon-reload
   sudo systemctl enable --now speed-test-results
   ```

   The service creates `/var/lib/speed-test/results.sqlite3` and its schema on first start. It listens only on `127.0.0.1:8082`.
4. Copy `speed-test-site.conf` to `/etc/nginx/sites-available/speed-test` and replace `YOUR_DOMAIN` with the site's DNS name.
5. Enable the site and reload Nginx:

   ```sh
   sudo ln -s /etc/nginx/sites-available/speed-test /etc/nginx/sites-enabled/speed-test
   sudo nginx -t
   sudo systemctl reload nginx
   ```

The site file provides the public HTTP virtual host, a loopback-only Nginx upload sink, and a proxy route to the local SQLite service. Configure HTTPS for clipboard support and secure-context browser diagnostics; your existing global TLS protocol settings will apply to an HTTPS virtual host.

The test file location disables gzip and caching. If a reverse proxy or CDN sits in front of Nginx, configure it to bypass caching and compression for `/speedtest.bin` and allow POST bodies up to 16 MiB on `/upload`. Ensure HEAD requests to the test file are allowed; Nginx supports them for static files by default.

Inspect saved rows with the system SQLite CLI:

```sh
sqlite3 /var/lib/speed-test/results.sqlite3 'SELECT created_at, device_type, download_mbps, upload_mbps, download_threads, upload_threads FROM test_results ORDER BY id DESC LIMIT 20;'
```

## Pages

- `/` — download test, then opens the result page. Result details travel in the URL fragment, which browsers do not send in the HTTP request.
- `/debug.html` — browser, network hint, device, display, runtime, storage, graphics, and capability details. Some values are intentionally hidden by browsers.

The page uses no third-party scripts, fonts, or image hosts. Browser requests go only to the origin serving the site.
