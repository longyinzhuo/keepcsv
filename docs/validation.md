# Validation notes for 1.0.0

The tests below check conversion correctness. They do not measure adoption or claim universal spreadsheet compatibility.

| Check               | Evidence from the release candidate                                                                                                                                                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public CSV          | The 14,000 cells in 250 logical rows and 56 columns of the pinned country-code file below matched Python's CSV reader. All 14,000 cells were text, including the currency code `008` in Y4.                                                                                     |
| Large input         | The 1,048,576-row fixture produced 4,194,304 cells. A streaming openpyxl read checked each cell's value and string type. The next row beyond the limit was rejected in a separate unit test.                                                                                    |
| Independent readers | Seven generated workbooks passed ZIP CRC, XML and openpyxl checks. They included a 16,384-column row, a 32,767-unit text cell, Unicode and legacy input. LibreOffice re-saved the Chinese order sample with the original values and text types.                                 |
| Browser             | Chromium loaded the release HTML as a document fixture with networking disabled. The suite exercised both languages, nine widths from 320 to 1440 pixels, keyboard navigation, drag/drop, paste, import errors and downloaded worksheet XML. No HTTP(S) requests were observed. |
| Accessibility       | axe-core checked the English and Chinese default views against its selected WCAG A and AA rules. A full accessibility audit would also require manual testing.                                                                                                                  |

The development environment used Node.js 24, Python 3.12, openpyxl 3.1.5 and Chromium 156 on Linux. Chromium policy prevented direct `file://` navigation in that environment. The automated suite injects the complete release HTML as a test fixture. Microsoft Excel, WPS and Safari were not tested directly.

## Reproduce locally

```sh
npm ci
npm run build
npm test
python3 -m pip install 'openpyxl==3.1.5'
python3 test/interop.py
python3 test/interop.py --libreoffice
python3 test/volume.py --rows 1048576
npx playwright install chromium
npm run test:browser
```

Use a Python virtual environment. The LibreOffice step is optional and requires a local `libreoffice` or `soffice` executable. The volume test generates its own files in a temporary directory. It limits V8 old-space to 96 MiB during conversion. This setting is not a total process memory limit.

## Reproduce the public-data check

The [pinned DataHub country-code snapshot](https://github.com/datasets/country-codes/blob/4aaf093ab8a8cc6cf800a6d4c3221edeac8e4cea/data/country-codes.csv) is maintained upstream and distributed separately. The fixture has SHA-256 `d1b2dfc28f56edcd44a7de61fcd4e5453a784e127155fe07f4641c0d036ae4bf`.

Save the raw CSV unchanged as `country-codes.csv` outside the source tree. From the root of this project run `python3 test/country_codes.py /path/to/country-codes.csv`. The test verifies the digest first and performs no network requests.

## Interpretation

KeepCSV preserves parsed field **values**. Delimiters, BOMs, quote characters used for CSV syntax and record boundaries are not part of a field. Pasted content can have different line endings than a source file. Hints come from pattern matching. Actual results can vary by locale.

An additional LibreOffice round trip normalized embedded CRLF to LF, an explicit empty string to a blank cell, and a nested OOXML-style escape in a specialized test. The first workbook written by KeepCSV matched all original fields when read by openpyxl. Avoid re-saving through another program if exact text equality matters.
