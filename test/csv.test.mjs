import test from 'node:test';
import assert from 'node:assert/strict';
import { columnName, hint, inspect, KeepCSVError } from '../src/index.mjs';
import { sniff } from '../src/csv.mjs';

async function read(input, options = {}) {
  const rows = [];
  const stats = await inspect(typeof input === 'string' ? Buffer.from(input) : input, {
    ...options,
    onRow: (row) => rows.push(row),
  });
  return { rows, stats };
}

test('logical records, empty fields, final separators and escaped quotes', async () => {
  const data = '"A,B","say ""hi""",\r\n"row\r\ntwo", ,last\r\r3,,\n';
  const { rows, stats } = await read(data);
  assert.deepEqual(rows, [
    ['A,B', 'say "hi"', ''],
    ['row\r\ntwo', ' ', 'last'],
    [''],
    ['3', '', ''],
  ]);
  assert.deepEqual(stats.firstUneven, { row: 3, fields: 1, expected: 3 });
  assert.equal(stats.uneven, 1);
  assert.equal(stats.rows, 4);
  assert.equal(stats.cells, 10);
  assert.equal(stats.columns, 3);
  assert.equal(stats.inputBytes, Buffer.byteLength(data));
  assert.deepEqual((await read('""')).rows, [['']]);
  assert.deepEqual((await read('\n\n')).rows, [[''], ['']]);
  assert.deepEqual((await read('1,,')).rows, [['1', '', '']]);
});

test('BOMs, multibyte UTF-8 and strict legacy encodings', async () => {
  const expected = [
    ['订单', '番号'],
    ['🚀', '007'],
  ];
  const text = '\ufeff订单\t番号\n🚀\t007';
  const utf16 = Buffer.from(text, 'utf16le');
  for (const bytes of [Buffer.from(text), utf16, Buffer.from(utf16).swap16()]) {
    const { rows, stats } = await read([...bytes].map((b) => Uint8Array.of(b)));
    assert.deepEqual(rows, expected);
    assert.equal(stats.delimiter, 'tab');
  }
  const gb = Buffer.from([0xd6, 0xd0, 0xce, 0xc4, 44, 0x30, 0x31]);
  assert.deepEqual((await read(gb, { encoding: 'gb18030' })).rows, [['中文', '01']]);
  assert.deepEqual((await read(Uint8Array.of(0x80), { encoding: 'windows-1252' })).rows, [['€']]);
  await assert.rejects(read(gb), { code: 'ENCODING' });
  await assert.rejects(read(utf16, { encoding: 'utf-8' }), { code: 'BOM_MISMATCH' });
  await assert.rejects(read(Buffer.from([255, 254, 0, 0, 5])), { code: 'UTF32' });
  await assert.rejects(read(Uint8Array.of(65, 0xe2)), { code: 'ENCODING' });
});

test('delimiter detection ignores quoted newlines, trailing partial rows and decimal commas', async () => {
  assert.equal(sniff('"a,b,c";"d"\n"e\nx";1,02\n').delimiter, 'semicolon');
  assert.equal(sniff('left|right\r\n"a,b"|"q""u"\n').delimiter, 'pipe');
  assert.equal(sniff('x\ty\n1\t2\n3,,', true).delimiter, 'tab');
  assert.equal(sniff('x,y;z\n1,2;3\n').ambiguous, true);
  assert.equal(sniff('"one,field"\n"two;three"').ambiguous, false);
  assert.deepEqual((await read('x,y;z\n1,2;3\n', { delimiter: 'semicolon' })).rows, [
    ['x,y', 'z'],
    ['1,2', '3'],
  ]);
});

test('quoted fields, CRLF and a multibyte character can cross byte boundaries', async () => {
  const prefix = 'a,b\r\n'.repeat(13108);
  const suffix = '"one""2\r\nthree",四\r\n"a,b",🙂\nend,\r\n';
  const bytes = Buffer.from(prefix + suffix);
  const source = [
    bytes.subarray(0, 65536),
    ...[...bytes.subarray(65536)].map((b) => Uint8Array.of(b)),
  ];
  const progress = [];
  const { rows, stats } = await read(source, { onProgress: (n) => progress.push(n) });
  assert.deepEqual(rows.slice(-3), [
    ['one"2\r\nthree', '四'],
    ['a,b', '🙂'],
    ['end', ''],
  ]);
  assert.equal(stats.rows, 13111);
  assert.equal(progress.at(-1), bytes.length);
  assert.ok(progress.every((v, i) => i === 0 || v > progress[i - 1]));
});

