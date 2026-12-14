"""Check an externally supplied, pinned public CSV. See docs/validation.md."""
import argparse
import csv
from hashlib import sha256
from pathlib import Path
import subprocess
import tempfile

from openpyxl import load_workbook

DIGEST = "d1b2dfc28f56edcd44a7de61fcd4e5453a784e127155fe07f4641c0d036ae4bf"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("csv", type=Path)
    args = parser.parse_args()
    source = args.csv.resolve()
    if sha256(source.read_bytes()).hexdigest() != DIGEST:
        raise SystemExit("Please use the exact raw country-codes.csv listed in docs/validation.md.")
    cli = Path(__file__).resolve().parents[1] / "bin" / "keepcsv.mjs"
    with tempfile.TemporaryDirectory() as d:
        output = Path(d) / "result.xlsx"
        subprocess.run(["node", cli, "--strict", source, output], check=True)
        with source.open(encoding="utf-8-sig", newline="") as f:
            expected = list(csv.reader(f, strict=True))
        wb = load_workbook(output)
        sheet = wb.active
        assert (sheet.max_row, sheet.max_column) == (250, 56)
        assert expected == [list(row) for row in sheet.values]
        assert all(cell.data_type == "s" for row in sheet for cell in row)
        assert sheet["Y4"].value == "008"
        wb.close()
        print("Verified all 14,000 country-code cells.")


if __name__ == "__main__":
    main()
