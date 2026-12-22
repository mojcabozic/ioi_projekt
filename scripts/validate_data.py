#!/usr/bin/env python3
"""Offline validation of public/data without rewriting it.

Runs every validation gate from the data plan, checks manifest checksums, and
rebuilds from cached inputs into a temporary directory to prove determinism.
Exit code is non-zero if any gate fails.
"""

from __future__ import annotations

import argparse
import shutil
import sys
import tempfile
from pathlib import Path

from common import PUBLIC_DATA_DIR, ValidationError, load_inputs, read_json, sha256_file
from build_lib import build_to_directory
from validate_lib import check_manifest, validate_outputs


def _file_hashes(directory: Path) -> dict[str, str]:
    return {
        str(p.relative_to(directory)): sha256_file(p)
        for p in sorted(directory.rglob("*"))
        if p.is_file()
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--skip-determinism",
        action="store_true",
        help="skip the temporary rebuild determinism check (faster, not full CI gate)",
    )
    args = parser.parse_args()

    try:
        inputs = load_inputs()
        report = validate_outputs(inputs, None, PUBLIC_DATA_DIR)
        manifest_ok, manifest_details = check_manifest(PUBLIC_DATA_DIR)
        if not manifest_ok:
            report["status"] = "failed"
            report["checks"].append(
                {
                    "id": "manifest_integrity",
                    "gate": "Manifest",
                    "passed": False,
                    "details": manifest_details,
                }
            )
            report["summary"]["checksRun"] += 1
            report["summary"]["checksFailed"] += 1
            report["summary"]["failedChecks"].append("manifest_integrity")
        else:
            report["checks"].append(
                {
                    "id": "manifest_integrity",
                    "gate": "Manifest",
                    "passed": True,
                    "details": manifest_details,
                }
            )
            report["summary"]["checksRun"] += 1
            report["summary"]["checksPassed"] += 1

        determinism_ok = True
        determinism_details: dict = {}
        if not args.skip_determinism:
            with tempfile.TemporaryDirectory(prefix="ioi-check-") as tmp:
                rebuilt = Path(tmp) / "data"
                build_to_directory(rebuilt)
                expected_hashes = _file_hashes(PUBLIC_DATA_DIR)
                rebuilt_hashes = _file_hashes(rebuilt)
                determinism_ok = expected_hashes == rebuilt_hashes
                determinism_details = {
                    "method": (
                        "Rebuilt from unchanged cached inputs into a temporary directory "
                        "and compared SHA-256 hashes of every generated file."
                    ),
                    "filesCompared": len(rebuilt_hashes),
                    "identical": determinism_ok,
                }
                if not determinism_ok:
                    missing = sorted(set(rebuilt_hashes) - set(expected_hashes))
                    extra = sorted(set(expected_hashes) - set(rebuilt_hashes))
                    changed = sorted(
                        k
                        for k in set(rebuilt_hashes) & set(expected_hashes)
                        if rebuilt_hashes[k] != expected_hashes[k]
                    )
                    determinism_details.update(
                        {"missing": missing, "extra": extra, "changed": changed[:20]}
                    )
            report["checks"].append(
                {
                    "id": "determinism_rebuild_checksums",
                    "gate": "Determinism",
                    "passed": determinism_ok,
                    "details": determinism_details,
                }
            )
            report["summary"]["checksRun"] += 1
            if determinism_ok:
                report["summary"]["checksPassed"] += 1
            else:
                report["summary"]["checksFailed"] += 1
                report["summary"]["failedChecks"].append("determinism_rebuild_checksums")

        if report["summary"]["checksFailed"] or not determinism_ok or not manifest_ok:
            report["status"] = "failed"

        print(f"Validation status: {report['status']}")
        print(
            f"Checks: {report['summary']['checksRun']} run, "
            f"{report['summary']['checksPassed']} passed, "
            f"{report['summary']['checksFailed']} failed"
        )
        print(
            f"Tolerated rounding differences: "
            f"{report['summary']['toleratedRoundingDifferences']}"
        )
        for case in report["summary"]["roundingExceptionCases"]:
            print(f"  - {case}")
        if report["summary"]["failedChecks"]:
            print("Failed checks: " + ", ".join(report["summary"]["failedChecks"]))
        print("Checks:")
        for check in report["checks"]:
            status = "PASS" if check["passed"] else "FAIL"
            print(f"  [{status}] {check['gate']}: {check['id']}")
        if report["status"] != "passed":
            sys.exit(1)
    except ValidationError as exc:
        print(f"Validation failed: {exc}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
