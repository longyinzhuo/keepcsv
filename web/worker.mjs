import { convert, hint, KeepCSVError } from '../src/index.mjs';

const MIB = 1024 * 1024;
const MAX_SHEET = 192 * MIB;
const MAX_ROWS = 100;
const MAX_COLUMNS = 24;

async function* readFile(file) {
  const block = MIB / 4;
  for (let i = 0; i < file.size; i += block) {
    yield new Uint8Array(await file.slice(i, i + block).arrayBuffer());
  }
}

function previewCell(value) {
  // Do not split a surrogate pair when shortening long preview text.
  const end = /[\uD800-\uDBFF]/.test(value.charAt(299)) ? 299 : 300;
  return { text: value.slice(0, end), clipped: value.length > end, kind: hint(value) };
}

self.onmessage = async ({ data: { file, options } }) => {
  const parts = [],
    preview = [];
  let last = 0;
  try {
    const stats = await convert(
      readFile(file),
      (bytes) => {
        parts.push(bytes);
      },
      {
        ...options,
        maxSheetBytes: MAX_SHEET,
        onRow(row, n) {
          if (n <= MAX_ROWS) preview.push(row.slice(0, MAX_COLUMNS).map(previewCell));
        },
        onProgress(bytes) {
          const now = performance.now();
          if (now - last >= 100) {
            self.postMessage({ type: 'progress', percent: Math.floor((100 * bytes) / file.size) });
            last = now;
          }
        },
      },
    );
    const blob = new Blob(parts, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    self.postMessage({ type: 'done', blob, stats, preview });
  } catch (err) {
    self.postMessage({
      type: 'error',
      code: err instanceof KeepCSVError ? err.code : 'READ',
      details: err.details,
    });
  }
};
