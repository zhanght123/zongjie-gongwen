# -*- coding: utf-8 -*-
"""总结类公文 Markdown -> 公文格式 DOCX。

格式规范（用户单位标准）：
  页边距 上3.7/下3.5/左2.8/右2.6 cm；行距固定值28磅
  页码 宋体四号 底端外侧 格式 "- 1 -"
  总标题 方正小标宋简体 二号 居中
  一级 黑体 三号 缩进2字符（一、二、三、）
  二级 楷体_GB2312 三号 加粗 缩进2字符（（一）（二））
  三级 仿宋_GB2312 三号 加粗 缩进2字符（1. 2.）
  四级 仿宋_GB2312 三号 缩进2字符（（1）（2））
  正文 仿宋_GB2312 三号 缩进2字符
  所有英文字母 Times New Roman

Markdown 映射：# 总标题 / ## 一级 / ### 二级 / #### 三级 / ##### 四级 / 普通行正文。
特殊行标记（写在行首，仅标记之后的文字进入正文）：
  【顶格】   主送机关——顶格不缩进，如「【顶格】中共XX县委：」
  【右对齐】 发文机关署名、成文日期——右对齐不缩进
  【附件】   附件说明——顶格不缩进；行首直接写「附件：」也会自动识别
总标题后自动空一行（GB/T 9704）。以上标记在定稿 Markdown 中保留，转换时消费。
依赖：python-docx（若未安装，先执行 <python> -m pip install python-docx）。
用法：<python> md2docx.py 输入.md 输出.docx [文档标题]
"""
import re
import sys
from docx import Document
from docx.shared import Pt, Cm
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

FONT_TITLE = '方正小标宋简体'
FONT_H1 = '黑体'
FONT_H2 = '楷体_GB2312'
FONT_H3 = '仿宋_GB2312'
FONT_H4 = '仿宋_GB2312'
FONT_BODY = '仿宋_GB2312'
FONT_LATIN = 'Times New Roman'
FONT_PAGE = '宋体'

SIZE_TITLE = Pt(22)   # 二号
SIZE_3 = Pt(16)       # 三号
SIZE_4 = Pt(14)       # 四号（页码）
LINE = Pt(28)         # 固定值28磅
INDENT_CHARS = '200'  # 首行缩进2字符（1/100字符单位）


def set_run_font(run, east_font, size, bold=False, latin_font=None):
    """中文字体走 eastAsia；西文字母默认 Times New Roman，页码可指定宋体。"""
    run.font.size = size
    run.font.bold = bold
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn('w:rFonts'))
    if rfonts is None:
        rfonts = OxmlElement('w:rFonts')
        rpr.append(rfonts)
    rfonts.set(qn('w:eastAsia'), east_font)
    # 页码要求宋体四号（"- 1 -" 均为西文字符），不能用 Times New Roman
    latin = latin_font or FONT_LATIN
    rfonts.set(qn('w:ascii'), latin)
    rfonts.set(qn('w:hAnsi'), latin)
    rfonts.set(qn('w:cs'), latin)


def set_paragraph_format(paragraph, indent=True, align=None, space_before=0, space_after=0):
    pf = paragraph.paragraph_format
    pf.line_spacing = LINE
    pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    pf.space_before = Pt(space_before)
    pf.space_after = Pt(space_after)
    if align is not None:
        paragraph.alignment = align
    if indent:
        pPr = paragraph._p.get_or_add_pPr()
        ind = pPr.find(qn('w:ind'))
        if ind is None:
            ind = OxmlElement('w:ind')
            pPr.append(ind)
        ind.set(qn('w:firstLineChars'), INDENT_CHARS)
        ind.set(qn('w:firstLine'), str(int(SIZE_3.pt * 2 * 20)))  # 回退：磅值兼容


def add_runs(paragraph, text, font, size, base_bold=False):
    """处理 **加粗** / *斜体* 行内标记。"""
    parts = re.split(r'(\*\*[^*]+\*\*|\*[^*]+\*)', text)
    for part in parts:
        if not part:
            continue
        if part.startswith('**') and part.endswith('**'):
            set_run_font(paragraph.add_run(part[2:-2]), font, size, True)
        elif part.startswith('*') and part.endswith('*'):
            r = paragraph.add_run(part[1:-1])
            set_run_font(r, font, size, base_bold)
            r.font.italic = True
        else:
            set_run_font(paragraph.add_run(part), font, size, base_bold)


