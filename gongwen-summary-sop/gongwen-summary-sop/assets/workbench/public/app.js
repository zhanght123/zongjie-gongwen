const state = {
  tab: 'workbench',
  step: 0,
  doc: null,
  materials: [],
  documents: [],
  settings: null,
  markdown: '',
  outputs: {},
  preview: false,
  archiveSearch: '',
  materialSearch: '',
  materialScope: ''
};

const STEPS = [
  '立项与任务简报', '素材准备与归并', '深度复盘与提炼', '立意定向',
  '架构提纲', '初稿生成', '修改打磨', '定稿归档与复用'
];

const PROMPTS = {
  brief: `请作为公文写作项目经理，根据以下信息生成一份《总结类公文写作任务简报》。
【目标文件/总结对象】{target}
【必含内容清单】{required}
【字数要求】{words}
【上报单位】{report}
【类型】{type}
【时间范围】{range}
【受众与场景】{audience}
【截止时间】{deadline}
【明确禁止或慎用的表述】{ban}
输出要求：
1. 用表格列出任务字段；
2. 把必含内容清单整理成可勾选验收项；
3. 标出缺失或矛盾字段并追问；
4. 给出 3 条本类型最常见的失败风险；
5. 给出按必含清单逐项验收的口径。`,
  material: `请处理以下两批材料，生成分级素材池。
【必含内容清单】{required}
【A 类：用户/部门提供材料】
{a}
【B 类：你检索或补充的材料】
{b}
处理规则：
1. A 类材料默认真实，你只做结构化、归类和归并，不得质疑或改写其事实；
2. B 类材料必须逐条给出来源、时间、口径，数据标注“已核/待核”，未核数据不得用于初稿；
3. 对 A 类材料做重复检测：同一项工作合并为一条，保留所有原始出处；数据冲突列为“待人工确认”，不自行取舍；
4. 对照必含内容清单，把每条素材标为“纳入 / 参考 / 不采用”；
5. 卡片字段：编号｜来源等级｜提供部门/来源｜时间｜事项｜对应必含项｜类别｜关键数据｜核验状态｜可用于｜备注。
输出：分级素材池、归并映射表、范围过滤清单、缺口与冲突清单。`,
  review: `请基于以下“纳入池”素材卡片做深度复盘，输出“观点库”。
【纳入池素材卡片】{materials}
请按四步处理：
1. 找窍门：从亮点背后提炼推进办法、组织方式、保障要素；
2. 找规律：把散落的经验点连成规律线，说明适用边界；
3. 找路径：把典型案例转成可复制的流程、尺度、注意事项；
4. 找问题：对标要求、对照目标、对比先进，列出差距与原因。
每条观点输出：观点句｜支撑证据编号｜来源等级｜可推广条件｜风险提示。最后列出成绩与问题互相矛盾的地方，并确认没有使用未核机器数据。`,
  theme: `请基于以下信息，生成 3 版总结主旨句，并说明取舍理由。
【年度主线/上级要求】{target}
【本单位主责主业】{required}
【受众与场景】{audience}
【最想让人记住的 3 件事】{materials}
【今年与去年最大的不同】{range}
输出：
1. 三版主旨句，每句不超过 60 字；
2. 每版对应一种结构与详略方案；
3. 推荐一版并说明“不变”与“变”分别是什么；
4. 列出 3 条应当弱化的内容。`,
  outline: `请基于已确认的主旨句和观点库，生成 2 套总结提纲。
【主旨句】{theme}
【观点库】{review}
【总结类型】{type}
【字数要求】{words}
每套提纲输出：
1. 一级标题与二级标题；
2. 每个一级标题下的中心句；
3. 每个部分对应的素材卡片编号；
4. 篇幅百分比建议；
5. 该结构的适用理由与风险。
最后给出推荐方案，并检查标题之间是否交叉、是否罩得住内容。`,
  draft: `请按以下提纲起草总结初稿，使用 Markdown 标记（# 标题，## 一级标题，### 二级标题，- 列表）。
【主旨句】{theme}
【审定提纲】{outline}
【纳入池素材卡片编号与内容】{materials}
【字数要求】{words}
【语言要求】朴实、准确、有少量金句；避免空话套话；程度副词慎用。
写作规则：
1. 严格按照提纲层级，每段先写中心句；
2. 成绩段用“中心句+做法+数据/事例+效果/对比”；
3. 经验段用“论断+是什么/为什么/怎么干/干成什么样”；
4. 问题段写现象、原因、影响、改进指向；
5. 打算段写目标、举措、责任、时限或指标；
6. 只使用“纳入池”素材；用户材料照实使用，机器补充材料仅使用已核数据，未核数据不得写入；
7. 凡数据、时间、人名、事件请用括号标注来源卡片编号与来源等级，无法确认的标注“待核”。
请一次性写出完整初稿。`,
  polish: `请对以下总结初稿执行“四维度审稿”。
【初稿】
{draft}
检查维度：
1. 高度：政治站位、理论高度与战略高度；
2. 力度：思想力量、事实可信度、问题担当；
3. 精度：空话套话、重复表述、程度副词、数字口径；
4. 认同度：是否回应受众关切，是否需要征求意见。
同时输出：成绩与问题矛盾清单；标题与内容不匹配清单；观点与证据不匹配清单；未核机器数据或 A/B 来源混用未标注清单；建议删除的冗余段落；按 100 分制评分与扣分理由。`
};

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2200);
}

