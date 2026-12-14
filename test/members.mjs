import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';

export function members(zip) {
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
