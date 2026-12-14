"""Optional streaming check. Run with --rows 1048576 to exercise the Excel limit."""
import argparse
import csv
from pathlib import Path
import subprocess
import tempfile
import time
import zipfile

from openpyxl import load_workbook


def values(number):
    if number == 0:
        return ("SKU", "Order", "Code", "Text")
    return (f"{number:09d}", str(800000000000000000 + number), "01-03", f"=1+{number}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--rows", type=int, default=100_000)
    n = parser.parse_args().rows
    if not 1 <= n <= 1048576:
        parser.error("Choose 1 to 1048576 rows.")
    cli = Path(__file__).resolve().parents[1] / "bin" / "keepcsv.mjs"
    with tempfile.TemporaryDirectory() as folder:
        source = Path(folder) / "large.csv"
        target = source.with_suffix(".xlsx")
        with source.open("w", encoding="utf-8", newline="") as f:
            csv.writer(f).writerows(values(i) for i in range(n))
        start = time.monotonic()
        subprocess.run(
            ["node", "--max-old-space-size=96", cli, "--strict", "--json", source],
            check=True,
        )
        print(f"Conversion took {time.monotonic()-start:.1f} seconds.", flush=True)
        with zipfile.ZipFile(target) as archive:
            assert archive.testzip() is None
        wb = load_workbook(target, read_only=True)
        sheet = wb.active
        for i, actual in enumerate(sheet.iter_rows()):
            assert tuple(c.value for c in actual) == values(i), f"Mismatch in row {i+1}"
            assert all(c.data_type == "s" for c in actual), f"Type mismatch in row {i+1}"
        assert i + 1 == n
        wb.close()
        print(f"Verified {n:,} rows ({4*n:,} text cells) with openpyxl.")


if __name__ == "__main__":
    main()
