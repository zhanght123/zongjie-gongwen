const { DatabaseSync } = require('node:sqlite');
const path = require('path');

const DB_PATH = path.join(__dirname, 'data.db');
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS providers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  base_url TEXT NOT NULL,
  api_key TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  doc_type TEXT NOT NULL DEFAULT '',
  target_file TEXT NOT NULL DEFAULT '',
  report_unit TEXT NOT NULL DEFAULT '',
  word_limit TEXT NOT NULL DEFAULT '',
  time_range TEXT NOT NULL DEFAULT '',
  audience TEXT NOT NULL DEFAULT '',
  deadline TEXT NOT NULL DEFAULT '',
  required_items TEXT NOT NULL DEFAULT '',
  ban_text TEXT NOT NULL DEFAULT '',
  outline TEXT NOT NULL DEFAULT '',
  markdown TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  is_template INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS document_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL,
  version INTEGER NOT NULL,
  markdown TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS materials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER DEFAULT NULL,
  source_level TEXT NOT NULL DEFAULT 'A',
  source_name TEXT NOT NULL DEFAULT '',
  item_time TEXT NOT NULL DEFAULT '',
  item TEXT NOT NULL DEFAULT '',
  required_item TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  key_data TEXT NOT NULL DEFAULT '',
  verify_status TEXT NOT NULL DEFAULT 'not_needed',
  usable_for TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL DEFAULT 'included',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS call_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  ok INTEGER NOT NULL DEFAULT 0,
  error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
