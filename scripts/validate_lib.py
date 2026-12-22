"""Validation gates for generated outputs and cached source inputs."""

from __future__ import annotations

import math
from collections import defaultdict
from pathlib import Path
from typing import Any

from common import (
    GEOMETRY_SOURCE_PATH,
    SCHEMA_VERSION,
    UNKNOWN_CODE,
    YEARS,
    ValidationError,
    geometry_bbox,
    geometry_polygons,
    iter_geo_coords,
    point_in_polygons,
    polygons_area,
    polygons_valid,
    raw_geometry_area,
    read_json,
    topo_features,
)

TOLERANCE = 0.1
EPS = 1e-7

# Published values that deliberately use half-up-ish printing and therefore differ
# from Python's round-half-even at one decimal. They are preserved as published.
EXPECTED_ROUNDING_EXCEPTIONS = {
    ("Muta", 2019, "localSharePct"),
    ("Muta", 2019, "outsideSharePct"),
    ("Vojnik", 2021, "localSharePct"),
    ("Vojnik", 2021, "outsideSharePct"),
    ("Šmartno pri Litiji", 2024, "migrationIndex"),
}


def _check(checks: list[dict[str, Any]], check_id: str, gate: str, passed: bool, details: Any) -> None:
    checks.append(
        {
            "id": check_id,
            "gate": gate,
            "passed": bool(passed),
            "details": details,
        }
    )


def _load_generated(output_dir: Path) -> dict[str, Any]:
    indicators = read_json(output_dir / "indicators.json")
    flows = {
        str(year): read_json(output_dir / "flows" / f"{year}.json") for year in YEARS
    }
    region_flows = {
        str(year): read_json(output_dir / "region-flows" / f"{year}.json") for year in YEARS
    }
    geo_dir = output_dir / "geo"
    municipalities_topo = read_json(geo_dir / "municipalities.topo.json")
    regions_topo = read_json(geo_dir / "regions.topo.json")
    crosswalk = read_json(geo_dir / "crosswalk.json")
    return {
        "indicators": indicators,
        "flows": flows,
        "regionFlows": region_flows,
        "municipalitiesTopo": municipalities_topo,
        "regionsTopo": regions_topo,
        "crosswalk": crosswalk,
    }


def _validate_flows_pair_lists(
    id: str,
    gate: str,
    checks: list[dict[str, Any]],
    year: int,
    pair_lists: dict[str, list[list[Any]]],
    valid_origins: set[str],
    valid_dests: set[str],
    *,
    allow_unknown_origin: bool,
    is_region: bool,
) -> bool:
    problems: list[str] = []
    counts_by_year: dict[str, int] = {}
    for year_str, pairs in pair_lists.items():
        count = 0
        seen: set[tuple[str, str]] = set()
        for pair in pairs:
            if not isinstance(pair, list) or len(pair) != 3:
                problems.append(f"{year_str}: malformed pair {pair!r}")
                continue
            origin, dest, value = pair
            if not isinstance(origin, str) or not isinstance(dest, str):
                problems.append(f"{year_str}: non-string code in {pair!r}")
                continue
            if origin == "0" or dest == "0":
                problems.append(f"{year_str}: national aggregate code 0 in pair")
            if origin not in valid_origins:
                problems.append(f"{year_str}: invalid origin {origin!r}")
            if dest not in valid_dests:
                problems.append(f"{year_str}: invalid destination {dest!r}")
            if not allow_unknown_origin and origin == UNKNOWN_CODE:
                problems.append(f"{year_str}: unknown-residence origin leaked into pairs")
            if isinstance(value, bool) or not isinstance(value, int):
                problems.append(f"{year_str}: non-integer count {value!r}")
            elif value <= 0:
                problems.append(f"{year_str}: non-positive count {value!r}")
            key = (origin, dest)
            if key in seen:
                problems.append(f"{year_str}: duplicate pair {key}")
            seen.add(key)
            count += 1
        counts_by_year[year_str] = count
    _check(
        checks,
        id,
        gate,
        not problems,
        {
            "years": sorted(counts_by_year),
            "pairCounts": counts_by_year,
            "problems": problems[:20],
            "problemCount": len(problems),
        },
    )
    return not problems


