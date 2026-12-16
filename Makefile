# Common tasks. Requires python3; `check` also uses node if it is installed.
#
# Production runs straight from this checkout (cloned to /var/www/speed-test):
# Nginx serves public/, systemd runs server/, and the database lives in data/.

PROJECT_DIR := $(CURDIR)
DATA_DIR    := $(PROJECT_DIR)/data
TEST_FILE   := $(PROJECT_DIR)/public/speedtest.bin
UNIT        := /etc/systemd/system/speed-test-results.service
# Earlier releases kept the database in one of these; install moves it to DATA_DIR once.
OLD_DATA_DIRS ?= /opt/speed-test/data /var/lib/speed-test
PORT        ?= 8000

.PHONY: help check lint test serve install install-web install-service

help:
	@echo "make check            Syntax-check JavaScript and Python, then run tests"
	@echo "make test             Run the results-service unit tests"
	@echo "make serve            Run the local dev server on http://127.0.0.1:$(PORT)/"
	@echo "sudo make install     Set up this checkout as the live site (see README.md)"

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

# Generates the 8 MiB download payload in public/ (git-ignored) if it is missing.
install-web:
	test -f $(TEST_FILE) || openssl rand -out $(TEST_FILE) 8388608
	chmod 0644 $(TEST_FILE)

# Installs the systemd unit for this checkout and (re)starts the service.
# The unit file names /var/www/speed-test; sed substitutes this checkout's path.
install-service:
	install -d -o www-data -g www-data -m 0750 $(DATA_DIR)
	sed -e 's|/var/www/speed-test|$(PROJECT_DIR)|g' deploy/systemd/speed-test-results.service > $(UNIT)
	chmod 0644 $(UNIT)
	systemctl daemon-reload
	systemctl stop speed-test-results || true
	@if [ ! -e $(DATA_DIR)/results.sqlite3 ]; then \
		for old in $(OLD_DATA_DIRS); do \
			if [ -f $$old/results.sqlite3 ]; then \
				echo "Moving database from $$old to $(DATA_DIR)"; \
				for f in $$old/results.sqlite3*; do mv "$$f" $(DATA_DIR)/ || exit 1; done; \
				chown www-data:www-data $(DATA_DIR)/results.sqlite3*; \
				break; \
			fi; \
		done; \
	fi
	systemctl enable speed-test-results
	systemctl start speed-test-results
