# Repository guidance

## Project overview

- This is a browser-based speed test served as static files by Nginx, with a localhost-only Python results service.
- Keep the implementation in plain HTML, CSS, and browser JavaScript (native ES modules, no build step) and the Python standard library. Do not add a framework, bundler, or third-party runtime dependencies without an explicit request.

## Layout and architecture

- Production runs from a git checkout at `/var/www/speed-test`. Nginx serves only `public/` (its `root` is `/var/www/speed-test/public`), systemd runs the service from `server/`, and the database lives in `data/`. Keep server code, docs, and data out of `public/`; the only generated file there is the git-ignored `speedtest.bin`.
- Page controllers (`public/assets/js/{home,result,results,debug}.js`) own the DOM. Modules in `public/assets/js/lib/` must not touch the DOM, except `chart.js`, which draws into elements it is given.
- Test parameters (durations, stream counts, payload sizes, endpoints) live only in `public/assets/js/lib/config.js`.
- Shared styles go in `public/assets/css/base.css`; page-specific styles go in that page's CSS file. Use the font tokens (`--font-sans`, `--font-display`, `--font-mono`).
- Keep pages compatible with the Content Security Policy in `deploy/nginx/speed-test-site.conf`: no inline scripts, inline `style` attributes, or event-handler attributes.
- The results service lives in `server/speedtest_results/`: `config.py` (environment), `validation.py`, `database.py` (migrations), `api.py` (HTTP). Change the schema only by appending a migration to `MIGRATIONS` in `database.py`; never edit a released migration.
- Add or update tests in `server/tests/` for service changes, and run `make check` before finishing.
- `scripts/dev_server.py` (`make serve`) stands in for Nginx during development. Keep its routes (`/upload`, POST and GET `/api/results`) in step with the Nginx site.
- The standard test measures download and upload for at least 15 seconds per direction. The optional Extended test measures each direction for at least 30 seconds.
- Download and upload measurements target the same origin that serves the site.
- Download uses six concurrent streams. Upload uses six desktop streams and three mobile streams; count only upload requests that receive a successful server response in the final total.
- The live area chart samples transfer progress every 0.3 seconds. Keep its timing tied to actual elapsed time so a throttled mobile browser does not inflate the displayed sample rate.

## Privacy and data handling

- Do not add analytics, telemetry, or cookies.
- The user has requested SQLite persistence. Each result stores the measured results, a server-generated timestamp, the mobile/desktop category, download/upload stream counts, and client data: the client IP address, the full User-Agent and Accept-Language headers, and the allowlisted browser details in `client_info`.
- The server derives the client IP from the `X-Real-IP` header that Nginx sets from `$remote_addr`; never trust an IP value sent in the JSON body. When adding browser fields, add them to both `collectClientInfo()` in `public/assets/js/lib/device.js` and `CLIENT_INFO_FIELDS` in `server/speedtest_results/validation.py`. Unknown fields are dropped server-side.
- `SPEEDTEST_RETENTION_DAYS` controls how long rows are kept (0 keeps them indefinitely).
- Upload payloads must remain random test bytes. They are sent only to `/upload` and must not be retained as results or written into a permanent file.
- Save a test's metrics through the same-origin `/api/results` endpoint. Keep the SQLite service bound to localhost. The database lives at `data/results.sqlite3` in the checkout (`/var/www/speed-test/data/` in production), never under `public/`.
- The test page hands the finished result to `result.html` through `sessionStorage` (`public/assets/js/lib/handoff.js`), so its URL has no parameters. Do not put result values in the URL query string or fragment.
- Persist results and client data only through the same-origin `/api/results` JSON endpoint. Do not send result values or client data to unrelated services or put them in request URLs.
- `results.html` is an open page with no authentication. `GET /api/results` returns only the columns in `PUBLIC_RESULT_SQL` (`server/speedtest_results/database.py`). Never add `client_ip`, `user_agent`, `accept_language`, or raw `client_info` there. Insert API values into the page with `textContent`, never `innerHTML`.
- The diagnostics page should read browser information locally and not send it anywhere. Only copy a report when the user explicitly chooses the copy action. The browser details saved with results come from the test page, not the diagnostics page.

## Nginx deployment

- `deploy/nginx/speed-test-site.conf` is a site configuration included from Nginx's `sites-enabled` directory. The loopback upload sink and public virtual host run in the same Nginx process.
- Keep the upload body limits and buffers in both the public `/upload` location and the loopback receiver aligned with the largest browser upload payload. The current maximum is 8 MiB per request; Nginx allows 16 MiB.
- Keep `/speedtest.bin` uncompressed and uncached. It is a generated 8 MiB random payload and should not be committed.
- If changing transfer sizes, test durations, or endpoint paths, update `config.js`, the Nginx configuration, the dev server, and README together.
- In the Nginx site, a location's `add_header` replaces the server-level headers, so each location lists every header it needs.

## Formatting and editing

- Use four spaces per indentation level in JavaScript, HTML, CSS, Python, and Nginx configuration. Do not use tabs, except where `Makefile` recipes require them. `.editorconfig` encodes these rules.
- Keep source files readable and consistently formatted; avoid minifying project source.
- Preserve the no-third-party-request design. Do not add remote fonts, scripts, stylesheets, or images.
