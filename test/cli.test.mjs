import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { linkSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../bin/keepcsv.mjs', import.meta.url));
function setup(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'keepcsv-test-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const run = (args, input) =>
    spawnSync(process.execPath, [cli, ...args], { cwd, input, encoding: 'utf8' });
  return {
    run,
    write: (file, data) => writeFileSync(join(cwd, file), data),
    read: (file) => readFileSync(join(cwd, file)),
    ls: () => readdirSync(cwd).sort(),
    link: (a, b) => linkSync(join(cwd, a), join(cwd, b)),
  };
}

test('CLI automatically names the output and reports counts without values', (t) => {
  const { run, write, read, ls } = setup(t);
  write('中文 01.tsv', 'name\tid\nprivate\t00123');
  const result = run(['--json', '中文 01.tsv']);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(ls(), ['中文 01.tsv', '中文 01.xlsx']);
  assert.equal(read('中文 01.xlsx').subarray(0, 2).toString(), 'PK');
  assert.doesNotMatch(result.stdout, /private|00123|中文/);
  assert.equal(JSON.parse(result.stdout).first.zero, 'B2');
});

test('an existing file stays intact on errors, even with --force', (t) => {
  const { run, write, read, ls } = setup(t);
  write('out.xlsx', 'keep me');
  const result = run(['-', 'out.xlsx', '--force', '--json'], 'a,b\n1,"bad');
  assert.equal(result.status, 2, result.stderr);
  assert.equal(JSON.parse(result.stderr).cell, 'B2');
  assert.equal(read('out.xlsx').toString(), 'keep me');
  assert.deepEqual(ls(), ['out.xlsx']);
  assert.equal(run(['-', 'out.xlsx'], 'a,b').status, 1);
  assert.equal(read('out.xlsx').toString(), 'keep me');
  assert.equal(run(['-', 'out.xlsx', '--force'], 'a,b').status, 0);
  assert.equal(read('out.xlsx').subarray(0, 2).toString(), 'PK');
});

test('input aliases and non-XLSX targets are refused', (t) => {
  const { run, write, read, link } = setup(t);
  write('original.csv', 'x,y');
  link('original.csv', 'alias.xlsx');
  assert.equal(run(['original.csv', 'alias.xlsx', '-f']).status, 1);
  assert.equal(run(['alias.xlsx', 'alias.xlsx', '-f']).status, 1);
  assert.equal(run(['original.csv', 'something.csv', '-f']).status, 1);
  assert.equal(read('original.csv').toString(), 'x,y');
});

test('check-only mode, strict validation, legacy input and standard input', (t) => {
  const { run, ls } = setup(t);
  assert.equal(run(['--check', '-', '-d', 'comma'], 'a,b\n1').status, 0);
  const res = run(['--check', '--strict', '--json', '-'], 'a,b\n1');
  assert.equal(res.status, 2);
  assert.equal(JSON.parse(res.stderr).error, 'RAGGED');
  const ok = run(
    ['-e', 'GB18030', '-d', 'pipe', '--check', '--json', '-'],
    Buffer.from([0xd6, 0xd0, 124, 65]),
  );
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(JSON.parse(ok.stdout).columns, 2);
  assert.deepEqual(ls(), []);
});

test('usage, invalid options and missing files fail cleanly', (t) => {
  const { run, ls } = setup(t);
  assert.match(run(['--help']).stdout, /INPUT/);
  assert.match(run(['-v']).stdout, /^\d+\.\d+\.\d+/);
  for (const args of [
    [],
    ['-'],
    ['missing.csv'],
    ['--check', '-', 'file.xlsx'],
    ['--strct', '-'],
    ['-', 'file.xlsx', '--encoding', 'not-an-encoding'],
    ['-', 'file.xlsx', '-d', 'bad'],
  ]) {
    const result = run(args, 'x,y');
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stdout, '');
    assert.doesNotMatch(result.stderr, /Unhandled|node:internal/);
  }
  assert.deepEqual(ls(), []);
});
