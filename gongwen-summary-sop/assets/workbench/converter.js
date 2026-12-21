const fs = require('fs');
const path = require('path');
const {
  Document, Paragraph, TextRun, AlignmentType, LineRuleType,
  Table, TableRow, TableCell, WidthType, BorderStyle, Packer,
  Footer, PageNumber
} = require('docx');

// 公文格式常量（与 references/format-spec.md 及 assets/md2docx.py 保持一致）
const FONT_BODY = '仿宋_GB2312';
const FONT_TITLE = '方正小标宋简体';
const FONT_H1 = '黑体';
const FONT_H2 = '楷体_GB2312';
const FONT_H3 = '仿宋_GB2312';
const FONT_PAGE = '宋体';
const FONT_LATIN = 'Times New Roman';

const SIZE_TITLE = 44; // 二号 = 22pt，docx size 以半磅计
const SIZE_3 = 32;     // 三号 = 16pt
const SIZE_4 = 28;     // 四号 = 14pt（页码）
const LINE_FIXED = 560; // 固定行距 28 磅 = 28 * 20 twips
const LINE_RULE = LineRuleType.EXACT; // 固定值行距，避免被解释为 2.33 倍行距
const SPACING = { line: LINE_FIXED, lineRule: LINE_RULE };

// 页边距：上3.7/下3.5/左2.8/右2.6 cm。docx margin 单位为 twips（1 cm ≈ 567 twips）
const CM = 567;
const MARGINS = {
  top: Math.round(3.7 * CM), bottom: Math.round(3.5 * CM),
  left: Math.round(2.8 * CM), right: Math.round(2.6 * CM)
};

// 统一字体：中文走 eastAsia，西文一律 Times New Roman
function runFont(eastFont) {
  return { ascii: FONT_LATIN, hAnsi: FONT_LATIN, cs: FONT_LATIN, eastAsia: eastFont || FONT_BODY };
}

function inlineRuns(text, base = {}) {
  const runs = [];
  const font = runFont(base.font || FONT_BODY);
  const parts = String(text).split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g).filter(Boolean);
  for (const part of parts) {
    if (part.startsWith('**') && part.endsWith('**')) {
      runs.push(new TextRun({ text: part.slice(2, -2), bold: true, font, size: base.size || SIZE_3 }));
    } else if (part.startsWith('*') && part.endsWith('*')) {
      runs.push(new TextRun({ text: part.slice(1, -1), italics: true, font, size: base.size || SIZE_3 }));
    } else if (part.startsWith('`') && part.endsWith('`')) {
      // 等宽代码仅用于工作台内部预览，导出时同样遵循西文字体规范
      runs.push(new TextRun({ text: part.slice(1, -1), font, size: base.size || SIZE_3 }));
    } else {
      runs.push(new TextRun({ text: part, font, size: base.size || SIZE_3 }));
    }
  }
  return runs.length ? runs : [new TextRun({ text: '', font, size: SIZE_3 })];
}

// 页脚：宋体四号、底端外侧（奇右偶左）、格式 "- 1 -"
// 页码的 "- 1 -" 全为西文字符，四向字体都必须是宋体，不能走 runFont 的西文 Times New Roman
const PAGE_FONT = { ascii: FONT_PAGE, hAnsi: FONT_PAGE, cs: FONT_PAGE, eastAsia: FONT_PAGE };
function pageNumberFooter(align) {
  return new Footer({
    children: [new Paragraph({
      alignment: align,
      spacing: SPACING,
      children: [
        new TextRun({ text: '- ', font: PAGE_FONT, size: SIZE_4 }),
        new TextRun({ children: [PageNumber.CURRENT], font: PAGE_FONT, size: SIZE_4 }),
        new TextRun({ text: ' -', font: PAGE_FONT, size: SIZE_4 })
      ]
    })]
  });
}

function parseTableRow(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
}

function isSeparator(line) {
  return /^\|?\s*:?-{3,}:?\s*\|/.test(line) || /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(line);
}

