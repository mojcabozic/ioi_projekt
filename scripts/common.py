"""Shared constants and parsing/geometry helpers for the data pipeline."""

from __future__ import annotations

import csv
import hashlib
import io
import json
import math
import re
import unicodedata
from pathlib import Path
from typing import Any, Iterable

REPO_ROOT = Path(__file__).resolve().parent.parent

YEARS = [2019, 2020, 2021, 2022, 2023, 2024, 2025]
SCHEMA_VERSION = 1
SIMPLIFY_PERCENTAGE = "3%"

DATA_DIR = REPO_ROOT / "data"
RAW_DIR = DATA_DIR / "raw"
PUBLIC_DATA_DIR = REPO_ROOT / "public" / "data"
GEOMETRY_SOURCE_PATH = REPO_ROOT / "Obcine-epsg4326.geojson"

CSV_MED_PATH = DATA_DIR / "migracije_med_obcinami_2019_2025.csv"
CSV_OBC_PATH = DATA_DIR / "migracije_po_obcinah_2019_2025.csv"
CSV_REG_PATH = DATA_DIR / "migracije_po_regijah_2019_2025.csv"
CSV_OD_PATH = DATA_DIR / "migracije_obcina_do_obcina.csv"

OD_META_PATH = RAW_DIR / "surs_0723405S" / "metadata.json"
OD_YEAR_PATH = RAW_DIR / "surs_0723405S" / "data_{year}.json"
OD_REQUEST_PATH = RAW_DIR / "surs_0723405S" / "request_{year}.json"
CROSSWALK_RAW_PATH = RAW_DIR / "geohub" / "municipality_region_crosswalk.json"
REGIONS_RAW_PATH = RAW_DIR / "geohub" / "regions.json"
FETCH_LOG_PATH = RAW_DIR / "fetch_log.json"

OD_API_URL = "https://pxweb.stat.si/SiStatData/api/v1/en/Data/0723405S.px"
GEOHUB_BASE = (
    "https://geohub.gov.si/ags/rest/services/MDP_DGO_APPS/"
    "eUprava_GH_prostorske_enote/MapServer"
)
GEOHUB_CROSSWALK_URL = (
    GEOHUB_BASE + "/20201/query"
    "?where=1%3D1"
    "&outFields=OBCINA_SIFRA%2COBCINA_NAZIV%2CSTATISTICNA_REGIJA_NAZIV"
    "&returnDistinctValues=true&returnGeometry=false&f=json"
)
GEOHUB_REGIONS_URL = (
    GEOHUB_BASE + "/20203/query"
    "?where=1%3D1&outFields=SIFRA%2CNAZIV&returnGeometry=false&f=json"
)

UNKNOWN_CODE = "999"
NATIONAL_CODE = "0"


class ValidationError(RuntimeError):
    """Raised when a pipeline validation gate fails."""


def sha256_bytes(data: bytes) -> str:
    return "sha256:" + hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            digest.update(chunk)
    return "sha256:" + digest.hexdigest()


def json_bytes(obj: Any, *, pretty: bool = False) -> bytes:
    if pretty:
        text = json.dumps(obj, ensure_ascii=False, indent=2) + "\n"
    else:
        text = json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n"
    return text.encode("utf-8")


