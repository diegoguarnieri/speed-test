# Northstar speed test

A browser-based download and upload speed test served by Nginx. A small localhost-only Python service stores test results and client details in SQLite. Everything uses plain HTML, CSS and JavaScript (ES modules, no build step) and the Python standard library; there are no third-party dependencies, analytics or cookies.

## Architecture

```text
Browser ──► Nginx (public vhost, root /var/www/speed-test/public)
              ├─ /                 static files from public/
              ├─ /speedtest.bin    8 MiB random payload, uncached, uncompressed
              ├─ /upload           buffered, then discarded by a loopback sink (127.0.0.1:8081)
              └─ /api/results      proxied to the results service (127.0.0.1:8082):
                                     POST saves a result, GET lists the newest (public fields)
                                     └─ SQLite at /var/www/speed-test/data/results.sqlite3
```

In production the git checkout at `/var/www/speed-test` is the live site. Nginx serves only its `public/` folder; `server/`, `data/` and `.git` sit outside the web root and are not reachable over HTTP. systemd runs the results service from `server/`.

## Repository layout

```text
public/                         Web root (Nginx root); speedtest.bin is generated here
    index.html                  Speed test
    result.html                 Result of the test just run in this tab
    results.html                Open list of the latest results (no sign-in)
    debug.html                  Browser diagnostics (local only)
    favicon.svg
    assets/css/base.css         Shared tokens, header, footer, buttons
    assets/css/{home,result,results,debug}.css
    assets/js/{home,result,results,debug}.js    Page controllers
    assets/js/lib/
        config.js               Durations, stream counts, payload sizes, endpoints
        measure.js              Latency, download and upload engines (no DOM access)
        sampler.js              Live rate sampling
        chart.js                Live SVG area chart
        device.js               Device type and browser details sent with results
        api.js                  Results API client
        handoff.js              Passes the finished test to result.html via sessionStorage
        format.js               Number formatting
server/
    speedtest_results/          Results service (python3 -m speedtest_results)
        config.py               Settings from environment variables
        validation.py           Request validation and client-data allowlist
        database.py             SQLite access and versioned migrations
        api.py                  HTTP handler
    tests/                      unittest suite
data/                           Results database (not committed)
deploy/
    nginx/speed-test-site.conf  Nginx site (sites-available)
    systemd/speed-test-results.service
scripts/dev_server.py           Local server that stands in for Nginx
Makefile                        check, test, serve, install
AGENTS.md                       Rules for contributors and coding agents
.editorconfig                   Indentation and whitespace rules
```

## Development

Requires Python 3.9+; Node is optional and is only used for JavaScript syntax checks.

```sh
make serve     # http://127.0.0.1:8000/ with a local results database in data/
make check     # syntax checks and unit tests; run before committing
```

Use `make serve PORT=9000` to pick another port.

The dev server serves `public/`, generates `public/speedtest.bin` if it is missing, discards `/upload` bodies, and saves and lists `/api/results` through the real service code. Loopback results are much faster than a real network.

## Measurement

- Latency is the median of five HEAD requests; jitter is the mean difference between consecutive probes.
- A standard run measures download and upload for at least 15 seconds each; Extended runs measure 30 seconds each.
- Downloads use six concurrent streams.
- Desktop uploads use six concurrent 4 MiB requests (8 MiB for Extended). Mobile uploads use three concurrent 1 MiB requests (2 MiB for Extended).
- Upload totals count only requests the server confirms. Requests still in flight at the deadline may finish within five more seconds.
- iOS Safari reports an upload body as sent as soon as it is buffered. On mobile, the live upload chart therefore counts bytes only when a request completes and averages over the last 1.5 seconds. If no upload request finishes, the test reports an error instead of saving 0 Mbps.
- The live chart samples every 0.3 seconds using elapsed wall-clock time.

