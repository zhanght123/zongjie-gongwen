# -*- coding: utf-8 -*-
"""总结类公文机器校验器：只做客观可判定项，主观项交还人工签字。

校验对象：定稿 Markdown（结构/内容/红线可判定项、标点与数字格式）；可选同时校验导出的 DOCX（格式硬指标）。
设计原则：与 references/checklists.md 的"红线六条"和 references/format-spec.md 对齐；
AI/脚本不判定政治对错与事实真伪，只报告"可核验事实"并列出人工待签项。
政治项只扫"风险信号形式特征"（引号引用/带年份的会议文件/机构表述/时点成效），命中仅输出
WARN 提示"回原文核对"，绝不内置政治术语库、绝不判对错——权威来源是原始文件。

用法：
  <python> validate.py 输入.md
  <python> validate.py 输入.md --docx 输出.docx
  <python> validate.py 输入.md --docx 输出.docx --json > report.json
  <python> validate.py 输入.md --forbid "禁用词1,禁用词2" --type 三段论
  <python> validate.py 输入.md --words 3000 --tol 5

退出码：0=无 FAIL；1=存在 FAIL（红线或硬伤）；2=参数/依赖错误。
"""
import argparse
import json
import re
import sys
from pathlib import Path

# 与 format-spec.md / md2docx.py 对齐的硬指标
MARGINS_CM = {'top': 3.7, 'bottom': 3.5, 'left': 2.8, 'right': 2.6}
MARGIN_TOL_CM = 0.08
LINE_PT = 28
LINE_TOL_PT = 1.0

# 三段论篇幅参考配比（format-spec.md 第二节）
RATIO_REF = {
    '三段论': {'帽段': 8, '开展情况': 62, '问题': 12, '下一步': 18},
    '五部分': {'帽段': 10, '成绩': 40, '体会': 25, '不足': 15, '打算': 10},
}

# 待核/占位残留（红线："未核机器数据写入正文"的可判定信号）
# 注意：中文属于 \w，用 \b 做边界会导致"该问题待核""数据待核"永不匹配，故一律用子串。
# X/× 仅在其"独立成词或位于括号内"时算占位；"XX县""××镇"等脱敏代称不命中。
_PENDING_X = r'(?<![A-Za-z0-9])(?:X{2,}|x{2,}|×{2,})(?![A-Za-z0-9\u4e00-\u9fff]|[ \t]*[\u4e00-\u9fff])'
PENDING_PAT = re.compile(
    r'【\s*(?:待核|待补|待确认|待定)\s*】'
    r'|(?:待核|待补|待确认|待定|TBD|TODO)'
    r'|' + _PENDING_X +
    r'|＿{2,}|_{3,}'
)
# Step 5 素材来源标注（如 [材料A#001]），定稿必须清除
MATERIAL_TAG_PAT = re.compile(r'[\[【]\s*材料[^\[\]】\]]{0,16}[\]】]')

# 中文公文标点/数字格式。半角标点、重复标点、英文引号、不规范日期记 FAIL；其余 WARN。
# 半角标点仅在"紧邻中文"时命中，避免误伤纯英文缩写/数字时间 12:30。
HALF_PUNCT_PAT = re.compile(r'[\u4e00-\u9fff][,;:()]|[,;:()][\u4e00-\u9fff]')
REPEAT_PUNCT_PAT = re.compile(r'([。，、；：！？])\1+')
HALF_QUOTE_PAT = re.compile(r'"[^"\n]{1,40}"')
ELLIPSIS_PAT = re.compile(r'\.{3,}')
DASH_PAT = re.compile(r'(?<!-)--+(?!-)')
DOT_DATE_PAT = re.compile(r'\d{4}\.\d{1,2}\.\d{1,2}')
SHORT_YEAR_PAT = re.compile(r'(?<!\d)\d{2}年(?!代)')
NUM_UNIT_SPACE_PAT = re.compile(r'\d+(?:\.\d+)?\s+(?:%|％|万元|亿元|人|项|个|件|次|家|户|亩|吨|公里|天|小时)')
PCT_SPACE_PAT = re.compile(r'\d+(?:\.\d+)?\s+%|%\s+(?=[\u4e00-\u9fff\d])')
# 数据 + 来源信号（弱提示，不判错）
NUM_PAT = re.compile(r'\d+(?:\.\d+)?\s*(?:%|％|万元|亿元|人|项|个|件|次|家|户|亩|吨|公里|天|小时)')
SOURCE_HINT = re.compile(r'据|来源|统计|报送|提供|核实|截至|依据|显示|通报')
# 定性词（提示人工核对分寸，不判错）
QUALIFIER_PAT = re.compile(r'唯一|首个|首创|首次|第一|100%|百分之百|全面|彻底|完全|历史性|空前|前所未有|最高|最强|最佳|领先|显著|重大')
# 空话套话密度（弱提示）
CLICHE_PAT = re.compile(r'高度重视|认真学习|深刻领会|扎实推进|深入开展|进一步加强|切实抓好|狠抓落实|取得显著成效|再上新台阶|新局面')

