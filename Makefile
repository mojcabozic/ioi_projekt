PYTHON ?= python3

.PHONY: refresh build check

refresh:
	$(PYTHON) scripts/fetch_sources.py --refresh
	$(PYTHON) scripts/build_data.py

build:
	$(PYTHON) scripts/build_data.py

check:
	$(PYTHON) scripts/validate_data.py
