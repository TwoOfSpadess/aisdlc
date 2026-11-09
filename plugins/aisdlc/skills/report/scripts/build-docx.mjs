// Turns a report outline (JSON) into a Word document, and a PDF copy next to it.
//
//   node build-docx.mjs <outline.json> <report.docx> [--no-pdf]
//
// The PDF is made by Microsoft Word where it is installed (Windows), otherwise by
// LibreOffice (soffice) if it is on the PATH. If neither is there, only the Word
// file is written and a warning says so.
//
// Outline: { "title", "subtitle", "meta": [runs...], "blocks": [block...] }
// A block is one of:
//   { "h1": "text" }  { "h2": "text" }
//   { "p": runs }  { "note": runs }  (a shaded box)
//   { "bullets": [runs, ...] }
//   { "table": { "columns": [{ "title", "width" }], "rows": [[runs, ...], ...] } }
//      widths are relative; they are scaled to the page width.
//      A cell is runs, or { "runs", "fill": "RRGGBB", "bold": true } for a shaded cell,
//      or { "lines": [runs, ...] } for one paragraph per line.
//   { "pageBreak": true }
// runs is a string, or an array of: "text" | { "text", "url" } | { "b": "bold" } | { "i": "italic" }.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  AlignmentType, BorderStyle, Document, ExternalHyperlink, Footer, HeadingLevel, LevelFormat, Packer,
  PageNumber, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType,
} from 'docx';

const [, , inPath, outPath, flag] = process.argv;
if (!inPath || !outPath) {
  console.error('Usage: node build-docx.mjs <outline.json> <report.docx> [--no-pdf]');
  process.exit(1);
}
const outline = JSON.parse(readFileSync(inPath, 'utf8'));

const FONT = 'Calibri';
const ACCENT = '1F4E79';
const PAGE_WIDTH = 9360; // US Letter, 1" margins, in DXA
const SIZE = 21; // half-points: 10.5pt
const TABLE_SIZE = 18; // 9pt

function runs(content, size = SIZE, bold = false) {
  const list = Array.isArray(content) ? content : [content];
  return list.map((r) => {
    if (typeof r === 'string') return new TextRun({ text: r, size, bold, font: FONT });
    if (r.url) {
      return new ExternalHyperlink({ link: r.url,
        children: [new TextRun({ text: r.text, size, bold, font: FONT, style: 'Hyperlink' })] });
    }
    if (r.b !== undefined) return new TextRun({ text: r.b, size, bold: true, font: FONT });
    if (r.i !== undefined) return new TextRun({ text: r.i, size, bold, italics: true, font: FONT });
    return new TextRun({ text: String(r.text ?? ''), size, bold, font: FONT });
  });
}

const border = { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' };
const borders = { top: border, bottom: border, left: border, right: border };

function table({ columns, rows }) {
  const total = columns.reduce((s, c) => s + (c.width ?? 1), 0);
  const widths = columns.map((c) => Math.floor((PAGE_WIDTH * (c.width ?? 1)) / total));
  widths[widths.length - 1] += PAGE_WIDTH - widths.reduce((s, w) => s + w, 0);
  const cell = (content, i, header) => {
    const shaped = content && typeof content === 'object' && !Array.isArray(content) && ('lines' in content || 'fill' in content);
    const lines = shaped ? (content.lines ?? [content.runs]) : [content];
    const fill = header ? 'DCE6F1' : (shaped ? content.fill : undefined);
    return new TableCell({
      width: { size: widths[i], type: WidthType.DXA },
      borders,
      margins: { top: 60, bottom: 60, left: 90, right: 90 },
      shading: fill ? { type: ShadingType.CLEAR, color: 'auto', fill } : undefined,
      children: lines.map((l) => new Paragraph({ children: runs(l, TABLE_SIZE, header || (shaped && content.bold)) })),
    });
  };
  return new Table({
    width: { size: PAGE_WIDTH, type: WidthType.DXA },
    columnWidths: widths,
    rows: [
      new TableRow({ tableHeader: true, children: columns.map((c, i) => cell(c.title, i, true)) }),
      ...rows.map((r) => new TableRow({ children: r.map((c, i) => cell(c, i, false)) })),
    ],
  });
}

const children = [
  new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun({ text: outline.title, font: FONT, size: 40, bold: true, color: ACCENT })] }),
];
if (outline.subtitle) {
  children.push(new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: outline.subtitle, font: FONT, size: 26, color: '595959' })] }));
}
for (const m of outline.meta ?? []) children.push(new Paragraph({ children: runs(m, 18) }));
children.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: ACCENT, space: 4 } }, children: [] }));