test('a code point split across the 64 KiB detection sample remains intact', async () => {
  const prefix = 'abc,\n'.repeat(13107);
  const { rows } = await read(prefix + '🌱,ok\n');
  assert.deepEqual(rows.at(-1), ['🌱', 'ok']);
});

test('bad input fails with an exact logical cell and no field contents', async () => {
  for (const [s, code, cell] of [
    ['', 'EMPTY', 'A1'],
    ['\ufeff', 'EMPTY', 'A1'],
    ['x,y\n0,"secret', 'UNCLOSED', 'B2'],
    ['"a\nb",y\n1,secret"more', 'QUOTE', 'B2'],
    ['"secret"abc', 'AFTER_QUOTE', 'A1'],
    ['secret,\u0000', 'CONTROL', 'B1'],
    ['secret,\u000b', 'CONTROL', 'B1'],
    ['x,\uffff', 'CONTROL', 'B1'],
    ['"' + '\n'.repeat(254) + '"', 'LINE_FEEDS', 'A1'],
    ['y,' + 'a'.repeat(32768), 'CELL_LENGTH', 'B1'],
    ['a,'.repeat(16384), 'COLUMNS', 'XFE1'],
  ]) {
    await assert.rejects(read(s), (error) => {
      assert.ok(error instanceof KeepCSVError);
      assert.equal(error.code, code);
      assert.equal(error.details.cell, cell);
      assert.doesNotMatch(error.message, /secret/);
      return true;
    });
  }
  await assert.rejects(read('a,b\n1\n', { strict: true }), {
    code: 'RAGGED',
    details: { row: 2, expected: 2, fields: 1 },
  });
});

test('Excel limits are inclusive and column numbering uses the XLSX convention', async () => {
  assert.equal((await read('🧡'.repeat(16383) + 'a')).rows[0][0].length, 32767);
  assert.equal((await read(','.repeat(16383))).stats.columns, 16384);
  assert.deepEqual([1, 26, 27, 52, 53, 702, 703, 16384].map(columnName), [
    'A',
    'Z',
    'AA',
    'AZ',
    'BA',
    'ZZ',
    'AAA',
    'XFD',
  ]);
  assert.equal((await read('"' + '\n'.repeat(253) + '"')).stats.rows, 1);
});

test('classifications are exclusive and never returned as cell data in reports', async () => {
  const { stats } = await read('0001,1234567890123456,01-02,1E10,=2+2," note "\n');
  assert.equal(stats.highlighted, 6);
  assert.deepEqual(stats.first, {
    zero: 'A1',
    long: 'B1',
    date: 'C1',
    scientific: 'D1',
    formula: 'E1',
    space: 'F1',
  });
  assert.equal(hint('01234567890123456'), 'zero');
  assert.equal(hint('\t@text'), 'formula');
  assert.equal(hint('normal'), null);
  assert.doesNotMatch(JSON.stringify(stats), /0001|1234567890123456|note/);
});

test('invalid options and unsupported input types are explicit errors', async () => {
  await assert.rejects(inspect('abc'), TypeError);
  await assert.rejects(inspect(10), TypeError);
  for (const opt of [
    { header: 'false' },
    { delimiter: 'toString' },
    { encoding: 'UTF-32' },
    { foo: true },
    { maxSheetBytes: 0 },
    { onRow: 4 },
  ]) {
    await assert.rejects(inspect(Buffer.from('x'), opt), TypeError);
  }
});

test('deterministic generated records round-trip across delimiter choices', async () => {
  let seed = 18029;
  const next = (n) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed % n;
  };
  const tokens = ['a', ' ', '0', '\r', '\n', '"', ',', '\t', '|', ';', '中', '🐈', '&', '<', '='];
  for (const sep of [',', ';', '|', '\t']) {
    const rows = Array.from({ length: 350 }, () =>
      Array.from({ length: 6 }, () =>
        Array.from({ length: next(25) }, () => tokens[next(tokens.length)]).join(''),
      ),
    );
    const encoded = rows
      .map((row) => row.map((v) => '"' + v.replaceAll('"', '""') + '"').join(sep))
      .join('\r\n');
    const result = await read(encoded);
    assert.deepEqual(result.rows, rows);
    assert.equal(result.stats.uneven, 0);
  }
});
