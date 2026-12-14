import { columnName, KeepCSVError } from './errors.mjs';
import { zip } from './zip.mjs';

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const SS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006';
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
const encoder = new TextEncoder();

const contentTypes = `${XML}<Types xmlns="${PKG}/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${TYPE}.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/>
</Types>`;
const rootRel = `${XML}<Relationships xmlns="${PKG}/relationships">
<Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;
const bookRel = `${XML}<Relationships xmlns="${PKG}/relationships">
<Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/>
</Relationships>`;
const book = `${XML}<workbook xmlns="${SS}" xmlns:r="${REL}">
<sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;

const styles = `${XML}<styleSheet xmlns="${SS}">
<fonts count="2">
<font><sz val="11"/><name val="Calibri"/></font>
<font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font>
</fonts>
<fills count="3">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF115949"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="4">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1" applyFont="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment wrapText="1"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function textNode(value) {
  // XML normalizes literal carriage returns. Character references preserve CR
  // and the difference between embedded CRLF and LF.
  const escaped = value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('\r', '&#13;');
  return `<t xml:space="preserve">${escaped}</t>`;
}

function inline(value) {
  // OOXML reserves _xHHHH_ inside a text node. Splitting at that underscore
  // protects the literal even in readers that do not implement OOXML escapes.
  if (!/_x[0-9a-f]{4}_/i.test(value)) return textNode(value);
  const parts = value.split(/(?<=_)(?=x[0-9a-f]{4}_)/i);
  return parts.map((part) => '<r>' + textNode(part) + '</r>').join('');
}

function cell(ref, value, heading) {
  const style = heading ? 2 : /[\r\n]/.test(value) ? 3 : 1;
  return `<c r="${ref}" t="inlineStr" s="${style}"><is>${inline(value)}</is></c>`;
}

function measure(widths, row) {
  row.forEach((value, index) => {
    let width = 0;
    for (const ch of value) {
      width += ch.codePointAt(0) > 255 ? 2 : 1;
      if (width >= 48) break;
    }
    widths[index] = Math.max(widths[index] || 12, Math.min(width + 4, 52));
  });
}

function opening(widths, header) {
  const pane = header
    ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
    : '';
  const cols = widths
    .map(
      (width, index) =>
        `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`,
    )
    .join('');
  return `${XML}<worksheet xmlns="${SS}"><sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultColWidth="16" defaultRowHeight="15"/><cols>${cols}</cols><sheetData>`;
}

// Sample a bounded prefix for widths. Only the current row and a small XML
// chunk need to be held after the prefix has been replayed.
async function* worksheet(rows, { header, maxSheetBytes }) {
  const widths = [],
    sample = [];
  let weight = 0,
    n = 0,
    columns = 0,
    size = 0,
    pending = '';
  function flush() {
    const bytes = encoder.encode(pending);
    pending = '';
    size += bytes.length;
    if (size > maxSheetBytes) throw new KeepCSVError('WEB_SIZE');
    return bytes;
  }
  function* append(row) {
    n++;
    columns = Math.max(columns, row.length);
    const heading = header && n === 1;
    pending += `<row r="${n}">`;
    for (let i = 0; i < row.length; i++) {
      pending += cell(columnName(i + 1) + n, row[i], heading);
      if (pending.length >= 65536) yield flush();
    }
    pending += '</row>';
  }
  function* begin() {
    pending = opening(widths, header);
    for (const row of sample) yield* append(row);
    sample.length = 0;
  }

  for await (const row of rows) {
    if (!n) {
      sample.push(row);
      measure(widths, row);
      for (const value of row) weight += 16 + value.length;
      if (sample.length >= 32 || weight >= 131072) yield* begin();
    } else yield* append(row);
  }
  if (!n) yield* begin();
  pending += '</sheetData>';
  const range = 'A1:' + columnName(columns) + n;
  if (header && n > 1) pending += `<autoFilter ref="${range}"/>`;
  pending += `<ignoredErrors><ignoredError sqref="${range}" numberStoredAsText="1"/></ignoredErrors></worksheet>`;
  yield flush();
}

export function writeWorkbook(rows, write, config) {
  return zip(
    [
      ['[Content_Types].xml', contentTypes],
      ['_rels/.rels', rootRel],
      ['xl/workbook.xml', book],
      ['xl/_rels/workbook.xml.rels', bookRel],
      ['xl/styles.xml', styles],
      ['xl/worksheets/sheet1.xml', worksheet(rows, config)],
    ],
    write,
    config.compress,
  );
}