async function api(method, url, body) {
  const opt = { method, headers: {} };
  if (body !== undefined) {
    opt.headers['Content-Type'] = 'application/json';
    opt.body = JSON.stringify(body);
  }
  const res = await fetch(url, opt);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || ('请求失败：' + res.status));
  return data;
}

function docMeta() {
  return state.doc || {};
}

function ctx() {
  const d = docMeta();
  const inc = state.materials.filter(m => m.scope === 'included');
  return {
    target: d.target_file || '', required: d.required_items || '', words: d.word_limit || '',
    report: d.report_unit || '', type: d.doc_type || '', range: d.time_range || '',
    audience: d.audience || '', deadline: d.deadline || '', ban: d.ban_text || '',
    materials: inc.map(m => `【${m.id}｜${m.source_level}类｜${m.source_name}｜${m.item}】${m.content || m.item}（数据：${m.key_data || '无'}；核验：${m.verify_status || '未标注'}）`).join('\n'),
    theme: state.outputs[3] || '', review: state.outputs[2] || '', outline: state.outputs[4] || '',
    draft: state.markdown || ''
  };
}

function fill(tpl) {
  const c = ctx();
  return tpl.replace(/\{(\w+)\}/g, (_, k) => c[k] || '');
}

async function callAI(key, outId) {
  const out = $(outId);
  if (out) out.textContent = 'AI 正在生成，请稍候……';
  try {
    const res = await api('POST', '/api/llm/chat', {
      messages: [
        { role: 'system', content: '你是资深机关公文写作专家，严格遵守用户给定的材料真实性与来源分级规则。' },
        { role: 'user', content: fill(PROMPTS[key]) }
      ],
      temperature: 0.7,
      max_tokens: 5000
    });
    state.outputs[outId] = res.content;
    if (out) out.textContent = res.content;
    toast('已生成，来自 ' + res.provider + ' / ' + res.model);
  } catch (e) {
    if (out) out.textContent = '生成失败：' + e.message;
    toast('生成失败：' + e.message);
  }
}

function renderTabs() {
  $('tabs').querySelectorAll('.tab').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === state.tab);
    b.onclick = () => { state.tab = b.dataset.tab; render(); };
  });
}

function renderSide() {
  if (state.tab !== 'workbench') {
    $('side').innerHTML = '<div class="side-title">当前文档</div><div class="note">' + (state.doc ? esc(state.doc.title) : '尚未创建草稿') + '</div>';
    return;
  }
  $('side').innerHTML = '<div class="side-title">写作流程</div>' + STEPS.map((s, i) =>
    '<button class="step ' + (i === state.step ? 'active' : '') + '" data-i="' + i + '"><span class="n">' + i + '</span><span>' + s + '</span></button>'
  ).join('');
  $('side').querySelectorAll('.step').forEach(b => b.onclick = () => {
    state.step = Number(b.dataset.i);
    render();
  });
}