def validate_outputs(
    inputs: dict[str, Any],
    derived: dict[str, Any] | None,
    output_dir: Path,
    *,
    extra_checks: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    del derived  # Outputs are validated directly against raw cached inputs.
    gen = _load_generated(output_dir)
    indicators = gen["indicators"]
    flows = gen["flows"]
    region_flows = gen["regionFlows"]
    muni_topo = gen["municipalitiesTopo"]
    reg_topo = gen["regionsTopo"]
    crosswalk = gen["crosswalk"]

    checks: list[dict[str, Any]] = []
    years = inputs["years"]
    municipalities = inputs["municipalities"]
    regions = inputs["regions"]
    muni_codes = [m["id"] for m in municipalities]
    region_ids = [r["id"] for r in regions]
    muni_by_id = {m["id"]: m for m in municipalities}
    region_by_id = {r["id"]: r for r in regions}
    raw_crosswalk = inputs["rawCrosswalk"]

    # ------------------------------------------------------------------
    # CSV integrity
    # ------------------------------------------------------------------
    coverage_problems: list[str] = []
    if indicators.get("years") != years:
        coverage_problems.append("indicators.years mismatch")
    if len(indicators.get("municipalities", [])) != 212:
        coverage_problems.append("indicators.municipalities != 212")
    if len(indicators.get("regions", [])) != 12:
        coverage_problems.append("indicators.regions != 12")
    if {m["id"] for m in indicators.get("municipalities", [])} != set(muni_codes):
        coverage_problems.append("indicators municipality ids mismatch")
    if {r["id"] for r in indicators.get("regions", [])} != set(region_ids):
        coverage_problems.append("indicators region ids mismatch")
    for m in municipalities:
        code = m["id"]
        for year in years:
            for store_name in ("med", "obc"):
                if (code, year) not in inputs[store_name]:
                    coverage_problems.append(f"{store_name} missing {code}/{year}")
            if code not in indicators.get("municipalitySeries", {}) or str(year) not in indicators["municipalitySeries"][code]:
                coverage_problems.append(f"municipalitySeries missing {code}/{year}")
        if indicators.get("municipalitySeries", {}).get(code, {}).get("name") is not None:
            pass
    for rid in region_ids:
        for year in years:
            if (rid, year) not in inputs["reg"]:
                coverage_problems.append(f"region CSV missing {rid}/{year}")
            if rid not in indicators.get("regionSeries", {}) or str(year) not in indicators["regionSeries"][rid]:
                coverage_problems.append(f"regionSeries missing {rid}/{year}")
            if rid not in indicators.get("regionOdSeries", {}) or str(year) not in indicators["regionOdSeries"][rid]:
                coverage_problems.append(f"regionOdSeries missing {rid}/{year}")
    for year in years:
        if ("0", year) not in inputs["med"]:
            coverage_problems.append(f"national municipality-scope row missing {year}")
        if ("SLOVENIJA", year) not in inputs["reg"]:
            coverage_problems.append(f"national region-scope row missing {year}")
        if (UNKNOWN_CODE, year) not in inputs["med"]:
            coverage_problems.append(f"Neznano row missing {year}")
        if str(year) not in indicators.get("nationalByMunicipalityScope", {}):
            coverage_problems.append(f"nationalByMunicipalityScope missing {year}")
        if str(year) not in indicators.get("nationalByRegionScope", {}):
            coverage_problems.append(f"nationalByRegionScope missing {year}")
        if str(year) not in indicators.get("unknownResidenceSeries", {}):
            coverage_problems.append(f"unknownResidenceSeries missing {year}")
    if len(inputs["odFlows"]) != 7:
        coverage_problems.append("OD flows not present for all seven years")
    if inputs.get("odCsvCrosscheck") and inputs["odCsvCrosscheck"]["mismatches"] != 0:
        coverage_problems.append("Supplied OD CSV differs from PxWeb response")
    _check(
        checks,
        "csv_coverage",
        "CSV integrity",
        not coverage_problems,
        {
            "years": years,
            "municipalities": len(municipalities),
            "regions": len(regions),
            "hasSlovenijaNationalRows": True,
            "hasNeznano": True,
            "odCsvCrosscheck": inputs.get("odCsvCrosscheck"),
            "problems": coverage_problems[:20],
        },
    )

    # No missing or negative counts; every raw CSV value preserved in indicators.
    count_problems: list[str] = []
    published_preservation_problems: list[str] = []
    for code in muni_codes:
        for year in years:
            med = inputs["med"][(code, year)]
            obc = inputs["obc"][(code, year)]
            for field in ("R", "W", "S", "O", "I"):
                value = med[field]
                if not isinstance(value, int) or isinstance(value, bool) or value < 0:
                    count_problems.append(f"{code}/{year}/{field} invalid raw count")
            out = indicators["municipalitySeries"][code][str(year)]
            for field in ("residentsEmployed", "workplaceEmployed", "sameMunicipality", "residentOutMigrants", "workplaceInMigrants"):
                val = out.get(field)
                if not isinstance(val, int) or isinstance(val, bool) or val < 0:
                    count_problems.append(f"{code}/{year}/{field} invalid output count")
            expected_fields = {
                "residentsEmployed": med["R"],
                "workplaceEmployed": med["W"],
                "sameMunicipality": med["S"],
                "residentOutMigrants": med["O"],
                "workplaceInMigrants": med["I"],
                "netJobBalance": med["W"] - med["R"],
                "localSharePct": med["localSharePct"],
                "outsideSharePct": obc["outsideSharePct"],
                "migrationIndex": med["migrationIndex"],
            }
            for field, expected in expected_fields.items():
                if out.get(field) != expected:
                    published_preservation_problems.append(
                        f"{code}/{year}/{field}: output {out.get(field)!r} != source {expected!r}"
                    )
    for year in years:
        unknown = inputs["med"][(UNKNOWN_CODE, year)]
        out_unknown = indicators["unknownResidenceSeries"][str(year)]
        for field in ("R", "W", "S", "O", "I"):
            value = unknown[field]
            if not isinstance(value, int) or isinstance(value, bool) or value < 0:
                count_problems.append(f"Neznano/{year}/{field} invalid raw count")
        expected_unknown = {
            "residentsEmployed": unknown["R"],
            "workplaceEmployed": unknown["W"],
            "sameMunicipality": unknown["S"],
            "residentOutMigrants": unknown["O"],
            "workplaceInMigrants": unknown["I"],
            "netJobBalance": unknown["W"] - unknown["R"],
            "localSharePct": unknown["localSharePct"],
            "outsideSharePct": None,
            "migrationIndex": unknown["migrationIndex"],
        }
        for field, expected in expected_unknown.items():
            if out_unknown.get(field) != expected:
                published_preservation_problems.append(
                    f"Neznano/{year}/{field}: output {out_unknown.get(field)!r} != source {expected!r}"
                )
        if out_unknown.get("migrationIndex") is not None or out_unknown.get("outsideSharePct") is not None:
            count_problems.append(f"Neznano/{year} undefined shares/index must be null")
        if unknown["localSharePct"] is not None and (
            not isinstance(out_unknown.get("localSharePct"), (int, float))
            or out_unknown.get("localSharePct") != unknown["localSharePct"]
        ):
            count_problems.append(f"Neznano/{year} published localSharePct not preserved")
        nat_med = inputs["med"][("0", year)]
        nat_obc = inputs["obc"][("0", year)]
        out_nat = indicators["nationalByMunicipalityScope"][str(year)]
        expected_nat = {
            "residentsEmployed": nat_med["R"],
            "workplaceEmployed": nat_med["W"],
            "sameMunicipality": nat_med["S"],
            "residentOutMigrants": nat_med["O"],
            "workplaceInMigrants": nat_med["I"],
            "netJobBalance": nat_med["W"] - nat_med["R"],
            "localSharePct": nat_med["localSharePct"],
            "outsideSharePct": nat_obc["outsideSharePct"],
            "migrationIndex": nat_med["migrationIndex"],
        }
        for field, expected in expected_nat.items():
            if out_nat.get(field) != expected:
                published_preservation_problems.append(
                    f"SLOVENIJA/{year}/{field}: output {out_nat.get(field)!r} != source {expected!r}"
                )
    for rid in region_ids:
        for year in years:
            raw = inputs["reg"][(rid, year)]
            out = indicators["regionSeries"][rid][str(year)]
            for field in ("migrationIndex", "outsideRegionSharePct", "insideRegionSharePct"):
                if out.get(field) != raw[field]:
                    published_preservation_problems.append(
                        f"region {rid}/{year}/{field}: output {out.get(field)!r} != source {raw[field]!r}"
                    )
    for year in years:
        raw = inputs["reg"][("SLOVENIJA", year)]
        out = indicators["nationalByRegionScope"][str(year)]
        for field in ("migrationIndex", "outsideRegionSharePct", "insideRegionSharePct"):
            if out.get(field) != raw[field]:
                published_preservation_problems.append(
                    f"national region scope {year}/{field}: output != source"
                )
    _check(
        checks,
        "csv_counts_complete_nonnegative",
        "CSV integrity",
        not count_problems,
        {"problems": count_problems[:20], "problemCount": len(count_problems)},
    )
    _check(
        checks,
        "csv_published_values_preserved",
        "CSV integrity",
        not published_preservation_problems,
        {
            "preservedMetrics": [
                "counts",
                "netJobBalance",
                "localSharePct",
                "outsideSharePct",
                "migrationIndex",
                "regional published values",
                "national rows",
            ],
            "problems": published_preservation_problems[:20],
            "problemCount": len(published_preservation_problems),
        },
    )

    # Identities R-S=O, W-S=I, W-R=I-O exact.
    identity_problems: list[str] = []
    for code in muni_codes:
        for year in years:
            med = inputs["med"][(code, year)]
            if med["R"] - med["S"] != med["O"]:
                identity_problems.append(f"{code}/{year}: R-S != O")
            if med["W"] - med["S"] != med["I"]:
                identity_problems.append(f"{code}/{year}: W-S != I")
            if med["W"] - med["R"] != med["I"] - med["O"]:
                identity_problems.append(f"{code}/{year}: W-R != I-O")
            out = indicators["municipalitySeries"][code][str(year)]
            if out["residentsEmployed"] - out["sameMunicipality"] != out["residentOutMigrants"]:
                identity_problems.append(f"{code}/{year}: output R-S != O")
            if out["workplaceEmployed"] - out["sameMunicipality"] != out["workplaceInMigrants"]:
                identity_problems.append(f"{code}/{year}: output W-S != I")
            if out["workplaceEmployed"] - out["residentsEmployed"] != out["workplaceInMigrants"] - out["residentOutMigrants"]:
                identity_problems.append(f"{code}/{year}: output W-R != I-O")
    for year in years:
        med = inputs["med"][(UNKNOWN_CODE, year)]
        if med["R"] - med["S"] != med["O"] or med["W"] - med["S"] != med["I"] or med["W"] - med["R"] != med["I"] - med["O"]:
            identity_problems.append(f"Neznano/{year}: identity failed")
    _check(
        checks,
        "csv_municipality_identities",
        "CSV integrity",
        not identity_problems,
        {
            "municipalityYearsChecked": len(muni_codes) * len(years),
            "problems": identity_problems[:20],
            "problemCount": len(identity_problems),
        },
    )

    # Published local share, migration index, outside share within 0.1; exceptions explicit.
    tolerance_problems: list[str] = []
    rounding_exceptions: list[dict[str, Any]] = []
    checked_metric_count = 0
    for code in muni_codes:
        name = muni_by_id[code]["name"]
        for year in years:
            out = indicators["municipalitySeries"][code][str(year)]
            R = out["residentsEmployed"]
            W = out["workplaceEmployed"]
            S = out["sameMunicipality"]
            O = out["residentOutMigrants"]
            metrics = [
                ("localSharePct", out["localSharePct"], S / R * 100 if R else None),
                ("migrationIndex", out["migrationIndex"], W / R * 100 if R else None),
                ("outsideSharePct", out["outsideSharePct"], O / R * 100 if R else None),
            ]
            for field, published, derived_value in metrics:
                checked_metric_count += 1
                if published is None or derived_value is None:
                    tolerance_problems.append(f"{name}/{year}/{field}: null published or undefined derivation")
                    continue
                diff = abs(published - derived_value)
                if diff > TOLERANCE + EPS:
                    tolerance_problems.append(
                        f"{name}/{year}/{field}: |{published} - {derived_value:.6f}| = {diff:.6f} > 0.1"
                    )
                rounded = round(derived_value, 1)
                if abs(published - rounded) > EPS:
                    key = (name, year, field)
                    rounding_exceptions.append(
                        {
                            "municipality": name,
                            "municipalityId": code,
                            "year": year,
                            "field": field,
                            "published": published,
                            "derived": round(derived_value, 6),
                            "roundedDerived": rounded,
                            "difference": round(abs(published - derived_value), 6),
                            "note": "Published half-up value preserved (differs from round-half-even at 1 decimal).",
                        }
                    )
    observed_exception_keys = {
        (e["municipality"], e["year"], e["field"]) for e in rounding_exceptions
    }
    unexplained = sorted(observed_exception_keys - EXPECTED_ROUNDING_EXCEPTIONS)
    missing_expected = sorted(EXPECTED_ROUNDING_EXCEPTIONS - observed_exception_keys)
    if unexplained:
        tolerance_problems.append(f"Unexpected rounding exceptions: {unexplained}")
    if missing_expected:
        tolerance_problems.append(f"Expected rounding exceptions not observed: {missing_expected}")
    if inputs.get("odCsvCrosscheck") and inputs["odCsvCrosscheck"]["mismatches"] != 0:
        tolerance_problems.append("Supplied OD CSV cross-check mismatches")
    _check(
        checks,
        "csv_published_shares_tolerance",
        "CSV integrity",
        not tolerance_problems,
        {
            "metricsChecked": checked_metric_count,
            "tolerancePercentagePoints": TOLERANCE,
            "toleratedRoundingDifferences": rounding_exceptions,
            "unexpectedExceptions": unexplained,
            "problems": tolerance_problems[:20],
            "problemCount": len(tolerance_problems),
        },
    )

    # Regional published metrics vs flow aggregates within 0.1.
    regional_problems: list[str] = []
    regional_checked = 0
    regional_max_diff = 0.0
    for year in years:
        raw_flows = inputs["odFlows"][year]
        R = {rid: 0 for rid in region_ids}
        W = {rid: 0 for rid in region_ids}
        S = {rid: 0 for rid in region_ids}
        U = {rid: 0 for rid in region_ids}
        for (origin, dest), count in raw_flows.items():
            dest_region = raw_crosswalk[dest]["regionId"]
            W[dest_region] += count
            if origin == UNKNOWN_CODE:
                U[dest_region] += count
            else:
                origin_region = raw_crosswalk[origin]["regionId"]
                R[origin_region] += count
                if origin_region == dest_region:
                    S[dest_region] += count
        for rid in region_ids:
            if R[rid] == 0:
                regional_problems.append(f"region {rid}/{year}: zero residents")
                continue
            derived_values = {
                "migrationIndex": W[rid] / R[rid] * 100,
                "outsideRegionSharePct": (R[rid] - S[rid]) / R[rid] * 100,
                "insideRegionSharePct": S[rid] / R[rid] * 100,
            }
            published_values = indicators["regionSeries"][rid][str(year)]
            for field, derived_value in derived_values.items():
                regional_checked += 1
                diff = abs(published_values[field] - derived_value)
                regional_max_diff = max(regional_max_diff, diff)
                if diff > TOLERANCE + EPS:
                    regional_problems.append(
                        f"region {rid}/{year}/{field}: diff {diff:.6f} > 0.1"
                    )
        # National region-scope row includes unknown residence in R.
        Rn = sum(R.values()) + sum(U.values())
        Wn = sum(W.values())
        Sn = sum(S.values())
        derived_national = {
            "migrationIndex": Wn / Rn * 100 if Rn else None,
            "outsideRegionSharePct": (Rn - Sn) / Rn * 100 if Rn else None,
            "insideRegionSharePct": Sn / Rn * 100 if Rn else None,
        }
        published_national = indicators["nationalByRegionScope"][str(year)]
        for field, derived_value in derived_national.items():
            regional_checked += 1
            if derived_value is None:
                regional_problems.append(f"national region scope {year}/{field}: undefined")
                continue
            diff = abs(published_national[field] - derived_value)
            regional_max_diff = max(regional_max_diff, diff)
            if diff > TOLERANCE + EPS:
                regional_problems.append(
                    f"national region scope {year}/{field}: diff {diff:.6f} > 0.1"
                )
    _check(
        checks,
        "csv_regional_published_vs_flows",
        "CSV integrity",
        not regional_problems,
        {
            "regionalMetricsChecked": regional_checked,
            "maxDifferencePercentagePoints": round(regional_max_diff, 9),
            "tolerancePercentagePoints": TOLERANCE,
            "problems": regional_problems[:20],
            "problemCount": len(regional_problems),
        },
    )

    # National totals reconcile with municipalities + Neznano.
    reconcile_problems: list[str] = []
    for year in years:
        nat = indicators["nationalByMunicipalityScope"][str(year)]
        series = [indicators["municipalitySeries"][code][str(year)] for code in muni_codes]
        unknown = indicators["unknownResidenceSeries"][str(year)]
        checks_nat = {
            "residentsEmployed": sum(s["residentsEmployed"] for s in series) + unknown["residentsEmployed"] == nat["residentsEmployed"],
            "workplaceEmployed": sum(s["workplaceEmployed"] for s in series) == nat["workplaceEmployed"],
            "sameMunicipality": sum(s["sameMunicipality"] for s in series) == nat["sameMunicipality"],
            "residentOutMigrants": sum(s["residentOutMigrants"] for s in series) + unknown["residentOutMigrants"] == nat["residentOutMigrants"],
            "workplaceInMigrants": sum(s["workplaceInMigrants"] for s in series) + unknown["workplaceInMigrants"] == nat["workplaceInMigrants"],
        }
        for field, ok in checks_nat.items():
            if not ok:
                reconcile_problems.append(f"{year}: national {field} does not reconcile")
        if unknown["workplaceEmployed"] != 0 or unknown["workplaceInMigrants"] != 0:
            reconcile_problems.append(f"{year}: Neznano workplace counts must be zero")
    _check(
        checks,
        "csv_national_totals_reconcile",
        "CSV integrity",
        not reconcile_problems,
        {
            "accountedFor": "Neznano residence row",
            "yearsChecked": len(years),
            "problems": reconcile_problems[:20],
        },
    )

    # Aggregate municipality CSV vs detailed CSV.
    crosscheck_problems: list[str] = []
    published_crosscheck_diffs: list[dict[str, Any]] = []
    max_cross_diff = 0.0
    for code in muni_codes:
        name = muni_by_id[code]["name"]
        for year in years:
            med = inputs["med"][(code, year)]
            obc = inputs["obc"][(code, year)]
            pairs = [
                ("migrationIndex", med["migrationIndex"], obc["migrationIndex"]),
                ("localSharePct", med["localSharePct"], obc["insideSharePct"]),
            ]
            for field, left, right in pairs:
                if left is None or right is None:
                    if left is not right:
                        crosscheck_problems.append(f"{name}/{year}/{field}: null mismatch")
                    continue
                diff = abs(left - right)
                max_cross_diff = max(max_cross_diff, diff)
                if diff > TOLERANCE + EPS:
                    crosscheck_problems.append(
                        f"{name}/{year}/{field}: detailed vs aggregate diff {diff:.6f}"
                    )
                if diff > EPS:
                    published_crosscheck_diffs.append(
                        {
                            "municipality": name,
                            "year": year,
                            "field": field,
                            "detailedValue": left,
                            "aggregateValue": right,
                            "difference": round(diff, 6),
                        }
                    )
    _check(
        checks,
        "csv_detailed_vs_aggregate_crosscheck",
        "CSV integrity",
        not crosscheck_problems,
        {
            "detailedFile": "data/migracije_med_obcinami_2019_2025.csv",
            "aggregateFile": "data/migracije_po_obcinah_2019_2025.csv",
            "maxDifference": round(max_cross_diff, 9),
            "publishedRoundingDifferences": published_crosscheck_diffs,
            "problems": crosscheck_problems[:20],
        },
    )

    # ------------------------------------------------------------------
    # Flow integrity
    # ------------------------------------------------------------------
    flow_structures_ok = True
    flow_structure_problems: list[str] = []
    flow_maps: dict[int, dict[tuple[str, str], int]] = {}
    expected_origins = set(muni_codes) | {UNKNOWN_CODE}
    expected_dests = set(muni_codes)
    for year in years:
        raw = flows[str(year)]
        year_problems: list[str] = []
        if raw.get("year") != year:
            year_problems.append(f"year field mismatch for {year}")
        origins = raw.get("origins", [])
        dests = raw.get("destinations", [])
        if len(origins) != 213 or set(origins) != expected_origins:
            year_problems.append(f"{year}: origins must be 212 municipalities + 999")
        if len(dests) != 212 or set(dests) != expected_dests:
            year_problems.append(f"{year}: destinations must be 212 municipalities")
        if origins != sorted(origins):
            year_problems.append(f"{year}: origins not sorted")
        if dests != sorted(dests):
            year_problems.append(f"{year}: destinations not sorted")
        pairs = raw.get("pairs", [])
        flow_map: dict[tuple[str, str], int] = {}
        seen: set[tuple[str, str]] = set()
        for pair in pairs:
            if not isinstance(pair, list) or len(pair) != 3:
                year_problems.append(f"{year}: malformed pair")
                continue
            origin, dest, count = pair
            if not isinstance(origin, str) or not isinstance(dest, str):
                year_problems.append(f"{year}: non-string code")
                continue
            if origin == "0" or dest == "0":
                year_problems.append(f"{year}: code 0 present")
            if origin not in expected_origins or dest not in expected_dests:
                year_problems.append(f"{year}: code outside allowed sets: {origin}->{dest}")
            if isinstance(count, bool) or not isinstance(count, int):
                year_problems.append(f"{year}: non-integer count {count!r}")
            elif count <= 0:
                year_problems.append(f"{year}: non-positive count {count!r}")
            key = (origin, dest)
            if key in seen:
                year_problems.append(f"{year}: duplicate pair {key}")
            seen.add(key)
            if isinstance(count, int) and not isinstance(count, bool):
                flow_map[key] = count
        if pairs != sorted(pairs, key=lambda p: (p[0], p[1])):
            year_problems.append(f"{year}: pairs not in stable sorted order")
        if year_problems:
            flow_structures_ok = False
            flow_structure_problems.extend(year_problems[:10])
        flow_maps[year] = flow_map

    # Reconcile sparse flows with CSV counts for every municipality/year.
    flow_reconcile_problems: list[str] = []
    checked_muni_years = 0
    for year in years:
        flow_map = flow_maps[year]
        by_origin: dict[str, int] = defaultdict(int)
        by_dest: dict[str, int] = defaultdict(int)
        for (origin, dest), count in flow_map.items():
            by_origin[origin] += count
            by_dest[dest] += count
        for code in muni_codes:
            med = inputs["med"][(code, year)]
            checked_muni_years += 1
            origin_sum = by_origin.get(code, 0)
            dest_sum = by_dest.get(code, 0)
            diag = flow_map.get((code, code), 0)
            off_origin = sum(
                count for (o, d), count in flow_map.items() if o == code and d != code
            )
            off_dest = sum(
                count for (o, d), count in flow_map.items() if d == code and o != code
            )
            if origin_sum != med["R"]:
                flow_reconcile_problems.append(f"{year}/{code}: origin sum {origin_sum} != R {med['R']}")
            if dest_sum != med["W"]:
                flow_reconcile_problems.append(f"{year}/{code}: dest sum {dest_sum} != W {med['W']}")
            if diag != med["S"]:
                flow_reconcile_problems.append(f"{year}/{code}: diagonal {diag} != S {med['S']}")
            if off_origin != med["O"]:
                flow_reconcile_problems.append(f"{year}/{code}: off-diag origin {off_origin} != O {med['O']}")
            if off_dest != med["I"]:
                flow_reconcile_problems.append(f"{year}/{code}: off-diag dest {off_dest} != I {med['I']}")
        unknown_med = inputs["med"][(UNKNOWN_CODE, year)]
        if by_origin.get(UNKNOWN_CODE, 0) != unknown_med["R"]:
            flow_reconcile_problems.append(
                f"{year}: origin 999 sum {by_origin.get(UNKNOWN_CODE, 0)} != Neznano R {unknown_med['R']}"
            )
        if by_dest.get(UNKNOWN_CODE, 0) != 0:
            flow_reconcile_problems.append(f"{year}: unknown destination received flow")
    _check(
        checks,
        "flow_reconciles_csv",
        "Flow integrity",
        not flow_reconcile_problems,
        {
            "municipalityYearsChecked": checked_muni_years,
            "problems": flow_reconcile_problems[:20],
            "problemCount": len(flow_reconcile_problems),
        },
    )

    # National 2025 baseline.
    baseline_problems: list[str] = []
    flow_2025 = flow_maps[2025]
    total_2025 = sum(flow_2025.values())
    local_2025 = sum(c for (o, d), c in flow_2025.items() if o == d)
    off_2025 = sum(c for (o, d), c in flow_2025.items() if o != d)
    incoming_2025 = sum(c for (o, d), c in flow_2025.items() if o != d and o != UNKNOWN_CODE) + sum(
        c for (o, d), c in flow_2025.items() if o == UNKNOWN_CODE
    )
    if total_2025 != 922964:
        baseline_problems.append(f"total employed {total_2025} != 922964")
    if local_2025 != 411109:
        baseline_problems.append(f"local workers {local_2025} != 411109")
    if off_2025 != 511855:
        baseline_problems.append(f"out/in migrants {off_2025} != 511855")
    if incoming_2025 != 511855:
        baseline_problems.append(f"in-migrants incl unknown {incoming_2025} != 511855")
    nat_2025 = inputs["nationalByMunicipalityScope"][2025] if "nationalByMunicipalityScope" in inputs else None
    if nat_2025 is None:
        nat_2025 = indicators["nationalByMunicipalityScope"]["2025"]
    if nat_2025["residentOutMigrants"] != 511855 or nat_2025["workplaceInMigrants"] != 511855:
        baseline_problems.append("CSV national 2025 migrant totals mismatch baseline")
    _check(
        checks,
        "flow_national_baseline_2025",
        "Flow integrity",
        not baseline_problems,
        {
            "totalEmployed": total_2025,
            "localWorkers": local_2025,
            "offDiagonalAllOrigins": off_2025,
            "incomingIncludingUnknownOrigin": incoming_2025,
            "problems": baseline_problems,
        },
    )

    # Region flow output structure/integrity + derivation from raw OD.
    region_flow_problems: list[str] = []
    region_pair_maps: dict[int, dict[tuple[str, str], int]] = {}
    unknown_maps: dict[int, dict[str, int]] = {}
    for year in years:
        raw = region_flows[str(year)]
        if raw.get("year") != year:
            region_flow_problems.append(f"region flows {year}: year mismatch")
        if raw.get("regions") != region_ids:
            region_flow_problems.append(f"region flows {year}: region list mismatch")
        pairs = raw.get("pairs", [])
        seen: set[tuple[str, str]] = set()
        pmap: dict[tuple[str, str], int] = {}
        if pairs != sorted(pairs, key=lambda p: (int(p[0]), int(p[1]))):
            region_flow_problems.append(f"region flows {year}: pairs not sorted")
        for pair in pairs:
            if not isinstance(pair, list) or len(pair) != 3:
                region_flow_problems.append(f"region flows {year}: malformed pair")
                continue
            o, d, c = pair
            if o == "0" or d == "0" or o == UNKNOWN_CODE or d == UNKNOWN_CODE:
                region_flow_problems.append(f"region flows {year}: forbidden code in pair")
            if o not in region_ids or d not in region_ids:
                region_flow_problems.append(f"region flows {year}: invalid region id")
            if isinstance(c, bool) or not isinstance(c, int) or c <= 0:
                region_flow_problems.append(f"region flows {year}: invalid count {c!r}")
            if (o, d) in seen:
                region_flow_problems.append(f"region flows {year}: duplicate pair {(o, d)}")
            seen.add((o, d))
            pmap[(o, d)] = c
        unknown_map = raw.get("unknownResidenceByWorkRegion", {})
        if set(unknown_map) != set(region_ids):
            region_flow_problems.append(f"region flows {year}: unknown map keys mismatch")
        for rid, value in unknown_map.items():
            if isinstance(value, bool) or not isinstance(value, int) or value < 0:
                region_flow_problems.append(f"region flows {year}: invalid unknown count {value!r}")
        region_pair_maps[year] = pmap
        unknown_maps[year] = unknown_map

        # Recompute expected region aggregation directly from raw OD flows.
        expected_pairs: dict[tuple[str, str], int] = defaultdict(int)
        expected_unknown: dict[str, int] = {rid: 0 for rid in region_ids}
        for (origin, dest), count in inputs["odFlows"][year].items():
            dest_region = raw_crosswalk[dest]["regionId"]
            if origin == UNKNOWN_CODE:
                expected_unknown[dest_region] += count
            else:
                origin_region = raw_crosswalk[origin]["regionId"]
                expected_pairs[(origin_region, dest_region)] += count
        if pmap != dict(expected_pairs):
            region_flow_problems.append(f"region flows {year}: pairs differ from expected aggregation")
        if unknown_map != expected_unknown:
            region_flow_problems.append(f"region flows {year}: unknown residence aggregation mismatch")
    _check(
        checks,
        "flow_region_pairs_integrity",
        "Flow integrity",
        not region_flow_problems,
        {
            "years": years,
            "problems": region_flow_problems[:20],
            "problemCount": len(region_flow_problems),
        },
    )

    # Region aggregates reconcile and known-origin region flows do not absorb 999.
    region_reconcile_problems: list[str] = []
    for year in years:
        pmap = region_pair_maps[year]
        umap = unknown_maps[year]
        out_by_region = {rid: 0 for rid in region_ids}
        in_known_by_region = {rid: 0 for rid in region_ids}
        same_by_region = {rid: 0 for rid in region_ids}
        for (o, d), c in pmap.items():
            out_by_region[o] += c
            in_known_by_region[d] += c
            if o == d:
                same_by_region[o] += c
        for rid in region_ids:
            series = indicators["regionOdSeries"][rid][str(year)]
            expected = {
                "residentsEmployed": out_by_region[rid],
                "workplaceEmployed": in_known_by_region[rid] + umap[rid],
                "sameRegion": same_by_region[rid],
                "outMigrants": out_by_region[rid] - same_by_region[rid],
                "inMigrants": in_known_by_region[rid] + umap[rid] - same_by_region[rid],
                "netJobBalance": in_known_by_region[rid] + umap[rid] - out_by_region[rid],
                "unknownResidenceWorkers": umap[rid],
            }
            for field, value in expected.items():
                if series.get(field) != value:
                    region_reconcile_problems.append(
                        f"{year}/region {rid}/{field}: output {series.get(field)!r} != derived {value!r}"
                    )
        # National reconciliation for region scope.
        R_regions = sum(out_by_region.values())
        W_regions = sum(in_known_by_region.values()) + sum(umap.values())
        S_regions = sum(same_by_region.values())
        unknown_total = sum(umap.values())
        nat = indicators["nationalByMunicipalityScope"][str(year)]
        unknown_row = indicators["unknownResidenceSeries"][str(year)]
        if R_regions + unknown_total != nat["residentsEmployed"]:
            region_reconcile_problems.append(f"{year}: region R + unknown != national R")
        if W_regions != nat["workplaceEmployed"]:
            region_reconcile_problems.append(f"{year}: region W != national W")
        if unknown_total != unknown_row["residentsEmployed"]:
            region_reconcile_problems.append(f"{year}: region unknown != Neznano R")
        if sum(pmap.values()) + unknown_total != R_regions + unknown_total:
            region_reconcile_problems.append(f"{year}: region pairs don't reconcile")
        # Region pairs exclude unknown origins, so sum(pmap) must equal known-origin R.
        if sum(pmap.values()) != R_regions:
            region_reconcile_problems.append(f"{year}: known-origin region flows != region R")
        if any(999 == int(o) or 999 == int(d) for o, d in pmap):
            region_reconcile_problems.append(f"{year}: unknown code absorbed in region pairs")
    _check(
        checks,
        "flow_region_aggregates_reconcile",
        "Flow integrity",
        not region_reconcile_problems,
        {
            "yearsChecked": len(years),
            "unknownHandledSeparately": True,
            "problems": region_reconcile_problems[:20],
            "problemCount": len(region_reconcile_problems),
        },
    )

    # Flow structural integrity (duplicates, code 0, negative/fractional, codes).
    _check(
        checks,
        "flow_pairs_integrity",
        "Flow integrity",
        flow_structures_ok,
        {
            "years": years,
            "originsPerYear": 213,
            "destinationsPerYear": 212,
            "problems": flow_structure_problems[:20],
            "problemCount": len(flow_structure_problems),
        },
    )

    # ------------------------------------------------------------------
    # Geography integrity
    # ------------------------------------------------------------------
    geo_problems: list[str] = []
    muni_geoms = topo_features(muni_topo)
    reg_geoms = topo_features(reg_topo)
    geo_muni_ids = [str(g.get("id")) for g in muni_geoms]
    geo_reg_ids = [str(g.get("id")) for g in reg_geoms]
    if len(muni_geoms) != 212 or len(set(geo_muni_ids)) != 212:
        geo_problems.append("municipalities.topo.json must have 212 unique features")
    if len(reg_geoms) != 12 or len(set(geo_reg_ids)) != 12:
        geo_problems.append("regions.topo.json must have 12 unique features")
    if set(geo_muni_ids) != expected_dests:
        geo_problems.append("municipality geometry ids differ from crosswalk/flow codes")
    if set(geo_reg_ids) != set(region_ids):
        geo_problems.append("region geometry ids differ from crosswalk")
    if set(muni_topologies_keys := set(muni_topo.get("objects", {}))) != {"municipalities"}:
        geo_problems.append(f"unexpected municipality topology objects {sorted(muni_topologies_keys)}")
    if set(reg_topo.get("objects", {})) != {"regions"}:
        geo_problems.append("unexpected region topology objects")
    # Flow code sets vs geometry.
    for year in years:
        if set(flows[str(year)].get("destinations", [])) != set(geo_muni_ids):
            geo_problems.append(f"{year}: flow destinations != geometry municipality ids")
        if set(flows[str(year)].get("origins", [])) - {UNKNOWN_CODE} != set(geo_muni_ids):
            geo_problems.append(f"{year}: flow origins != geometry municipality ids + 999")
    if set(str(m.get("id")) for m in crosswalk.get("municipalities", [])) != set(geo_muni_ids):
        geo_problems.append("crosswalk municipality ids != geometry ids")
    if set(str(r.get("id")) for r in crosswalk.get("regions", [])) != set(geo_reg_ids):
        geo_problems.append("crosswalk region ids != geometry ids")
    # Neznano / national must be absent from geometry and crosswalk.
    for geom in muni_geoms + reg_geoms:
        gid = str(geom.get("id"))
        props = geom.get("properties") or {}
        name = str(props.get("name", ""))
        if gid in {"999", "0"} or name in {"Neznano", "SLOVENIJA"} or "SLOVENIJA" in name:
            geo_problems.append(f"forbidden feature in geometry: id={gid} name={name}")
    for item in crosswalk.get("municipalities", []) + crosswalk.get("regions", []):
        if str(item.get("id")) in {"999", "0"} or item.get("name") in {"Neznano", "SLOVENIJA"}:
            geo_problems.append(f"forbidden feature in crosswalk: {item.get('id')}")
    _check(
        checks,
        "geo_feature_counts_ids",
        "Geography integrity",
        not geo_problems,
        {
            "municipalityFeatures": len(muni_geoms),
            "regionFeatures": len(reg_geoms),
            "unknownAndNationalAbsent": True,
            "problems": geo_problems[:20],
            "problemCount": len(geo_problems),
        },
    )

    # Decode geometries, validate polygons, region membership & dissolve check.
    dissolve_problems: list[str] = []
    muni_polygons: dict[str, list[list[list[tuple[float, float]]]]] = {}
    reg_polygons: dict[str, list[list[list[tuple[float, float]]]]] = {}
    muni_areas: dict[str, float] = {}
    reg_areas: dict[str, float] = {}
    for geom in muni_geoms:
        gid = str(geom["id"])
        try:
            polygons = geometry_polygons(muni_topo, geom)
        except Exception as exc:  # noqa: BLE001
            dissolve_problems.append(f"municipality {gid}: geometry decode failed: {exc}")
            continue
        ok, message = polygons_valid(polygons)
        if not ok:
            dissolve_problems.append(f"municipality {gid}: invalid polygon: {message}")
        muni_polygons[gid] = polygons
        muni_areas[gid] = polygons_area(polygons)
    for geom in reg_geoms:
        gid = str(geom["id"])
        try:
            polygons = geometry_polygons(reg_topo, geom)
        except Exception as exc:  # noqa: BLE001
            dissolve_problems.append(f"region {gid}: geometry decode failed: {exc}")
            continue
        ok, message = polygons_valid(polygons)
        if not ok:
            dissolve_problems.append(f"region {gid}: invalid polygon: {message}")
        reg_polygons[gid] = polygons
        reg_areas[gid] = polygons_area(polygons)
    if len(muni_polygons) != 212 or len(reg_polygons) != 12:
        dissolve_problems.append("missing or undecodable polygon features")
    # Crosswalk membership and authoritative crosswalk source.
    cw_munis = {str(m["id"]): m for m in crosswalk.get("municipalities", [])}
    cw_regions = {str(r["id"]): r for r in crosswalk.get("regions", [])}
    for code in muni_codes:
        item = cw_munis.get(code)
        if not item:
            dissolve_problems.append(f"crosswalk missing municipality {code}")
            continue
        raw_region = raw_crosswalk[code]["regionId"]
        if item.get("regionId") != raw_region:
            dissolve_problems.append(f"{code}: crosswalk region {item.get('regionId')} != authoritative {raw_region}")
        if item.get("name") != muni_by_id[code]["name"]:
            dissolve_problems.append(f"{code}: crosswalk display name mismatch")
        if item["regionId"] not in cw_regions:
            dissolve_problems.append(f"{code}: region id not in crosswalk regions")
    for rid in region_ids:
        item = cw_regions.get(rid)
        if not item:
            dissolve_problems.append(f"crosswalk missing region {rid}")
            continue
        expected_munis = sorted(m for m in muni_codes if raw_crosswalk[m]["regionId"] == rid)
        if item.get("municipalityIds") != expected_munis:
            dissolve_problems.append(f"region {rid}: municipalityIds mismatch")
        if item.get("name") != region_by_id[rid]["name"]:
            dissolve_problems.append(f"region {rid}: crosswalk name mismatch")
    # Every municipality point lies in its assigned region; region areas == dissolved muni sum.
    for rid in region_ids:
        if rid not in reg_polygons:
            continue
        assigned = [m["id"] for m in municipalities if m["regionId"] == rid]
        if not assigned:
            dissolve_problems.append(f"region {rid} has no municipalities")
            continue
        for code in assigned:
            item = cw_munis.get(code)
            if not item or code not in muni_polygons:
                continue
            point = item.get("point", [])
            if len(point) != 2 or not all(math.isfinite(float(v)) for v in point):
                dissolve_problems.append(f"{code}: invalid representative point")
                continue
            if not point_in_polygons((float(point[0]), float(point[1])), reg_polygons[rid]):
                dissolve_problems.append(f"{code}: representative point not in its region {rid}")
        area_sum = sum(muni_areas.get(code, 0.0) for code in assigned)
        if reg_areas.get(rid, 0.0) > 0:
            rel = abs(reg_areas[rid] - area_sum) / reg_areas[rid]
            if rel > 1e-6:
                dissolve_problems.append(
                    f"region {rid}: area {reg_areas[rid]:.10f} != dissolved municipality sum "
                    f"{area_sum:.10f} (rel {rel:.2e})"
                )
    _check(
        checks,
        "geo_region_membership_dissolve",
        "Geography integrity",
        not dissolve_problems,
        {
            "regionsChecked": len(region_ids),
            "municipalityMembershipChecked": len(muni_codes),
            "problems": dissolve_problems[:20],
            "problemCount": len(dissolve_problems),
        },
    )

    # Simplified geometry validity, area retention, representative points inside features.
    simplified_problems: list[str] = []
    muni_area_ratios: list[float] = []
    source_total_area = 0.0
    simplified_total_area = 0.0
    simplified_vertex_count = 0
    source_vertex_count = 0
    for code in muni_codes:
        source_feature = inputs["geometryCodes"][code]
        source_area = raw_geometry_area(source_feature["geometry"])
        source_vertex_count += sum(1 for _ in iter_geo_coords(source_feature["geometry"]))
        if code not in muni_polygons:
            continue
        simp_area = muni_areas[code]
        source_total_area += source_area
        simplified_total_area += simp_area
        if source_area > 0:
            ratio = simp_area / source_area
            muni_area_ratios.append(ratio)
            if ratio < 0.7 or ratio > 1.3:
                simplified_problems.append(f"{code}: simplified/source area ratio {ratio:.4f} out of range")
        else:
            simplified_problems.append(f"{code}: source area is zero")
        simplified_vertex_count += sum(len(ring) for polygon in muni_polygons[code] for ring in polygon)
        item = cw_munis.get(code)
        if not item:
            continue
        point = item.get("point", [])
        if len(point) != 2 or not math.isfinite(float(point[0])) or not math.isfinite(float(point[1])):
            simplified_problems.append(f"{code}: missing/invalid representative point")
            continue
        if not point_in_polygons((float(point[0]), float(point[1])), muni_polygons[code]):
            simplified_problems.append(f"{code}: representative point outside municipality polygon")
        bbox = geometry_bbox(muni_polygons[code])
        if item.get("bbox") is None or len(item["bbox"]) != 4:
            simplified_problems.append(f"{code}: missing bbox in crosswalk")
        else:
            for idx in range(4):
                if abs(item["bbox"][idx] - bbox[idx]) > 2e-6:
                    simplified_problems.append(f"{code}: crosswalk bbox does not match geometry")
                    break
    for rid in region_ids:
        if rid not in reg_polygons:
            continue
        item = cw_regions.get(rid)
        if not item:
            continue
        point = item.get("point", [])
        if len(point) != 2 or not math.isfinite(float(point[0])) or not math.isfinite(float(point[1])):
            simplified_problems.append(f"region {rid}: missing/invalid representative point")
            continue
        if not point_in_polygons((float(point[0]), float(point[1])), reg_polygons[rid]):
            simplified_problems.append(f"region {rid}: representative point outside region polygon")
        bbox = geometry_bbox(reg_polygons[rid])
        if item.get("bbox") is None or len(item["bbox"]) != 4:
            simplified_problems.append(f"region {rid}: missing bbox in crosswalk")
        else:
            for idx in range(4):
                if abs(item["bbox"][idx] - bbox[idx]) > 2e-6:
                    simplified_problems.append(f"region {rid}: crosswalk bbox mismatch")
                    break
    total_area_ratio = (
        simplified_total_area / source_total_area if source_total_area > 0 else 0.0
    )
    if total_area_ratio < 0.98:
        simplified_problems.append(
            f"total simplified area retention {total_area_ratio:.5f} < 0.98"
        )
    if simplified_vertex_count >= source_vertex_count:
        simplified_problems.append("geometry was not simplified")
    if source_vertex_count == 0 or simplified_vertex_count == 0:
        simplified_problems.append("empty geometry vertices")
    # Crosswalk overall bounds sanity.
    bounds = crosswalk.get("bounds")
    if not isinstance(bounds, list) or len(bounds) != 4:
        simplified_problems.append("crosswalk bounds missing")
    else:
        for item in crosswalk.get("municipalities", []):
            bbox = item.get("bbox")
            if bbox and not (bounds[0] <= bbox[0] <= bounds[2] and bounds[1] <= bbox[1] <= bounds[3]):
                simplified_problems.append(f"{item.get('id')}: bbox outside map bounds")
                break
    simplified_checks = {
        "simplifiedVertexCount": simplified_vertex_count,
        "sourceVertexCount": source_vertex_count,
        "simplifiedVertexShare": round(simplified_vertex_count / source_vertex_count, 6)
        if source_vertex_count
        else None,
        "totalAreaRetention": round(total_area_ratio, 8),
        "minMunicipalityAreaRetention": round(min(muni_area_ratios), 6)
        if muni_area_ratios
        else None,
        "representativePointsInside": not any(
            "representative point" in p for p in simplified_problems
        ),
        "problems": simplified_problems[:20],
        "problemCount": len(simplified_problems),
    }
    _check(
        checks,
        "geo_simplified_valid_points_inside",
        "Geography integrity",
        not simplified_problems,
        simplified_checks,
    )

    # Extra checks (e.g. determinism) supplied by build/check orchestrator.
    if extra_checks:
        for extra in extra_checks:
            checks.append(extra)

    passed = used_all = sum(1 for c in checks if c["passed"])
    failed = [c["id"] for c in checks if not c["passed"]]
    unexplained_count = len(crosscheck_problems) + len(tolerance_problems) + len(flow_reconcile_problems) + len(region_reconcile_problems)
    report = {
        "schemaVersion": SCHEMA_VERSION,
        "status": "passed" if not failed else "failed",
        "summary": {
            "checksRun": len(checks),
            "checksPassed": used_all,
            "checksFailed": len(failed),
            "failedChecks": failed,
            "unexplainedDiscrepancies": unexplained_count,
            "toleratedRoundingDifferences": len(rounding_exceptions),
            "roundingExceptionCases": sorted(
                {f"{e['municipality']} {e['year']} {e['field']}" for e in rounding_exceptions}
            ),
        },
        "checks": checks,
    }
    return report


def check_manifest(output_dir: Path) -> tuple[bool, dict[str, Any]]:
    """Validate manifest checksums and structure against files on disk."""
    manifest_path = output_dir / "manifest.json"
    problems: list[str] = []
    if not manifest_path.is_file():
        return False, {"problems": ["manifest.json missing"]}
    from common import REPO_ROOT, sha256_file

    manifest = read_json(manifest_path)
    if manifest.get("schemaVersion") != SCHEMA_VERSION:
        problems.append("schemaVersion mismatch")
    if manifest.get("validation", {}).get("status") != "passed":
        problems.append("manifest validation status is not passed")
    listed = {entry["path"]: entry for entry in manifest.get("outputs", [])}
    actual_files = sorted(
        str(p.relative_to(output_dir))
        for p in output_dir.rglob("*")
        if p.is_file() and p.name != "manifest.json"
    )
    if sorted(listed) != actual_files:
        problems.append("manifest output file list does not match files on disk")
    for path_str, entry in listed.items():
        path = output_dir / path_str
        if not path.is_file():
            problems.append(f"missing output {path_str}")
            continue
        actual_sha = sha256_file(path)
        if entry.get("sha256") != actual_sha:
            problems.append(f"checksum mismatch for {path_str}")
        if entry.get("bytes") != path.stat().st_size:
            problems.append(f"size mismatch for {path_str}")
    for entry in manifest.get("rawFiles", []):
        path = REPO_ROOT / entry["path"]
        if not path.is_file():
            problems.append(f"missing raw file {entry['path']}")
            continue
        if sha256_file(path) != entry.get("sha256"):
            problems.append(f"raw checksum mismatch for {entry['path']}")
    counts = manifest.get("counts", {})
    if counts.get("municipalities") != 212 or counts.get("regions") != 12:
        problems.append("manifest counts mismatch")
    for year in YEARS:
        flow = read_json(output_dir / "flows" / f"{year}.json")
        if counts.get("flows", {}).get(str(year)) != len(flow.get("pairs", [])):
            problems.append(f"manifest flow pair count mismatch for {year}")
        region_flow = read_json(output_dir / "region-flows" / f"{year}.json")
        if counts.get("regionFlows", {}).get(str(year)) != len(region_flow.get("pairs", [])):
            problems.append(f"manifest region flow pair count mismatch for {year}")
    ok = not problems
    return ok, {
        "outputsChecked": len(listed),
        "rawFilesChecked": len(manifest.get("rawFiles", [])),
        "problems": problems[:20],
        "problemCount": len(problems),
    }