Test parameters live in `public/assets/js/lib/config.js`. If you change transfer sizes, durations or endpoint paths, update the Nginx configuration, `scripts/dev_server.py` and this README too.

The test file is hosted on the same server, so results reflect the path to this Nginx host and its capacity. For a representative ISP result, the host needs enough bandwidth and should be close to its users.

## Stored data

Each completed test stores its timestamp, speeds, latency, jitter, byte counts, durations, Extended setting, a mobile/desktop label, and both stream counts. It also stores client data:

- `client_ip`: the connecting address, which Nginx passes as `X-Real-IP`. If a CDN or reverse proxy sits in front of Nginx, configure `ngx_http_realip_module` so `$remote_addr` is the visitor's address.
- `user_agent` and `accept_language`: the request headers.
- `client_info`: JSON with browser-reported platform, languages, timezone, screen and viewport size, pixel ratio, CPU cores, device memory, touch points, and Network Information hints. The server keeps only allowlisted fields (`server/speedtest_results/validation.py`).

`SPEEDTEST_RETENTION_DAYS` (see [Configuration](#configuration)) deletes rows older than that many days; `0`, the default, keeps them indefinitely. Upload payloads are random bytes and are never stored. The `/upload` and `/api/results` routes have Nginx access logging disabled.

### Results API

`GET /api/results` returns the newest results, with public fields only:

```json
{
    "results": [
        {"id": 42, "created_at": "2026-12-16T19:00:00+00:00", "download_mbps": 935.2, "upload_mbps": 312.8,
         "latency_ms": 4.1, "jitter_ms": 2.0, "device_type": "mobile", "extended": false, "platform": "iPhone"}
    ],
    "next_before": 42
}
```

- `limit` (1 to 100, default 50) sets the page size.
- `before=<id>` returns results older than that id. Pass `next_before` from the previous page; it is `null` when there are no more.

Nginx allows 60 reads and 10 saves per minute per address, with short bursts.

The schema version is kept in SQLite's `user_version`. The service applies pending migrations at startup, including upgrades of databases created before versioning existed.

Inspect saved rows with the SQLite CLI:

```sh
sudo sqlite3 /var/www/speed-test/data/results.sqlite3 'SELECT created_at, client_ip, device_type, download_mbps, upload_mbps, json_extract(client_info, '\''$.platform'\'') AS platform FROM test_results ORDER BY id DESC LIMIT 20;'
```

## Deploy

### Requirements

- Linux with systemd and a `www-data` user (Debian or Ubuntu)
- Nginx (any current release; the site uses only standard modules)
- Python 3.9 or newer at `/usr/bin/python3`
- `make`, `openssl` and `git`; `sqlite3` is optional, for inspecting results
- Ports 8081 and 8082 free on 127.0.0.1 (the upload sink and results service)

```sh
sudo apt install nginx python3 make openssl git sqlite3
```

Only ports 80 (and 443 with HTTPS) need to be reachable from clients. Ports 8081 and 8082 listen on loopback only.

### First install

1. Clone the repository to `/var/www/speed-test`:

   ```sh
   sudo git clone <repository-url> /var/www/speed-test
   cd /var/www/speed-test
   ```

   Files must be readable by `www-data`. A clone made with the default umask (022) already is.

2. Set up the checkout as the live site:

   ```sh
   sudo make install
   ```

   This:
   - generates the 8 MiB `public/speedtest.bin` if it is missing (git-ignored);
   - creates `data/` for the database, owned by `www-data` with mode 0750 (git-ignored);
   - installs the `speed-test-results` systemd unit, which runs the service from `server/`, and starts it.

   The unit is written for the folder you run `make install` in. If you clone somewhere else, change `root` in the Nginx site to that clone's `public/` folder.

3. Install the Nginx site:

   ```sh
   sudo cp deploy/nginx/speed-test-site.conf /etc/nginx/sites-available/speed-test
   sudo nano /etc/nginx/sites-available/speed-test
   ```

   Set `server_name` to the DNS name or IP address people use to open the site. If they use the server's IP address and another site is the default (Ubuntu enables `sites-enabled/default`), either put the IP in `server_name` or switch to the commented `default_server` listen lines and remove the default site. Leave `root` as `/var/www/speed-test/public`. Then enable the site and reload:

   ```sh
   sudo ln -s /etc/nginx/sites-available/speed-test /etc/nginx/sites-enabled/speed-test
   sudo nginx -t && sudo systemctl reload nginx
   ```

4. [Check the deployment](#check-a-deployment).

### Update

```sh
cd /var/www/speed-test
sudo git pull
sudo make install
```

The web pages update as soon as `git pull` finishes. `make install` restarts the results service so Python changes take effect. It is safe to repeat: it keeps `speedtest.bin`, the database and your systemd overrides.

`make install` does not touch the Nginx site. When `deploy/nginx/speed-test-site.conf` changes, copy it again, restore your `server_name` and other edits, then run `sudo nginx -t && sudo systemctl reload nginx`. To see what changed:

```sh
diff /etc/nginx/sites-available/speed-test deploy/nginx/speed-test-site.conf
```

### Upgrading an earlier install

Earlier releases copied files into `/var/www/speed-test` instead of cloning there. They kept the database in `/var/lib/speed-test`, or in `/opt/speed-test/data` for a short while. To move to a clone:

1. Stop the service and move the old web root aside:

   ```sh
   sudo systemctl stop speed-test-results
   sudo mv /var/www/speed-test /var/www/speed-test.old
   ```

2. Clone and install as in [First install](#first-install), steps 1 and 2. You can copy the old `speedtest.bin` into `public/` first to reuse it. `make install` finds the old database in `/opt/speed-test/data` or `/var/lib/speed-test`, moves it into `data/` with its `-wal`/`-shm` files, and upgrades its schema on start. Existing rows are kept.
3. Replace the Nginx site as described in [Update](#update). This step is required: the new site's `root` is `/var/www/speed-test/public`. The old site file also does not pass `X-Real-IP` (client IPs would not be stored), and has no rate limit or security headers.
4. If you had edited the old unit file directly, for example to set the retention, move those settings to an override (see [Configuration](#configuration)). `make install` overwrites the unit file.
5. Once tests run and results save, remove the leftovers:

   ```sh
   sudo rm -r /var/www/speed-test.old /opt/speed-test /var/lib/speed-test
   ```

### HTTPS

HTTPS is recommended. Without it, the diagnostics page cannot copy its report, because the clipboard API requires a secure context. To enable it, uncomment the `listen 443 ssl` and `ssl_certificate` lines in the site file, point them at your certificate and key, and reload Nginx. For a public DNS name you can get a certificate with `certbot --nginx`. For a private IP address, use a certificate from your own CA.

Leave HTTP/2 off for this site. It carries the six test streams over one connection, which changes what the test measures.

### Behind a reverse proxy or CDN

- Uncomment the `set_real_ip_from` lines in the site file and list the proxy's addresses, so `$remote_addr`, and the stored client IP, is the visitor's address.
- Make the proxy bypass caching and compression for `/speedtest.bin`.
- Allow POST bodies of up to 16 MiB on `/upload`.

## Configuration

The results service reads these environment variables:

| Variable | Default (installed) | Meaning |
|---|---|---|
| `SPEEDTEST_DB_PATH` | `/var/www/speed-test/data/results.sqlite3` | SQLite database file |
| `SPEEDTEST_RETENTION_DAYS` | `0` | Delete rows older than this many days on each save; `0` keeps all |
| `SPEEDTEST_PORT` | `8082` | Listening port; change `proxy_pass` in the Nginx site to match |
| `SPEEDTEST_HOST` | `127.0.0.1` | Listening address; must be a loopback address |

`make install` overwrites the unit file, so set these in a systemd override instead:

```sh
sudo systemctl edit speed-test-results
```

```ini
[Service]
Environment=SPEEDTEST_RETENTION_DAYS=90
```

```sh
sudo systemctl restart speed-test-results
```

Test settings such as durations, stream counts and payload sizes are in `public/assets/js/lib/config.js`; see [Measurement](#measurement).

## Check a deployment

Replace `YOUR_DOMAIN` with the site's name or IP address:

```sh
systemctl status speed-test-results                        # active (running)
curl -s http://127.0.0.1:8082/health                       # {"status":"ok"}
curl -sI http://YOUR_DOMAIN/ | grep -i content-security    # CSP header present
curl -s -o /dev/null -w '%{http_code} %{size_download}\n' http://YOUR_DOMAIN/speedtest.bin   # 200 8388608
head -c 1048576 /dev/urandom | curl -s -o /dev/null -w '%{http_code}\n' \
    -H 'Content-Type: application/octet-stream' --data-binary @- http://YOUR_DOMAIN/upload   # 200
```

Then run a test in a browser. The result page should say the result was saved, and a new row should appear (see [Stored data](#stored-data)).

## Operations

- **Service logs:** `journalctl -u speed-test-results`. The service logs only startup and errors, not requests.
- **Nginx errors:** `/var/log/nginx/error.log`.
- **Restart the service:** `sudo systemctl restart speed-test-results`.
- **Back up the database** (safe while the service runs):

  ```sh
  sudo sqlite3 /var/www/speed-test/data/results.sqlite3 ".backup '/root/speed-test-$(date +%F).sqlite3'"
  ```

- **Uninstall:**

  ```sh
  sudo systemctl disable --now speed-test-results
  sudo rm /etc/systemd/system/speed-test-results.service /etc/nginx/sites-enabled/speed-test
  sudo systemctl daemon-reload && sudo systemctl reload nginx
  ```

  Then remove `/var/www/speed-test`, after backing up its `data/` folder if you want to keep the results.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| The server's default page or another site appears | `server_name` doesn't match the address in the browser; see [First install](#first-install), step 3 |
| "The result could not be saved" | The results service is down (Nginx returns 502; check `systemctl status` and the journal), or one address saved too many results in a short time (429, from the rate limit in the Nginx site) |
| "Results could not be loaded" on the results page | The results service is down (502), or one address refreshed more than about once a second (429) |
| The result page says there is no recent test | The result is kept per browser tab; opening `result.html` in a new tab or another browser shows the empty state. The test is still on the results page |
| `client_ip` is empty | The Nginx site is out of date and doesn't set `X-Real-IP`, or a proxy sits in front without `set_real_ip_from` |
| Upload fails or the browser gets 413 | A proxy or the Nginx site limits request bodies below 16 MiB |
| "No upload request finished" | No upload request completed within the test plus five seconds: check `/upload` with the `curl` command above |
| Blank page, or console errors about modules or the Content Security Policy | Scripts not served as `application/javascript` (check that Nginx's `mime.types` is included), or Nginx's `root` doesn't point at the clone's `public/` folder |
| **Copy report** fails on the diagnostics page | The site is served over HTTP; enable [HTTPS](#https) |

## Pages

- `/`: the speed test. After saving, it opens the result page.
- `/result.html`: the result of the test just run in this tab. The test page hands the values over through the tab's `sessionStorage`, so the URL carries no parameters and nothing extra is sent to the server. A refresh keeps the result; a new tab shows an empty state.
- `/results.html`: an open page, with no sign-in, listing the newest results with median download, upload and latency. It shows time, speeds, latency, jitter, device type, platform and test length. It never shows IP addresses, user agents or languages: `GET /api/results` does not return them. The page loads 25 results at a time; **Load older results** fetches more. The visitor's own latest test is highlighted.
- `/debug.html`: browser, network hint, device, display, runtime, storage, graphics and capability details. These are read locally and copied only when you choose **Copy report**.
