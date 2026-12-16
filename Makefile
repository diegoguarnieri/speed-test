# Common tasks. Requires python3; `check` also uses node if it is installed.

WEB_ROOT   ?= /var/www/speed-test
SERVICE_DIR ?= /opt/speed-test
DATA_DIR   ?= $(SERVICE_DIR)/data
# Earlier releases kept the database here; install-service moves it to DATA_DIR once.
OLD_DATA_DIR ?= /var/lib/speed-test
PORT       ?= 8000

.PHONY: help check lint test serve install install-web install-service

help:
	@echo "make check            Syntax-check JavaScript and Python, then run tests"
	@echo "make test             Run the results-service unit tests"
	@echo "make serve            Run the local dev server on http://127.0.0.1:$(PORT)/"
	@echo "sudo make install     Deploy web files and the results service on this host"

check: lint test

lint:
	@if command -v node >/dev/null; then \
		for f in public/assets/js/*.js public/assets/js/lib/*.js; do node --check "$$f" || exit 1; done; \
		echo "JavaScript syntax OK"; \
	else echo "node not found; skipping JavaScript syntax check"; fi
	python3 -m compileall -q server scripts

test:
	cd server && python3 -m unittest discover -s tests -t .

serve:
	python3 scripts/dev_server.py --port $(PORT)

install: install-web install-service

# Copies public/ into the web root and keeps the generated speedtest.bin.
install-web:
	install -d -m 0755 $(WEB_ROOT)
	rsync -r --delete --chmod=D0755,F0644 --exclude speedtest.bin public/ $(WEB_ROOT)/
	test -f $(WEB_ROOT)/speedtest.bin || openssl rand -out $(WEB_ROOT)/speedtest.bin 8388608

install-service:
	install -d -m 0755 $(SERVICE_DIR)
	rsync -r --delete --chmod=D0755,F0644 --exclude __pycache__ server/speedtest_results $(SERVICE_DIR)/
	install -d -o www-data -g www-data -m 0750 $(DATA_DIR)
	install -m 0644 deploy/systemd/speed-test-results.service /etc/systemd/system/speed-test-results.service
	systemctl daemon-reload
	systemctl stop speed-test-results || true
	@if [ -f $(OLD_DATA_DIR)/results.sqlite3 ] && [ ! -e $(DATA_DIR)/results.sqlite3 ]; then \
		echo "Moving database from $(OLD_DATA_DIR) to $(DATA_DIR)"; \
		for f in $(OLD_DATA_DIR)/results.sqlite3*; do mv "$$f" $(DATA_DIR)/ || exit 1; done; \
		chown www-data:www-data $(DATA_DIR)/results.sqlite3*; \
	fi
	systemctl enable speed-test-results
	systemctl start speed-test-results
