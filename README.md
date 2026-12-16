# Northstar speed test

A browser-based download and upload speed test served by Nginx. A small localhost-only Python service stores test results and client details in SQLite. Everything uses plain HTML, CSS and JavaScript (ES modules, no build step) and the Python standard library; there are no third-party dependencies, analytics or cookies.

## Architecture

```text
Browser ──► Nginx (public vhost)
              ├─ /                 static files from public/  (web root)
              ├─ /speedtest.bin    8 MiB random payload, uncached, uncompressed
              ├─ /upload           buffered, then discarded by a loopback sink (127.0.0.1:8081)
              └─ /api/results      proxied to the results service (127.0.0.1:8082)
                                     └─ SQLite at /opt/speed-test/data/results.sqlite3
```

## Repository layout

```text
public/                         Web root: copied as-is to /var/www/speed-test
    index.html                  Speed test
    result.html                 Result page (values come from the URL fragment)
    debug.html                  Browser diagnostics (local only)
    assets/css/base.css         Shared tokens, header, footer, buttons
    assets/css/{home,result,debug}.css
    assets/js/{home,result,debug}.js    Page controllers
    assets/js/lib/
        config.js               Durations, stream counts, payload sizes, endpoints
        measure.js              Latency, download and upload engines (no DOM access)
        sampler.js              Live rate sampling
        chart.js                Live SVG area chart
        device.js               Device type and browser details sent with results
        api.js                  Results API client
        format.js               Number formatting
server/
    speedtest_results/          Results service (python3 -m speedtest_results)
        config.py               Settings from environment variables
        validation.py           Request validation and client-data allowlist
        database.py             SQLite access and versioned migrations
        api.py                  HTTP handler
    tests/                      unittest suite
data/                           Local results database (not committed)
deploy/
    nginx/speed-test-site.conf  Nginx site (sites-available)
    systemd/speed-test-results.service
scripts/dev_server.py           Local server that stands in for Nginx
Makefile                        check, test, serve, install
```

## Development

Requires Python 3.9+; Node is optional and is only used for JavaScript syntax checks.

```sh
make serve     # http://127.0.0.1:8000/ with a local results database in data/
make check     # syntax checks and unit tests
```

The dev server serves `public/`, generates `.dev/speedtest.bin`, discards `/upload` bodies, and stores `/api/results` through the real service code. Loopback results are much faster than a real network.

## Measurement

- Latency is the median of five HEAD requests; jitter is the mean difference between consecutive probes.
- A standard run measures download and upload for at least 15 seconds each; Extended runs measure 30 seconds each.
- Downloads use six concurrent streams.
- Desktop uploads use six concurrent 4 MiB requests (8 MiB for Extended). Mobile uploads use three concurrent 1 MiB requests (2 MiB for Extended).
- Upload totals count only requests the server confirms. Requests still in flight at the deadline may finish within five more seconds.
- iOS Safari reports an upload body as sent as soon as it is buffered. On mobile, the live upload chart therefore counts bytes only when a request completes and averages over the last 1.5 seconds. If no upload request finishes, the test reports an error instead of saving 0 Mbps.
- The live chart samples every 0.3 seconds using elapsed wall-clock time.

Test parameters live in `public/assets/js/lib/config.js`. If you change transfer sizes, durations or endpoint paths, update the Nginx configuration and this README too.

The test file is hosted on the same server, so results reflect the path to this Nginx host and its capacity. For a representative ISP result, the host needs enough bandwidth and should be close to its users.

## Stored data

Each completed test stores its timestamp, speeds, latency, jitter, byte counts, durations, Extended setting, a mobile/desktop label, and both stream counts. It also stores client data:

- `client_ip`: the connecting address, which Nginx passes as `X-Real-IP`. If a CDN or reverse proxy sits in front of Nginx, configure `ngx_http_realip_module` so `$remote_addr` is the visitor's address.
- `user_agent` and `accept_language`: the request headers.
- `client_info`: JSON with browser-reported platform, languages, timezone, screen and viewport size, pixel ratio, CPU cores, device memory, touch points, and Network Information hints. The server keeps only allowlisted fields (`server/speedtest_results/validation.py`).

`SPEEDTEST_RETENTION_DAYS` in the systemd unit deletes rows older than that many days; `0` keeps them indefinitely. Upload payloads are random bytes and are never stored. The `/upload` and `/api/results` routes have Nginx access logging disabled.

The schema version is kept in SQLite's `user_version`. The service applies pending migrations at startup, including upgrades of databases created before versioning existed.

Inspect saved rows with the SQLite CLI:

```sh
sudo sqlite3 /opt/speed-test/data/results.sqlite3 'SELECT created_at, client_ip, device_type, download_mbps, upload_mbps, json_extract(client_info, '\''$.platform'\'') AS platform FROM test_results ORDER BY id DESC LIMIT 20;'
```

## Deploy

Your main Nginx config can stay unchanged if it includes `/etc/nginx/sites-enabled/*` inside `http {}`. On the server, from a checkout of this repository:

1. Deploy the web files and the results service. This copies `public/` to `/var/www/speed-test`, generates `speedtest.bin` if it is missing, installs the service package to `/opt/speed-test`, creates the database folder `/opt/speed-test/data` (owned by `www-data`, mode 0750), and (re)starts the systemd unit. If a database exists at the old location, `/var/lib/speed-test/results.sqlite3`, and none exists yet in the new folder, it is moved there while the service is stopped:

   ```sh
   sudo make install
   ```

   Paths can be overridden, for example `sudo make install WEB_ROOT=/srv/speed`.

2. The first time, install the Nginx site, replacing `YOUR_DOMAIN` with the site's DNS name:

   ```sh
   sudo cp deploy/nginx/speed-test-site.conf /etc/nginx/sites-available/speed-test
   sudo ln -s /etc/nginx/sites-available/speed-test /etc/nginx/sites-enabled/speed-test
   sudo nginx -t && sudo systemctl reload nginx
   ```

   When the site file changes in this repository, copy it again, keep your `server_name`, and reload.

The site configuration sends a Content Security Policy that allows only same-origin scripts, styles and connections, plus `nosniff`, `no-referrer` and frame denial. Pages and assets are served with `Cache-Control: no-cache`, so browsers revalidate and pick up deploys without cache-busting query strings.

Configure HTTPS for clipboard support and secure-context browser diagnostics. If a reverse proxy or CDN sits in front of Nginx, make it bypass caching and compression for `/speedtest.bin`, allow POST bodies up to 16 MiB on `/upload`, and forward the visitor address as described above.

The results service can be checked locally on the server with `curl http://127.0.0.1:8082/health`.

## Pages

- `/`: the speed test. After saving, it opens the result page with values in the URL fragment, which browsers do not send to the server.
- `/debug.html`: browser, network hint, device, display, runtime, storage, graphics and capability details. These are read locally and copied only when you choose **Copy report**.
