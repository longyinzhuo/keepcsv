import { messages } from './messages.mjs';
import { encodings, delimiters, columnName } from '../src/index.mjs';

const examples = __EXAMPLES__;
const $ = (id) => document.getElementById(id);
const show = (id, visible) => ($(id).hidden = !visible);
const text = (id, value) => ($(id).textContent = value);
const make = (tag, value) => {
  const node = document.createElement(tag);
  node.textContent = value;
  return node;
};
const limit = 32 * 1024 * 1024;
const state = {
  lang: /^zh\b/i.test(navigator.language) ? 'zh' : 'en',
  file: null,
  pasted: null,
  worker: null,
  workerURL: null,
  data: null,
  url: null,
  sampleUrl: null,
  error: null,
  selection: null,
};
let t, format;
const friendly = (name) => name.replaceAll('_', '-').toUpperCase();
const size = (bytes) =>
  bytes < 1024
    ? bytes + ' B'
    : bytes < 1048576
      ? (bytes / 1024).toFixed(1) + ' KiB'
      : (bytes / 1048576).toFixed(1) + ' MiB';

function options() {
  return {
    encoding: $('encoding').value,
    delimiter: $('delimiter').value,
    header: $('header').checked,
  };
}

function selector(id, values, formatName, detected) {
  const el = $(id);
  const value = el.value || 'auto';
  const name = detected ? `${t.auto} · ${formatName(detected)}` : t.auto;
  el.replaceChildren(new Option(name, 'auto'), ...values.map((v) => new Option(formatName(v), v)));
  el.value = value;
}

function controls() {
  const stats = state.data?.stats;
  selector('encoding', encodings, friendly, stats?.encoding);
  selector('delimiter', Object.keys(delimiters), (key) => t[key], stats?.delimiter);
  show('chosen', !!state.file);
  show('welcome', !state.file);
  show('reset', !!state.file || !!state.error);
  text('choose-label', state.file ? t.replace : t.choose);
  text('filename', state.file?.name || '');
  text('paste-label', state.pasted === null ? t.paste : t.edit);
  text('filesize', state.file ? size(state.file.size) : '');
  show('sample', !state.file && !state.error);
}

function setLanguage(lang) {
  state.lang = lang;
  t = messages[lang];
  const locale = lang === 'zh' ? 'zh-CN' : 'en';
  document.documentElement.lang = locale;
  document.title = t.page;
  format = new Intl.NumberFormat(locale).format;
  document.querySelectorAll('[data-i]').forEach((el) => (el.textContent = t[el.dataset.i]));
  document.querySelectorAll('[data-label]').forEach((el) => {
    el.setAttribute('aria-label', t[el.dataset.label]);
    el.title = t[el.dataset.label];
  });
  for (const id of ['en', 'zh']) $(id).setAttribute('aria-pressed', String(id === lang));
  if (state.sampleUrl) URL.revokeObjectURL(state.sampleUrl);
  state.sampleUrl = URL.createObjectURL(
    new Blob(['\ufeff', examples[lang]], { type: 'text/csv;charset=utf-8' }),
  );
  $('sample-download').href = state.sampleUrl;
  $('sample-download').download = lang === 'zh' ? 'orders.zh-CN.csv' : 'orders.csv';
  controls();
  if (!state.file && !state.error) run();
  else if (state.error) renderError();
  else if (state.data) render();
}

function clear() {
  state.worker?.terminate();
  if (state.workerURL) URL.revokeObjectURL(state.workerURL);
  state.worker = state.workerURL = null;
  if (state.url) URL.revokeObjectURL(state.url);
  state.url = state.data = state.error = state.selection = null;
  $('download').removeAttribute('href');
  $('download').removeAttribute('download');
  $('output-name').removeAttribute('title');
  $('grid').replaceChildren();
  $('breakdown').replaceChildren();
  for (const id of [
    'dimensions',
    'address',
    'value',
    'kind',
    'notice',
    'output-name',
    'output-size',
    'hint-count',
    'message',
    'status',
    'detected',
    'limited',
  ])
    text(id, '');
  for (const id of ['notice', 'processing', 'result', 'problem']) show(id, false);
}

function renderError() {
  const { code, details } = state.error;
  const prefix = details?.cell ? details.cell + ' · ' : '';
  text('message', prefix + (t.errors[code] || t.errors.READ));
  show('problem', true);
}