# 政治风险信号：仅是"形式特征"，命中只说明"此处需回原文核对"，不表示表述有误。
# 刻意不含任何"标准政治术语库/正确提法对照表"——权威来源是原始文件，且词库会过时。
# 每条 = (正则, 信号名, 核对提示)；命中统一输出 WARN，绝不判对错。
POLITICAL_SIGNALS = [
    # 只认中文引号“”；英文引号 "..." 由标点检查报 FAIL，不再误触发"直接引用"核对提示
    (re.compile(r'[“][^”]{4,}[”]'), '直接引用（中文引号内容）',
     '与上级原始文件逐字核对，确认非旧版本或二手转述'),
    (re.compile(r'20\d{2}\s*年[^，。；]{0,14}(?:会议|精神|文件|讲话|通知|意见|部署|规划)'),
     '带年份的上级会议/文件表述', '核对年份、届次与最新全称是否一致'),
    (re.compile(r'(?:中央|国务院|省委|市委|县委|部|委|厅|局)[^，。；]{0,12}(?:会议|精神|部署|文件|指示)'),
     '上级机构与部署表述', '核对机构最新全称与表述口径，机构改革后同步更新'),
    (re.compile(r'(?:近年来|今年以来|截至目前|目前|迄今)[^，。；]{0,24}(?:取得|实现|完成|建成)'),
     '时点性成效表述', '核对统计口径与时间范围，与原始文件一致'),
]

H1_PAT = re.compile(r'^[一二三四五六七八九十]+、')
H2_PAT = re.compile(r'^（[一二三四五六七八九十]+）')
H3_PAT = re.compile(r'^\d+[\.．、]')
H4_PAT = re.compile(r'^（\d+）')

_CN_DIGIT = {'零': 0, '〇': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5,
             '六': 6, '七': 7, '八': 8, '九': 9}


def cn_to_int(s):
    """中文数字串转整数，支持 一~九十九（公文标题编号够用）。"""
    s = s.strip()
    if not s:
        return 0
    if s in _CN_DIGIT:
        return _CN_DIGIT[s]
    if '十' in s:
        a, _, b = s.partition('十')
        return (_CN_DIGIT.get(a, 1) if a else 1) * 10 + (_CN_DIGIT.get(b, 0) if b else 0)
    return 0


class Report:
    def __init__(self):
        self.items = []

    def add(self, level, category, msg, hint=''):
        self.items.append({'level': level, 'category': category, 'message': msg, 'hint': hint})

    def fail(self, category, msg, hint=''):
        self.add('FAIL', category, msg, hint)

    def warn(self, category, msg, hint=''):
        self.add('WARN', category, msg, hint)

    def ok(self, category, msg):
        self.add('PASS', category, msg)

    def manual(self, category, msg):
        self.add('MANUAL', category, msg, '人工核对并签字，脚本不判定')

    @property
    def fails(self):
        return [i for i in self.items if i['level'] == 'FAIL']

    @property
    def warns(self):
        return [i for i in self.items if i['level'] == 'WARN']


def cn_count(text):
    return len(re.findall(r'[\u4e00-\u9fff]', text))


def parse_md(md_text):
    """返回 (标题列表[(级别, 原始行)], 非空正文行列表)。"""
    heads, body = [], []
    for raw in md_text.splitlines():
        line = raw.strip()
        if not line:
            continue
        m = re.match(r'^(#{1,6})\s+(.*)$', line)
        if m:
            heads.append((len(m.group(1)), m.group(2).strip(), raw))
        else:
            body.append(line)
    return heads, body