def add_page_number(paragraph, align):
    """底端外侧页码，格式 - 1 -。"""
    paragraph.alignment = align
    pf = paragraph.paragraph_format
    pf.line_spacing = LINE
    pf.line_spacing_rule = WD_LINE_SPACING.EXACTLY
    pf.space_before = Pt(0)
    pf.space_after = Pt(0)

    # 页码全部为西文字符，字体须为宋体四号（latin_font 指定宋体，不用 Times New Roman）
    set_run_font(paragraph.add_run('- '), FONT_PAGE, SIZE_4, latin_font=FONT_PAGE)

    run = paragraph.add_run()
    set_run_font(run, FONT_PAGE, SIZE_4, latin_font=FONT_PAGE)
    fld_begin = OxmlElement('w:fldChar')
    fld_begin.set(qn('w:fldCharType'), 'begin')
    instr = OxmlElement('w:instrText')
    instr.set(qn('xml:space'), 'preserve')
    instr.text = ' PAGE '
    fld_sep = OxmlElement('w:fldChar')
    fld_sep.set(qn('w:fldCharType'), 'separate')
    t = OxmlElement('w:t')
    t.text = '1'
    fld_end = OxmlElement('w:fldChar')
    fld_end.set(qn('w:fldCharType'), 'end')
    for el in (fld_begin, instr, fld_sep, t, fld_end):
        run._r.append(el)

    set_run_font(paragraph.add_run(' -'), FONT_PAGE, SIZE_4, latin_font=FONT_PAGE)


def enable_even_odd_footer(doc):
    # 用内置方法按 OOXML schema 顺序插入，避免 append 到 settings.xml 末尾导致 Word 报文档损坏
    doc.settings.element.get_or_add_evenAndOddHeaders()


def convert(md_path, out_path, title=None):
    lines = open(md_path, encoding='utf-8').read().replace('\r\n', '\n').split('\n')
    doc = Document()

    sec = doc.sections[0]
    sec.top_margin = Cm(3.7)
    sec.bottom_margin = Cm(3.5)
    sec.left_margin = Cm(2.8)
    sec.right_margin = Cm(2.6)
    sec.footer_distance = Cm(1.75)

    normal = doc.styles['Normal']
    normal.font.name = FONT_LATIN
    normal.font.size = SIZE_3
    normal.element.rPr.rFonts.set(qn('w:eastAsia'), FONT_BODY)

    after_title = False
    for line in lines:
        t = line.strip()
        if not t:
            continue
        if t.startswith('# '):
            p = doc.add_paragraph()
            set_paragraph_format(p, indent=False, align=WD_ALIGN_PARAGRAPH.CENTER)
            add_runs(p, t[2:], FONT_TITLE, SIZE_TITLE)
            after_title = True
            continue
        if after_title:
            # GB/T 9704：标题下空一行，再排主送机关/正文
            blank = doc.add_paragraph()
            set_paragraph_format(blank, indent=False)
            after_title = False
        if t.startswith('【顶格】'):
            p = doc.add_paragraph()
            set_paragraph_format(p, indent=False, align=WD_ALIGN_PARAGRAPH.LEFT)
            add_runs(p, t[len('【顶格】'):], FONT_BODY, SIZE_3)
        elif t.startswith('【右对齐】'):
            p = doc.add_paragraph()
            set_paragraph_format(p, indent=False, align=WD_ALIGN_PARAGRAPH.RIGHT)
            add_runs(p, t[len('【右对齐】'):], FONT_BODY, SIZE_3)
        elif t.startswith('【附件】') or re.match(r'^附件[：:]', t):
            p = doc.add_paragraph()
            set_paragraph_format(p, indent=False, align=WD_ALIGN_PARAGRAPH.LEFT)
            body_text = t[len('【附件】'):] if t.startswith('【附件】') else t
            add_runs(p, body_text, FONT_BODY, SIZE_3)
        elif t.startswith('## '):
            p = doc.add_paragraph()
            set_paragraph_format(p, align=WD_ALIGN_PARAGRAPH.LEFT)
            add_runs(p, t[3:], FONT_H1, SIZE_3)
        elif t.startswith('### '):
            p = doc.add_paragraph()
            set_paragraph_format(p, align=WD_ALIGN_PARAGRAPH.LEFT)
            add_runs(p, t[4:], FONT_H2, SIZE_3, base_bold=True)
        elif t.startswith('#### '):
            p = doc.add_paragraph()
            set_paragraph_format(p, align=WD_ALIGN_PARAGRAPH.LEFT)
            add_runs(p, t[5:], FONT_H3, SIZE_3, base_bold=True)
        elif t.startswith('##### '):
            p = doc.add_paragraph()
            set_paragraph_format(p, align=WD_ALIGN_PARAGRAPH.LEFT)
            add_runs(p, t[6:], FONT_H4, SIZE_3)
        else:
            p = doc.add_paragraph()
            set_paragraph_format(p)
            add_runs(p, t, FONT_BODY, SIZE_3)

    # 底端外侧页码：奇右偶左
    enable_even_odd_footer(doc)
    add_page_number(sec.footer.paragraphs[0], WD_ALIGN_PARAGRAPH.RIGHT)
    add_page_number(sec.even_page_footer.paragraphs[0], WD_ALIGN_PARAGRAPH.LEFT)

    core = doc.core_properties
    core.title = title or '工作总结'
    core.author = '总结类公文写作工作台'
    doc.save(out_path)
    return out_path


if __name__ == '__main__':
    convert(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
    print('OK:', sys.argv[2])
