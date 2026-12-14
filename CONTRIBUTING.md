# Contributing to KeepCSV

English and Chinese reports are welcome. Please use invented values in examples. Delete names, real identifiers, private file paths and screenshots that include personal information.

欢迎用中文或英文反馈问题。请用虚构数据复现，去掉真实姓名、编号、私有文件路径和包含个人信息的截图。

## Report a conversion problem

1. Reduce it to a few **synthetic** rows. Include the header and any quoting, whitespace or line breaks that cause the behavior.
2. Give the encoding, delimiter, KeepCSV version, browser or Node version and reader application.
3. State the expected and actual cell address and value. Check whether the value changed in the initial workbook or only after another program saved it.
4. For a possible security issue, follow [SECURITY.md](SECURITY.md).

## Run the project

Use Node.js 22+. No package installation is needed for the CLI and unit tests.

```sh
npm test
node bin/keepcsv.mjs --check examples/orders.csv
npm ci
npm run build
npm run format:check
```

To exercise the offline app, install the locked Playwright version via `npm ci` and use `npx playwright install chromium` followed by `npm run test:browser`. Alternatively set `KEEPCSV_CHROMIUM` to a locally installed Chromium executable. Set `KEEPCSV_SHOTS` to an existing directory to save example screenshots. The browser suite uses only synthetic data.

Install openpyxl 3.1.5 in a Python virtual environment and run `python3 test/interop.py` for independent spreadsheet checks. See [validation notes](docs/validation.md) for optional large and real-data checks.

## Where to make changes

| Area                                              | Files                             |
| ------------------------------------------------- | --------------------------------- |
| Decoder, delimiter sampling and CSV state machine | `src/csv.mjs`                     |
| Public API, statistics and hint rules             | `src/index.mjs`                   |
| Worksheet XML, styles and ZIP streaming           | `src/workbook.mjs`, `src/zip.mjs` |
| Command-line output and safe file creation        | `bin/keepcsv.mjs`                 |
| Offline UI, languages and worker                  | `web/`                            |
| Browser bundling and CSP hashes                   | `scripts/build.mjs`               |

Keep the browser and CLI on one conversion path. A new parser case should include a regression fixture. When changing any user-facing string, update both languages. Use the formatter on source files with `npm run format`. Rebuild and commit `index.html` whenever it changes. The generated file must open without a network connection. Avoid third-party runtime code, tracking, remote fonts and CDN assets.

## Review and release

For each change, explain the affected input or workflow and the checks you ran. Maintainers can reproduce the report before merging and record user-visible changes in [CHANGELOG.md](CHANGELOG.md). Keep reports factual, link related issues when they exist, and never request customer files.

Before tagging a release, check the version in `package.json` and `package-lock.json`, build a clean checkout and run the suites above. Check `git diff --exit-code -- index.html` and review `npm pack --dry-run`. Test the offline download and CLI package independently. Publish the HTML, offline ZIP, source archive, CLI tarball and SHA-256 checksums together. For files in the dedicated [release-files branch](https://github.com/longyinzhuo/keepcsv/tree/release-files), use a new version directory, retain older files and link the release notes to the full commit ID. Download the public copies and verify their hashes before updating both guides.

By contributing, you agree to license your contribution under the [MIT license](LICENSE).