function materialFormHtml(m = {}) {
  const sel = (id, options, cur) => '<select id="' + id + '">' + options.map(o => {
    const v = Array.isArray(o) ? o[0] : o;
    const label = Array.isArray(o) ? o[1] : o;
    return '<option value="' + esc(v) + '" ' + (String(cur) === String(v) ? 'selected' : '') + '>' + esc(label) + '</option>';
  }).join('') + '</select>';
  return `
  <div class="grid3">
    <label class="f">来源等级${sel('m-level', [['A','A 类 用户/部门提供（默认真实）'],['B','B 类 AI 检索补充（须核验）']], m.source_level || 'A')}</label>
    <label class="f">提供部门/来源<input id="m-source" value="${esc(m.source_name || '')}" placeholder="如 办公室 / 公开报道"></label>
    <label class="f">时间<input id="m-time" value="${esc(m.item_time || '')}" placeholder="如 2026-03"></label>
    <label class="f">事项<input id="m-item" value="${esc(m.item || '')}" placeholder="如 优化批示件办理"></label>
    <label class="f">对应必含项<input id="m-required" value="${esc(m.required_item || '')}" placeholder="清单中的哪一项"></label>
    <label class="f">类别${sel('m-category', ['亮点做法','经验体会','存在问题','关键数据','上级指示','群众反馈','下一步依据'], m.category)}</label>
    <label class="f">关键数据<input id="m-data" value="${esc(m.key_data || '')}" placeholder="如 办理时长缩短 30%"></label>
    <label class="f">核验状态${sel('m-verify', [['not_needed','A类无需质疑'],['verified','已核'],['pending','待核']], m.verify_status)}</label>
    <label class="f">用途${sel('m-usable', ['成绩','问题','经验','打算','背景'], m.usable_for)}</label>
    <label class="f">范围${sel('m-scope', [['included','纳入'],['reference','参考'],['excluded','不采用']], m.scope || 'included')}</label>
  </div>
  <label class="f" style="margin-top:12px">素材正文<textarea id="m-content" placeholder="事实、做法、数据、出处等">${esc(m.content || '')}</textarea></label>
  ${m.id ? '<input type="hidden" id="m-id" value="' + m.id + '">' : ''}`;
}

function collectMaterial() {
  return {
    id: $('m-id') ? Number($('m-id').value) : undefined,
    document_id: state.doc ? state.doc.id : null,
    source_level: $('m-level').value,
    source_name: $('m-source').value,
    item_time: $('m-time').value,
    item: $('m-item').value,
    required_item: $('m-required').value,
    category: $('m-category').value,
    key_data: $('m-data').value,
    verify_status: $('m-verify').value,
    usable_for: $('m-usable').value,
    scope: $('m-scope').value,
    content: $('m-content').value
  };
}

async function saveMaterialFromForm() {
  const m = collectMaterial();
  if (!m.item && !m.content) return toast('请至少填写事项或正文');
  await api('POST', '/api/materials', m);
  await loadMaterials();
  toast('素材已保存');
  render();
}

async function loadMaterials() {
  state.materials = await api('GET', '/api/materials?search=' + encodeURIComponent(state.materialSearch) + '&scope=' + encodeURIComponent(state.materialScope));
}

function materialsTableHtml(rows, compact = false) {
  if (!rows.length) return '<div class="note">暂无素材</div>';
  return '<table><thead><tr><th>ID</th><th>等级</th><th>事项</th><th>对应必含项</th><th>类别</th><th>数据/核验</th><th>范围</th>' + (compact ? '' : '<th>操作</th>') + '</tr></thead><tbody>' +
    rows.map(m => '<tr><td>' + m.id + '</td><td><span class="badge ' + (m.source_level === 'A' ? 'a' : 'b') + '">' + m.source_level + ' 类</span></td><td>' + esc(m.item || m.content.slice(0, 30)) + '<div class="note">' + esc(m.source_name) + '</div></td><td>' + esc(m.required_item) + '</td><td>' + esc(m.category) + '</td><td>' + esc(m.key_data || '—') + '<div class="note">' + esc(m.verify_status) + '</div></td><td>' + esc(m.scope) + '</td>' + (compact ? '' : '<td><button class="btn secondary" data-edit="' + m.id + '">编辑</button> <button class="btn danger" data-del="' + m.id + '">删除</button></td>') + '</tr>').join('') + '</tbody></table>';
}

function bindMaterialTable() {
  document.querySelectorAll('[data-edit]').forEach(b => b.onclick = async () => {
    const m = state.materials.find(x => x.id === Number(b.dataset.edit));
    const panel = $('material-form');
    if (panel) {
      panel.innerHTML = materialFormHtml(m);
      panel.scrollIntoView({ behavior: 'smooth' });
    }
  });
  document.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    if (!confirm('确认删除这条素材？')) return;
    await api('DELETE', '/api/materials/' + b.dataset.del);
    await loadMaterials();
    toast('已删除');
    render();
  });
}