function fail(code, details) {
  clear();
  state.error = { code, details };
  controls();
  renderError();
}

function selectCell(td) {
  state.selection?.classList.remove('active');
  state.selection = td;
  td.classList.add('active');
  const row = Number(td.dataset.row),
    col = Number(td.dataset.col);
  const cell = state.data.preview[row][col];
  text('address', columnName(col + 1) + (row + 1));
  text('value', !cell ? t.missing : cell.text ? cell.text + (cell.clipped ? '…' : '') : t.empty);
  text('kind', cell?.clipped ? t.clipped : t[cell?.kind || 'plain']);
  $('value').scrollLeft = 0;
  $('value').scrollTop = 0;
}

function drawTable() {
  const { stats, preview } = state.data;
  const columns = Math.min(24, stats.columns);
  const grid = $('grid');
  grid.replaceChildren();
  const head = grid.createTHead().insertRow();
  head.append(make('td', ''));
  head.cells[0].className = 'corner';
  for (let i = 1; i <= columns; i++) head.append(make('th', columnName(i)));
  const body = grid.createTBody();
  let initial = null;
  preview.forEach((row, i) => {
    const tr = body.insertRow();
    if (i === 0 && $('header').checked) tr.className = 'header-row';
    const number = make('th', String(i + 1));
    number.scope = 'row';
    tr.append(number);
    for (let j = 0; j < columns; j++) {
      const item = row[j];
      const td = tr.insertCell();
      td.dataset.row = String(i);
      td.dataset.col = String(j);
      const brief = item?.text.replace(/\r\n|[\r\n]/g, ' ↵ ').replaceAll('\t', ' ⇥ ');
      const content = make('span', item ? brief + (item.clipped ? '…' : '') : '');
      content.dir = 'auto';
      td.append(content);
      if (!item) td.className = 'missing';
      if (item?.kind) {
        td.className = 'flagged';
        td.title = t[item.kind];
        initial ??= td;
      }
    }
  });
  const scroller = $('scroll');
  scroller.scrollTop = 0;
  scroller.scrollLeft = 0;
  const first = body.rows[0].cells[1];
  const target =
    initial && Number(initial.dataset.row) < 5 && Number(initial.dataset.col) < 3 ? initial : first;
  selectCell(target);
}

function render() {
  const { stats: s, preview, blob } = state.data;
  controls();
  const name = state.file?.name || 'orders.csv';
  const base = name.replace(/\.[^.]+$/u, '') || 'data';
  const output = base + '.xlsx';
  const notes = [];
  if (s.ambiguous) notes.push(t.ambiguous);
  if (s.uneven)
    notes.push(
      t.uneven(
        format(s.uneven),
        format(s.firstUneven.row),
        format(s.firstUneven.fields),
        format(s.firstWidth),
      ),
    );
  show('notice', notes.length > 0);
  text('notice', notes.join(' '));
  text('dimensions', t.previewMeta(format(s.rows), format(s.columns)));
  text('output-name', output);
  $('output-name').title = output;
  text('output-size', t.xlsx + ' · ' + size(blob.size));
  text('hint-count', s.highlighted ? t.hints(format(s.highlighted)) : t.noHints);
  document.querySelector('.swatch').hidden = !s.highlighted;
  text('download-label', state.file ? t.download : t.demo);
  const button = $('download');
  button.href = state.url;
  button.download = output;
  show('limited', s.rows > preview.length || s.columns > 24);
  text('limited', t.limited(preview.length, Math.min(24, s.columns)));
  show('result', true);
  drawTable();
  text('status', t.finished + ' ' + $('dimensions').textContent);
}

function run() {
  clear();
  controls();
  const file = state.file || new File([examples[state.lang]], 'orders.csv');
  if (file.size > limit) return fail('FILE_SIZE');
  if (/\.(xlsx?|xlsm|xlsb|ods|numbers|zip|pdf)$/i.test(file.name)) return fail('FORMAT');
  show('processing', true);
  $('progress').value = 0;
  try {
    state.workerURL = URL.createObjectURL(new Blob([__WORKER__], { type: 'text/javascript' }));
    const worker = (state.worker = new Worker(state.workerURL));
    worker.onmessage = ({ data }) => {
      if (worker !== state.worker) return;
      if (data.type === 'progress') {
        $('progress').value = data.percent;
        return;
      }
      if (data.type === 'error') return fail(data.code, data.details);
      clear();
      state.data = data;
      state.url = URL.createObjectURL(data.blob);
      render();
    };
    worker.onerror = () => {
      if (worker === state.worker) fail('WORKER');
    };
    worker.postMessage({ file, options: options() });
  } catch {
    fail('WORKER');
  }
}

