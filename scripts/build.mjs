import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');
const sha = (data) => createHash('sha256').update(data).digest('base64');
const version = JSON.parse(await read('package.json')).version;

async function bundle(entry, define = {}) {
  const result = await build({
    entryPoints: ['web/' + entry],
    bundle: true,
    write: false,
    platform: 'browser',
    target: 'es2020',
    format: 'iife',
    charset: 'utf8',
    legalComments: 'none',
    define,
  });
  return result.outputFiles[0].text;
}

const worker = await bundle('worker.mjs');
const script = await bundle('app.mjs', {
  __WORKER__: JSON.stringify(worker),
  __EXAMPLES__: JSON.stringify({
    en: await read('examples/orders.csv'),
    zh: await read('examples/orders.zh-CN.csv'),
  }),
});
const style = await read('web/style.css');
const csp = [
  "default-src 'none'",
  "base-uri 'none'",
  "object-src 'none'",
  "connect-src 'none'",
  "form-action 'none'",
  'worker-src blob:',
  'img-src data:',
  `script-src 'sha256-${sha(script)}'`,
  `style-src 'sha256-${sha(style)}'`,
].join('; ');

if (/<\/script/i.test(script) || /<\/style/i.test(style)) throw new Error('Unsafe inline content');
const result = (await read('web/template.html'))
  .replace('@@CSP@@', () => csp)
  .replaceAll('@@VERSION@@', version)
  .replace('/* KEEP_STYLE */', () => style)
  .replace('/* KEEP_APP */', () => script);
if (
  !result.includes('<script>' + script + '</script>') ||
  !result.includes('<style>' + style + '</style>')
) {
  throw new Error('Style/script markers must sit directly inside their tags.');
}
await writeFile(new URL('../index.html', import.meta.url), result);
console.log(`KeepCSV ${version} · index.html · ${Buffer.byteLength(result)} bytes`);