function buildParagraph(line) {
  const text = line.trim();
  if (!text) return null;

  // 特殊行标记：主送机关顶格 / 署名日期右对齐 / 附件说明顶格（与 md2docx.py 对齐）
  if (text.startsWith('【顶格】')) {
    return new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: SPACING,
      children: inlineRuns(text.slice(4), { font: FONT_BODY, size: SIZE_3 })
    });
  }
  if (text.startsWith('【右对齐】')) {
    return new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: SPACING,
      children: inlineRuns(text.slice(5), { font: FONT_BODY, size: SIZE_3 })
    });
  }
  if (text.startsWith('【附件】') || /^附件[：:]/.test(text)) {
    const body = text.startsWith('【附件】') ? text.slice(4) : text;
    return new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: SPACING,
      children: inlineRuns(body, { font: FONT_BODY, size: SIZE_3 })
    });
  }

  if (/^#\s+/.test(text)) {
    return new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: SPACING,
      children: inlineRuns(text.replace(/^#\s+/, ''), { font: FONT_TITLE, size: SIZE_TITLE })
    });
  }
  if (/^##\s+/.test(text)) {
    return new Paragraph({
      spacing: SPACING,
      indent: { firstLine: 640 }, // 首行缩进 2 字符（三号字 16pt，2 字符 = 32pt = 640 twips）
      children: inlineRuns(text.replace(/^##\s+/, ''), { font: FONT_H1, size: SIZE_3 })
    });
  }
  if (/^###\s+/.test(text)) {
    return new Paragraph({
      spacing: SPACING,
      indent: { firstLine: 640 },
      children: inlineRuns(text.replace(/^###\s+/, ''), { font: FONT_H2, size: SIZE_3 })
    });
  }
  if (/^####\s+/.test(text)) {
    return new Paragraph({
      spacing: SPACING,
      indent: { firstLine: 640 },
      children: inlineRuns(text.replace(/^####\s+/, ''), { font: FONT_H3, size: SIZE_3 })
    });
  }
  if (/^[-*]\s+/.test(text)) {
    return new Paragraph({
      bullet: { level: 0 },
      spacing: SPACING,
      indent: { left: 480 },
      children: inlineRuns(text.replace(/^[-*]\s+/, ''))
    });
  }
  if (/^\d+\.\s+/.test(text)) {
    return new Paragraph({
      spacing: SPACING,
      indent: { left: 480 },
      children: inlineRuns(text)
    });
  }
  if (/^>\s+/.test(text)) {
    return new Paragraph({
      spacing: SPACING,
      indent: { left: 480 },
      children: inlineRuns(text.replace(/^>\s+/, ''), { font: FONT_H2 })
    });
  }
  return new Paragraph({
    spacing: SPACING,
    indent: { firstLine: 640 },
    children: inlineRuns(text)
  });
}

function buildTable(rows) {
  if (!rows.length) return null;
  const width = Math.max(...rows.map(r => r.length));
  const tableRows = rows.map((cells, ri) => new TableRow({
    children: Array.from({ length: width }, (_, ci) => new TableCell({
      width: { size: Math.floor(9000 / width), type: WidthType.DXA },
      shading: ri === 0 ? { fill: 'F2F2F2' } : undefined,
      children: [new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: SPACING,
        children: inlineRuns(cells[ci] || '', { font: ri === 0 ? FONT_H1 : FONT_BODY, size: SIZE_3 })
      })]
    }))
  }));
  return new Table({
    width: { size: 9000, type: WidthType.DXA },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4 },
      bottom: { style: BorderStyle.SINGLE, size: 4 },
      left: { style: BorderStyle.SINGLE, size: 4 },
      right: { style: BorderStyle.SINGLE, size: 4 },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4 },
      insideVertical: { style: BorderStyle.SINGLE, size: 4 }
    },
    rows: tableRows
  });
}

function markdownToChildren(markdown) {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n');
  const children = [];
  let tableBuffer = [];
  let afterTitle = false; // GB/T 9704：总标题下空一行

  const flushTable = () => {
    if (tableBuffer.length) {
      const t = buildTable(tableBuffer);
      if (t) children.push(t);
      tableBuffer = [];
    }
  };

  for (const line of lines) {
    if (/^\s*\|.*\|\s*$/.test(line)) {
      if (!isSeparator(line)) tableBuffer.push(parseTableRow(line));
      continue;
    }
    flushTable();
    const p = buildParagraph(line);
    if (p) {
      if (afterTitle) {
        children.push(new Paragraph({ spacing: SPACING, children: [new TextRun({ text: '', font: runFont(FONT_BODY), size: SIZE_3 })] }));
        afterTitle = false;
      }
      children.push(p);
      if (/^#\s+/.test(line.trim())) afterTitle = true;
    }
  }
  flushTable();
  if (!children.length) children.push(buildParagraph('（正文待补充）'));
  return children;
}

async function markdownToDocx(markdown, meta, outputPath) {
  const doc = new Document({
    creator: meta.author || '总结类公文写作工作台',
    title: meta.title || '工作总结',
    description: '由本地公文写作工作台生成',
    settings: { evenAndOddHeaders: true }, // 启用奇偶页不同页脚
    sections: [{
      properties: {
        page: { margin: MARGINS }
      },
      footers: {
        default: pageNumberFooter(AlignmentType.RIGHT), // 奇数页页码居右（底端外侧）
        even: pageNumberFooter(AlignmentType.LEFT)      // 偶数页页码居左（底端外侧）
      },
      children: markdownToChildren(markdown)
    }]
  });
  const buffer = await Packer.toBuffer(doc);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, buffer);
  return outputPath;
}

function safeFileName(name) {
  return String(name || '工作总结').replace(/[\\/:*?"<>|]/g, '_').slice(0, 80);
}

module.exports = { markdownToDocx, safeFileName };
