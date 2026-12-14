import { KeepCSVError } from './errors.mjs';

// A streaming ZIP32 writer limited to internal ASCII member names. Data
// descriptors let us finish CRCs without buffering or seeking the output.
const encoder = new TextEncoder();

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  return n;
});

function checkSize(size) {
  if (size >= 0xffffffff) throw new KeepCSVError('ZIP_SIZE');
  return size;
}

function header(signature, ...numbers) {
  const data = new Uint8Array(4 + numbers.reduce((n, x) => n + (Array.isArray(x) ? 4 : 2), 0));
  const view = new DataView(data.buffer);
  view.setUint32(0, signature, true);
  let offset = 4;
  for (const field of numbers) {
    if (Array.isArray(field)) {
      view.setUint32(offset, field[0], true);
      offset += 4;
    } else {
      view.setUint16(offset, field, true);
      offset += 2;
    }
  }
  return data;
}

async function* measured(data, state) {
  let crc = 0xffffffff;
  for await (const bytes of data) {
    state.raw = checkSize(state.raw + bytes.length);
    for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
    yield bytes;
  }
  state.crc = (crc ^ 0xffffffff) >>> 0;
}

function getDeflater() {
  try {
    return new CompressionStream('deflate-raw');
  } catch {
    // Older runtimes still produce correct, uncompressed ZIP files.
    return null;
  }
}

async function* deflate(iterator, compressor) {
  const input = new ReadableStream({
    async pull(controller) {
      const next = await iterator.next();
      if (next.done) controller.close();
      else controller.enqueue(next.value);
    },
    cancel() {
      return iterator.return();
    },
  });
  const reader = input.pipeThrough(compressor).getReader();
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return;
      yield chunk.value;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function zip(files, write, compress) {
  const directory = [];
  let position = 0;
  async function emit(bytes) {
    position = checkSize(position + bytes.length);
    await write(bytes);
  }
  for (const [filename, data] of files) {
    const name = encoder.encode(filename);
    const offset = position;
    const state = { raw: 0, packed: 0, crc: 0 };
    const compressor = compress && typeof data !== 'string' ? getDeflater() : null;
    // 2.0, descriptor flag, method, midnight, 1980-01-01.
    const fields = [20, 8, compressor ? 8 : 0, 0, 33];
    await emit(header(0x04034b50, ...fields, [0], [0], [0], name.length, 0));
    await emit(name);
    const raw = measured(typeof data === 'string' ? [encoder.encode(data)] : data, state);
    for await (const chunk of compressor ? deflate(raw, compressor) : raw) {
      state.packed = checkSize(state.packed + chunk.length);
      await emit(chunk);
    }
    const sizes = [[state.crc], [state.packed], [state.raw]];
    await emit(header(0x08074b50, ...sizes));
    directory.push(
      header(0x02014b50, 20, ...fields, ...sizes, name.length, 0, 0, 0, 0, [0], [offset]),
      name,
    );
  }
  const start = position;
  for (const part of directory) await emit(part);
  const count = directory.length / 2;
  await emit(header(0x06054b50, 0, 0, count, count, [position - start], [start], 0));
  return position;
}
