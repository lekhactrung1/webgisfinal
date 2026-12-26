"""Create a clean copy of the project's UTM 49N point shapefile using Python 3."""
import argparse
import math
import shutil
import struct
import tempfile
from pathlib import Path


def clean(source, destination):
    if destination.exists():
        raise ValueError("Chọn thư mục đích mới để bảo toàn dữ liệu đã có.")
    shp = source.read_bytes()
    dbf = source.with_suffix(".dbf").read_bytes()
    if struct.unpack_from("<I", shp, 32)[0] != 1:
        raise ValueError("Cần shapefile kiểu Point.")
    total, header_len, row_len = struct.unpack_from("<IHH", dbf, 4)
    index, records, rows, xy = bytearray(), bytearray(), bytearray(), []
    offset = 100
    for i in range(total):
        length = 2 * struct.unpack_from(">I", shp, offset + 4)[0]
        body = shp[offset + 8:offset + 8 + length]
        offset += 8 + length
        row = dbf[header_len + i * row_len:header_len + (i + 1) * row_len]
        if len(body) != length or len(row) != row_len:
            raise ValueError("Dữ liệu bị cắt giữa bản ghi.")
        kind = struct.unpack_from("<I", body)[0]
        if kind == 0 or row[:1] == b"*":
            continue
        if kind != 1 or length != 20:
            raise ValueError("Bản ghi điểm sai định dạng.")
        x, y = struct.unpack_from("<dd", body, 4)
        if not (math.isfinite(x) and math.isfinite(y) and 0 <= x <= 1e6 and 0 <= y <= 1e7):
            continue
        index.extend(struct.pack(">II", (100 + len(records)) // 2, length // 2))
        xy.append((x, y))
        records.extend(struct.pack(">II", len(xy), length // 2) + body)
        rows.extend(row)
    if offset != len(shp) or not xy:
        raise ValueError("Không xác nhận được tập điểm hợp lệ.")
    xs, ys = zip(*xy)
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination.parent) as tmp:
        folder = Path(tmp) / "result"
        folder.mkdir()
        stem = folder / source.name
        for ext, content in [(".shp", records), (".shx", index)]:
            header = bytearray(shp[:100])
            struct.pack_into(">I", header, 24, (100 + len(content)) // 2)
            struct.pack_into("<4d", header, 36, min(xs), min(ys), max(xs), max(ys))
            stem.with_suffix(ext).write_bytes(header + content)
        header = bytearray(dbf[:header_len])
        struct.pack_into("<I", header, 4, len(xy))
        stem.with_suffix(".dbf").write_bytes(header + rows + b"\x1a")
        for ext in [".prj", ".cpg"]:
            original = source.with_suffix(ext)
            if original.exists():
                shutil.copyfile(original, stem.with_suffix(ext))
        folder.rename(destination)
    return len(xy), total


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    kept, total = clean(args.source, args.destination)
    print(f"Đã ghi {kept}/{total} điểm vào {args.destination}")
