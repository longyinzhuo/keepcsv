import { KeepCSVError } from './errors.mjs';

export const delimiters = Object.freeze({ comma: ',', tab: '\t', semicolon: ';', pipe: '|' });
export const encodings = Object.freeze([
  'utf-8',
  'utf-16le',
  'utf-16be',
  'gb18030',
  'big5',
  'shift_jis',
  'euc-kr',
  'windows-1252',
]);

const BLOCK = 65536;
const MAX_FIELD = 32767;

function selectEncoding(bytes, requested) {
  const [a, b, c, d] = bytes;
  if (
    (a === 0 && b === 0 && c === 254 && d === 255) ||
    (a === 255 && b === 254 && c === 0 && d === 0)
  ) {
    throw new KeepCSVError('UTF32');
  }
  const bom =
    a === 239 && b === 187 && c === 191
      ? 'utf-8'
      : a === 255 && b === 254
        ? 'utf-16le'
        : a === 254 && b === 255
          ? 'utf-16be'
          : null;
  if (bom && requested !== 'auto' && requested !== bom) {
    throw new KeepCSVError('BOM_MISMATCH');
  }
  return bom || (requested === 'auto' ? 'utf-8' : requested);
}

// Score complete, non-empty logical records. A partial last record must not
// count against an otherwise consistent delimiter at the sample boundary.
export function sniff(text, partial = false) {
  const names = Object.keys(delimiters);
  const records = [];
  let counts = names.map(() => 0);
  let quoted = false,
    content = false;
  for (let i = 0; i < text.length && records.length < 32; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') i++;
      else quoted = !quoted;
      content = true;
    } else if (!quoted && (c === '\r' || c === '\n')) {
      if (content) records.push(counts);
      counts = names.map(() => 0);
      content = false;
    } else {
      if (!quoted) {
        if (c === ',') counts[0]++;
        if (c === '\t') counts[1]++;
        if (c === ';') counts[2]++;
        if (c === '|') counts[3]++;
      }
      content = true;
    }
  }
  if (content && records.length < 32 && (!partial || !records.length)) records.push(counts);

  const candidates = names
    .map((name, i) => {
      const frequencies = new Map();
      let present = 0,
        consistent = 0,
        width = 0;
      for (const record of records) {
        const n = record[i];
        if (!n) continue;
        present++;
        const f = 1 + (frequencies.get(n) || 0);
        frequencies.set(n, f);
        if (f > consistent || (f === consistent && n > width)) {
          consistent = f;
          width = n;
        }
      }
      return { name, present, consistent, width };
    })
    .sort((a, b) => b.consistent - a.consistent || b.present - a.present || b.width - a.width);
  const [best, second] = candidates;
  return {
    delimiter: best.name,
    ambiguous:
      !!best.present && best.consistent === second.consistent && best.present === second.present,
  };
}

// Keep a single partial field and record across chunks, including a closing
// quote or CR at the very end of a chunk. A blank record is one empty field.
class Parser {
  constructor(delimiter) {
    this.delimiter = delimiter;
    this.quoted = false;
    this.closed = false;
    this.afterCR = false;
    this.field = '';
    this.record = [];
    this.row = 1;
  }

  fail(code) {
    throw new KeepCSVError(code, { row: this.row, column: this.record.length + 1 });
  }

  add(value) {
    if (this.field.length + value.length > MAX_FIELD) this.fail('CELL_LENGTH');
    this.field += value;
  }

  finishField() {
    if (this.record.length >= 16384) this.fail('COLUMNS');
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/u.test(this.field)) this.fail('CONTROL');
    if (this.field.length > 253 && (this.field.match(/\n/g)?.length || 0) > 253)
      this.fail('LINE_FEEDS');
    this.record.push(this.field);
    this.field = '';
    this.closed = false;
  }

  finishRecord() {
    if (this.row > 1048576) this.fail('ROWS');
    this.finishField();
    const record = this.record;
    this.record = [];
    this.row++;
    return record;
  }

  *push(text, final) {
    let start = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (this.afterCR) {
        this.afterCR = false;
        if (c === '\n') {
          start = i + 1;
          continue;
        }
      }
      if (this.quoted) {
        if (c === '"') {
          this.add(text.slice(start, i));
          this.quoted = false;
          this.closed = true;
          start = i + 1;
        }
        continue;
      }
      if (c === this.delimiter || c === '\r' || c === '\n') {
        this.add(text.slice(start, i));
        if (c === this.delimiter) this.finishField();
        else {
          yield this.finishRecord();
          this.afterCR = c === '\r';
        }
        start = i + 1;
      } else if (c === '"') {
        if (this.closed) {
          this.add('"');
          this.closed = false;
        } else if (this.field || i !== start) this.fail('QUOTE');
        this.quoted = true;
        start = i + 1;
      } else if (this.closed) this.fail('AFTER_QUOTE');
    }
    this.add(text.slice(start));
    if (final) {
      if (this.quoted) this.fail('UNCLOSED');
      if (this.field || this.closed || this.record.length) yield this.finishRecord();
      if (this.row === 1) this.fail('EMPTY');
    }
  }
}

function decode(decoder, block, final) {
  try {
    return decoder.decode(block, { stream: !final });
  } catch {
    // Do not include input bytes in an error message or CLI log.
    throw new KeepCSVError('ENCODING', { encoding: decoder.encoding });
  }
}

async function* blocks(source) {
  if (source instanceof Uint8Array) source = [source];
  if (!source?.[Symbol.asyncIterator] && !source?.[Symbol.iterator]) {
    throw new TypeError('Expected bytes or a stream of Uint8Array chunks.');
  }
  let head = new Uint8Array(BLOCK),
    used = 0;
  for await (let bytes of source) {
    if (!(bytes instanceof Uint8Array)) throw new TypeError('Input chunks must be Uint8Array.');
    if (head) {
      const take = Math.min(BLOCK - used, bytes.length);
      head.set(bytes.subarray(0, take), used);
      used += take;
      bytes = bytes.subarray(take);
      if (used === BLOCK) {
        yield head;
        head = null;
      }
    }
    for (let i = 0; i < bytes.length; i += BLOCK) yield bytes.subarray(i, i + BLOCK);
  }
  if (head) yield head.subarray(0, used);
}

export async function* readRows(source, options, stats) {
  let decoder, parser;
  for await (const block of blocks(source)) {
    if (!decoder) {
      stats.encoding = selectEncoding(block, options.encoding);
      decoder = new TextDecoder(stats.encoding, { fatal: true });
    }
    const text = decode(decoder, block, false);
    if (!parser) {
      if (options.delimiter === 'auto') Object.assign(stats, sniff(text, block.length === BLOCK));
      else stats.delimiter = options.delimiter;
      parser = new Parser(delimiters[stats.delimiter]);
    }
    yield* parser.push(text, false);
    stats.inputBytes += block.length;
    options.onProgress?.(stats.inputBytes);
  }
  yield* parser.push(decode(decoder, undefined, true), true);
}