def write_json(path: Path, obj: Any, *, pretty: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(json_bytes(obj, pretty=pretty))


def read_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def norm_name(name: str) -> str:
    """Normalise a municipality name for joining only (never for display)."""
    s = name.split("/")[0]
    s = s.replace("Slov.", "Slovenskih")
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode("ascii")
    s = s.lower().replace("-", " ")
    s = re.sub(r"[^a-z0-9]+", " ", s)
    return " ".join(s.split())


def _parse_number(value: str, *, integer: bool, allow_null: bool, context: str) -> int | float | None:
    value = value.strip()
    if value in ("-", ""):
        if allow_null:
            return None
        raise ValidationError(f"Missing required number in {context}")
    if integer:
        if not re.fullmatch(r"\d+", value):
            raise ValidationError(f"Expected non-negative integer in {context}: {value!r}")
        return int(value)
    try:
        return float(value)
    except ValueError as exc:
        raise ValidationError(f"Expected number in {context}: {value!r}") from exc


def _read_csv_rows(path: Path) -> list[list[str]]:
    raw = path.read_bytes().decode("cp1250")
    return list(csv.reader(io.StringIO(raw)))


def _year_columns(header: list[str], expected_per_year: int, context: str) -> dict[int, list[int]]:
    by_year: dict[int, list[int]] = {}
    for idx, label in enumerate(header):
        match = re.match(r"^(\d{4})\b", label)
        if match:
            year = int(match.group(1))
            by_year.setdefault(year, []).append(idx)
    if set(by_year) != set(YEARS):
        raise ValidationError(f"{context}: expected years {YEARS}, found {sorted(by_year)}")
    for year in YEARS:
        if len(by_year[year]) != expected_per_year:
            raise ValidationError(
                f"{context}: expected {expected_per_year} columns for {year}, "
                f"found {len(by_year[year])}"
            )
    return by_year


def _load_crosswalk_raw() -> tuple[dict[str, dict[str, str]], dict[str, str]]:
    cross = read_json(CROSSWALK_RAW_PATH)
    regs = read_json(REGIONS_RAW_PATH)
    region_by_name: dict[str, str] = {}
    for feature in regs.get("features", []):
        attrs = feature["attributes"]
        region_by_name[attrs["NAZIV"]] = str(attrs["SIFRA"])
    expected_region_names = {
        "Pomurska",
        "Podravska",
        "Koroška",
        "Savinjska",
        "Zasavska",
        "Posavska",
        "Jugovzhodna Slovenija",
        "Osrednjeslovenska",
        "Gorenjska",
        "Primorsko-notranjska",
        "Goriška",
        "Obalno-kraška",
    }
    if set(region_by_name) != expected_region_names or len(set(region_by_name.values())) != 12:
        raise ValidationError("Official region crosswalk does not contain exactly the 12 regions")
    code_map: dict[str, dict[str, str]] = {}
    for feature in cross.get("features", []):
        attrs = feature["attributes"]
        code = f"{int(attrs['OBCINA_SIFRA']):03d}"
        region_name = attrs["STATISTICNA_REGIJA_NAZIV"]
        if region_name not in region_by_name:
            raise ValidationError(f"Unknown region name in crosswalk: {region_name!r}")
        if code in code_map:
            raise ValidationError(f"Duplicate municipality code in crosswalk: {code}")
        code_map[code] = {
            "crosswalkName": attrs["OBCINA_NAZIV"],
            "regionId": region_by_name[region_name],
        }
    if len(code_map) != 212:
        raise ValidationError(f"Expected 212 municipalities in crosswalk, found {len(code_map)}")
    return code_map, {rid: name for name, rid in region_by_name.items()}


def load_inputs() -> dict[str, Any]:
    """Load and validate cached raw inputs and supplied CSVs (offline)."""
    required = [
        OD_META_PATH,
        CROSSWALK_RAW_PATH,
        REGIONS_RAW_PATH,
        FETCH_LOG_PATH,
        CSV_MED_PATH,
        CSV_OBC_PATH,
        CSV_REG_PATH,
        GEOMETRY_SOURCE_PATH,
    ]
    for year in YEARS:
        required.append(Path(str(OD_YEAR_PATH).format(year=year)))
        required.append(Path(str(OD_REQUEST_PATH).format(year=year)))
    missing = [str(p.relative_to(REPO_ROOT)) for p in required if not p.is_file()]
    if missing:
        raise ValidationError(
            "Missing cached inputs (run `python3 scripts/fetch_sources.py`): " + ", ".join(missing)
        )

    fetch_log = read_json(FETCH_LOG_PATH)
    raw_crosswalk, region_names_by_id = _load_crosswalk_raw()
    region_name_to_id = {name: rid for rid, name in region_names_by_id.items()}
    municipality_codes = sorted(raw_crosswalk)

    # --- Detailed municipality CSV -------------------------------------
    med_rows = _read_csv_rows(CSV_MED_PATH)
    if len(med_rows) < 4:
        raise ValidationError("Detailed municipality CSV is empty")
    med_header = med_rows[2]
    med_year_cols = _year_columns(med_header, 7, "detailed municipality CSV")
    if len(med_header) != 2 + 7 * len(YEARS):
        raise ValidationError("Detailed municipality CSV has unexpected column count")
    med_raw: dict[tuple[str, int], dict[str, int | float | None]] = {}
    med_names: dict[str, str] = {}
    med_row_names: set[str] = set()
    for row in med_rows[3:]:
        if len(row) != len(med_header):
            raise ValidationError(f"Detailed CSV row has wrong width: {row[:1]}")
        name = row[0]
        if name in med_row_names:
            raise ValidationError(f"Duplicate row in detailed CSV: {name}")
        med_row_names.add(name)
        if row[1] != "Spol - SKUPAJ":
            raise ValidationError(f"Unexpected sex value in detailed CSV for {name}: {row[1]!r}")
        for year in YEARS:
            cols = [row[i] for i in med_year_cols[year]]
            ctx = f"migracije_med_obcinami {name} {year}"
            r = _parse_number(cols[0], integer=True, allow_null=False, context=ctx + " R")
            w = _parse_number(cols[1], integer=True, allow_null=False, context=ctx + " W")
            s = _parse_number(cols[2], integer=True, allow_null=False, context=ctx + " S")
            o = _parse_number(cols[3], integer=True, allow_null=False, context=ctx + " O")
            i = _parse_number(cols[4], integer=True, allow_null=False, context=ctx + " I")
            local = _parse_number(cols[5], integer=False, allow_null=True, context=ctx + " local")
            index = _parse_number(cols[6], integer=False, allow_null=True, context=ctx + " index")
            med_raw[(name, year)] = {
                "R": int(r),
                "W": int(w),
                "S": int(s),
                "O": int(o),
                "I": int(i),
                "localSharePct": local,
                "migrationIndex": index,
            }

    # Names in the detailed CSV are the display names. Map them to official codes.
    csv_municipality_names = sorted(
        n for n in med_row_names if n not in ("SLOVENIJA", "Neznano")
    )
    if len(csv_municipality_names) != 212:
        raise ValidationError(
            f"Expected 212 municipalities in detailed CSV, found {len(csv_municipality_names)}"
        )
    if "SLOVENIJA" not in med_row_names or "Neznano" not in med_row_names:
        raise ValidationError("Detailed CSV must contain SLOVENIJA and Neznano rows")

    crosswalk_norm = {
        norm_name(meta["crosswalkName"]): code for code, meta in raw_crosswalk.items()
    }
    if len(crosswalk_norm) != 212:
        raise ValidationError("Municipality names in crosswalk are not uniquely normalisable")
    display_to_code: dict[str, str] = {}
    for name in csv_municipality_names:
        key = norm_name(name)
        if key not in crosswalk_norm:
            raise ValidationError(f"Could not match CSV municipality name to official code: {name!r}")
        display_to_code[name] = crosswalk_norm[key]
    if len(set(display_to_code.values())) != 212:
        raise ValidationError("CSV municipality names do not map bijectively to official codes")
    code_to_display = {code: name for name, code in display_to_code.items()}

    # --- Regional CSV ---------------------------------------------------
    reg_rows = _read_csv_rows(CSV_REG_PATH)
    reg_header = reg_rows[2]
    reg_year_cols = _year_columns(reg_header, 3, "regional CSV")
    if len(reg_header) != 1 + 3 * len(YEARS):
        raise ValidationError("Regional CSV has unexpected column count")
    reg_raw: dict[tuple[str, int], dict[str, float | None]] = {}
    reg_row_names: set[str] = set()
    for row in reg_rows[3:]:
        if len(row) != len(reg_header):
            raise ValidationError(f"Regional CSV row has wrong width: {row[:1]}")
        name = row[0]
        if name in reg_row_names:
            raise ValidationError(f"Duplicate region row: {name}")
        reg_row_names.add(name)
        if name == "SLOVENIJA":
            key = "SLOVENIJA"
        else:
            if name not in region_name_to_id:
                raise ValidationError(f"Unknown region name in regional CSV: {name!r}")
            key = region_name_to_id[name]
        for year in YEARS:
            cols = [row[i] for i in reg_year_cols[year]]
            ctx = f"migracije_po_regijah {name} {year}"
            reg_raw[(key, year)] = {
                "migrationIndex": _parse_number(
                    cols[0], integer=False, allow_null=False, context=ctx + " index"
                ),
                "outsideRegionSharePct": _parse_number(
                    cols[1], integer=False, allow_null=False, context=ctx + " outside"
                ),
                "insideRegionSharePct": _parse_number(
                    cols[2], integer=False, allow_null=False, context=ctx + " inside"
                ),
            }
    if reg_row_names != set(region_names_by_id.values()) | {"SLOVENIJA"}:
        raise ValidationError("Regional CSV must contain 12 regions and SLOVENIJA")

    # --- Aggregate municipality CSV ------------------------------------
    obc_rows = _read_csv_rows(CSV_OBC_PATH)
    obc_header = obc_rows[2]
    obc_year_cols = _year_columns(obc_header, 3, "aggregate municipality CSV")
    if len(obc_header) != 1 + 3 * len(YEARS):
        raise ValidationError("Aggregate municipality CSV has unexpected column count")
    obc_raw: dict[tuple[str, int], dict[str, float | None]] = {}
    obc_row_names: set[str] = set()
    for row in obc_rows[3:]:
        if len(row) != len(obc_header):
            raise ValidationError(f"Aggregate municipality CSV row has wrong width: {row[:1]}")
        name = row[0]
        if name in obc_row_names:
            raise ValidationError(f"Duplicate row in aggregate municipality CSV: {name}")
        obc_row_names.add(name)
        if name == "SLOVENIJA":
            key = "SLOVENIJA"
        else:
            if name not in display_to_code:
                raise ValidationError(f"Aggregate CSV name not in detailed CSV: {name!r}")
            key = display_to_code[name]
        for year in YEARS:
            cols = [row[i] for i in obc_year_cols[year]]
            ctx = f"migracije_po_obcinah {name} {year}"
            obc_raw[(key, year)] = {
                "migrationIndex": _parse_number(
                    cols[0], integer=False, allow_null=True, context=ctx + " index"
                ),
                "outsideSharePct": _parse_number(
                    cols[1], integer=False, allow_null=True, context=ctx + " outside"
                ),
                "insideSharePct": _parse_number(
                    cols[2], integer=False, allow_null=True, context=ctx + " inside"
                ),
            }
    if obc_row_names != set(csv_municipality_names) | {"SLOVENIJA"}:
        raise ValidationError("Aggregate CSV must contain the 212 municipalities and SLOVENIJA")

    # --- Origin-destination PxWeb responses -----------------------------
    od_meta = read_json(OD_META_PATH)
    variables = {v["code"]: v for v in od_meta["variables"]}
    code_origin = "OBČINA PREBIVALIŠČA"
    code_sex = "SPOL"
    code_year = "LETO"
    code_dest = "OBČINA DELA"
    for code in (code_origin, code_sex, code_year, code_dest):
        if code not in variables:
            raise ValidationError(f"SiStat metadata missing variable {code!r}")
    expected_origin_codes = set(municipality_codes) | {UNKNOWN_CODE}
    expected_dest_codes = set(municipality_codes)
    origin_codes_ref = [v for v in variables[code_origin]["values"] if v != NATIONAL_CODE]
    dest_codes_ref = [v for v in variables[code_dest]["values"] if v != NATIONAL_CODE]
    if set(origin_codes_ref) != expected_origin_codes or len(origin_codes_ref) != 213:
        raise ValidationError("SiStat metadata origin code set is not 212 municipalities + 999")
    if set(dest_codes_ref) != expected_dest_codes or len(dest_codes_ref) != 212:
        raise ValidationError("SiStat metadata destination code set is not the 212 municipalities")
    if variables[code_sex]["values"] != ["0", "1", "2"]:
        raise ValidationError("Unexpected SiStat sex variable values")

    od_flows: dict[int, dict[tuple[str, str], int]] = {}
    od_sets: dict[int, tuple[list[str], list[str]]] = {}
    for year in YEARS:
        req = read_json(Path(str(OD_REQUEST_PATH).format(year=year)))
        data = read_json(Path(str(OD_YEAR_PATH).format(year=year)))
        if data.get("class") != "dataset" or data.get("id") != ["OBČINA PREBIVALIŠČA", "SPOL", "LETO", "OBČINA DELA"]:
            raise ValidationError(f"Unexpected PxWeb response shape for {year}")
        dims = data["dimension"]
        for code in (code_origin, code_sex, code_year, code_dest):
            if code not in dims:
                raise ValidationError(f"Response {year} missing dimension {code}")

        def ordered(dim_code: str) -> list[str]:
            index = dims[dim_code]["category"]["index"]
            return [k for k, _ in sorted(index.items(), key=lambda kv: kv[1])]

        origins = ordered(code_origin)
        dests = ordered(code_dest)
        if set(origins) != expected_origin_codes or len(origins) != 213:
            raise ValidationError(f"Response {year} has unexpected origin code set")
        if set(dests) != expected_dest_codes or len(dests) != 212:
            raise ValidationError(f"Response {year} has unexpected destination code set")
        if ordered(code_sex) != ["0"] or ordered(code_year) != [str(year)]:
            raise ValidationError(f"Response {year} does not contain only total sex and year {year}")
        values = data["value"]
        if len(values) != len(origins) * len(dests):
            raise ValidationError(f"Response {year} has unexpected value count {len(values)}")
        flows: dict[tuple[str, str], int] = {}
        nd = len(dests)
        for oi, origin in enumerate(origins):
            base = oi * nd
            for di, dest in enumerate(dests):
                value = values[base + di]
                if isinstance(value, bool) or not isinstance(value, (int, float)):
                    raise ValidationError(f"Non-numeric OD value in {year}: {value!r}")
                if isinstance(value, float):
                    if not math.isfinite(value) or not value.is_integer():
                        raise ValidationError(f"Fractional OD value in {year}: {value!r}")
                    value = int(value)
                if value < 0:
                    raise ValidationError(f"Negative OD value in {year}: {value}")
                if value:
                    key = (origin, dest)
                    if key in flows:
                        raise ValidationError(f"Duplicate OD cell in {year}: {key}")
                    flows[key] = value
        od_flows[year] = flows
        od_sets[year] = (origins, dests)

    # Check code sets are stable across all seven years.
    first_origins, first_dests = od_sets[YEARS[0]]
    for year in YEARS:
        origins, dests = od_sets[year]
        if set(origins) != set(first_origins) or set(dests) != set(first_dests):
            raise ValidationError(f"OD code sets changed in {year}")
        if any(code not in raw_crosswalk for code in dests):
            raise ValidationError(f"Workplace code missing from crosswalk in {year}")

    # --- Official municipality geometry ---------------------------------
    geometry_source = read_json(GEOMETRY_SOURCE_PATH)
    if geometry_source.get("type") != "FeatureCollection":
        raise ValidationError("Geometry source is not a FeatureCollection")
    geo_features = geometry_source.get("features", [])
    if len(geo_features) != 212:
        raise ValidationError(f"Geometry source must contain 212 features, found {len(geo_features)}")
    geo_codes: dict[str, dict[str, Any]] = {}
    valid_dates: list[str] = []
    for feature in geo_features:
        props = feature.get("properties", {})
        code = f"{int(props['OB_ID']):03d}"
        if code in geo_codes:
            raise ValidationError(f"Duplicate municipality code in geometry: {code}")
        if feature.get("geometry", {}).get("type") not in ("Polygon", "MultiPolygon"):
            raise ValidationError(f"Municipality {code} has non-polygon geometry")
        geo_codes[code] = feature
        if props.get("DV_OD"):
            valid_dates.append(str(props["DV_OD"]))
    if set(geo_codes) != set(municipality_codes):
        raise ValidationError("Geometry municipality codes do not match the official crosswalk")

    # --- Assemble canonical lists --------------------------------------
    municipalities = []
    for code in municipality_codes:
        municipalities.append(
            {
                "id": code,
                "name": code_to_display[code],
                "regionId": raw_crosswalk[code]["regionId"],
            }
        )
    regions = []
    for rid in sorted(region_names_by_id, key=lambda x: int(x)):
        municipalities_in_region = sorted(
            m["id"] for m in municipalities if m["regionId"] == rid
        )
        regions.append(
            {
                "id": rid,
                "name": region_names_by_id[rid],
                "municipalityIds": municipalities_in_region,
            }
        )

    # Convert CSV rows to official-code keys internally (unknown -> 999).
    med: dict[tuple[str, int], dict[str, Any]] = {}
    for (name, year), values in med_raw.items():
        if name == "SLOVENIJA":
            key = NATIONAL_CODE
        elif name == "Neznano":
            key = UNKNOWN_CODE
        else:
            key = display_to_code[name]
        med[(key, year)] = values
    obc: dict[tuple[str, int], dict[str, Any]] = {}
    for (name, year), values in obc_raw.items():
        key = NATIONAL_CODE if name == "SLOVENIJA" else name
        obc[(key, year)] = values
    reg: dict[tuple[str, int], dict[str, Any]] = dict(reg_raw)

    # Optional cross-check of the supplied OD CSV export against the API response.
    od_csv_crosscheck = _crosscheck_supplied_od_csv(
        display_to_code, municipality_codes, od_flows
    )

    return {
        "fetch_log": fetch_log,
        "years": YEARS,
        "municipalities": municipalities,
        "regions": regions,
        "regionNamesById": region_names_by_id,
        "rawCrosswalk": raw_crosswalk,
        "med": med,
        "obc": obc,
        "reg": reg,
        "odFlows": od_flows,
        "odSets": od_sets,
        "odCsvCrosscheck": od_csv_crosscheck,
        "geometrySource": geometry_source,
        "geometryCodes": geo_codes,
        "geometryValidOnDates": sorted(set(valid_dates)),
    }


def _crosscheck_supplied_od_csv(
    display_to_code: dict[str, str],
    municipality_codes: list[str],
    od_flows: dict[int, dict[tuple[str, str], int]],
) -> dict[str, Any] | None:
    if not CSV_OD_PATH.is_file():
        return None
    rows = _read_csv_rows(CSV_OD_PATH)
    if len(rows) < 4:
        raise ValidationError("Supplied OD CSV is malformed")
    header = rows[2]
    col_map: dict[tuple[int, str], int] = {}
    for idx, label in enumerate(header[2:], start=2):
        match = re.match(r"^(\d{4}) (.+) \((?:delo)\)$", label)
        if not match:
            raise ValidationError(f"Unexpected supplied OD CSV column header: {label!r}")
        year = int(match.group(1))
        name = match.group(2)
        if name == "SLOVENIJA":
            code = NATIONAL_CODE
        else:
            if name not in display_to_code:
                raise ValidationError(f"Supplied OD CSV column name not matched: {name!r}")
            code = display_to_code[name]
        col_map[(year, code)] = idx
    if set(col_map) != {(year, code) for year in YEARS for code in [NATIONAL_CODE] + municipality_codes}:
        raise ValidationError("Supplied OD CSV does not contain the expected year/column grid")
    mismatches = 0
    cells_checked = 0
    unknown_row_checked = 0
    for row in rows[3:]:
        if len(row) != len(header):
            raise ValidationError(f"Supplied OD CSV row has wrong width: {row[:1]}")
        label = row[0]
        if label == "Neznana občina prebivališča":
            origin = UNKNOWN_CODE
            name = label
        else:
            match = re.match(r"^(.+) \((?:prebivališče)\)$", label)
            if not match:
                raise ValidationError(f"Unexpected supplied OD CSV row label: {label!r}")
            name = match.group(1)
            if name == "SLOVENIJA":
                origin = NATIONAL_CODE
            else:
                if name not in display_to_code:
                    raise ValidationError(f"Supplied OD CSV row name not matched: {name!r}")
                origin = display_to_code[name]
        for year in YEARS:
            for dest in [NATIONAL_CODE] + municipality_codes:
                raw_value = row[col_map[(year, dest)]].strip()
                if raw_value in ("-", ""):
                    value = 0
                else:
                    if not re.fullmatch(r"\d+", raw_value):
                        raise ValidationError(
                            f"Unexpected supplied OD CSV value for {label} {year}: {raw_value!r}"
                        )
                    value = int(raw_value)
                if origin == NATIONAL_CODE or dest == NATIONAL_CODE:
                    continue
                expected = od_flows[year].get((origin, dest), 0)
                cells_checked += 1
                if value != expected:
                    mismatches += 1
                if origin == UNKNOWN_CODE:
                    unknown_row_checked += 1
    return {
        "file": str(CSV_OD_PATH.relative_to(REPO_ROOT)),
        "cellsChecked": cells_checked,
        "unknownOriginCellsChecked": unknown_row_checked,
        "mismatches": mismatches,
    }


# ---------------------------------------------------------------------------
# TopoJSON / geometry helpers (pure Python)
# ---------------------------------------------------------------------------

def decode_topology_arcs(topo: dict[str, Any]) -> list[list[tuple[float, float]]]:
    transform = topo.get("transform")
    arcs: list[list[tuple[float, float]]] = []
    for arc in topo.get("arcs", []):
        points: list[tuple[float, float]] = []
        x = y = 0
        for delta_x, delta_y in arc:
            if transform:
                x += delta_x
                y += delta_y
                points.append(
                    (
                        x * transform["scale"][0] + transform["translate"][0],
                        y * transform["scale"][1] + transform["translate"][1],
                    )
                )
            else:
                points.append((float(delta_x), float(delta_y)))
        arcs.append(points)
    return arcs


def geometry_polygons(topo: dict[str, Any], geom: dict[str, Any]) -> list[list[list[tuple[float, float]]]]:
    """Convert a TopoJSON Polygon/MultiPolygon geometry to polygon rings."""
    arcs = decode_topology_arcs(topo)
    if geom is None:
        raise ValidationError("Empty geometry")
    geom_type = geom.get("type")
    if geom_type == "Polygon":
        arc_groups = [geom.get("arcs", [])]
    elif geom_type == "MultiPolygon":
        arc_groups = geom.get("arcs", [])
    else:
        raise ValidationError(f"Unexpected geometry type: {geom_type!r}")

    polygons: list[list[list[tuple[float, float]]]] = []
    for polygon_arcs in arc_groups:
        rings: list[list[tuple[float, float]]] = []
        for ring_arc_ids in polygon_arcs:
            points: list[tuple[float, float]] = []
            for arc_id in ring_arc_ids:
                if arc_id >= 0:
                    arc_points = arcs[arc_id]
                else:
                    arc_points = list(reversed(arcs[-arc_id - 1]))
                if not arc_points:
                    continue
                if points and points[-1] == arc_points[0]:
                    points.extend(arc_points[1:])
                else:
                    points.extend(arc_points)
            rings.append(points)
        polygons.append(rings)
    return polygons


def geometry_rings(topo: dict[str, Any], geom: dict[str, Any]) -> list[list[tuple[float, float]]]:
    rings: list[list[tuple[float, float]]] = []
    for polygon in geometry_polygons(topo, geom):
        rings.extend(polygon)
    return rings


def ring_area(ring: list[tuple[float, float]]) -> float:
    if len(ring) < 3:
        return 0.0
    total = 0.0
    for i, (x1, y1) in enumerate(ring):
        x2, y2 = ring[(i + 1) % len(ring)]
        total += x1 * y2 - x2 * y1
    return abs(total) / 2.0


def polygons_area(polygons: list[list[list[tuple[float, float]]]]) -> float:
    total = 0.0
    for polygon in polygons:
        if not polygon:
            continue
        total += ring_area(polygon[0])
        for hole in polygon[1:]:
            total -= ring_area(hole)
    return total


def geometry_area(topo: dict[str, Any], geom: dict[str, Any]) -> float:
    return polygons_area(geometry_polygons(topo, geom))


def geometry_bbox(polygons: list[list[list[tuple[float, float]]]]) -> list[float]:
    xs: list[float] = []
    ys: list[float] = []
    for polygon in polygons:
        for ring in polygon:
            for x, y in ring:
                xs.append(x)
                ys.append(y)
    if not xs:
        raise ValidationError("Geometry has no coordinates")
    return [min(xs), min(ys), max(xs), max(ys)]


def point_in_ring(point: tuple[float, float], ring: list[tuple[float, float]]) -> bool:
    x, y = point
    inside = False
    n = len(ring)
    if n < 3:
        return False
    for i in range(n):
        x1, y1 = ring[i]
        x2, y2 = ring[(i + 1) % n]
        if (y1 > y) != (y2 > y):
            x_intersect = (x2 - x1) * (y - y1) / (y2 - y1) + x1
            if x < x_intersect:
                inside = not inside
    return inside


def point_in_polygons(
    point: tuple[float, float], polygons: list[list[list[tuple[float, float]]]]
) -> bool:
    for polygon in polygons:
        if not polygon:
            continue
        if point_in_ring(point, polygon[0]) and not any(
            point_in_ring(point, hole) for hole in polygon[1:]
        ):
            return True
    return False


def _segments_intersect(
    a: tuple[float, float],
    b: tuple[float, float],
    c: tuple[float, float],
    d: tuple[float, float],
) -> bool:
    def orient(p: tuple[float, float], q: tuple[float, float], r: tuple[float, float]) -> float:
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])

    o1 = orient(a, b, c)
    o2 = orient(a, b, d)
    o3 = orient(c, d, a)
    o4 = orient(c, d, b)
    eps = 1e-12
    if ((o1 > eps and o2 < -eps) or (o1 < -eps and o2 > eps)) and (
        (o3 > eps and o4 < -eps) or (o3 < -eps and o4 > eps)
    ):
        return True
    return False


