import { delimiters, encodings, readRows } from './csv.mjs';
import { columnName, KeepCSVError } from './errors.mjs';
import { writeWorkbook } from './workbook.mjs';

export { delimiters, encodings, columnName, KeepCSVError };

const defaults = {
  encoding: 'auto',
  delimiter: 'auto',
  header: true,
  strict: false,
  compress: true,
  onRow: undefined,
  onProgress: undefined,
  maxSheetBytes: Infinity,
};

function settings(options) {
  for (const key of Object.keys(options)) {
    if (!Object.hasOwn(defaults, key)) throw new TypeError('Unknown option: ' + key);
  }
  const config = { ...defaults, ...options };
  if (config.encoding !== 'auto' && !encodings.includes(config.encoding)) {
    throw new TypeError('Unsupported encoding: ' + config.encoding);
  }
  if (config.delimiter !== 'auto' && !Object.hasOwn(delimiters, config.delimiter)) {
    throw new TypeError('Unsupported delimiter: ' + config.delimiter);
  }
  for (const flag of ['header', 'strict', 'compress']) {
    if (typeof config[flag] !== 'boolean') throw new TypeError(flag + ' must be a boolean');
  }
  for (const key of ['onRow', 'onProgress']) {
    if (config[key] !== undefined && typeof config[key] !== 'function') {
      throw new TypeError(key + ' must be a function');
    }
  }
  if (typeof config.maxSheetBytes !== 'number' || !(config.maxSheetBytes > 0)) {
    throw new TypeError('maxSheetBytes must be positive');
  }
  return config;
}

// Heuristics for the report only. They never affect which cells are stored as text.
// One reason per field keeps the total equal to the number of highlighted cells.
export function hint(value) {
  if (!value) return null;
  if (/^\s*[=+@-]/u.test(value)) return 'formula';
  if (/^0[0-9]+$/.test(value)) return 'zero';
  if (/^[0-9]{16,}$/.test(value)) return 'long';
  if (/^\d+(?:\.\d*)?[eE][+-]?\d+$/.test(value)) return 'scientific';
  if (/^\d{1,4}[-./]\d{1,2}(?:[-./]\d{1,4})?(?:[T ]\d{1,2}:\d{2}(?::\d{2})?Z?)?$/.test(value))
    return 'date';
  if (/^\s|\s$/u.test(value)) return 'space';
  return null;
}

function initialStats() {
  return {
    encoding: null,
    delimiter: null,
    ambiguous: false,
    rows: 0,
    columns: 0,
    cells: 0,
    firstWidth: 0,
    uneven: 0,
    firstUneven: null,
    highlighted: 0,
    hints: { zero: 0, long: 0, date: 0, scientific: 0, formula: 0, space: 0 },
    first: {},
    inputBytes: 0,
  };
}

async function* records(source, config, stats) {
  for await (const row of readRows(source, config, stats)) {
    stats.rows++;
    if (stats.rows === 1) stats.firstWidth = row.length;
    if (row.length !== stats.firstWidth) {
      stats.uneven++;
      stats.firstUneven ??= { row: stats.rows, fields: row.length, expected: stats.firstWidth };
      if (config.strict) throw new KeepCSVError('RAGGED', stats.firstUneven);
    }
    stats.columns = Math.max(stats.columns, row.length);
    stats.cells += row.length;
    for (let i = 0; i < row.length; i++) {
      const key = hint(row[i]);
      if (key) {
        stats.hints[key]++;
        stats.highlighted++;
        stats.first[key] ??= columnName(i + 1) + stats.rows;
      }
    }
    config.onRow?.(row.slice(), stats.rows);
    yield row;
  }
}

/** Validate the complete input and return a value-free report. */
export async function inspect(source, options = {}) {
  const stats = initialStats();
  for await (const _row of records(source, settings(options), stats)) {
    // Validation and counters run in the shared record iterator.
  }
  return stats;
}

/** Write XLSX chunks in sequence, awaiting each sink call. Discard output on error. */
export async function convert(source, write, options = {}) {
  if (typeof write !== 'function') throw new TypeError('Expected a byte sink function.');
  const stats = initialStats();
  const config = settings(options);
  const rows = records(source, config, stats);
  stats.outputBytes = await writeWorkbook(rows, write, config);
  return stats;
}