def check_structure(md_text, report, doc_type):
    heads, body = parse_md(md_text)
    if not heads:
        report.fail('结构', '未识别到任何 Markdown 标题', '至少应有 # 总标题与 ## 一级标题')

    h1 = [t for lv, t, _ in heads if lv == 1]
    h2 = [t for lv, t, _ in heads if lv == 2]
    if len(h1) != 1:
        report.fail('结构', '总标题（# ）数量 = %d，应为 1' % len(h1))
    else:
        report.ok('结构', '总标题唯一')

    # 层级上限：全文最多到四级（#####），六级以上硬伤
    deep = [(lv, t) for lv, t, _ in heads if lv >= 6]
    if deep:
        report.fail('结构', '出现 %d 处五级及以上标题（######），超出全文四级上限' % len(deep), '退回 Step 4 重排')
    else:
        report.ok('结构', '标题层级未超四级')

    # 一级标题编号规范 + 连续性（"一、二、四"缺三须报错）
    bad_h2 = [t for t in h2 if not H1_PAT.match(t)]
    if h2 and bad_h2:
        report.fail('结构', '一级标题编号不规范：%s' % '；'.join(bad_h2[:3]), '应为"一、二、三、"')
    elif h2:
        nums = [cn_to_int(H1_PAT.match(t).group(0)[:-1]) for t in h2]
        labels = [H1_PAT.match(t).group(0)[:-1] for t in h2]
        breaks = [(h2[i], labels[i], i + 1) for i in range(len(nums)) if nums[i] != i + 1]
        if breaks:
            report.fail('结构', '一级标题序号不连续：%s（序号跳号或缺号）' %
                        '；'.join('%s 排第%d位却是"%s、"' % (t[:12], pos, label) for t, label, pos in breaks[:3]),
                        '应为从"一、"起连续编号，不跳号、不重号')
        else:
            report.ok('结构', '一级标题编号规范且连续（%d 个）' % len(h2))

    # 二级/三级/四级编号规范
    h3 = [t for lv, t, _ in heads if lv == 3]
    h4 = [t for lv, t, _ in heads if lv == 4]
    h5 = [t for lv, t, _ in heads if lv == 5]
    bad_h3 = [t for t in h3 if not H2_PAT.match(t)]
    bad_h4 = [t for t in h4 if not H3_PAT.match(t)]
    bad_h5 = [t for t in h5 if not H4_PAT.match(t)]
    for label, bad, fmt in [('二级', bad_h3, '（一）（二）'), ('三级', bad_h4, '1. 2.'), ('四级', bad_h5, '（1）（2）')]:
        if bad:
            report.warn('结构', '%s标题编号不规范：%s' % (label, '；'.join(bad[:3])), '应为 %s' % fmt)

    # 二级标题数量：每个一级标题下建议 3–6 个（工作开展情况块过少也提示）
    if h2:
        counts, cur = {}, None
        for raw in md_text.splitlines():
            s = raw.strip()
            m2 = re.match(r'^##\s+(.*)$', s)
            if m2:
                cur = m2.group(1).strip()
                counts[cur] = 0
            elif re.match(r'^###\s', s) and cur is not None:
                counts[cur] += 1
        over = [(t, c) for t, c in counts.items() if c > 6]
        under = [(t, c) for t, c in counts.items()
                 if 0 < c < 3 and any(k in t for k in ('开展情况', '履职', '工作完成情况'))]
        if over:
            report.warn('结构', '二级标题偏多：%s' % '；'.join('%s(%d个)' % (t[:14], c) for t, c in over),
                        '每个一级标题下建议 3–6 个，过多应合并同类或拆出一级标题')
        if under:
            report.warn('结构', '工作开展情况下二级标题偏少：%s' % '；'.join('%s(%d个)' % (t[:14], c) for t, c in under),
                        '建议 3–6 个；若内容确少可保留，但须确认必含清单已覆盖')

    # 标题级别跳跃（如 # 后直接 ###）
    prev = 0
    jumps = []
    for lv, t, _ in heads:
        if prev and lv > prev + 1:
            jumps.append('%s(跳 %d→%d)' % (t[:12], prev, lv))
        prev = lv
    if jumps:
        report.warn('结构', '标题级别跳跃：%s' % '；'.join(jumps[:3]))

    # 两套一级标题混用（红线相关，硬伤）
    work_set = {'工作开展情况', '履职情况', '工作完成情况'}
    score_set = {'工作成绩', '工作实绩'}
    has_work = any(any(k in t for k in work_set) for t in h2)
    has_score = any(any(k in t for k in score_set) for t in h2)
    if has_work and has_score:
        report.fail('结构', '疑似混用两套一级标题（同时出现"工作开展情况"类与"工作成绩"类）', '按 format-spec.md 路由表统一体例')
    else:
        report.ok('结构', '未发现两套一级标题混用')

    # 体例骨架核对
    if doc_type and doc_type in RATIO_REF and doc_type == '三段论':
        joined = '|'.join(h2)
        need = ['开展情况', '问题', '下一步']
        missing = [n for n in need if n not in joined]
        if missing:
            report.warn('体例', '三段论骨架疑似缺项：%s' % '、'.join(missing), '述职变体可用"履职情况"，个人总结可用"工作完成情况"')

    return heads, body


