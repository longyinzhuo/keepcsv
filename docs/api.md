# JavaScript API

[English guide](../README.md) · [中文说明](../README.zh-CN.md)

KeepCSV is an ES module for Node.js 22+ and modern browsers. A checkout can import `./src/index.mjs` directly. To use the package name `keepcsv`, install the local tarball in your project.

## Convert bytes

```js
import { readFile, writeFile } from 'node:fs/promises';
import { convert } from './src/index.mjs';

const csv = await readFile('examples/orders.csv');
const chunks = [];
const report = await convert(csv, (bytes) => chunks.push(bytes), { strict: true });
await writeFile('orders.xlsx', Buffer.concat(chunks), { flag: 'wx' });
console.log(report.rows, report.first.zero); // 5 A2
```

`convert(source, write, options?)` returns a promise for the report. The input can be a `Uint8Array` (including Node's `Buffer`), a synchronous iterable of byte arrays or an asynchronous iterable of byte arrays, such as `createReadStream(path)`. Use `new TextEncoder().encode(text)` for a JavaScript string.

Each `write(chunk)` receives a `Uint8Array`. Its return value is awaited before writing the next chunk. The small example above buffers the entire output. For a large file, use the CLI or an asynchronous temporary sink. The caller owns cleanup. If any read, validation, conversion or write fails, **discard all output**. The first ZIP members can be emitted before the last input record has been validated.

## Check input without writing

```js
import { createReadStream } from 'node:fs';
import { inspect, KeepCSVError } from './src/index.mjs';

try {
  const report = await inspect(createReadStream('examples/orders.csv'), {
    encoding: 'utf-8',
    delimiter: 'comma',
    strict: true,
  });
  console.log(report.hints);
} catch (err) {
  if (!(err instanceof KeepCSVError)) throw err;
  console.error(err.code, err.details.cell ?? err.details.row);
}
```

`inspect` consumes the whole source and checks decoding, CSV syntax, cell and sheet limits, and optional row shape. It skips XML generation and ZIP size checks. It consumes a stream exactly once. Open a new stream if another pass is needed.

## Options

| Name                 | Default    | Meaning                                                                                         |
| -------------------- | ---------- | ----------------------------------------------------------------------------------------------- |
| `encoding`           | `'auto'`   | A lowercase name from `encodings` or `'auto'`                                                   |
| `delimiter`          | `'auto'`   | A key of `delimiters` or `'auto'`                                                               |
| `header`             | `true`     | Style and freeze row one and filter multi-row sheets                                            |
| `strict`             | `false`    | Reject the first record whose field count differs from record one                               |
| `compress`           | `true`     | Use deflate-raw for sheet XML when the runtime supports it. Otherwise store it uncompressed     |
| `maxSheetBytes`      | `Infinity` | Upper bound for uncompressed worksheet XML in bytes. The browser app sets 192 MiB               |
| `onProgress(bytes)`  | unset      | Synchronous callback receiving cumulative input bytes processed                                 |
| `onRow(row, number)` | unset      | Synchronous callback receiving a copy of a string array and its one-based logical record number |

Keep the callbacks synchronous. Row values can be sensitive. Process them locally and avoid logging them. Rows include the optional header. A quoted newline is part of a single logical record.

## Report and errors

- `rows`, `columns` and `cells` count logical records, maximum field count and actual fields. A missing field does not contribute to `cells`.
- `firstWidth`, `uneven` and `firstUneven` describe shape. `firstUneven` is `null` or `{row, fields, expected}`.
- `encoding` and `delimiter` are the selected names. `ambiguous` flags a tie in the top two separator scores before width breaks the tie.
- `inputBytes` is the total bytes consumed. `outputBytes` is present only after conversion.
- `highlighted` is the number of cells with one hint. `hints` counts by category. `first` gives each present category's first A1 address. A field is classified once, in order of precedence `formula`, `zero`, `long`, `scientific`, `date`, `space`. A leading sign can flag legitimate signed numbers. These patterns are advisory.
- `KeepCSVError` includes `code`, `message` and `details`. Depending on the failure, details include `row`, `column` and `cell`, a shape mismatch or a decoding name. Counts and positions never include field contents. Invalid options throw `TypeError`. Underlying I/O errors propagate.

Named exports also include `hint(value)`, `columnName(n)`, `delimiters` and `encodings`. Column names use one-based indices, such as `columnName(27) === 'AA'`.
