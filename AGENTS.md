# Repository guidance

## Project overview

- This is a browser-based speed test served as static files by Nginx.
- Keep the implementation in plain HTML, CSS, and browser JavaScript. Do not add an application server or third-party runtime dependencies without an explicit request.
- The standard test measures download and upload for at least 15 seconds per direction. The optional Extended test measures each direction for at least 30 seconds.
- Download and upload measurements target the same origin that serves the site.
- Download uses six concurrent streams. Upload uses six desktop streams and three mobile streams; count only upload requests that receive a successful server response in the final total.
- The live area chart samples transfer progress every 0.5 seconds. Keep its timing tied to actual elapsed time so a throttled mobile browser does not inflate the displayed sample rate.

## Privacy and data handling

- Do not add analytics, telemetry, or cookies.
- The user has requested SQLite persistence. Store only measured results, server-generated timestamp, the mobile/desktop category, and download/upload stream counts. Do not persist client IP addresses or full user-agent strings.
- Upload payloads must remain random test bytes. They are sent only to `/upload` and must not be retained as results or written into a permanent file.
- Save a test's metrics through the same-origin `/api/results` endpoint. Keep the SQLite service bound to localhost and its database outside the public web root.
- Put values needed by the result page in the browser URL fragment, not the URL query string.
- Persist results only through the same-origin `/api/results` JSON endpoint. Do not send result values to unrelated services or put them in request URLs.
- The diagnostics page should read browser information locally. Only copy a report when the user explicitly chooses the copy action.

## Nginx deployment

- `speed-test-site.conf` is a site configuration included from Nginx's `sites-enabled` directory. The loopback upload sink and public virtual host run in the same Nginx process.
- Keep the upload body limits and buffers in both the public `/upload` location and the loopback receiver aligned with the largest browser upload payload. The current maximum is 8 MiB per request; Nginx allows 16 MiB.
- Keep `/speedtest.bin` uncompressed and uncached. It is a generated 8 MiB random payload and should not be committed.
- If changing transfer sizes, test durations, or endpoint paths, update the browser code, Nginx configuration, and README together.

## Formatting and editing

- Use four spaces per indentation level in JavaScript, HTML, CSS, and Nginx configuration. Do not use tabs.
- Keep source files readable and consistently formatted; avoid minifying project source.
- Preserve the no-third-party-request design. Do not add remote fonts, scripts, stylesheets, or images.
