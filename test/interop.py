"""Independent CSV -> XLSX checks. Requires Python 3.10+ and openpyxl 3.1."""

import argparse
import csv
from io import StringIO
from pathlib import Path
import random
import shutil
import subprocess
import tempfile
from xml.etree import ElementTree as ET
import zipfile

import openpyxl

ROOT = Path(__file__).resolve().parents[1]
CLI = ROOT / "bin" / "keepcsv.mjs"
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


def to_csv(rows, delimiter):
    text = StringIO(newline="")
    csv.writer(text, delimiter=delimiter, quoting=csv.QUOTE_ALL).writerows(rows)
    return text.getvalue()


def validate(book, rows):
    with zipfile.ZipFile(book) as archive:
        assert archive.testzip() is None
        for path in archive.namelist():
            part = ET.fromstring(archive.read(path))
            assert not list(part.iter(NS + "f")), path
            assert not any(n.get("TargetMode") == "External" for n in part.iter())
    workbook = openpyxl.load_workbook(book)
    sheet = workbook.active
    assert sheet.title == "Data"
    assert sheet.max_row == len(rows)
    assert sheet.max_column == len(rows[0])
    assert sheet.freeze_panes == "A2"
    for n, row in enumerate(rows, 1):
        for j, expected in enumerate(row, 1):
            cell = sheet.cell(n, j)
            assert cell.value == expected, (cell.coordinate, repr(expected), repr(cell.value))
            assert cell.data_type == "s", (cell.coordinate, cell.data_type)
            assert cell.number_format == "@", (cell.coordinate, cell.number_format)
    workbook.close()


def from_csv(folder, name, rows, sep=",", encoding="utf-8", option="auto"):
    csv_file = folder / (name + ".csv")
    csv_file.write_bytes(to_csv(rows, sep).encode(encoding))
    subprocess.run(["node", CLI, csv_file, "-e", option, "--json"], capture_output=True, check=True)
    book = csv_file.with_suffix(".xlsx")
    validate(book, rows)
    return book


def resave(folder, book, rows):
    app = shutil.which("libreoffice") or shutil.which("soffice")
    if not app:
        raise RuntimeError("Install LibreOffice to use --libreoffice")
    out = folder / "calc"
    out.mkdir()
    profile = (folder / "profile").as_uri()
    subprocess.run(
        [app, "-env:UserInstallation=" + profile, "--headless", "--convert-to",
         "xlsx", "--outdir", out, book], check=True, timeout=120
    )
    wb = openpyxl.load_workbook(out / book.name)
    sheet = wb.active
    for i, row in enumerate(rows, 1):
        for j, expected in enumerate(row, 1):
            c = sheet.cell(i, j)
            assert c.value == expected, (c.coordinate, repr(c.value), repr(expected))
            assert c.data_type == "s"
    wb.close()
    print("LibreOffice re-save preserved all sample values as text.")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--libreoffice", action="store_true")
    args = parser.parse_args()
    rng = random.Random(2026)
    parts = ['"', " ", "\n", "\r\n", ",", "|", "a", "\t", "🪴", "零", "&", "<", ">", "9"]
    rows = [
        ["SKU", "Order", "Date", "Formula", "Notes", "Blank", "Spaces", "Codes"],
        ["00123", "12345678901234567890", "03-04", "=1+1", 'two "quotes"', "", "  x  ", "_x0041_"],
        ["+86", "@sum", "1E10", "-1", "😀\nline\rbreak", "A\r\nB", "\tx", "_x005F_x0041_"],
        ["x" * 32767, "a", "b", "c", "d", "e", "f", "g"],
    ]
    rows.extend([
        ["".join(rng.choices(parts, k=rng.randrange(24))) for _ in range(8)]
        for _ in range(600)
    ])
    with tempfile.TemporaryDirectory() as d:
        folder = Path(d)
        from_csv(folder, "generated", rows)
        from_csv(folder, "wide", [["X", "Y"] + [""] * 16381 + ["last"]])
        orders = [["商品", "编号", "订单", "备注"], ["工具", "000057", "1234567890123456789", "=2+2"]]
        book = from_csv(folder, "orders", orders, ";", "gb18030", "gb18030")
        from_csv(folder, "utf16", orders, "\t", "utf-16")
        from_csv(folder, "big5", [["名稱", "編號"], ["中文", "007"]], "|", "big5", "big5")
        from_csv(folder, "jp", [["名前", "番号"], ["東京", "003"]], ",", "shift_jis", "shift_jis")
        from_csv(folder, "kr", [["이름", "번호"], ["서울", "003"]], ",", "euc-kr", "euc-kr")
        print("7 workbooks passed ZIP, XML and openpyxl checks, including column XFD.")
        if args.libreoffice:
            resave(folder, book, orders)


if __name__ == "__main__":
    main()

