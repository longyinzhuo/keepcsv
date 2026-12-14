import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { convert, inspect } from '../src/index.mjs';

function members(zip) {
  const end = zip.length - 22;
  assert.equal(zip.readUInt32LE(end), 0x06054b50);
  let pos = zip.readUInt32LE(end + 16);
  const result = new Map();
  for (let i = 0; i < zip.readUInt16LE(end + 10); i++) {
    assert.equal(zip.readUInt32LE(pos), 0x02014b50);
    const method = zip.readUInt16LE(pos + 10);
    const packed = zip.readUInt32LE(pos + 20);
    const size = zip.readUInt32LE(pos + 24);
    const length = zip.readUInt16LE(pos + 28);
    const offset = zip.readUInt32LE(pos + 42);
    const name = zip.toString('ascii', pos + 46, pos + 46 + length);
    assert.equal(zip.readUInt32LE(offset), 0x04034b50);
    const start = offset + 30 + length;
    const bytes = zip.subarray(start, start + packed);
    const raw = method === 8 ? inflateRawSync(bytes) : bytes;
    assert.equal(raw.length, size);
    result.set(name, raw.toString('utf8'));
    pos += 46 + length;
  }
  assert.equal(pos, end);
  return result;
}

async function workbook(text, options) {
  const parts = [];
  const stats = await convert(Buffer.from(text), (data) => parts.push(data), options);
  const bytes = Buffer.concat(parts);
  assert.equal(stats.outputBytes, bytes.length);
  const files = members(bytes);
  return { files, xml: files.get('xl/worksheets/sheet1.xml'), stats, bytes };
}

test('every field, including empty cells and formula-like input, is a literal string', async () => {
  const { files, xml, stats } = await workbook('a,b,c\n=1+1,+02,"</t><f>42</f>&"\n001,1e10,');
  assert.equal(files.size, 6);
  assert.equal(xml.match(/t="inlineStr"/g).length, stats.cells);
  assert.doesNotMatch(xml, /<f[ >]|<v>|hyperlink/);
  assert.match(xml, /&lt;\/t&gt;&lt;f&gt;42&lt;\/f&gt;&amp;/);
  assert.match(xml, /<pane ySplit="1"/);
  assert.match(xml, /<autoFilter ref="A1:C3"/);
  assert.match(files.get('xl/styles.xml'), /numFmtId="49"/);
});

test('header switch and compressed/uncompressed paths preserve the same data', async () => {
  const data = 'name,other\n' + '20,🐼\n'.repeat(2000);
  const zipped = await workbook(data, { header: false });
  const plain = await workbook(data, { header: false, compress: false });
  assert.equal(zipped.xml, plain.xml);
  assert.doesNotMatch(zipped.xml, /<pane|<autoFilter|s="2"/);
  assert.equal(zipped.stats.rows, 2001);
  const { outputBytes, ...stats } = zipped.stats;
  assert.deepEqual(stats, await inspect(Buffer.from(data)));
  assert.deepEqual((await workbook(data, { header: false })).bytes, zipped.bytes);
});

test('literal OOXML escapes, whitespace and CR survive in XML', async () => {
  const { xml } = await workbook('" hello\r\nworld ",_x0041_,<>\n');
  assert.match(xml, /xml:space="preserve"> hello&#13;\nworld /);
  assert.doesNotMatch(xml, /_x0041_/);
  assert.match(xml, /&lt;&gt;/);
});

test('sink calls never overlap and a preview callback cannot modify output', async () => {
  let writing = false;
  const chunks = [];
  const stats = await convert(
    Buffer.from('0001,abc'),
    async (chunk) => {
      assert.equal(writing, false);
      writing = true;
      await Promise.resolve();
      chunks.push(chunk);
      writing = false;
    },
    {
      onRow: (row) => {
        row[0] = 'oops';
      },
    },
  );
  assert.equal(stats.cells, 2);
  assert.match(members(Buffer.concat(chunks)).get('xl/worksheets/sheet1.xml'), /0001/);
});

test('upstream, sink and worksheet budget errors propagate', async () => {
  const text = Buffer.from('a,b\n'.repeat(30000));
  await assert.rejects(
    convert(text, () => {}, { maxSheetBytes: 1000 }),
    { code: 'WEB_SIZE' },
  );
  await assert.rejects(
    convert(text, () => {
      throw new Error('disk full');
    }),
    /disk full/,
  );
  await assert.rejects(convert(text, null), TypeError);
  async function* broken() {
    yield text;
    throw new Error('read interrupted');
  }
  await assert.rejects(
    convert(broken(), () => {}),
    /read interrupted/,
  );
});

test('fail exactly one row beyond the Excel limit', { timeout: 60000 }, async () => {
  let seen = 0;
  await assert.rejects(
    inspect(Buffer.from('x\n'.repeat(1048577)), {
      onRow: (_, n) => {
        seen = n;
      },
    }),
    { code: 'ROWS', details: { row: 1048577, column: 1, cell: 'A1048577' } },
  );
  assert.equal(seen, 1048576);
});