// Section headings are in title case, as the product owner asked: every word
// capitalized except short joining words in the middle. Words already holding
// capitals (RAID, AI) are left as they are.
const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'nor', 'of', 'on', 'or', 'the', 'to', 'vs']);
const titleCase = (s) => s.split(' ').map((w, i, all) =>
  /[A-Z]/.test(w) || (i > 0 && i < all.length - 1 && SMALL.has(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

for (const b of outline.blocks) {
  if (b.h1) children.push(new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 280, after: 120 }, children: [new TextRun({ text: titleCase(b.h1), font: FONT, size: 28, bold: true, color: ACCENT })] }));
  else if (b.h2) children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 200, after: 80 }, children: [new TextRun({ text: titleCase(b.h2), font: FONT, size: 24, bold: true, color: ACCENT })] }));
  else if (b.p) children.push(new Paragraph({ spacing: { after: 100 }, children: runs(b.p) }));
  else if (b.note) {
    children.push(new Paragraph({
      spacing: { before: 120, after: 120 },
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F2F2F2' },
      border: { left: { style: BorderStyle.SINGLE, size: 18, color: ACCENT, space: 8 } },
      children: runs(b.note),
    }));
  } else if (b.bullets) {
    for (const item of b.bullets) children.push(new Paragraph({ numbering: { reference: 'bullets', level: 0 }, spacing: { after: 60 }, children: runs(item) }));
  } else if (b.table) {
    children.push(table(b.table));
    children.push(new Paragraph({ spacing: { after: 60 }, children: [] }));
  } else if (b.pageBreak) children.push(new Paragraph({ pageBreakBefore: true, children: [] }));
}

const doc = new Document({
  creator: 'aisdlc report skill',
  title: outline.title,
  styles: { default: { document: { run: { font: FONT, size: SIZE } } } },
  numbering: { config: [{ reference: 'bullets', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 260 } } } }] }] },
  sections: [{
    properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },
    footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [
      new TextRun({ text: `${outline.title}  |  page `, size: 16, font: FONT, color: '808080' }),
      new TextRun({ children: [PageNumber.CURRENT], size: 16, font: FONT, color: '808080' }),
    ] })] }) },
    children,
  }],
});

writeFileSync(outPath, await Packer.toBuffer(doc));
console.log(`Written ${outPath}`);

function toPdf(docxPath) {
  const pdfPath = docxPath.replace(/.docx$/i, '.pdf');
  if (process.platform === 'win32') {
    // Paths go in as environment variables, so quotes or spaces in them cannot break the script.
    const script = '$w = New-Object -ComObject Word.Application; try { '
      + '$d = $w.Documents.Open($env:REPORT_DOCX, $false, $true); $d.SaveAs2($env:REPORT_PDF, 17); $d.Close($false) } '
      + 'finally { $w.Quit() }';
    try {
      execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script],
        { env: { ...process.env, REPORT_DOCX: docxPath, REPORT_PDF: pdfPath }, stdio: 'pipe' });
      return pdfPath;
    } catch { /* no Word; try LibreOffice */ }
  }
  try {
    execFileSync('soffice', ['--headless', '--convert-to', 'pdf', '--outdir', dirname(docxPath), docxPath], { stdio: 'pipe' });
    return pdfPath;
  } catch { return null; }
}

if (flag !== '--no-pdf') {
  const pdf = toPdf(resolve(outPath));
  console.log(pdf ? `Written ${pdf}` : 'No PDF: neither Microsoft Word nor LibreOffice was found. Only the Word file was written.');
}
