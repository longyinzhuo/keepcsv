/** All locations refer to logical records, including the header, starting at 1. */
export function columnName(n) {
  let name = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

const messages = {
  EMPTY: 'No records found. Choose a non-empty file.',
  ENCODING: 'Cannot decode the input. Check the encoding. For older Chinese exports, try GB18030.',
  BOM_MISMATCH: 'The selected encoding conflicts with the byte order mark. Switch to Auto.',
  UTF32: 'UTF-32 is not supported. Save the original as UTF-8 first.',
  QUOTE:
    'Unexpected quote in an unquoted field. Quote the entire field and double any internal quotes.',
  UNCLOSED: 'Quoted field has no closing quote.',
  AFTER_QUOTE: 'Expected a separator or line break after a closing quote. Check the delimiter.',
  CONTROL:
    'Unsupported character in an XML cell. Check the file encoding or remove control characters.',
  CELL_LENGTH: 'This cell exceeds the Excel limit of 32,767 UTF-16 units.',
  LINE_FEEDS: 'This cell exceeds the Excel limit of 253 line feeds.',
  COLUMNS: 'This record exceeds the Excel limit of 16,384 columns.',
  ROWS: 'This file exceeds the Excel limit of 1,048,576 rows, including any header.',
  RAGGED: 'The field count differs from the first record.',
  ZIP_SIZE: 'The workbook exceeds the supported ZIP32 size. Split the file and try again.',
  WEB_SIZE:
    'This sheet exceeds the browser safety limit. Use the command-line tool or split the file.',
};

export class KeepCSVError extends Error {
  constructor(code, details = {}) {
    const { row, column } = details;
    const cell = row && column ? columnName(column) + row : undefined;
    const place = cell ? cell + ': ' : row ? `Record ${row}: ` : '';
    super(place + messages[code]);
    this.name = 'KeepCSVError';
    this.code = code;
    this.details = { ...details, ...(cell ? { cell } : {}) };
  }
}