def check_redlines(md_text, body, report, forbid_words):
    # 待核/占位残留
    hits = [l for l in body if PENDING_PAT.search(l)]
    if hits:
        report.fail('红线', '正文残留待核/占位标记 %d 处：%s' % (len(hits), '；'.join(h[:40] for h in hits[:3])),
                    '未核机器数据不得写入正文；定稿前必须清零')
    else:
        report.ok('红线', '无待核/占位标记残留')

    # Step 5 素材编号标注（定稿须清除）
    tags = [l for l in body if MATERIAL_TAG_PAT.search(l)]
    if tags:
        report.fail('红线', '正文残留素材编号标注 %d 处：%s' % (len(tags), '；'.join(h[:40] for h in tags[:3])),
                    '定稿须清除 [材料A#001] 等中间标注，来源信息并入核验表归档')

    # 禁用表述扫描
    if forbid_words:
        bad = [(w, md_text.count(w)) for w in forbid_words if w and w in md_text]
        if bad:
            report.fail('红线', '命中禁用表述：%s' % '；'.join('%s×%d' % (w, n) for w, n in bad))
        else:
            report.ok('红线', '未命中禁用表述')

    # 数据 + 来源弱提示
    no_src = []
    for line in body:
        if NUM_PAT.search(line) and not SOURCE_HINT.search(line):
            no_src.append(line)
    if no_src:
        report.warn('数据', '%d 处数据未在同一句见到来源信号，请人工确认来源与口径' % len(no_src),
                    '例：%s' % no_src[0][:50])

    # 定性词分寸提示
    qual = sorted(set(QUALIFIER_PAT.findall(md_text)))
    if qual:
        report.warn('政治', '出现需人工核对分寸的定性词：%s' % '、'.join(qual[:12]),
                    '对照原始文件核对，不擅自加码或降调')

    # 空话套话密度
    cliche = CLICHE_PAT.findall(md_text)
    if len(cliche) >= 6:
        report.warn('语言', '套话出现 %d 次，密度偏高' % len(cliche), '删繁就简，挤出水分')

    # 篇幅
    n = cn_count(md_text)
    report.ok('篇幅', '中文字符数约 %d' % n)


def check_word_count(md_text, report, target, tol_pct):
    """字数核对：Step 0 锁定的目标字数 ± 容差，超界记 FAIL（最常见返工点）。"""
    if not target:
        return
    n = cn_count(md_text)
    lo = int(target * (1 - tol_pct / 100.0))
    hi = int(target * (1 + tol_pct / 100.0))
    if n < lo:
        report.fail('字数', '中文字符 %d，低于目标 %d 的下限 %d（容差 ±%g%%）' % (n, target, lo, tol_pct),
                    '内容不足，补足必含要点；若目标过高回 Step 0 重新确认')
    elif n > hi:
        report.fail('字数', '中文字符 %d，超过目标 %d 的上限 %d（容差 ±%g%%）' % (n, target, hi, tol_pct),
                    '删繁就简，压缩空话套话；若目标过低回 Step 0 重新确认')
    else:
        report.ok('字数', '中文字符 %d，在目标 %d ±%g%% 区间（%d–%d）' % (n, target, tol_pct, lo, hi))


