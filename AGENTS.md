# Repository guidance

## Project overview

- This is a browser-based speed test served as static files by Nginx.
- Keep the implementation in plain HTML, CSS, and browser JavaScript. Do not add an application server or third-party runtime dependencies without an explicit request.
- The standard test measures download and upload for at least 15 seconds per direction. The optional Extended test measures each direction for at least 30 seconds.
- Download and upload measurements target the same origin that serves the site.

## Privacy and data handling

- Do not add analytics, telemetry, cookies, or persistent result storage.
- Upload payloads must remain random test bytes. They are sent only to `/upload` and must not be retained as results or written into a permanent file.
- Keep result values in the browser URL fragment, not the query string or a server request body.
- The diagnostics page should read browser information locally. Only copy a report when the user explicitly chooses the copy action.

## Nginx deployment

- `speed-test-site.conf` is a site configuration included from Nginx's `sites-enabled` directory. The loopback upload sink and public virtual host run in the same Nginx process.
- Keep the upload body limits and buffers in both the public `/upload` location and the loopback receiver aligned with the largest browser upload payload. The current maximum is 16 MiB.
- Keep `/speedtest.bin` uncompressed and uncached. It is a generated 8 MiB random payload and should not be committed.
- If changing transfer sizes, test durations, or endpoint paths, update the browser code, Nginx configuration, and README together.

## Formatting and editing

- Use four spaces per indentation level in JavaScript, HTML, CSS, and Nginx configuration. Do not use tabs.
- Keep source files readable and consistently formatted; avoid minifying project source.
- Preserve the no-third-party-request design. Do not add remote fonts, scripts, stylesheets, or images.
