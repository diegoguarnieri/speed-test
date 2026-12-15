# Northstar speed test

A browser-based download and upload speed test served by Nginx, with no application server. There are no analytics, cookies, or result history. The diagnostics page reads details from browser APIs and can copy them locally to the clipboard.

## Privacy and measurement scope

The test measures download speed and request latency/jitter between the browser and the Nginx host serving this site. It downloads a static 8 MiB random payload three times, then uploads 8 MiB of fresh random bytes to the same host. Nginx buffers the upload and proxies it to a localhost-only Nginx location that returns an empty 200 response. No application server handles the request, and the payload is not retained as a result. The configured 8 MiB body buffer can use up to that much memory per concurrent upload. Access logging is disabled for `/upload`; other normal web requests may still be logged according to the server's configuration.

The test file is hosted on the same server, so results reflect the path to this Nginx host and its capacity. For a representative ISP result, the host should have enough bandwidth and be geographically appropriate for its users.

## Deploy with Nginx

1. Put the HTML, CSS, and browser JavaScript files in the Nginx site's root.
2. Generate the download payload in that same directory:

   ```sh
   openssl rand -out speedtest.bin 8388608
   ```

   Keep the generated file uncompressed. It is intentionally not committed to the repository.
3. Add the `127.0.0.1:8081` receiver `server` block from `nginx.conf` inside Nginx's `http {}` context.
4. Add the `location` blocks from `nginx.conf` inside the public site's `server {}` block. Ensure the site's `root` points to the static files.
5. Serve the site over HTTPS for clipboard support and accurate secure-context diagnostics. The loopback proxy route waits for the upload body before replying, including when clients negotiate HTTP/2 or HTTP/3.

The test file location disables gzip and caching. If a reverse proxy or CDN sits in front of Nginx, configure it to bypass caching and compression for `/speedtest.bin` and allow POST bodies up to 8 MiB on `/upload`. Ensure HEAD requests to the test file are allowed; Nginx supports them for static files by default.

## Pages

- `/` — download test, then opens the result page. Result details travel in the URL fragment, which browsers do not send in the HTTP request.
- `/debug.html` — browser, network hint, device, display, runtime, storage, graphics, and capability details. Some values are intentionally hidden by browsers.

The page uses no third-party scripts, fonts, or image hosts. Browser requests go only to the origin serving the site.