def check_punctuation(md_text, report):
    """中文公文标点与数字格式：半角标点/重复标点/英文引号/不规范日期记 FAIL，其余 WARN。

    与 format-spec.md 第一节"标点与数字格式"对齐；只做可判定项，不判断文风优劣。
    """
    lines = md_text.splitlines()
    heads, _ = parse_md(md_text)

    def sample(pat):
        out = []
        for ln in lines:
            out.extend(m.group(0) for m in pat.finditer(ln))
        return out

    # 1. 中文语境半角标点（最常见退稿点）
    hits = sample(HALF_PUNCT_PAT)
    if hits:
        report.fail('标点', '中文语境出现半角标点 %d 处：%s' % (len(hits), '、'.join(hits[:6])),
                    '改用全角 ，（）；：；英文引号统一用中文引号“”')

    # 2. 重复标点
    hits = sample(REPEAT_PUNCT_PAT)
    if hits:
        report.fail('标点', '重复标点 %d 处：%s' % (len(hits), '、'.join(hits[:6])),
                    '同一标点只保留一个（省略号“……”与破折号“——”除外）')

    # 3. 英文引号（且已从政治"直接引用"信号中排除，不再误触发核对提示）
    hits = sample(HALF_QUOTE_PAT)
    if hits:
        report.fail('标点', '英文双引号 %d 处：%s' % (len(hits), '、'.join(hits[:4])),
                    '中文公文统一用“”')

    # 4. 日期与年份写法
    dates = sample(DOT_DATE_PAT) + sample(SHORT_YEAR_PAT)
    if dates:
        report.fail('数字格式', '不规范日期/年份 %d 处：%s' % (len(dates), '、'.join(dates[:6])),
                    '写成“2026年12月20日”全称，不用 2026.12.20 或 26年')

    # 5. 段末终止标点 / 一级标题末尾句号
    no_end = []
    for ln in lines:
        s = ln.strip()
        if not s or s.startswith('#'):
            continue
        body = re.sub(r'\*\*|\*|`', '', s).strip()
        if len(body) >= 8 and body[-1] not in '。！？”）》】…—；：':
            no_end.append(body[:36])
    if no_end:
        report.warn('标点', '%d 个正文段落末尾缺终止标点：%s' % (len(no_end), '；'.join(no_end[:3])),
                    '段末一般用句号；引号/括号结尾可保留')
    h1_titles = [t for lv, t, _ in heads if lv == 2]
    trailing = [t for t in h1_titles if t.rstrip().endswith('。')]
    if trailing:
        report.warn('标点', '一级标题末尾带句号：%s' % '；'.join(trailing[:3]),
                    '一级标题不加句号；二级标题“（一）……。”带句号是惯例')

    # 6. 省略号与破折号
    marks = sample(ELLIPSIS_PAT) + sample(DASH_PAT)
    if marks:
        report.warn('标点', '疑似半角省略号/破折号 %d 处：%s' % (len(marks), '、'.join(marks[:6])),
                    '省略号用“……”、破折号用“——”，不用 ... 或 --')

    # 7. 数字与单位、百分号空格
    spaces = sample(NUM_UNIT_SPACE_PAT) + sample(PCT_SPACE_PAT)
    if spaces:
        report.warn('数字格式', '数字与单位/百分号间有空格 %d 处：%s' % (len(spaces), '、'.join(spaces[:6])),
                    '公文中写“100项”“15%”，中间不留空格')


def check_political_signals(body, report):
    """政治风险信号扫描：只标"请回原文核对"，不判定政治表述对错。

    与 checklists.md 的政治性表述核对清单第 1 条呼应：AI 列清单、人核对签字。
    """
    hits = {}
    for line in body:
        for pat, name, hint in POLITICAL_SIGNALS:
            m = pat.search(line)
            if m:
                hits.setdefault(name, {'n': 0, 'sample': m.group(0)[:40], 'hint': hint})
                hits[name]['n'] += 1
    for name, info in hits.items():
        report.warn('政治信号', '发现 %d 处「%s」，请回原始文件核对（脚本不判定对错）' % (info['n'], name),
                    '%s；例：%s' % (info['hint'], info['sample']))


