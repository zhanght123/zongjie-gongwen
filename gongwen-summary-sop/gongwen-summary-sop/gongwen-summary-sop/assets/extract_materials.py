# -*- coding: utf-8 -*-
"""输入解析：把 docx/pdf/txt/md 材料抽成结构化 Markdown 初稿（Step 1 素材池输入）。

设计原则（对齐 material-rules.md 的 A 类默认真实）：
- 只做结构化抽取，不改写、不概括、不判断事实；原文照录，保留段落与表格。
- 默认所有输入视为 A 类（用户/部门提供），输出中标注来源文件与部门占位，A/B 分级由人工判定。
- 零强制依赖：docx 需 python-docx；pdf 需 pypdf/pdfplumber/PyPDF2 任一（缺失时明确提示并跳过）；txt/md 用标准库。

用法：
  <python> extract_materials.py 材料目录/  -o 素材初稿.md
  <python> extract_materials.py 文件1.docx 文件2.pdf 文件3.txt -o 素材初稿.md --dept "办公室"
  <python> extract_materials.py 材料目录/ -o 素材初稿.md --class B   # 标为 B 类来源

退出码：0=成功；2=参数错误或无可用输出。
"""
import argparse
import re
import sys
from pathlib import Path

SUPPORTED = {'.docx', '.pdf', '.txt', '.md'}

TEMPLATE_HEAD = """# 素材池初稿（由 extract_materials.py 自动抽取）

> 本文件由脚本从原始材料抽取，**原文照录、未作改写**。A/B 分级、部门归属、必含项映射、核验状态由人工在 Step 1 补齐。
> 每段卡片格式：`来源等级 ｜ 提供部门/来源 ｜ 时间 ｜ 事项 ｜ 对应必含项 ｜ 类别 ｜ 关键数据 ｜ 核验状态 ｜ 可用于 ｜ 备注`

---
"""


def read_docx(path):
    from docx import Document
    doc = Document(path)
    chunks = []
    for p in doc.paragraphs:
        t = p.text.strip()
        if t:
            chunks.append(t)
    for ti, table in enumerate(doc.tables, 1):
        chunks.append('[表格 %d]' % ti)
        for row in table.rows:
            cells = [c.text.strip().replace('\n', ' ') for c in row.cells]
            chunks.append('| ' + ' | '.join(cells) + ' |')
    return chunks


def read_pdf(path):
    libs = []
    for name in ('pypdf', 'PyPDF2', 'pdfplumber'):
        try:
            libs.append((name, __import__(name)))
        except ImportError:
            pass
    if not libs:
        return None, '未安装 PDF 解析库，跳过。请执行 <python> -m pip install pypdf'
    name, mod = libs[0]
    chunks = []
    try:
        if name == 'pdfplumber':
            with mod.open(path) as pdf:
                for page in pdf.pages:
                    t = page.extract_text() or ''
                    if t.strip():
                        chunks.extend([l.strip() for l in t.splitlines() if l.strip()])
        else:
            reader = mod.PdfReader(str(path))
            for page in reader.pages:
                t = page.extract_text() or ''
                if t.strip():
                    chunks.extend([l.strip() for l in t.splitlines() if l.strip()])
    except Exception as e:
        return None, 'PDF 解析失败（%s）：%s' % (name, e)
    return chunks, None


def read_plain(path):
    text = path.read_text(encoding='utf-8', errors='replace')
    return [l.strip() for l in text.splitlines() if l.strip()]


def collect_files(inputs):
    files = []
    for item in inputs:
        p = Path(item)
        if p.is_dir():
            for f in sorted(p.rglob('*')):
                if f.is_file() and f.suffix.lower() in SUPPORTED:
                    files.append(f)
        elif p.exists():
            if p.suffix.lower() in SUPPORTED:
                files.append(p)
            else:
                print('警告：跳过不支持的文件：%s' % p, file=sys.stderr)
        else:
            print('警告：文件不存在：%s' % p, file=sys.stderr)
    # 去重保序
    seen, out = set(), []
    for f in files:
        if str(f) not in seen:
            seen.add(str(f))
            out.append(f)
    return out


def extract(path):
    ext = path.suffix.lower()
    if ext == '.docx':
        try:
            return read_docx(path), None
        except ImportError:
            return None, '未安装 python-docx，跳过。请执行 <python> -m pip install python-docx'
        except Exception as e:
            return None, 'DOCX 解析失败：%s' % e
    if ext == '.pdf':
        return read_pdf(path)
    return read_plain(path), None


def main(argv=None):
    ap = argparse.ArgumentParser(description='输入材料 -> 结构化 Markdown 素材池初稿')
    ap.add_argument('inputs', nargs='+', help='文件或目录（支持 docx/pdf/txt/md）')
    ap.add_argument('-o', '--output', required=True, help='输出 Markdown 路径')
    ap.add_argument('--dept', default='待填部门', help='部门占位，默认"待填部门"')
    ap.add_argument('--class', dest='cls', default='A', choices=['A', 'B'], help='来源等级，默认 A')
    args = ap.parse_args(argv)

    files = collect_files(args.inputs)
    if not files:
        print('错误：没有可解析的文件。支持：%s' % ', '.join(sorted(SUPPORTED)), file=sys.stderr)
        return 2

    lines = [TEMPLATE_HEAD]
    total, skipped = 0, 0
    for f in files:
        chunks, err = extract(f)
        if err:
            skipped += 1
            lines.append('## [跳过] %s' % f.name)
            lines.append('> %s' % err)
            lines.append('')
            continue
        if not chunks:
            skipped += 1
            continue
        total += 1
        lines.append('## 来源：%s' % f.name)
        lines.append('> 来源等级：%s ｜ 提供部门：%s ｜ 时间：待填 ｜ 核验状态：%s' % (
            args.cls, args.dept, 'not_needed' if args.cls == 'A' else 'pending'))
        lines.append('')
        for idx, para in enumerate(chunks, 1):
            lines.append('[%s#%03d] %s' % (f.stem, idx, para))
            lines.append('')
        lines.append('---')
        lines.append('')

    out = Path(args.output)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text('\n'.join(lines), encoding='utf-8')
    print('解析完成：成功 %d 个，跳过 %d 个，输出 %s' % (total, skipped, out))
    return 0


if __name__ == '__main__':
    sys.exit(main())