def ring_is_valid(ring: list[tuple[float, float]]) -> tuple[bool, str]:
    if len(ring) < 4:
        return False, "ring has fewer than 4 points"
    if ring[0] != ring[-1]:
        return False, "ring is not closed"
    if any(not (math.isfinite(x) and math.isfinite(y)) for x, y in ring):
        return False, "ring has non-finite coordinates"
    unique = ring[:-1]
    if len(set(unique)) < 3:
        return False, "ring has fewer than 3 distinct points"
    if ring_area(ring) <= 0:
        return False, "ring has zero area"
    n = len(unique)
    # Check non-adjacent edges for proper crossings.
    for i in range(n):
        a = unique[i]
        b = unique[(i + 1) % n]
        if a == b:
            return False, "ring has zero-length edge"
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            c = unique[j]
            d = unique[(j + 1) % n]
            if _segments_intersect(a, b, c, d):
                return False, f"ring self-intersects at edges {i} and {j}"
    return True, "ok"


def polygons_valid(polygons: list[list[list[tuple[float, float]]]]) -> tuple[bool, str]:
    if not polygons:
        return False, "empty geometry"
    for polygon in polygons:
        if not polygon:
            return False, "polygon has no rings"
        for ring in polygon:
            ok, msg = ring_is_valid(ring)
            if not ok:
                return False, msg
    return True, "ok"