function renderWorkbench() {
  const i = state.step;
  let body = '';

  if (i === 0) {
    const d = docMeta();
    body = `
    <div class="card"><span class="badge">步骤 0</span><h2>立项与任务简报</h2><p class="sub">先锁定目标文件、必含内容清单、字数与上报单位，再动笔。</p>
      <div class="grid3">
        <label class="f">目标文件/总结对象<input id="d-target" value="${esc(d.target_file || '')}" placeholder="如 xx行动方案 / 2026年度工作总结"></label>
        <label class="f">草稿标题<input id="d-title" value="${esc(d.title || '')}" placeholder="如 2026年度工作总结"></label>
        <label class="f">总结类型<select id="d-type">${['年度全面总结','专项总结','述职报告','经验材料','半年/年中总结','个人总结'].map(x=>'<option '+(d.doc_type===x?'selected':'')+'>'+x+'</option>').join('')}</select></label>
        <label class="f">上报单位<input id="d-report" value="${esc(d.report_unit || '')}" placeholder="如 报送省委办公厅"></label>
        <label class="f">字数要求<input id="d-words" value="${esc(d.word_limit || '')}" placeholder="如 5000 字"></label>
        <label class="f">时间范围<input id="d-range" value="${esc(d.time_range || '')}" placeholder="如 2026 年度"></label>
        <label class="f">受众与场景<input id="d-audience" value="${esc(d.audience || '')}" placeholder="如 上级汇报 / 会议交流"></label>
        <label class="f">截止时间<input id="d-deadline" value="${esc(d.deadline || '')}" placeholder="如 2026-12-20"></label>
      </div>
      <label class="f" style="margin-top:12px">必含内容清单（一行一项）<textarea id="d-required" placeholder="一行一个子项或具体工作">${esc(d.required_items || '')}</textarea></label>
      <label class="f" style="margin-top:12px">禁用或慎用表述<textarea id="d-ban">${esc(d.ban_text || '')}</textarea></label>
      <div class="bar"><button class="btn" id="save-doc">保存为当前草稿</button><button class="btn secondary" id="ai-brief">AI 生成任务简报</button></div>
      <h3>本步产出</h3><div class="out" id="out-brief">${esc(state.outputs['out-brief'] || '点击上方按钮生成。')}</div>
    </div>`;
  }

  if (i === 1) {
    const inc = state.materials.filter(m => m.scope === 'included').length;
    body = `
    <div class="card"><span class="badge">步骤 1</span><h2>素材准备与归并</h2><p class="sub">A 类用户材料默认真实；B 类机器材料必须核验数据、标注来源。当前纳入 ${inc} 条，共 ${state.materials.length} 条。</p>
      <div class="grid2">
        <label class="f">A 类：用户/部门提供材料（粘贴）${'<textarea id="txt-a" placeholder="原文粘贴，可注明部门"></textarea>'}</label>
        <label class="f">B 类：AI 检索或补充材料（粘贴，可留空）${'<textarea id="txt-b" placeholder="必须带来源、时间、口径"></textarea>'}</label>
      </div>
      <div class="bar"><button class="btn secondary" id="ai-material">AI 整理并归并素材</button><button class="btn secondary" id="reuse-open">从档案库复用素材</button></div>
      <div id="reuse-panel" class="box hidden" style="margin-top:12px"></div>
      <h3>本步产出</h3><div class="out" id="out-material">${esc(state.outputs['out-material'] || '点击上方按钮生成。')}</div>
      <h3>新增素材卡片</h3><div id="material-form" class="box">${materialFormHtml()}</div>
      <div class="bar"><button class="btn" id="save-material">保存素材</button></div>
      <h3>当前素材池</h3>
      <div class="bar"><input id="mat-search" style="width:220px" placeholder="搜索素材" value="${esc(state.materialSearch)}"><select id="mat-scope" style="width:140px"><option value="">全部范围</option><option value="included" ${state.materialScope==='included'?'selected':''}>纳入</option><option value="reference" ${state.materialScope==='reference'?'selected':''}>参考</option><option value="excluded" ${state.materialScope==='excluded'?'selected':''}>不采用</option></select><button class="btn secondary" id="mat-filter">筛选</button></div>
      ${materialsTableHtml(state.materials)}
    </div>`;
  }

  if ([2,3,4,6].includes(i)) {
    const map = {
      2: ['深度复盘与提炼','ai-review','out-review','review','只用纳入池素材，找窍门、找规律、找路径、找问题。'],
      3: ['立意定向','ai-theme','out-theme','theme','确定一句话主旨、总基调和详略取舍。'],
      4: ['架构提纲','ai-outline','out-outline','outline','生成两套提纲并检查标题是否交叉。'],
      6: ['修改打磨','ai-polish','out-polish','polish','按高度、力度、精度、认同度审稿。']
    };
    const [title, btn, out, key, desc] = map[i];
    body = `
    <div class="card"><span class="badge">步骤 ${i}</span><h2>${title}</h2><p class="sub">${desc}</p>
      <div class="bar"><button class="btn secondary" id="${btn}">AI 协助本步</button>${i===4?'<button class="btn secondary" id="outline-to-editor">把提纲放入编辑器</button>':''}</div>
      <h3>本步产出</h3><div class="out" id="${out}">${esc(state.outputs[out] || '点击上方按钮生成。')}</div>
      ${i===6?'<div class="note" style="margin-top:10px">审稿建议请人工判断后修改正文，AI 不直接覆盖成稿。</div>':''}
    </div>`;
  }

  if (i === 5) {
    body = `
    <div class="card"><span class="badge">步骤 5</span><h2>初稿生成</h2><p class="sub">使用 Markdown 标记写作；导出时自动转换为带公文格式的 Word 文档。</p>
      <div class="bar"><button class="btn secondary" id="ai-draft">AI 生成初稿</button><button class="btn secondary" id="preview-toggle">切换预览</button><button class="btn secondary" id="save-editor">保存草稿</button><button class="btn teal" id="export-docx">导出 DOCX</button></div>
      <div class="grid2" style="margin-top:14px">
        <div><h3>Markdown 编辑器</h3><textarea id="editor" style="min-height:520px;font-family:ui-monospace,Menlo,Consolas,monospace" placeholder="# 标题\n\n## 一、主要工作\n\n正文……">${esc(state.markdown)}</textarea></div>
        <div><h3>预览</h3><div class="preview" id="preview">${state.preview ? mdToHtml(state.markdown) : '<div class="note">点击“切换预览”查看排版效果。</div>'}</div></div>
      </div>
    </div>`;
  }

  if (i === 7) {
    const v = state.doc ? state.doc.version || 1 : 0;
    body = `
    <div class="card"><span class="badge">步骤 7</span><h2>定稿归档与复用</h2><p class="sub">保存当前版本、导出 Word，并把材料留在素材库供下次复用。</p>
      <div class="grid3">
        <div class="box"><div class="lb">当前草稿</div><p>${state.doc ? esc(state.doc.title) + '（V' + v + '）' : '尚未保存'}</p></div>
        <div class="box"><div class="lb">纳入素材</div><p>${state.materials.filter(m=>m.scope==='included').length} 条</p></div>
        <div class="box"><div class="lb">正文字数</div><p>${state.markdown.replace(/\s/g,'').length} 字</p></div>
      </div>
      <div class="bar"><button class="btn" id="final-save">保存定稿版本</button><button class="btn teal" id="final-export">导出 DOCX</button><button class="btn secondary" id="final-template">设为模板</button></div>
      <h3>版本记录</h3><div class="out">${state.doc && state.doc.versions ? state.doc.versions.map(v=>'V'+v.version+' · '+v.created_at+' · '+esc(v.note||'')).join('\n') : '保存后显示版本记录。'}</div>
    </div>`;
  }

  $('main').innerHTML = body;
  bindWorkbench();
}