function useFile(file, pasted = null) {
  state.file = file;
  state.pasted = pasted;
  $('encoding').value = 'auto';
  $('delimiter').value = 'auto';
  run();
}

function reset() {
  $('header').checked = true;
  useFile(null);
  $('choose').focus({ preventScroll: true });
}

function details() {
  const { stats: s } = state.data;
  const root = $('breakdown');
  root.replaceChildren();
  const table = make('table', '');
  const header = table.createTHead().insertRow();
  header.append(make('th', t.kind), make('th', t.number), make('th', t.first));
  const body = table.createTBody();
  for (const [key, count] of Object.entries(s.hints)) {
    const line = body.insertRow();
    line.append(make('td', t[key]), make('td', format(count)), make('td', s.first[key] || '—'));
  }
  root.append(table);
  text(
    'detected',
    friendly(s.encoding) + ' · ' + t[s.delimiter] + ' · ' + $('dimensions').textContent,
  );
  $('details-dialog').showModal();
}

$('grid').addEventListener('click', (e) => {
  const td = e.target.closest('td[data-row]');
  if (td) selectCell(td);
});
$('scroll').addEventListener('keydown', (e) => {
  if (!state.selection || e.altKey || e.ctrlKey || e.metaKey) return;
  const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] };
  if (!Object.hasOwn(moves, e.key)) return;
  e.preventDefault();
  const [dr, dc] = moves[e.key];
  const row = Number(state.selection.dataset.row) + dr;
  const col = Number(state.selection.dataset.col) + dc;
  const cell = $('grid').tBodies[0].rows[row]?.cells[col + 1];
  if (cell?.tagName === 'TD') {
    selectCell(cell);
    cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
});

$('choose').onclick = () => $('file').click();
$('file').onchange = (e) => {
  const file = e.target.files[0];
  if (file) useFile(file);
  e.target.value = '';
};
$('drop').onclick = (e) => {
  if (!e.target.closest('button')) $('file').click();
};

for (const id of ['encoding', 'delimiter', 'header']) $(id).onchange = run;
for (const id of ['en', 'zh'])
  $(id).onclick = () => {
    if (state.lang !== id) setLanguage(id);
  };
$('reset').onclick = reset;
$('cancel').onclick = reset;
$('retry').onclick = run;
$('details').onclick = details;
$('help').onclick = $('about').onclick = () => $('help-dialog').showModal();
document
  .querySelectorAll('.close')
  .forEach((el) => (el.onclick = () => el.closest('dialog').close()));

const input = $('text-input');
function showPaste(value = '') {
  input.value = value;
  $('apply').disabled = !value;
  $('paste-dialog').showModal();
  input.focus();
}
$('paste').onclick = () => showPaste(state.pasted || '');
$('paste-dialog').onclose = () => {
  input.value = '';
};
input.oninput = () => {
  $('apply').disabled = !input.value;
};
$('apply').onclick = () => {
  const file = new File([input.value], 'pasted.csv', { type: 'text/csv' });
  $('paste-dialog').close();
  useFile(file, input.value);
};
document.addEventListener('paste', (e) => {
  if (document.querySelector('dialog[open]') || e.target.closest('textarea,input')) return;
  const data = e.clipboardData?.getData('text/plain');
  if (data) {
    e.preventDefault();
    showPaste(data);
  }
});
for (const event of ['dragover', 'drop']) {
  document.addEventListener(event, (e) => {
    e.preventDefault();
    if (document.querySelector('dialog[open]')) return;
    const dropping = event === 'drop';
    $('drop').classList.toggle('dragging', !dropping);
    if (!dropping) return;
    const files = e.dataTransfer.files;
    if (files.length === 1) useFile(files[0]);
    else if (files.length > 1) {
      state.file = state.pasted = null;
      fail('MULTIPLE');
    }
  });
}
document.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) $('drop').classList.remove('dragging');
});
setLanguage(state.lang);
