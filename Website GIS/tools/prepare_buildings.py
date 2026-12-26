"""Prepare the local DanCu footprint cache for START_WEBGIS.bat."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


def prepare(source, destination):
    if not source.is_file() or source.stem.lower() != "dancu":
        raise ValueError("Không tìm thấy shapefile DanCu.")
    fingerprint = hashlib.sha256(b"DanCu-CRS84-v1")
    for ext in (".shp", ".shx", ".dbf", ".prj"):
        fingerprint.update(source.with_suffix(ext).read_bytes())
    signature = fingerprint.hexdigest()
    stamp = destination.with_suffix(".sha256")
    if destination.is_file() and stamp.is_file() and stamp.read_text().strip() == signature:
        return
    binary = shutil.which("ogr2ogr")
    if not binary:
        installs = Path(os.environ.get("ProgramFiles", "C:/Program Files")).glob("QGIS */bin/ogr2ogr.exe")
        binary = next(iter(sorted(installs, reverse=True)), None)
    if not binary:
        raise ValueError("Cần GDAL hoặc QGIS để tạo bản chân nhà cục bộ.")
    env = os.environ.copy()
    prefix = Path(binary).parent.parent
    for key, folder in (("PROJ_DATA", "proj"), ("GDAL_DATA", "gdal")):
        location = prefix / "share" / folder
        if location.is_dir():
            env[key] = str(location)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination.parent) as tmp:
        output = Path(tmp) / "footprints.geojson"
        subprocess.run([str(binary), "-f", "GeoJSON", "-t_srs", "OGC:CRS84",
                        "-lco", "RFC7946=YES", "-lco", "COORDINATE_PRECISION=8",
                        "-sql", 'SELECT FID AS source_id FROM "DanCu"',
                        str(output), str(source)], check=True, env=env)
        data = json.loads(output.read_bytes())
        if not data["features"]:
            raise ValueError("Lớp nhà rỗng.")
        for feature in data["features"]:
            if (feature.get("geometry") or {}).get("type") not in ("Polygon", "MultiPolygon"):
                raise ValueError("Lớp DanCu chứa hình học không phải polygon.")
            feature["id"] = feature["properties"]["source_id"]
            feature["properties"] = {}
        with output.open("w", encoding="utf-8") as stream:
            json.dump({"type":"FeatureCollection","features":data["features"]}, stream, separators=(",", ":"))
        output.replace(destination)
        signature_file = Path(tmp) / "signature"
        signature_file.write_text(signature)
        signature_file.replace(stamp)
    print("DanCu:", len(data["features"]))


if __name__ == "__main__":
    try:
        source = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(r"D:\EXPOETDATA\DanCu.shp")
        prepare(source, Path(__file__).resolve().parents[1] / "assets/data/dancu.geojson")
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        print(error, file=sys.stderr)
        sys.exit(1)
