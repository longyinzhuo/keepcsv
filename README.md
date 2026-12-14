# KeepCSV

[简体中文](README.zh-CN.md) · [Release v1.0.0](https://github.com/longyinzhuo/keepcsv/releases/tag/v1.0.0) · [Report a problem](https://github.com/longyinzhuo/keepcsv/issues/new/choose) · [MIT](LICENSE)

**Convert CSV to Excel without losing the original text.** KeepCSV writes each field to a real `.xlsx` workbook as a string. An order ID stays searchable, a postal code keeps its zeros, and a formula-like note stays a note. Use the offline HTML file or the streaming Node.js CLI. Both use the same parser and workbook writer.

**[Download the offline app (ZIP)](https://raw.githubusercontent.com/longyinzhuo/keepcsv/3b52472c4fff24daa49260fa38431659a335f1fa/v1.0.0/KeepCSV-1.0.0-offline.zip)** · [CLI package](https://raw.githubusercontent.com/longyinzhuo/keepcsv/3b52472c4fff24daa49260fa38431659a335f1fa/v1.0.0/keepcsv-1.0.0.tgz) · [Source code](https://raw.githubusercontent.com/longyinzhuo/keepcsv/3b52472c4fff24daa49260fa38431659a335f1fa/v1.0.0/keepcsv-1.0.0-source.zip) · [SHA-256 checksums](https://raw.githubusercontent.com/longyinzhuo/keepcsv/3b52472c4fff24daa49260fa38431659a335f1fa/v1.0.0/SHA256SUMS.txt)

![The offline converter showing a preview with leading zeros and 18-digit order IDs](docs/preview.png)

## Open the app

1. Extract the offline ZIP and open **`KeepCSV/index.html`** in a current browser. The source ZIP has the same `index.html` at its project root. No server, account, install or internet connection is required after download.
2. Drop a CSV or TSV, choose a file, or paste tabular text. Check the preview. If the columns or characters look wrong, choose the delimiter or encoding explicitly.
3. Select **Download XLSX**. Open the resulting workbook in a spreadsheet application. Keep the original CSV for reference.

The [sample CSV](examples/orders.csv) loads automatically and goes through the same conversion as your file. Use the arrow keys while the preview is focused, or click a cell to see its value. A yellow background identifies text a spreadsheet may reinterpret. **See details** lists the counts and first location of each pattern. Hints are advisory and never change the output.

| CSV field            | XLSX text            | Why it matters                              |
| -------------------- | -------------------- | ------------------------------------------- |
| `000284`             | `000284`             | Product codes keep their width              |
| `782945160203847261` | `782945160203847261` | No rounding to spreadsheet precision        |
| `03-04`              | `03-04`              | No locale-dependent calendar interpretation |
| `1E10`               | `1E10`               | Warehouse bin names stay literal            |
| `=2+2`               | `=2+2`               | No formula is created                       |

**All columns are text**, including amounts and dates. Convert a column to numbers in your spreadsheet before calculating totals. KeepCSV cannot restore digits lost before import.

## Command line

Use Node.js 22 or newer. The CLI has **no runtime dependencies**. From an extracted source directory, run the commands below without installing packages.

```sh
node bin/keepcsv.mjs examples/orders.csv orders.xlsx
node bin/keepcsv.mjs --check --json examples/orders.zh-CN.csv
node bin/keepcsv.mjs --encoding gb18030 --delimiter semicolon export.csv export.xlsx
```

For the short command, run `npm install --global . --ignore-scripts` from the source directory. You can also install the [local CLI tarball](https://raw.githubusercontent.com/longyinzhuo/keepcsv/3b52472c4fff24daa49260fa38431659a335f1fa/v1.0.0/keepcsv-1.0.0.tgz) with `npm install --global ./keepcsv-1.0.0.tgz --ignore-scripts`. No registry release is required.

```sh
keepcsv orders.csv
keepcsv --no-header --strict records.tsv records.xlsx
keepcsv --check --json raw.csv
keepcsv - from-stdin.xlsx < orders.csv
```

| Option            | Behavior                                                                                            |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| `-d, --delimiter` | `auto`, `comma`, `tab`, `semicolon` or `pipe`                                                       |
| `-e, --encoding`  | `auto`, `utf-8`, `utf-16le`, `utf-16be`, `gb18030`, `big5`, `shift_jis`, `euc-kr` or `windows-1252` |
| `--no-header`     | Omit first-row styling, freezing and filtering                                                      |
| `--strict`        | Reject records with a field count different from the first record                                   |
| `--check`         | Parse and validate the input without writing a workbook                                             |
| `--json`          | Report counts, positions and settings without cell contents                                         |
| `-f, --force`     | Replace a regular output file only after a complete successful conversion                           |

Without an output path, the CLI replaces the input extension with `.xlsx`. Standard input requires an explicit output unless using `--check`. The CLI writes to a temporary file in the target directory. By default it uses a hard link to publish the finished file without overwriting a competing writer. Use a filesystem with hard-link support. Forced replacement uses rename. Input aliases are rejected.

Exit status is `0` on success, `2` for validation or format limits, and `1` for usage or I/O failures. JSON success goes to standard output and errors to standard error. Avoid logging paths that contain sensitive information.

## What to expect

- Automatic decoding accepts UTF-8 or a UTF-16 byte order mark. Legacy encodings must be selected explicitly. Invalid input stops conversion. Verify the preview because more than one encoding can decode some bytes.
- The separator heuristic samples up to 64 KiB and 32 non-empty logical records, ignoring separators inside double quotes. Always set `--delimiter` for a known format in automated imports.
- Embedded commas, tabs, doubled double quotes, quoted newlines, whitespace, blank records and empty fields are supported. A lone final line break ends the last record. Select **file input** if exact line endings matter. Browsers can normalize pasted newlines.
- The default header option styles and freezes row one and filters multi-row sheets. It keeps the row in the data. Uneven rows generate a warning by default. A missing field differs from an explicit empty field in the sheet XML.
- The preview shows up to 100 logical rows × 24 columns and shortens long cells. The workbook contains every accepted field. A worksheet is limited to 1,048,576 rows, 16,384 columns, 32,767 UTF-16 units per cell and 253 line feeds per cell. Unsupported XML characters cause an error.
- The browser limits input to 32 MiB and worksheet XML to 192 MiB. The CLI streams input and output, retaining a sample for column widths and the current record. A very wide record still needs memory. ZIP32 limits each member and the complete archive to less than 4 GiB.
- Spreadsheet applications may normalize blank cells, line endings or escape sequences when saving again. Re-exporting as CSV loses the text type, so treat the new CSV like any other untrusted input.

## Development

Run `npm test` with Node.js alone. For the browser build, install the locked development tools with `npm ci` and run `npm run build`. The checked-in `index.html` is generated. Edit `web/` or `src/` and rebuild.

See [the streaming API](docs/api.md), [independent validation](docs/validation.md), [contribution guide](CONTRIBUTING.md), [privacy and security](SECURITY.md) and [change log](CHANGELOG.md). The initial implementation and tests were developed with OpenAI Codex. The project is distributed under the [MIT license](LICENSE).