def topo_features(topo: dict[str, Any]) -> list[dict[str, Any]]:
    objects = topo.get("objects", {})
    if len(objects) != 1:
        raise ValidationError(f"Expected one TopoJSON object, found {list(objects)}")
    return list(objects.values())[0].get("geometries", [])


def iter_geo_coords(geometry: dict[str, Any]) -> Iterable[tuple[float, float]]:
    if geometry["type"] == "Polygon":
        for ring in geometry["coordinates"]:
            for x, y in ring:
                yield x, y
    elif geometry["type"] == "MultiPolygon":
        for polygon in geometry["coordinates"]:
            for ring in polygon:
                for x, y in ring:
                    yield x, y
    else:
        raise ValidationError(f"Unsupported GeoJSON geometry type: {geometry['type']!r}")


def raw_geometry_area(geometry: dict[str, Any]) -> float:
    if geometry["type"] == "Polygon":
        polygons = [geometry["coordinates"]]
    elif geometry["type"] == "MultiPolygon":
        polygons = geometry["coordinates"]
    else:
        raise ValidationError("Unsupported geometry type")
    total = 0.0
    for polygon in polygons:
        if not polygon:
            continue
        total += ring_area([(x, y) for x, y in polygon[0]])
        for hole in polygon[1:]:
            total -= ring_area([(x, y) for x, y in hole])
    return total
