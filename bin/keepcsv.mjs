#!/usr/bin/env node

import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { link, lstat, open, readFile, rename, stat, unlink } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { convert, inspect, KeepCSVError } from '../src/index.mjs';

const help = `KeepCSV — convert CSV or TSV to an all-text Excel workbook

  keepcsv [options] INPUT [OUTPUT.xlsx]
  keepcsv --check [options] INPUT
  keepcsv - OUTPUT.xlsx                 Read standard input

  -d, --delimiter NAME   auto, comma, tab, semicolon, pipe
  -e, --encoding NAME    auto, utf-8, utf-16le, utf-16be, gb18030,
                         big5, shift_jis, euc-kr, windows-1252
      --no-header        Do not style, freeze or filter the first row
      --strict           Reject rows with a different number of fields
      --check            Validate input without creating a workbook
      --json             Write a machine-readable report without field values
  -f, --force            Replace an existing .xlsx only after a successful conversion
  -v, --version          Show version
  -h, --help             Show help

The default output is INPUT with its extension replaced by .xlsx.
Auto encoding accepts UTF-8 or a UTF-16 byte order mark. No files are uploaded.`;

function argumentsFor(argv) {
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      delimiter: { type: 'string', short: 'd', default: 'auto' },
      encoding: { type: 'string', short: 'e', default: 'auto' },
      'no-header': { type: 'boolean' },
      strict: { type: 'boolean' },
      check: { type: 'boolean' },
      json: { type: 'boolean' },
      force: { type: 'boolean', short: 'f' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
  if (values.help || values.version) return { values };
  const [input, output] = positionals;
  if (!input || positionals.length > 2 || output === '')
    throw new TypeError('Expected INPUT [OUTPUT.xlsx]. Run keepcsv --help.');
  if (values.check && (output || values.force || values['no-header'])) {
    throw new TypeError('Use --check without an output, --force or --no-header.');
  }
  if (!values.check && input === '-' && !output)
    throw new TypeError('Specify OUTPUT.xlsx for standard input.');
  const ext = extname(input);
  const target = output ?? (ext ? input.slice(0, -ext.length) : input) + '.xlsx';
  if (!values.check && extname(target).toLowerCase() !== '.xlsx') {
    throw new TypeError('Output must have an .xlsx extension.');
  }
  const config = {
    encoding: values.encoding.toLowerCase(),
    delimiter: values.delimiter.toLowerCase(),
    header: !values['no-header'],
    strict: !!values.strict,
  };
  return { input, target, values, config };
}

async function preflight(input, target, force) {
  if (input !== '-' && resolve(input) === resolve(target))
    throw new Error('Refusing to overwrite the input.');
  const dest = await lstat(target).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!dest) return;
  if (!dest.isFile()) throw new Error('Output must be a regular file, not a directory or symlink.');
  if (!force) throw new Error('Output exists. Choose another name or use --force.');
  if (input !== '-') {
    const src = await stat(input);
    if (src.dev === dest.dev && src.ino === dest.ino)
      throw new Error('Refusing to overwrite the input.');
  }
}

async function writeSafely(source, target, config, force) {
  // Use the destination directory so publication never crosses filesystems.
  // A hard link fails atomically if a competing process has created target.
  const temporary = join(dirname(target), `.keepcsv-${randomUUID()}.tmp`);
  const file = await open(temporary, 'wx', 0o600);
  let moved = false;
  try {
    let result;
    try {
      result = await convert(source, (bytes) => file.writeFile(bytes), config);
      await file.sync();
    } finally {
      await file.close();
    }
    if (force) {
      await rename(temporary, target);
      moved = true;
    } else {
      await link(temporary, target);
    }
    return result;
  } finally {
    if (!moved) await unlink(temporary);
  }
}

function report(stats, target) {
  if (stats.ambiguous) console.error('Warning: delimiter is ambiguous. Verify with --delimiter.');
  if (stats.uneven) {
    const { row, expected, fields } = stats.firstUneven;
    console.error(
      `Warning: ${stats.uneven} uneven record(s). Record ${row} has ${fields} fields, expected ${expected}.`,
    );
  }
  const labels = Object.entries(stats.hints)
    .filter(([, count]) => count)
    .map(([key, count]) => `${key} ${count} (${stats.first[key]})`);
  console.log(
    `${stats.rows} rows · ${stats.columns} columns · ${stats.encoding} · ${stats.delimiter}`,
  );
  if (labels.length) console.log(`Text hints: ${labels.join(', ')}`);
  console.log(target ? 'Saved ' + target : 'Checked. No file written.');
}

async function main() {
  const { input, target, values, config } = argumentsFor(process.argv.slice(2));
  if (values.help) return console.log(help);
  if (values.version) {
    const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
    return console.log(pkg.version);
  }
  if (!values.check) await preflight(input, target, values.force);
  const source = input === '-' ? process.stdin : createReadStream(input);
  // A file open can fail while the XLSX preamble is still being written.
  source.on('error', () => {});
  try {
    const stats = values.check
      ? await inspect(source, config)
      : await writeSafely(source, target, config, values.force);
    if (values.json) console.log(JSON.stringify(stats));
    else report(stats, values.check ? null : target);
  } finally {
    source.destroy();
  }
}

main().catch((error) => {
  const code = error.code || (error instanceof TypeError ? 'USAGE' : 'ERROR');
  if (process.argv.includes('--json')) {
    console.error(JSON.stringify({ error: code, message: error.message, ...error.details }));
  } else console.error('keepcsv: ' + error.message);
  process.exitCode = error instanceof KeepCSVError ? 2 : 1;
});
