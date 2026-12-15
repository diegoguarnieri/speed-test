# Northstar speed test

A browser-based download and upload speed test served by Nginx, with no application server. There are no analytics, cookies, or result history. The diagnostics page reads details from browser APIs and can copy them locally to the clipboard.

## Privacy and measurement scope

The test measures download speed and request latency/jitter between the browser and the Nginx host serving this site. A standard run measures download and upload for at least 15 seconds each. Extended runs measure each direction for at least 30 seconds. During each phase, the browser repeats downloads or 8 MiB uploads until the time is reached; extended uploads use 16 MiB requests. Nginx buffers the upload and proxies it to a localhost-only Nginx location that returns an empty 200 response. Both Nginx locations allow the full 16 MiB extended request. No application server handles the request, and the payload is not retained as a result. The configured 16 MiB body buffer can use up to that much memory per concurrent upload. Access logging is disabled for `/upload`; other normal web requests may still be logged according to the server's configuration.

The test file is hosted on the same server, so results reflect the path to this Nginx host and its capacity. For a representative ISP result, the host should have enough bandwidth and be geographically appropriate for its users.

The home page offers an optional Extended test: 30 seconds per direction instead of the standard 15 seconds. Actual data transferred depends on connection speed.

## Deploy with Nginx

Your main Nginx config can remain unchanged. It already includes `/etc/nginx/sites-enabled/*` inside `http {}`, so deploy this site as a separate virtual host:

1. Create `/var/www/speed-test` and copy these files there: `index.html`, `debug.html`, `result.html`, `styles.css`, `debug.css`, `result.css`, `app.js`, `debug.js`, and `result.js`.
2. Generate the download payload there:

   ```sh
   sudo openssl rand -out /var/www/speed-test/speedtest.bin 8388608
   ```

   Keep the generated file uncompressed. It is intentionally not committed to the repository.
3. Copy `speed-test-site.conf` to `/etc/nginx/sites-available/speed-test` and replace `YOUR_DOMAIN` with the site's DNS name.
4. Enable the site and reload Nginx:

   ```sh
   sudo ln -s /etc/nginx/sites-available/speed-test /etc/nginx/sites-enabled/speed-test
   sudo nginx -t
   sudo systemctl reload nginx
   ```

The site file provides the public HTTP virtual host and a loopback-only Nginx upload sink. It does not require a Node process or changes to your global worker, TLS, logging, or module settings. Configure HTTPS for clipboard support and secure-context browser diagnostics; your existing global TLS protocol settings will apply to an HTTPS virtual host.

The test file location disables gzip and caching. If a reverse proxy or CDN sits in front of Nginx, configure it to bypass caching and compression for `/speedtest.bin` and allow POST bodies up to 16 MiB on `/upload`. Ensure HEAD requests to the test file are allowed; Nginx supports them for static files by default.

## Pages

- `/` — download test, then opens the result page. Result details travel in the URL fragment, which browsers do not send in the HTTP request.
- `/debug.html` — browser, network hint, device, display, runtime, storage, graphics, and capability details. Some values are intentionally hidden by browsers.

The page uses no third-party scripts, fonts, or image hosts. Browser requests go only to the origin serving the site.