def check_ratio(md_text, report, doc_type):
    heads, _ = parse_md(md_text)
    h2_titles = [t for lv, t, _ in heads if lv == 2]
    if not h2_titles:
        return
    lines = md_text.splitlines()
    heads_idx = [i for i, l in enumerate(lines) if re.match(r'^##\s', l)]
    if not heads_idx:
        return
    total = cn_count(md_text)
    if total == 0:
        return
    # 按一级标题分块统计
    blocks = []
    starts = heads_idx + [len(lines)]
    for k in range(len(starts) - 1):
        seg = '\n'.join(lines[starts[k]:starts[k + 1]])
        blocks.append((h2_titles[k] if k < len(h2_titles) else '', cn_count(seg)))
    pre = cn_count('\n'.join(lines[:heads_idx[0]]))
    if pre > 0:
        blocks.insert(0, ('帽段', pre))
    ref = RATIO_REF.get(doc_type)
    if not ref:
        return
    detail = []
    for title, cnt in blocks:
        pct = round(cnt * 100.0 / total, 1)
        if '开展情况' in title or '履职' in title or '完成' in title:
            key = '开展情况'
        elif '问题' in title or '不足' in title:
            key = '问题' if doc_type == '三段论' else '不足'
        elif '下一步' in title or '打算' in title or '方向' in title:
            key = '下一步' if doc_type == '三段论' else '打算'
        elif '成绩' in title or '实绩' in title:
            key = '成绩'
        elif '体会' in title or '认识' in title:
            key = '体会'
        else:
            key = None
        if key and key in ref:
            detail.append('%s %s%%(参考%s%%)' % (key, pct, ref[key]))
    if detail:
        report.ok('篇幅配比', '；'.join(detail) + '（参考值，非硬线）')


def check_docx(docx_path, report):
    try:
        from docx import Document
        from docx.enum.text import WD_LINE_SPACING
        from docx.oxml.ns import qn
    except ImportError:
        report.warn('格式', '未安装 python-docx，跳过 DOCX 格式校验', '执行 <python> -m pip install python-docx')
        return
    try:
        doc = Document(docx_path)
    except Exception as e:
        report.fail('格式', 'DOCX 无法打开：%s' % e)
        return

    sec = doc.sections[0]
    # 标志位控制：有任一 FAIL 就不得再报"符合规范"（for...else 无 break 会误报）
    margin_bad = []
    for name, expected in MARGINS_CM.items():
        val = getattr(sec, '%s_margin' % name).cm
        if abs(val - expected) > MARGIN_TOL_CM:
            margin_bad.append('%s = %.2fcm（应 %.2fcm）' % (name, val, expected))
    if margin_bad:
        report.fail('格式', '页边距不符：%s' % '；'.join(margin_bad))
    else:
        report.ok('格式', '页边距符合规范（上3.7/下3.5/左2.8/右2.6cm）')

    # 行距固定 28 磅：区分"未显式设置"与"设置正确"，未设且样式未固定不得报 PASS
    bad_line, unset = [], 0
    try:
        normal_pf = doc.styles['Normal'].paragraph_format
        style_exact = (normal_pf.line_spacing is not None
                       and normal_pf.line_spacing_rule == WD_LINE_SPACING.EXACTLY
                       and abs(normal_pf.line_spacing.pt - LINE_PT) <= LINE_TOL_PT)
    except (AttributeError, TypeError):
        style_exact = False
    for p in doc.paragraphs:
        pf = p.paragraph_format
        if pf.line_spacing is None:
            unset += 1
            continue
        if pf.line_spacing_rule != WD_LINE_SPACING.EXACTLY:
            bad_line.append('非固定值')
        else:
            try:
                pt = pf.line_spacing.pt
                if abs(pt - LINE_PT) > LINE_TOL_PT:
                    bad_line.append('%.1f磅' % pt)
            except AttributeError:
                pass
    if bad_line:
        report.warn('格式', '%d 段行距异常（%s），规范固定 28 磅' % (len(bad_line), '、'.join(sorted(set(bad_line))[:3])))
    if unset and not style_exact:
        report.warn('格式', '%d 段未显式设置行距，实际继承默认（非固定 28 磅）' % unset,
                    '确认由 md2docx.py/converter.js 生成，或统一设置 Normal 样式行距')
    elif not bad_line:
        report.ok('格式', '行距固定 28 磅')

    # 奇偶页页码
    settings = doc.settings.element.xml
    if 'evenAndOddHeaders' in settings:
        report.ok('格式', '已启用奇偶页页眉页脚')
    else:
        report.warn('格式', '未启用奇偶页页眉页脚，页码可能无法居外侧')

    footers = [n for n in doc.part.package.parts if 'footer' in str(n.partname)]
    page_ok = False
    for part in footers:
        xml = part.blob.decode('utf-8', 'ignore')
        if 'PAGE' in xml:
            page_ok = True
            if '宋体' not in xml:
                report.warn('格式', '页码字体可能非宋体四号')
    if page_ok:
        report.ok('格式', '页脚含 PAGE 域（页码）')
    else:
        report.warn('格式', '未检测到页码域')