`);

const now = () => new Date().toISOString();
const norm = v => v === undefined ? '' : v;

const api = {
  all(sql, params = []) {
    return db.prepare(sql).all(...params.map(norm));
  },
  get(sql, params = []) {
    return db.prepare(sql).get(...params.map(norm));
  },
  run(sql, params = []) {
    return db.prepare(sql).run(...params.map(norm));
  },

  getSetting(key, fallback = '') {
    const row = api.get('SELECT value FROM settings WHERE key = ?', [key]);
    return row ? row.value : fallback;
  },
  setSetting(key, value) {
    api.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [key, String(value)]);
  },

  listProviders() {
    return api.all('SELECT * FROM providers ORDER BY is_default DESC, id ASC');
  },
  getProvider(id) {
    return api.get('SELECT * FROM providers WHERE id = ?', [id]);
  },
  getDefaultProvider() {
    return api.get('SELECT * FROM providers WHERE is_default = 1 AND enabled = 1 LIMIT 1') || api.get('SELECT * FROM providers WHERE enabled = 1 LIMIT 1');
  },
  saveProvider(p) {
    if (p.is_default) api.run('UPDATE providers SET is_default = 0');
    if (p.id) {
      api.run('UPDATE providers SET name=?,base_url=?,api_key=?,model=?,enabled=?,is_default=? WHERE id=?', [p.name, p.base_url, p.api_key, p.model, p.enabled ? 1 : 0, p.is_default ? 1 : 0, p.id]);
      return p.id;
    }
    const r = api.run('INSERT INTO providers(name,base_url,api_key,model,enabled,is_default,created_at) VALUES(?,?,?,?,?,?,?)', [p.name, p.base_url, p.api_key, p.model, p.enabled ? 1 : 0, p.is_default ? 1 : 0, now()]);
    return Number(r.lastInsertRowid);
  },
  deleteProvider(id) {
    api.run('DELETE FROM providers WHERE id = ?', [id]);
  },

  listDocuments(search = '') {
    const q = '%' + search + '%';
    return api.all('SELECT * FROM documents WHERE title LIKE ? OR target_file LIKE ? OR report_unit LIKE ? OR required_items LIKE ? ORDER BY updated_at DESC', [q, q, q, q]);
  },
  getDocument(id) {
    return api.get('SELECT * FROM documents WHERE id = ?', [id]);
  },
  saveDocument(d) {
    const stamp = now();
    if (d.id) {
      const old = api.get('SELECT version FROM documents WHERE id = ?', [d.id]);
      const version = d.version || (old ? old.version + 1 : 1);
      api.run(`UPDATE documents SET title=?,doc_type=?,target_file=?,report_unit=?,word_limit=?,time_range=?,audience=?,deadline=?,required_items=?,ban_text=?,outline=?,markdown=?,status=?,version=?,is_template=?,updated_at=? WHERE id=?`, [d.title, d.doc_type, d.target_file, d.report_unit, d.word_limit, d.time_range, d.audience, d.deadline, d.required_items, d.ban_text, d.outline, d.markdown, d.status, version, d.is_template ? 1 : 0, stamp, d.id]);
      api.run('INSERT INTO document_versions(document_id,version,markdown,note,created_at) VALUES(?,?,?,?,?)', [d.id, version, d.markdown, d.note || '', stamp]);
      return d.id;
    }
    const r = api.run(`INSERT INTO documents(title,doc_type,target_file,report_unit,word_limit,time_range,audience,deadline,required_items,ban_text,outline,markdown,status,version,is_template,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [d.title, d.doc_type, d.target_file, d.report_unit, d.word_limit, d.time_range, d.audience, d.deadline, d.required_items, d.ban_text, d.outline, d.markdown, d.status || 'draft', 1, d.is_template ? 1 : 0, stamp, stamp]);
    const id = Number(r.lastInsertRowid);
    api.run('INSERT INTO document_versions(document_id,version,markdown,note,created_at) VALUES(?,?,?,?,?)', [id, 1, d.markdown, '初稿', stamp]);
    return id;
  },
  deleteDocument(id) {
    api.run('DELETE FROM document_versions WHERE document_id = ?', [id]);
    api.run('DELETE FROM materials WHERE document_id = ?', [id]);
    api.run('DELETE FROM documents WHERE id = ?', [id]);
  },
  listVersions(id) {
    return api.all('SELECT * FROM document_versions WHERE document_id = ? ORDER BY version DESC', [id]);
  },

  listMaterials(search = '', scope = '') {
    let sql = 'SELECT * FROM materials WHERE 1=1';
    const params = [];
    if (search) {
      sql += ' AND (item LIKE ? OR content LIKE ? OR source_name LIKE ? OR required_item LIKE ? OR key_data LIKE ?)';
      const q = '%' + search + '%';
      params.push(q, q, q, q, q);
    }
    if (scope) {
      sql += ' AND scope = ?';
      params.push(scope);
    }
    sql += ' ORDER BY created_at DESC';
    return api.all(sql, params);
  },
  getMaterial(id) {
    return api.get('SELECT * FROM materials WHERE id = ?', [id]);
  },
  saveMaterial(m) {
    const stamp = now();
    if (m.id) {
      api.run('UPDATE materials SET document_id=?,source_level=?,source_name=?,item_time=?,item=?,required_item=?,category=?,key_data=?,verify_status=?,usable_for=?,content=?,scope=? WHERE id=?', [m.document_id || null, m.source_level, m.source_name, m.item_time, m.item, m.required_item, m.category, m.key_data, m.verify_status, m.usable_for, m.content, m.scope, m.id]);
      return m.id;
    }
    const r = api.run('INSERT INTO materials(document_id,source_level,source_name,item_time,item,required_item,category,key_data,verify_status,usable_for,content,scope,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', [m.document_id || null, m.source_level, m.source_name, m.item_time, m.item, m.required_item, m.category, m.key_data, m.verify_status, m.usable_for, m.content, m.scope, stamp]);
    return Number(r.lastInsertRowid);
  },
  deleteMaterial(id) {
    api.run('DELETE FROM materials WHERE id = ?', [id]);
  },

  logCall(provider, model, ok, error) {
    api.run('INSERT INTO call_logs(provider,model,ok,error,created_at) VALUES(?,?,?,?,?)', [provider, model, ok ? 1 : 0, error || '', now()]);
  },
  listLogs() {
    return api.all('SELECT * FROM call_logs ORDER BY id DESC LIMIT 50');
  }
};

module.exports = api;
