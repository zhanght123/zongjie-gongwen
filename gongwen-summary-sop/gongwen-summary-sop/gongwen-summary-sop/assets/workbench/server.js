const express = require('express');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const db = require('./db');
const { markdownToDocx, safeFileName } = require('./converter');

// 兜底：避免单个异步异常导致整个工作台进程退出
process.on('uncaughtException', err => console.error('[未捕获异常]', (err && err.stack) || err));
process.on('unhandledRejection', err => console.error('[未处理拒绝]', (err && err.stack) || err));

// 使用 Node 原生 http/https 发请求，绕开内置 fetch(undici) 的 WASM 内存问题
function postJson(targetUrl, headers, payload, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(targetUrl); } catch { return reject(new Error('接口地址无效：' + targetUrl)); }
    const lib = u.protocol === 'https:' ? https : http;
    const body = JSON.stringify(payload);
    const req = lib.request(u, {
      method: 'POST',
      headers: { ...headers, 'Content-Length': Buffer.byteLength(body) },
      timeout: timeoutMs
    }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, text: data }));
    });
    req.on('timeout', () => req.destroy(new Error('请求超时（' + timeoutMs + 'ms）')));
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

const app = express();
const PORT = Number(process.env.PORT || 4173);
const EXPORTS_DIR = path.join(__dirname, 'exports');
fs.mkdirSync(EXPORTS_DIR, { recursive: true });

app.use(express.json({ limit: '8mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/exports', express.static(EXPORTS_DIR));

const PRESETS = [
  { name: 'OpenAI', base_url: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { name: 'DeepSeek', base_url: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { name: '通义千问', base_url: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  { name: 'Kimi', base_url: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
  { name: '自定义兼容接口', base_url: '', model: '' }
];

function seedProviders() {
  if (db.listProviders().length) return;
  PRESETS.forEach((p, i) => db.saveProvider({ ...p, api_key: '', enabled: 1, is_default: i === 1 ? 1 : 0 }));
}
seedProviders();

app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

app.get('/api/settings', (req, res) => {
  res.json({
    providers: db.listProviders(),
    defaultProviderId: db.getSetting('defaultProviderId', ''),
    presets: PRESETS
  });
});

app.post('/api/providers', (req, res) => {
  const p = req.body || {};
  if (!p.name || !p.base_url) return res.status(400).json({ error: '供应商名称和 Base URL 必填' });
  const id = db.saveProvider({
    id: p.id, name: p.name, base_url: p.base_url, api_key: p.api_key || '',
    model: p.model || '', enabled: p.enabled !== false, is_default: !!p.is_default
  });
  if (p.is_default) db.setSetting('defaultProviderId', id);
  res.json({ ok: true, id, providers: db.listProviders() });
});

app.post('/api/providers/:id/default', (req, res) => {
  db.run('UPDATE providers SET is_default = 0');
  db.run('UPDATE providers SET is_default = 1 WHERE id = ?', [req.params.id]);
  db.setSetting('defaultProviderId', req.params.id);
  res.json({ ok: true, providers: db.listProviders() });
});

app.delete('/api/providers/:id', (req, res) => {
  db.deleteProvider(req.params.id);
  res.json({ ok: true, providers: db.listProviders() });
});

app.post('/api/llm/chat', async (req, res) => {
  const { messages, temperature = 0.7, max_tokens = 4000, providerId } = req.body || {};
  if (!Array.isArray(messages) || !messages.length) return res.status(400).json({ error: 'messages 不能为空' });
  const provider = providerId ? db.getProvider(providerId) : db.getDefaultProvider();
  if (!provider) return res.status(400).json({ error: '尚未配置可用的模型供应商' });
  if (!provider.api_key) return res.status(400).json({ error: '请先填写 ' + provider.name + ' 的 API Key' });

  const url = String(provider.base_url).replace(/\/$/, '') + '/chat/completions';

  try {
    const response = await postJson(url, {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + provider.api_key
    }, {
      model: provider.model,
      messages,
      temperature,
      max_tokens
    }, 120000);
    let data;
    try { data = JSON.parse(response.text); } catch { throw new Error('接口返回非 JSON：' + response.text.slice(0, 300)); }
    if (!response.ok) throw new Error(data.error?.message || ('API 请求失败（' + response.status + '）'));
    const content = data.choices?.[0]?.message?.content;
    if (!content) throw new Error('接口未返回正文内容');
    db.logCall(provider.name, provider.model, true, '');
    res.json({ ok: true, content, provider: provider.name, model: provider.model });
  } catch (err) {
    db.logCall(provider.name, provider.model, false, String(err.message || err));
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.get('/api/logs', (req, res) => res.json(db.listLogs()));

app.get('/api/materials', (req, res) => {
  res.json(db.listMaterials(req.query.search || '', req.query.scope || ''));
});

app.post('/api/materials', (req, res) => {
  const id = db.saveMaterial(req.body || {});
  res.json({ ok: true, id, material: db.getMaterial(id) });
});

app.put('/api/materials/:id', (req, res) => {
  const m = { ...(req.body || {}), id: Number(req.params.id) };
  db.saveMaterial(m);
  res.json({ ok: true, material: db.getMaterial(m.id) });
});

app.delete('/api/materials/:id', (req, res) => {
  db.deleteMaterial(req.params.id);
  res.json({ ok: true });
});

app.get('/api/documents', (req, res) => {
  res.json(db.listDocuments(req.query.search || ''));
});

app.get('/api/documents/:id', (req, res) => {
  const doc = db.getDocument(req.params.id);
  if (!doc) return res.status(404).json({ error: '文档不存在' });
  res.json({ ...doc, versions: db.listVersions(doc.id) });
});

app.post('/api/documents', (req, res) => {
  const id = db.saveDocument(req.body || {});
  res.json({ ok: true, id, document: db.getDocument(id) });
});

app.put('/api/documents/:id', (req, res) => {
  const d = { ...(req.body || {}), id: Number(req.params.id) };
  db.saveDocument(d);
  res.json({ ok: true, document: db.getDocument(d.id) });
});

app.delete('/api/documents/:id', (req, res) => {
  db.deleteDocument(req.params.id);
  res.json({ ok: true });
});

app.post('/api/convert', async (req, res) => {
  const { title, markdown, author } = req.body || {};
  if (!markdown) return res.status(400).json({ error: 'markdown 不能为空' });
  const fileName = safeFileName(title || '工作总结') + '_' + Date.now() + '.docx';
  const out = path.join(EXPORTS_DIR, fileName);
  try {
    await markdownToDocx(markdown, { title, author }, out);
    res.json({ ok: true, url: '/exports/' + encodeURIComponent(fileName), file: out });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.listen(PORT, '127.0.0.1', () => {
  console.log('总结类公文写作工作台已启动：http://127.0.0.1:' + PORT);
});