def manual_items(report):
    report.manual('人工待签', '政治表述正确性、最新提法是否与原始文件一致')
    report.manual('人工待签', '事实真实性、数据结论是否成立（A 类默认真实，B 类须核）')
    report.manual('人工待签', '成绩与问题是否自相矛盾、评价分寸是否恰当')
    report.manual('人工待签', '必含清单是否逐项覆盖、亮点与经验提炼质量（100 分表主观项）')
    report.manual('人工待签', '泄密与公开范围审查')


def render(report, as_json, md_path, docx_path):
    if as_json:
        out = {
            'markdown': str(md_path),
            'docx': str(docx_path) if docx_path else None,
            'summary': {'FAIL': len(report.fails), 'WARN': len(report.warns)},
            'items': report.items,
        }
        print(json.dumps(out, ensure_ascii=False, indent=2))
        return
    print('=' * 56)
    print('总结类公文校验报告：%s' % md_path)
    if docx_path:
        print('DOCX：%s' % docx_path)
    print('=' * 56)
    order = {'FAIL': 0, 'WARN': 1, 'MANUAL': 2, 'PASS': 3}
    for it in sorted(report.items, key=lambda x: order.get(x['level'], 9)):
        line = '[%s] %s｜%s' % (it['level'], it['category'], it['message'])
        if it['hint']:
            line += '\n        → %s' % it['hint']
        print(line)
    print('-' * 56)
    print('结论：FAIL %d 项，WARN %d 项。%s' % (
        len(report.fails), len(report.warns),
        '存在红线/硬伤，退回修改，不得定稿。' if report.fails else '无硬伤，可进入人工终核签字。'))


def main(argv=None):
    ap = argparse.ArgumentParser(description='总结类公文机器校验器（客观项）')
    ap.add_argument('markdown', help='定稿 Markdown 路径')
    ap.add_argument('--docx', help='可选：同时校验导出的 DOCX 格式')
    ap.add_argument('--json', action='store_true', help='以 JSON 输出')
    ap.add_argument('--forbid', default='', help='逗号分隔的禁用表述')
    ap.add_argument('--type', dest='doc_type', default='三段论', choices=list(RATIO_REF) + ['其他'],
                    help='体例，用于篇幅配比提示（默认三段论）')
    ap.add_argument('--words', type=int, default=0, help='Step 0 锁定的目标中文字数；配合 --tol 判定合规')
    ap.add_argument('--tol', type=float, default=5.0, help='字数允许偏差百分比（默认 5）')
    args = ap.parse_args(argv)

    md_path = Path(args.markdown)
    if not md_path.exists():
        print('错误：文件不存在：%s' % md_path, file=sys.stderr)
        return 2
    md_text = md_path.read_text(encoding='utf-8')

    report = Report()
    check_structure(md_text, report, args.doc_type)
    _, body = parse_md(md_text)
    check_redlines(md_text, body, report, [w.strip() for w in args.forbid.split(',') if w.strip()])
    check_word_count(md_text, report, args.words, args.tol)
    check_punctuation(md_text, report)
    check_political_signals(body, report)
    check_ratio(md_text, report, args.doc_type)
    if args.docx:
        check_docx(args.docx, report)
    manual_items(report)
    render(report, args.json, md_path, args.docx)
    return 1 if report.fails else 0


if __name__ == '__main__':
    sys.exit(main())
