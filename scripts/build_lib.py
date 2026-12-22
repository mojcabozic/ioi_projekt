"""Build the static data contract under public/data from cached inputs."""

from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
from collections import defaultdict
from pathlib import Path
from typing import Any

from common import (
    CROSSWALK_RAW_PATH,
    CSV_MED_PATH,
    CSV_OBC_PATH,
    CSV_OD_PATH,
    CSV_REG_PATH,
    FETCH_LOG_PATH,
    GEOMETRY_SOURCE_PATH,
    OD_META_PATH,
    OD_REQUEST_PATH,
    OD_YEAR_PATH,
    PUBLIC_DATA_DIR,
    REGIONS_RAW_PATH,
    REPO_ROOT,
    SCHEMA_VERSION,
    SIMPLIFY_PERCENTAGE,
    UNKNOWN_CODE,
    YEARS,
    ValidationError,
    geometry_bbox,
    geometry_polygons,
    json_bytes,
    load_inputs,
    point_in_polygons,
    read_json,
    sha256_bytes,
    sha256_file,
    topo_features,
    write_json,
)


# ---------------------------------------------------------------------------
# Derived indicator and flow data
# ---------------------------------------------------------------------------

def derive_all(inputs: dict[str, Any]) -> dict[str, Any]:
    years = inputs["years"]
    municipalities = inputs["municipalities"]
    regions = inputs["regions"]
    raw_crosswalk = inputs["rawCrosswalk"]

    municipality_series: dict[str, dict[str, dict[str, Any]]] = {}
    for muni in municipalities:
        code = muni["id"]
        by_year: dict[str, dict[str, Any]] = {}
        for year in years:
            med = inputs["med"][(code, year)]
            obc = inputs["obc"][(code, year)]
            by_year[str(year)] = {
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
        municipality_series[code] = by_year

    region_series: dict[str, dict[str, dict[str, Any]]] = {}
    for region in regions:
        rid = region["id"]
        by_year = {}
        for year in years:
            row = inputs["reg"][(rid, year)]
            by_year[str(year)] = {
                "migrationIndex": row["migrationIndex"],
                "outsideRegionSharePct": row["outsideRegionSharePct"],
                "insideRegionSharePct": row["insideRegionSharePct"],
            }
        region_series[rid] = by_year

    unknown_residence_series: dict[str, dict[str, Any]] = {}
    for year in years:
        row = inputs["med"][(UNKNOWN_CODE, year)]
        unknown_residence_series[str(year)] = {
            "residentsEmployed": row["R"],
            "workplaceEmployed": row["W"],
            "sameMunicipality": row["S"],
            "residentOutMigrants": row["O"],
            "workplaceInMigrants": row["I"],
            "netJobBalance": row["W"] - row["R"],
            "localSharePct": row["localSharePct"],
            "outsideSharePct": None,
            "migrationIndex": row["migrationIndex"],
        }

    national_by_municipality_scope: dict[str, dict[str, Any]] = {}
    national_by_region_scope: dict[str, dict[str, Any]] = {}
    for year in years:
        nat_med = inputs["med"][("0", year)]
        nat_obc = inputs["obc"][("0", year)]
        national_by_municipality_scope[str(year)] = {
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
        nat_reg = inputs["reg"][("SLOVENIJA", year)]
        national_by_region_scope[str(year)] = {
            "migrationIndex": nat_reg["migrationIndex"],
            "outsideRegionSharePct": nat_reg["outsideRegionSharePct"],
            "insideRegionSharePct": nat_reg["insideRegionSharePct"],
        }

    region_ids = [r["id"] for r in regions]
    flows_by_year: dict[str, dict[str, Any]] = {}
    region_flows_by_year: dict[str, dict[str, Any]] = {}
    region_od_series: dict[str, dict[str, dict[str, Any]]] = {
        rid: {} for rid in region_ids
    }

    for year in years:
        flows = inputs["odFlows"][year]
        origins = [m["id"] for m in municipalities] + [UNKNOWN_CODE]
        destinations = [m["id"] for m in municipalities]
        pairs = [
            [origin, dest, count]
            for (origin, dest), count in sorted(flows.items(), key=lambda kv: (kv[0][0], kv[0][1]))
        ]
        flows_by_year[str(year)] = {
            "year": year,
            "origins": origins,
            "destinations": destinations,
            "pairs": pairs,
        }

        region_pairs: dict[tuple[str, str], int] = defaultdict(int)
        unknown_by_region: dict[str, int] = {rid: 0 for rid in region_ids}
        for (origin, dest), count in flows.items():
            dest_region = raw_crosswalk[dest]["regionId"]
            if origin == UNKNOWN_CODE:
                unknown_by_region[dest_region] += count
            else:
                origin_region = raw_crosswalk[origin]["regionId"]
                region_pairs[(origin_region, dest_region)] += count
        region_pair_list = [
            [origin_region, dest_region, count]
            for (origin_region, dest_region), count in sorted(
                region_pairs.items(), key=lambda kv: (int(kv[0][0]), int(kv[0][1]))
            )
            if count
        ]
        region_flows_by_year[str(year)] = {
            "year": year,
            "regions": region_ids,
            "pairs": region_pair_list,
            "unknownResidenceByWorkRegion": {
                rid: unknown_by_region[rid] for rid in region_ids
            },
        }

        out_by_region = {rid: 0 for rid in region_ids}
        for (origin_region, dest_region), count in region_pairs.items():
            out_by_region[origin_region] += count
        in_known_by_region = {rid: 0 for rid in region_ids}
        same_region = {rid: 0 for rid in region_ids}
        for (origin_region, dest_region), count in region_pairs.items():
            in_known_by_region[dest_region] += count
            if origin_region == dest_region:
                same_region[dest_region] += count
        for rid in region_ids:
            residents_employed = out_by_region[rid]
            workplace_employed = in_known_by_region[rid] + unknown_by_region[rid]
            same = same_region[rid]
            region_od_series[rid][str(year)] = {
                "residentsEmployed": residents_employed,
                "workplaceEmployed": workplace_employed,
                "sameRegion": same,
                "outMigrants": residents_employed - same,
                "inMigrants": workplace_employed - same,
                "netJobBalance": workplace_employed - residents_employed,
                "unknownResidenceWorkers": unknown_by_region[rid],
            }

    # Latest retrieval timestamp from the cached fetch log (no clock reads here).
    timestamps: list[str] = []
    fetch_log = inputs["fetch_log"]
    od_log = fetch_log.get("surs_0723405S", {})
    if od_log.get("metadata", {}).get("retrievedAt"):
        timestamps.append(od_log["metadata"]["retrievedAt"])
    for entry in od_log.get("years", {}).values():
        if entry.get("retrievedAt"):
            timestamps.append(entry["retrievedAt"])
    for entry in fetch_log.get("geohub", {}).values():
        if entry.get("retrievedAt"):
            timestamps.append(entry["retrievedAt"])
    latest_timestamp = max(timestamps) if timestamps else None
    retrieval_date = latest_timestamp.split("T")[0] if latest_timestamp else None

    meta = {
        "schemaVersion": SCHEMA_VERSION,
        "title": (
            "Employed residents, workplaces, local work and inter-municipal labour "
            "migration in Slovenia, 2019-2025"
        ),
        "years": years,
        "retrievalDate": retrieval_date,
        "lastSursReleaseDate": None,
        "lastSursReleaseDateNote": (
            "SiStat PxWeb responses do not expose a release date; see manifest.json "
            "for cached retrieval timestamps."
        ),
        "displayNames": {
            "national": "SLOVENIJA",
            "unknownResidence": "Neznano",
        },
        "sourceNotes": [
            "The supplied SURS CSV exports are Windows-1250 encoded and contain only " 
            "Spol - SKUPAJ (total sex). No sex breakdown is available.",
            "The supplied CSV exports contain no origin-destination pairs. Destination and "
            "origin flows come exclusively from official SiStat table 0723405S.",
            "Neznano is an unknown municipality of residence, not a map feature. Its "
            "shares and migration index are undefined and stored as null, except that "
            "the supplied CSV publishes localSharePct=0.0 for Neznano in 2022; that "
            "published value is preserved (migrationIndex and outsideSharePct are null).",
            "Published percentages and migration indices are preserved as published; "
            "recomputed differences within 0.1 percentage points are listed in "
            "validation-report.json.",
            "National rows for municipality scope and region scope describe different "
            "geographic scopes and are kept separate.",
            "Region OD aggregates include unknown-residence workers in workplaceEmployed "
            "and inMigrants; unknownResidenceWorkers is also stored separately. "
            "region-flows pairs contain known municipality origins only.",
        ],
    }

    years_out = years
    indicators = {
        "meta": meta,
        "years": years_out,
        "municipalities": municipalities,
        "regions": regions,
        "municipalitySeries": municipality_series,
        "regionSeries": region_series,
        "regionOdSeries": region_od_series,
        "nationalByMunicipalityScope": national_by_municipality_scope,
        "nationalByRegionScope": national_by_region_scope,
        "unknownResidenceSeries": unknown_residence_series,
    }
    return {
        "indicators": indicators,
        "flows": flows_by_year,
        "regionFlows": region_flows_by_year,
    }


# ---------------------------------------------------------------------------
# Geometry pipeline (mapshaper)
# ---------------------------------------------------------------------------

def find_mapshaper() -> str:
    env_bin = os.environ.get("MAPSHAPER")
    if env_bin and Path(env_bin).is_file():
        return env_bin
    local_bin = REPO_ROOT / "node_modules" / ".bin" / "mapshaper"
    if local_bin.is_file():
        return str(local_bin)
    found = shutil.which("mapshaper")
    if found:
        return found
    raise ValidationError(
        "mapshaper not found. Run `npm install` (pinned in package.json) or set MAPSHAPER."
    )


def _run_mapshaper(args: list[str], cwd: Path) -> str:
    binary = find_mapshaper()
    proc = subprocess.run(
        [binary] + args,
        cwd=str(cwd),
        check=False,
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        raise ValidationError(
            "mapshaper failed:\n" + " ".join([binary] + args) + "\n" + proc.stdout + proc.stderr
        )
    return proc.stdout + proc.stderr


def _write_intermediate_geojson(inputs: dict[str, Any], path: Path) -> None:
    region_names = inputs["regionNamesById"]
    features = []
    for muni in inputs["municipalities"]:
        code = muni["id"]
        source_feature = inputs["geometryCodes"][code]
        features.append(
            {
                "type": "Feature",
                "id": code,
                "properties": {
                    "id": code,
                    "name": muni["name"],
                    "regionId": muni["regionId"],
                    "regionName": region_names[muni["regionId"]],
                },
                "geometry": source_feature["geometry"],
            }
        )
    features.sort(key=lambda f: f["id"])
    collection = {"type": "FeatureCollection", "features": features}
    path.write_bytes(json_bytes(collection))


def _normalize_topology(topo: dict[str, Any], *, kind: str, inputs: dict[str, Any]) -> dict[str, Any]:
    region_names = inputs["regionNamesById"]
    muni_by_id = {m["id"]: m for m in inputs["municipalities"]}
    geometries_in = topo_features(topo)
    geometries_out: list[dict[str, Any]] = []
    if kind == "municipalities":
        by_id: dict[str, dict[str, Any]] = {}
        for geom in geometries_in:
            props = geom.get("properties") or {}
            gid = geom.get("id") or props.get("id")
            if gid is None:
                raise ValidationError("Municipality TopoJSON geometry missing id")
            by_id[str(gid)] = geom
        if set(by_id) != set(muni_by_id):
            raise ValidationError("Municipality TopoJSON ids do not match crosswalk")
        for code in sorted(by_id):
            geom = by_id[code]
            muni = muni_by_id[code]
            geometries_out.append(
                {
                    "type": geom["type"],
                    "id": code,
                    "properties": {
                        "id": code,
                        "name": muni["name"],
                        "regionId": muni["regionId"],
                    },
                    "arcs": geom["arcs"],
                }
            )
        object_name = "municipalities"
    elif kind == "regions":
        expected_ids = {r["id"] for r in inputs["regions"]}
        by_id = {}
        for geom in geometries_in:
            props = geom.get("properties") or {}
            gid = geom.get("id") or props.get("regionId") or props.get("id")
            if gid is None:
                raise ValidationError("Region TopoJSON geometry missing id")
            by_id[str(gid)] = geom
        if set(by_id) != expected_ids:
            raise ValidationError(
                f"Region TopoJSON ids do not match crosswalk: {sorted(by_id)} vs {sorted(expected_ids)}"
            )
        for rid in sorted(by_id, key=lambda x: int(x)):
            geom = by_id[rid]
            geometries_out.append(
                {
                    "type": geom["type"],
                    "id": rid,
                    "properties": {
                        "id": rid,
                        "name": region_names[rid],
                    },
                    "arcs": geom["arcs"],
                }
            )
        object_name = "regions"
    else:
        raise ValueError(kind)

    out: dict[str, Any] = {
        "type": "Topology",
        "objects": {
            object_name: {
                "type": "GeometryCollection",
                "geometries": geometries_out,
            }
        },
        "arcs": topo["arcs"],
    }
    if "transform" in topo:
        out["transform"] = topo["transform"]
    return out


def _round_point_inside(
    point: tuple[float, float],
    polygons: list[list[list[tuple[float, float]]]],
) -> list[float]:
    for decimals in (6, 7, 8, 9, 10, 12):
        rounded = [round(point[0], decimals), round(point[1], decimals)]
        if point_in_polygons((rounded[0], rounded[1]), polygons):
            return rounded
    if point_in_polygons(point, polygons):
        return [point[0], point[1]]
    raise ValidationError(f"Interior point {point} is not inside feature")


def build_geometry(inputs: dict[str, Any], geo_dir: Path, work_dir: Path) -> dict[str, Any]:
    input_path = work_dir / "municipalities.geojson"
    _write_intermediate_geojson(inputs, input_path)
    raw_muni_topo = work_dir / "municipalities.raw.topo.json"
    raw_reg_topo = work_dir / "regions.raw.topo.json"
    muni_points_path = work_dir / "municipality_points.geojson"
    reg_points_path = work_dir / "region_points.geojson"

    _run_mapshaper(
        [
            "-i",
            str(input_path),
            "-simplify",
            SIMPLIFY_PERCENTAGE,
            "keep-shapes",
            "-filter-fields",
            "id,name,regionId,regionName",
            "-o",
            str(raw_muni_topo),
            "format=topojson",
            "no-quantization",
            "target=municipalities",
            "id-field=id",
            "-dissolve",
            "regionId",
            "copy-fields=regionName",
            "name=regions",
            "-filter-fields",
            "regionId,regionName",
            "-o",
            str(raw_reg_topo),
            "format=topojson",
            "no-quantization",
            "target=regions",
            "id-field=regionId",
        ],
        cwd=work_dir,
    )
    _run_mapshaper(
        [
            "-i",
            str(input_path),
            "-simplify",
            SIMPLIFY_PERCENTAGE,
            "keep-shapes",
            "-points",
            "inner",
            "name=muni-points",
            "-o",
            str(muni_points_path),
            "format=geojson",
        ],
        cwd=work_dir,
    )
    _run_mapshaper(
        [
            "-i",
            str(input_path),
            "-simplify",
            SIMPLIFY_PERCENTAGE,
            "keep-shapes",
            "-dissolve",
            "regionId",
            "copy-fields=regionName",
            "name=regions",
            "-points",
            "inner",
            "-o",
            str(reg_points_path),
            "format=geojson",
        ],
        cwd=work_dir,
    )

    muni_topo = _normalize_topology(
        read_json(raw_muni_topo), kind="municipalities", inputs=inputs
    )
    reg_topo = _normalize_topology(read_json(raw_reg_topo), kind="regions", inputs=inputs)

    # Decode polygons for point checks and bounding boxes.
    muni_features = topo_features(muni_topo)
    muni_polygons: dict[str, list[list[list[tuple[float, float]]]]] = {}
    muni_boxes: dict[str, list[float]] = {}
    for geom in muni_features:
        polygons = geometry_polygons(muni_topo, geom)
        muni_polygons[geom["id"]] = polygons
        muni_boxes[geom["id"]] = [round(v, 6) for v in geometry_bbox(polygons)]

    reg_features = topo_features(reg_topo)
    reg_polygons: dict[str, list[list[list[tuple[float, float]]]]] = {}
    reg_boxes: dict[str, list[float]] = {}
    for geom in reg_features:
        polygons = geometry_polygons(reg_topo, geom)
        reg_polygons[geom["id"]] = polygons
        reg_boxes[geom["id"]] = [round(v, 6) for v in geometry_bbox(polygons)]

    muni_points_raw = read_json(muni_points_path)["features"]
    if len(muni_points_raw) != 212:
        raise ValidationError(f"Expected 212 municipality interior points, got {len(muni_points_raw)}")
    muni_points: dict[str, tuple[float, float]] = {}
    for feature in muni_points_raw:
        props = feature.get("properties") or {}
        code = str(props.get("id") or feature.get("id"))
        coords = feature["geometry"]["coordinates"]
        muni_points[code] = (float(coords[0]), float(coords[1]))

    reg_points_raw = read_json(reg_points_path)["features"]
    if len(reg_points_raw) != 12:
        raise ValidationError(f"Expected 12 region interior points, got {len(reg_points_raw)}")
    reg_points: dict[str, tuple[float, float]] = {}
    for feature in reg_points_raw:
        props = feature.get("properties") or {}
        rid = str(props.get("regionId") or feature.get("id"))
        coords = feature["geometry"]["coordinates"]
        reg_points[rid] = (float(coords[0]), float(coords[1]))

    if set(muni_points) != set(muni_polygons) or set(reg_points) != set(reg_polygons):
        raise ValidationError("Interior points do not cover every feature")

    region_names = inputs["regionNamesById"]
    regions_out = []
    for region in inputs["regions"]:
        rid = region["id"]
        regions_out.append(
            {
                "id": rid,
                "name": region_names[rid],
                "municipalityIds": region["municipalityIds"],
                "point": _round_point_inside(reg_points[rid], reg_polygons[rid]),
                "bbox": reg_boxes[rid],
            }
        )
    municipalities_out = []
    for muni in inputs["municipalities"]:
        code = muni["id"]
        municipalities_out.append(
            {
                "id": code,
                "name": muni["name"],
                "regionId": muni["regionId"],
                "point": _round_point_inside(muni_points[code], muni_polygons[code]),
                "bbox": muni_boxes[code],
            }
        )
    all_boxes = [m["bbox"] for m in municipalities_out] + [r["bbox"] for r in regions_out]
    bounds = [
        round(min(b[0] for b in all_boxes), 6),
        round(min(b[1] for b in all_boxes), 6),
        round(max(b[2] for b in all_boxes), 6),
        round(max(b[3] for b in all_boxes), 6),
    ]
    crosswalk = {
        "schemaVersion": SCHEMA_VERSION,
        "coordinateSystem": "WGS84",
        "municipalities": municipalities_out,
        "regions": regions_out,
        "bounds": bounds,
    }

    geo_dir.mkdir(parents=True, exist_ok=True)
    write_json(geo_dir / "municipalities.topo.json", muni_topo)
    write_json(geo_dir / "regions.topo.json", reg_topo)
    write_json(geo_dir / "crosswalk.json", crosswalk)
    return crosswalk


# ---------------------------------------------------------------------------
# Writing generated files, validation report, and manifest
# ---------------------------------------------------------------------------

def write_data_files(derived: dict[str, Any], output_dir: Path) -> None:
    output_dir.mkdir(parents=True, exist_ok=True)
    write_json(output_dir / "indicators.json", derived["indicators"])
    for year_str, flow in derived["flows"].items():
        write_json(output_dir / "flows" / f"{year_str}.json", flow)
    for year_str, flow in derived["regionFlows"].items():
        write_json(output_dir / "region-flows" / f"{year_str}.json", flow)


def _raw_source_files() -> list[Path]:
    files = [
        CSV_MED_PATH,
        CSV_OBC_PATH,
        CSV_REG_PATH,
        GEOMETRY_SOURCE_PATH,
        OD_META_PATH,
        CROSSWALK_RAW_PATH,
        REGIONS_RAW_PATH,
        FETCH_LOG_PATH,
    ]
    if CSV_OD_PATH.is_file():
        files.append(CSV_OD_PATH)
    for year in YEARS:
        files.append(Path(str(OD_REQUEST_PATH).format(year=year)))
        files.append(Path(str(OD_YEAR_PATH).format(year=year)))
    return sorted(set(files))


def build_manifest(
    inputs: dict[str, Any],
    output_dir: Path,
    validation_report: dict[str, Any],
    counts: dict[str, Any],
) -> dict[str, Any]:
    fetch_log = inputs["fetch_log"]
    od_log = fetch_log.get("surs_0723405S", {})
    geo_log = fetch_log.get("geohub", {})

    raw_files = [
        {
            "path": str(p.relative_to(REPO_ROOT)),
            "sha256": sha256_file(p),
            "bytes": p.stat().st_size,
        }
        for p in _raw_source_files()
    ]
    output_files = sorted(
        p for p in output_dir.rglob("*") if p.is_file() and p.name != "manifest.json"
    )
    outputs = [
        {
            "path": str(p.relative_to(output_dir)),
            "sha256": sha256_file(p),
            "bytes": p.stat().st_size,
        }
        for p in output_files
    ]

    geometry_valid_dates = inputs["geometryValidOnDates"]
    manifest = {
        "schemaVersion": SCHEMA_VERSION,
        "generator": "scripts/build_data.py",
        "years": inputs["years"],
        "sources": {
            "suppliedCsvExports": {
                "dataset": "SURS SiStat labour migration CSV exports (supplied)",
                "files": [
                    str(p.relative_to(REPO_ROOT))
                    for p in [CSV_MED_PATH, CSV_OBC_PATH, CSV_REG_PATH]
                    if p.is_file()
                ],
                "license": "SURS data reuse / CC BY 4.0 (see data/raw/LICENSES.md)",
                "retrievalDate": None,
                "note": "Supplied locally with the project; Windows-1250 encoded.",
            },
            "sursOriginDestination": {
                "dataset": "SiStat table 0723405S (PxWeb API v1, json-stat2)",
                "url": od_log.get("url", "https://pxweb.stat.si/SiStatData/api/v1/en/Data/0723405S.px"),
                "license": "SURS data reuse / CC BY 4.0 (see data/raw/LICENSES.md)",
                "retrievedAt": od_log.get("metadata", {}).get("retrievedAt"),
                "metadata": od_log.get("metadata"),
                "years": od_log.get("years", {}),
            },
            "geohubCrosswalk": {
                "dataset": "eUprava GH prostorske enote — municipality/region attributes (GURS RPE)",
                "url": "https://geohub.gov.si/ags/rest/services/MDP_DGO_APPS/eUprava_GH_prostorske_enote/MapServer",
                "license": "GURS RPE, CC BY 4.0 (see data/raw/LICENSES.md)",
                "requests": geo_log,
            },
            "geometry": {
                "dataset": "GURS Register prostorskih enot — municipality polygons (EPSG:4326)",
                "sourceFile": str(GEOMETRY_SOURCE_PATH.relative_to(REPO_ROOT)),
                "sourceUrl": "https://podatki.gov.si/dataset/register-prostorskih-enot",
                "version": {
                    "maxValidOnDate": max(geometry_valid_dates) if geometry_valid_dates else None,
                    "featureCount": 212,
                },
                "retrievalDate": None,
                "note": "Supplied locally in the repository; used directly by the pipeline.",
                "license": "GURS RPE, CC BY 4.0 (see data/raw/LICENSES.md)",
            },
        },
        "rawFiles": raw_files,
        "outputs": outputs,
        "counts": counts,
        "validation": {
            "status": validation_report["status"],
            "summary": validation_report["summary"],
        },
    }
    return manifest


def compute_counts(derived: dict[str, Any], inputs: dict[str, Any]) -> dict[str, Any]:
    return {
        "municipalities": len(inputs["municipalities"]),
        "regions": len(inputs["regions"]),
        "originsPerYear": 213,
        "destinationsPerYear": 212,
        "flows": {
            year: len(flow["pairs"]) for year, flow in derived["flows"].items()
        },
        "regionFlows": {
            year: len(flow["pairs"]) for year, flow in derived["regionFlows"].items()
        },
    }


def generate_into(
    output_dir: Path,
    *,
    inputs: dict[str, Any] | None = None,
    derived: dict[str, Any] | None = None,
    extra_validation_checks: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Generate all static files into output_dir and validate them."""
    from validate_lib import validate_outputs

    if inputs is None:
        inputs = load_inputs()
    if derived is None:
        derived = derive_all(inputs)

    if output_dir.exists():
        shutil.rmtree(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    write_data_files(derived, output_dir)
    with tempfile.TemporaryDirectory(prefix="ioi-geo-") as tmp:
        work_dir = Path(tmp)
        build_geometry(inputs, output_dir / "geo", work_dir)

    report = validate_outputs(
        inputs,
        derived,
        output_dir,
        extra_checks=extra_validation_checks or [],
    )
    write_json(output_dir / "validation-report.json", report, pretty=True)
    counts = compute_counts(derived, inputs)
    manifest = build_manifest(inputs, output_dir, report, counts)
    write_json(output_dir / "manifest.json", manifest, pretty=True)
    if report["status"] != "passed":
        failed = [c["id"] for c in report["checks"] if not c["passed"]]
        raise ValidationError("Validation failed: " + ", ".join(failed))
    return report


def _file_hashes(directory: Path) -> dict[str, str]:
    return {
        str(p.relative_to(directory)): sha256_file(p)
        for p in sorted(directory.rglob("*"))
        if p.is_file()
    }


def build_to_directory(output_dir: Path) -> dict[str, Any]:
    """Build twice to prove determinism, then write the final validated outputs."""
    inputs = load_inputs()
    derived = derive_all(inputs)
    with tempfile.TemporaryDirectory(prefix="ioi-det-") as tmp:
        base = Path(tmp)
        run_a = base / "a"
        run_b = base / "b"
        report_a = generate_into(run_a, inputs=inputs, derived=derived)
        generate_into(run_b, inputs=inputs, derived=derived)
        hashes_a = _file_hashes(run_a)
        hashes_b = _file_hashes(run_b)
        identical = hashes_a == hashes_b
        determinism_ok = identical and report_a["status"] == "passed"
        determinism_check = {
            "id": "determinism_rebuild_checksums",
            "gate": "Determinism",
            "passed": determinism_ok,
            "details": {
                "method": (
                    "Rebuilt from unchanged cached inputs into two temporary directories "
                    "and compared SHA-256 hashes of every generated file."
                ),
                "filesCompared": len(hashes_a),
                "identical": identical,
            },
        }
        final_tmp = base / "final"
        report = generate_into(
            final_tmp,
            inputs=inputs,
            derived=derived,
            extra_validation_checks=[determinism_check],
        )
        # Copy the final validated tree into the requested output directory.
        if output_dir.exists():
            shutil.rmtree(output_dir)
        shutil.copytree(final_tmp, output_dir)
        return report


def build_default() -> dict[str, Any]:
    return build_to_directory(PUBLIC_DATA_DIR)
