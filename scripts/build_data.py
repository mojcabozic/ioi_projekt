#!/usr/bin/env python3
"""Build public/data from cached inputs (no network access)."""

from __future__ import annotations

import sys

from common import ValidationError
from build_lib import build_default


def main() -> None:
    try:
        report = build_default()
    except ValidationError as exc:
        print(f"Build failed: {exc}", file=sys.stderr)
        sys.exit(1)
    print(f"Build complete. Validation status: {report['status']}")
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


if __name__ == "__main__":
    main()
