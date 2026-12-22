#!/usr/bin/env python3
"""Fetch and cache the official SURS and geodata inputs used by the pipeline.

Usage:
  python3 scripts/fetch_sources.py            # fetch only missing files
  python3 scripts/fetch_sources.py --refresh  # re-fetch and replace cache
"""

from __future__ import annotations

import argparse
import json
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from common import (
    CROSSWALK_RAW_PATH,
    FETCH_LOG_PATH,
    GEOHUB_CROSSWALK_URL,
    GEOHUB_REGIONS_URL,
    OD_API_URL,
    OD_META_PATH,
    OD_REQUEST_PATH,
    OD_YEAR_PATH,
    RAW_DIR,
    REGIONS_RAW_PATH,
    YEARS,
    read_json,
    sha256_bytes,
    write_json,
)

USER_AGENT = "ioi-projekt-data-pipeline/1.0"


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def http_request(url: str, *, data: dict[str, Any] | None = None, timeout: int = 120) -> bytes:
    body = None
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    if data is not None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=body, headers=headers, method="POST" if body else "GET")
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return response.read()


def fetch_od(force: bool, log: dict[str, Any]) -> None:
    od_log = log.setdefault("surs_0723405S", {})
    od_log["url"] = OD_API_URL
    od_log["methodMetadata"] = "GET"
    if force or not OD_META_PATH.is_file() or not od_log.get("metadata"):
        raw = http_request(OD_API_URL)
        OD_META_PATH.parent.mkdir(parents=True, exist_ok=True)
        OD_META_PATH.write_bytes(raw)
        od_log["metadata"] = {
            "url": OD_API_URL,
            "method": "GET",
            "file": str(OD_META_PATH.relative_to(RAW_DIR.parent.parent)),
            "retrievedAt": utc_now(),
            "sha256": sha256_bytes(raw),
        }
        print(f"Fetched SiStat metadata -> {OD_META_PATH.relative_to(RAW_DIR.parent.parent)}")
    meta = read_json(OD_META_PATH)
    variables = {v["code"]: v for v in meta["variables"]}
    code_origin = "OBČINA PREBIVALIŠČA"
    code_sex = "SPOL"
    code_year = "LETO"
    code_dest = "OBČINA DELA"

    year_logs = od_log.setdefault("years", {})
    for year in YEARS:
        year_request_path = Path(str(OD_REQUEST_PATH).format(year=year))
        year_data_path = Path(str(OD_YEAR_PATH).format(year=year))
        if (
            not force
            and year_request_path.is_file()
            and year_data_path.is_file()
            and str(year) in year_logs
        ):
            continue
        request_body = {
            "query": [
                {
                    "code": code_origin,
                    "selection": {
                        "filter": "item",
                        "values": [
                            v for v in variables[code_origin]["values"] if v != "0"
                        ],
                    },
                },
                {
                    "code": code_sex,
                    "selection": {"filter": "item", "values": ["0"]},
                },
                {
                    "code": code_year,
                    "selection": {"filter": "item", "values": [str(year)]},
                },
                {
                    "code": code_dest,
                    "selection": {
                        "filter": "item",
                        "values": [
                            v for v in variables[code_dest]["values"] if v != "0"
                        ],
                    },
                },
            ],
            "response": {"format": "json-stat2"},
        }
        raw = http_request(OD_API_URL, data=request_body)
        # Validate it is JSON before caching.
        json.loads(raw)
        year_request_path.parent.mkdir(parents=True, exist_ok=True)
        year_request_path.write_bytes(
            json.dumps(request_body, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        )
        year_data_path.write_bytes(raw)
        year_logs[str(year)] = {
            "url": OD_API_URL,
            "method": "POST",
            "requestFile": str(year_request_path.relative_to(RAW_DIR.parent.parent)),
            "requestBody": request_body,
            "responseFile": str(year_data_path.relative_to(RAW_DIR.parent.parent)),
            "retrievedAt": utc_now(),
            "sha256": sha256_bytes(raw),
        }
        print(f"Fetched SiStat table 0723405S {year} -> {year_data_path.relative_to(RAW_DIR.parent.parent)}")


def fetch_geohub(force: bool, log: dict[str, Any]) -> None:
    geo_log = log.setdefault("geohub", {})
    targets = [
        (
            "municipalityRegionCrosswalk",
            GEOHUB_CROSSWALK_URL,
            CROSSWALK_RAW_PATH,
        ),
        (
            "regions",
            GEOHUB_REGIONS_URL,
            REGIONS_RAW_PATH,
        ),
    ]
    for key, url, path in targets:
        if not force and path.is_file() and key in geo_log:
            continue
        raw = http_request(url)
        json.loads(raw)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(raw)
        geo_log[key] = {
            "url": url,
            "method": "GET",
            "responseFile": str(path.relative_to(RAW_DIR.parent.parent)),
            "retrievedAt": utc_now(),
            "sha256": sha256_bytes(raw),
        }
        print(f"Fetched {key} -> {path.relative_to(RAW_DIR.parent.parent)}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true", help="re-fetch all cached responses")
    args = parser.parse_args()
    force = args.refresh
    log: dict[str, Any] = {}
    if FETCH_LOG_PATH.is_file():
        log = read_json(FETCH_LOG_PATH)
        log.setdefault("schemaVersion", 1)
    fetch_od(force, log)
    fetch_geohub(force, log)
    write_json(FETCH_LOG_PATH, log, pretty=True)
    print(f"Wrote {FETCH_LOG_PATH.relative_to(RAW_DIR.parent.parent)}")


if __name__ == "__main__":
    main()