function mdToHtml(md) {
  const lines = String(md || '').split('\n');
  let html = '', para = '';
  const flush = () => { if (para) { html += '<p>' + inlineMd(para) + '</p>'; para = ''; } };
  for (const line of lines) {
    const t = line.trim();
    if (!t) { flush(); continue; }
    if (/^#\s+/.test(t)) { flush(); html += '<h1>' + inlineMd(t.replace(/^#\s+/,'')) + '</h1>'; }
    else if (/^##\s+/.test(t)) { flush(); html += '<h2>' + inlineMd(t.replace(/^##\s+/,'')) + '</h2>'; }
    else if (/^###\s+/.test(t)) { flush(); html += '<h3>' + inlineMd(t.replace(/^###\s+/,'')) + '</h3>'; }
    else if (/^[-*]\s+/.test(t)) { flush(); html += '<p style="text-indent:0;padding-left:1em">· ' + inlineMd(t.replace(/^[-*]\s+/,'')) + '</p>'; }
    else { para += (para ? ' ' : '') + t; }
  }
  flush();
  return html;
}

function inlineMd(s) {
  return esc(s).replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>').replace(/\*(.+?)\*/g,'<em>$1</em>');
}

function syncEditor() {
  const ed = $('editor');
  if (ed) state.markdown = ed.value;
}

function collectDocForm() {
  const get = id => $(id) ? $(id).value : undefined;
  return {
    id: state.doc ? state.doc.id : undefined,
    title: get('d-title') || (state.doc && state.doc.title) || '未命名总结',
    doc_type: get('d-type') || (state.doc && state.doc.doc_type) || '',
    target_file: get('d-target') || (state.doc && state.doc.target_file) || '',
    report_unit: get('d-report') || (state.doc && state.doc.report_unit) || '',
    word_limit: get('d-words') || (state.doc && state.doc.word_limit) || '',
    time_range: get('d-range') || (state.doc && state.doc.time_range) || '',
    audience: get('d-audience') || (state.doc && state.doc.audience) || '',
    deadline: get('d-deadline') || (state.doc && state.doc.deadline) || '',
    required_items: get('d-required') || (state.doc && state.doc.required_items) || '',
    ban_text: get('d-ban') || (state.doc && state.doc.ban_text) || '',
    outline: state.outputs['out-outline'] || (state.doc && state.doc.outline) || '',
    markdown: state.markdown || (state.doc && state.doc.markdown) || ''
  };
}

async function saveDoc(status, note) {
  syncEditor();
  const d = collectDocForm();
  d.status = status || 'draft';
  d.note = note || '';
  const res = await api('POST', '/api/documents', d);
  state.doc = res.document;
  localStorage.setItem('gsw-doc-id', state.doc.id);
  await loadDocuments();
  return state.doc;
}

async function exportDocx() {
  syncEditor();
  if (!state.markdown.trim()) return toast('正文为空，无法导出');
  try {
    const res = await api('POST', '/api/convert', {
      title: state.doc?.title || '工作总结',
      markdown: state.markdown,
      author: state.doc?.report_unit || ''
    });
    window.open(res.url, '_blank');
    toast('DOCX 已生成');
  } catch (e) { toast('导出失败：' + e.message); }
}

function bindWorkbench() {
  const i = state.step;
  if (i === 0) {
    $('save-doc').onclick = async () => { await saveDoc('draft', '立项'); toast('草稿已保存'); render(); };
    $('ai-brief').onclick = () => callAI('brief', 'out-brief');
  }
  if (i === 1) {
    $('ai-material').onclick = () => callAI('material', 'out-material');
    $('save-material').onclick = saveMaterialFromForm;
    $('mat-filter').onclick = async () => {
      state.materialSearch = $('mat-search').value;
      state.materialScope = $('mat-scope').value;
      await loadMaterials(); render();
    };
    $('reuse-open').onclick = () => {
      const p = $('reuse-panel');
      p.classList.toggle('hidden');
      if (!p.classList.contains('hidden')) {
        p.innerHTML = '<div class="note">选择一条归档素材，复用其字段到上方表单。</div><select id="reuse-select">' +
          state.materials.map(m => '<option value="' + m.id + '">#' + m.id + ' ' + esc(m.item || m.content.slice(0,24)) + '</option>').join('') +
          '</select><div class="bar"><button class="btn secondary" id="reuse-do">复用</button></div>';
        $('reuse-do').onclick = () => {
          const m = state.materials.find(x => x.id === Number($('reuse-select').value));
          $('material-form').innerHTML = materialFormHtml(m);
          p.classList.add('hidden');
          toast('已填入表单');
        };
      }
    };
    bindMaterialTable();
  }
  if ([2,3,4,6].includes(i)) {
    const btnMap = {2:['ai-review','out-review'],3:['ai-theme','out-theme'],4:['ai-outline','out-outline'],6:['ai-polish','out-polish']};
    const keyMap = {2:'review',3:'theme',4:'outline',6:'polish'};
    $(btnMap[i][0]).onclick = () => callAI(keyMap[i], btnMap[i][1]);
    if (i === 4 && $('outline-to-editor')) $('outline-to-editor').onclick = () => {
      syncEditor();
      state.markdown = (state.markdown || '') + '\n\n' + (state.outputs['out-outline'] || '');
      state.step = 5; render();
    };
  }
  if (i === 5) {
    $('editor').oninput = () => { state.markdown = $('editor').value; };
    $('ai-draft').onclick = async () => {
      await callAI('draft', 'out-brief');
      state.markdown = state.outputs['out-brief'] || state.markdown;
      $('editor').value = state.markdown;
      if (state.preview) $('preview').innerHTML = mdToHtml(state.markdown);
      toast('初稿已写入编辑器');
    };
    $('preview-toggle').onclick = () => {
      syncEditor(); state.preview = !state.preview;
      $('preview').innerHTML = state.preview ? mdToHtml(state.markdown) : '<div class="note">点击“切换预览”查看排版效果。</div>';
    };
    $('save-editor').onclick = async () => { await saveDoc('draft', '初稿更新'); toast('已保存'); render(); };
    $('export-docx').onclick = exportDocx;
  }
  if (i === 7) {
    $('final-save').onclick = async () => { await saveDoc('final', '定稿'); toast('定稿已归档'); render(); };
    $('final-export').onclick = exportDocx;
    $('final-template').onclick = async () => {
      await saveDoc(state.doc?.status || 'draft', '设为模板');
      await api('PUT', '/api/documents/' + state.doc.id, { ...state.doc, is_template: 1 });
      await loadDocuments(); toast('已加入模板库');
    };
  }
}

function renderMaterials() {
  $('main').innerHTML = `
  <div class="card"><h2>素材库</h2><p class="sub">所有归档素材都在这里，可按事项、来源、数据搜索，供后续总结复用。</p>
    <div class="bar"><input id="ms-search" style="width:260px" placeholder="搜索事项、来源、数据" value="${esc(state.materialSearch)}"><select id="ms-scope" style="width:140px"><option value="">全部范围</option><option value="included" ${state.materialScope==='included'?'selected':''}>纳入</option><option value="reference" ${state.materialScope==='reference'?'selected':''}>参考</option><option value="excluded" ${state.materialScope==='excluded'?'selected':''}>不采用</option></select><button class="btn secondary" id="ms-filter">筛选</button><button class="btn" id="ms-new">新建素材</button></div>
    <div id="ms-form" class="box hidden" style="margin-top:14px">${materialFormHtml()}<div class="bar"><button class="btn" id="ms-save">保存</button></div></div>
    <h3>素材列表</h3>${materialsTableHtml(state.materials)}
  </div>`;
  $('ms-filter').onclick = async () => { state.materialSearch=$('ms-search').value; state.materialScope=$('ms-scope').value; await loadMaterials(); render(); };
  $('ms-new').onclick = () => $('ms-form').classList.toggle('hidden');
  $('ms-save').onclick = saveMaterialFromForm;
  bindMaterialTable();
}

function renderArchive() {
  const rows = state.documents;
  $('main').innerHTML = `
  <div class="card"><h2>档案库</h2><p class="sub">写好的材料按版本留档，可查询、导出、复用为模板。</p>
    <div class="bar"><input id="ar-search" style="width:280px" placeholder="搜索标题、目标文件、上报单位" value="${esc(state.archiveSearch)}"><button class="btn secondary" id="ar-filter">搜索</button></div>
    <h3>归档文档</h3>
    ${rows.length ? '<table><thead><tr><th>标题</th><th>目标文件</th><th>上报单位</th><th>版本</th><th>更新时间</th><th>操作</th></tr></thead><tbody>' + rows.map(d => '<tr><td>'+esc(d.title)+'</td><td>'+esc(d.target_file)+'</td><td>'+esc(d.report_unit)+'</td><td>V'+d.version+'</td><td>'+esc(d.updated_at.slice(0,16).replace('T',' '))+'</td><td><button class="btn secondary" data-view="'+d.id+'">查看</button> <button class="btn secondary" data-load="'+d.id+'">载入</button> <button class="btn secondary" data-exp="'+d.id+'">导出</button> <button class="btn danger" data-del-doc="'+d.id+'">删除</button></td></tr>').join('') + '</tbody></table>' : '<div class="note">暂无归档材料</div>'}
    <div id="ar-detail" class="out hidden" style="margin-top:14px"></div>
  </div>`;
  $('ar-filter').onclick = async () => { state.archiveSearch=$('ar-search').value; await loadDocuments(); render(); };
  document.querySelectorAll('[data-view]').forEach(b => b.onclick = async () => {
    const d = await api('GET', '/api/documents/' + b.dataset.view);
    const p = $('ar-detail');
    p.classList.remove('hidden');
    p.textContent = '标题：'+d.title+'\n目标文件：'+d.target_file+'\n上报单位：'+d.report_unit+'\n必含清单：'+d.required_items+'\n\n'+d.markdown;
  });
  document.querySelectorAll('[data-load]').forEach(b => b.onclick = async () => {
    const d = await api('GET', '/api/documents/' + b.dataset.load);
    state.doc = d; state.markdown = d.markdown || '';
    localStorage.setItem('gsw-doc-id', d.id);
    state.tab='workbench'; state.step=5; render(); toast('已载入编辑器');
  });
  document.querySelectorAll('[data-exp]').forEach(b => b.onclick = async () => {
    const d = await api('GET', '/api/documents/' + b.dataset.exp);
    const res = await api('POST','/api/convert',{title:d.title,markdown:d.markdown,author:d.report_unit});
    window.open(res.url,'_blank');
  });
  document.querySelectorAll('[data-del-doc]').forEach(b => b.onclick = async () => {
    if (!confirm('确认删除该归档文档及其素材关联？')) return;
    await api('DELETE','/api/documents/'+b.dataset.delDoc);
    await loadDocuments(); await loadMaterials(); render(); toast('已删除');
  });
}

function renderTemplates() {
  const rows = state.documents.filter(d => d.is_template);
  $('main').innerHTML = `
  <div class="card"><h2>模板库</h2><p class="sub">偶尔需要整篇复用时，把归档文档设为模板，这里可一键载入。</p>
    ${rows.length ? '<table><thead><tr><th>模板标题</th><th>类型</th><th>版本</th><th>操作</th></tr></thead><tbody>'+rows.map(d=>'<tr><td>'+esc(d.title)+'</td><td>'+esc(d.doc_type)+'</td><td>V'+d.version+'</td><td><button class="btn" data-tpl="'+d.id+'">用作模板</button></td></tr>').join('')+'</tbody></table>' : '<div class="note">暂无模板，可在档案库或步骤 7 中把文档设为模板。</div>'}
  </div>`;
  document.querySelectorAll('[data-tpl]').forEach(b => b.onclick = async () => {
    const d = await api('GET','/api/documents/'+b.dataset.tpl);
    state.doc = null; state.markdown = d.markdown || ''; state.tab='workbench'; state.step=5; render();
    toast('模板已载入，请另存为新文档');
  });
}

function renderSettings() {
  const s = state.settings || { providers: [], logs: [] };
  $('main').innerHTML = `
  <div class="card"><h2>API 设置</h2><p class="sub">支持多供应商切换。密钥只保存在本机 data.db，请勿外传。</p>
    ${s.providers.map(p => `
      <div class="box" style="margin-bottom:12px">
        <div class="grid3">
          <label class="f">名称<input class="p-name" value="${esc(p.name)}"></label>
          <label class="f">Base URL<input class="p-url" value="${esc(p.base_url)}" placeholder="https://api.example.com/v1"></label>
          <label class="f">模型<input class="p-model" value="${esc(p.model)}"></label>
          <label class="f">API Key<input class="p-key" type="password" value="${esc(p.api_key)}" placeholder="留空表示未配置"></label>
          <label class="f">启用<select class="p-enabled"><option value="1" ${p.enabled?'selected':''}>是</option><option value="0" ${!p.enabled?'selected':''}>否</option></select></label>
          <label class="f">默认<select class="p-default"><option value="1" ${p.is_default?'selected':''}>是</option><option value="0" ${!p.is_default?'selected':''}>否</option></select></label>
        </div>
        <div class="bar"><button class="btn secondary" data-save-p="${p.id}">保存</button><button class="btn secondary" data-def-p="${p.id}">设为默认</button><button class="btn danger" data-del-p="${p.id}">删除</button></div>
      </div>`).join('')}
    <h3>调用日志</h3><div class="out">${(s.logs||[]).map(l=>`${l.created_at.slice(0,16).replace('T',' ')} · ${esc(l.provider)} · ${l.model} · ${l.ok?'成功':'失败'} ${esc(l.error||'')}`).join('\n') || '暂无调用记录'}</div>
  </div>`;
  document.querySelectorAll('[data-save-p]').forEach(b => b.onclick = async () => {
    const box = b.closest('.box');
    const id = Number(b.dataset.saveP);
    await api('POST','/api/providers',{
      id,
      name: box.querySelector('.p-name').value,
      base_url: box.querySelector('.p-url').value,
      model: box.querySelector('.p-model').value,
      api_key: box.querySelector('.p-key').value,
      enabled: box.querySelector('.p-enabled').value === '1',
      is_default: box.querySelector('.p-default').value === '1'
    });
    await loadSettings(); render(); toast('已保存');
  });
  document.querySelectorAll('[data-def-p]').forEach(b => b.onclick = async () => {
    await api('POST','/api/providers/'+b.dataset.defP+'/default',{});
    await loadSettings(); render(); toast('已设为默认');
  });
  document.querySelectorAll('[data-del-p]').forEach(b => b.onclick = async () => {
    if (!confirm('确认删除该供应商配置？')) return;
    await api('DELETE','/api/providers/'+b.dataset.delP);
    await loadSettings(); render(); toast('已删除');
  });
}

async function loadDocuments() {
  state.documents = await api('GET', '/api/documents?search=' + encodeURIComponent(state.archiveSearch));
}

async function loadSettings() {
  const settings = await api('GET', '/api/settings');
  const logs = await api('GET', '/api/logs');
  state.settings = { ...settings, logs };
}

function render() {
  renderTabs();
  renderSide();
  if (state.tab === 'workbench') renderWorkbench();
  else if (state.tab === 'materials') renderMaterials();
  else if (state.tab === 'archive') renderArchive();
  else if (state.tab === 'templates') renderTemplates();
  else renderSettings();
}

async function boot() {
  await Promise.all([loadMaterials(), loadDocuments(), loadSettings()]);
  const last = localStorage.getItem('gsw-doc-id');
  if (last) {
    try { state.doc = await api('GET', '/api/documents/' + last); state.markdown = state.doc.markdown || ''; } catch(e) {}
  }
  render();
}

boot();
