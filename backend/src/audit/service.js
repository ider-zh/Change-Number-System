const { getDatabase } = require('../db/connection');

function initializeAuditSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS admin_operation_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor TEXT NOT NULL,
      resource TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT NOT NULL DEFAULT '',
      path TEXT NOT NULL,
      source_key TEXT UNIQUE,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_admin_operation_logs_time ON admin_operation_logs(created_at DESC, id DESC);
    CREATE INDEX IF NOT EXISTS idx_admin_operation_logs_action ON admin_operation_logs(action, created_at DESC, id DESC);
  `);
  // 旧版工装删除记录也出现在统一日志中，重复启动不会重复导入。
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'fixture_number_deletion_log'").get()) {
    db.exec(`
      INSERT OR IGNORE INTO admin_operation_logs
        (actor, resource, action, target, path, source_key, created_at)
      SELECT deleted_by, '工装治具', '删除', full_number,
        '/api/fixtures/admin/numbers/' || number_id,
        'fixture-deletion:' || id, deleted_at
      FROM fixture_number_deletion_log;
    `);
  }
}

function insertAuditLog(db, entry) {
  db.prepare(`
    INSERT OR IGNORE INTO admin_operation_logs (actor, resource, action, target, path, source_key)
    VALUES (@actor, @resource, @action, @target, @path, @source_key)
  `).run({ source_key: null, ...entry });
}

function resourceFor(path) {
  if (path.startsWith('/api/admin/applications') || path.startsWith('/api/applications')) return '申请记录';
  if (path.startsWith('/api/fixtures')) return '工装治具';
  if (path.startsWith('/api/projects')) return '项目代号';
  if (path.startsWith('/api/number-types')) return '编号类型';
  if (path.startsWith('/api/technical-documents/keywords')) return '技术文件关键字';
  if (path.startsWith('/api/technical-documents/quality-system-codes')) return '质量体系代号';
  if (path.startsWith('/api/technical-documents')) return '技术文件';
  if (path.startsWith('/api/change-progress')) return '变更进度';
  if (path.startsWith('/api/contributors')) return '贡献者';
  if (path.startsWith('/api/guide-qna')) return '指南问答';
  if (path.startsWith('/api/dcp')) return '文档模板';
  if (path.startsWith('/api/settings')) return '系统设置';
  return '管理员账户';
}

function actionFor(method, path) {
  if (path.endsWith('/review')) return '审核';
  if (path.endsWith('/change-password')) return '修改密码';
  if (path.endsWith('/logout')) return '登出';
  if (path.endsWith('/publish')) return '发布';
  if (path.endsWith('/import')) return '导入';
  if (path.endsWith('/rename')) return '改名';
  if (path.endsWith('/doc-template') && method === 'POST') return '上传';
  if (method === 'DELETE') return '删除';
  if (method === 'POST') return '新增';
  return '修改';
}

const targets = [
  [/^\/api\/(?:admin\/)?applications\/(\d+)$/, 'applications', 'full_number'],
  [/^\/api\/fixtures\/admin\/numbers\/(\d+)$/, 'fixture_numbers', 'full_number'],
  [/^\/api\/projects\/(\d+)$/, 'projects', 'code'],
  [/^\/api\/number-types\/(\d+)$/, 'number_types', 'type_code'],
  [/^\/api\/technical-documents\/keywords\/(\d+)$/, 'technical_document_keywords', 'keyword'],
  [/^\/api\/technical-documents\/quality-system-codes\/(\d+)$/, 'quality_system_codes', 'code'],
  [/^\/api\/contributors\/(\d+)$/, 'contributors', 'name'],
  [/^\/api\/change-progress\/(\d+)$/, 'change_progress', 'cr_no'],
];

function targetFor(db, req, path) {
  if (path === '/api/settings/feature-toggles') return '功能开关';
  if (path === '/api/settings/cooldown') return '取号冷却时间';
  if (path.startsWith('/api/dcp/doc-template')) return String(req.query.type || 'DCP').slice(0, 30);
  if (path === '/api/guide-qna/draft') return '问答草稿';
  if (path === '/api/guide-qna/publish') return '问答发布';
  for (const [pattern, table, column] of targets) {
    const match = path.match(pattern);
    if (!match) continue;
    try {
      const row = db.prepare(`SELECT ${column} AS label FROM ${table} WHERE id = ?`).get(Number(match[1]));
      return row?.label ? `${row.label} (#${match[1]})` : `#${match[1]}`;
    } catch (_) {
      return `#${match[1]}`;
    }
  }
  if (path.endsWith('/applications/batch') || path === '/api/applications') {
    if (req.method === 'DELETE' && Array.isArray(req.body?.ids)) {
      const ids = req.body.ids.filter(id => Number.isSafeInteger(id) && id > 0).slice(0, 30);
      if (!ids.length) return '';
      const rows = db.prepare(`SELECT id, full_number FROM applications WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids);
      return `${rows.map(row => `${row.full_number} (#${row.id})`).join(', ')}${req.body.ids.length > 30 ? '…' : ''}`;
    }
  }
  const id = path.match(/\/(\d+)(?:\/review)?$/)?.[1];
  if (id) return `#${id}`;
  const body = req.body || {};
  const safe = [body.code, body.type_code, body.keyword, body.name, body.cr_no]
    .find(value => typeof value === 'string' && value.trim());
  return safe ? safe.trim().slice(0, 120) : '';
}

function attachAuditLog(req, res) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return;
  const path = req.originalUrl.split('?')[0];
  let target = '';
  try { target = targetFor(getDatabase(), req, path); } catch (_) { /* missing table in old data */ }
  res.once('finish', () => {
    if (res.statusCode < 200 || res.statusCode >= 400) return;
    try {
      const db = getDatabase();
      let source_key = null;
      if (path.startsWith('/api/fixtures/admin/numbers/') && req.method === 'DELETE') {
        const numberId = Number(path.split('/').pop());
        const deletion = db.prepare('SELECT id, full_number FROM fixture_number_deletion_log WHERE number_id = ?').get(numberId);
        if (deletion) {
          source_key = `fixture-deletion:${deletion.id}`;
          target = deletion.full_number;
        }
      }
      insertAuditLog(db, {
        actor: req.admin.username,
        resource: resourceFor(path),
        action: actionFor(req.method, path),
        target,
        path,
        source_key,
      });
    } catch (error) {
      console.error('Admin audit log error:', error);
    }
  });
}

function listAuditLogs(db, query = {}) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 20));
  const action = typeof query.action === 'string' ? query.action : '';
  const resource = typeof query.resource === 'string' ? query.resource : '';
  const conditions = [];
  const params = [];
  if (action) { conditions.push('action = ?'); params.push(action); }
  if (resource) { conditions.push('resource = ?'); params.push(resource); }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS count FROM admin_operation_logs ${where}`).get(...params).count;
  const data = db.prepare(`SELECT id, actor, resource, action, target, path, created_at FROM admin_operation_logs ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, (page - 1) * limit);
  return { data, total, page, limit, totalPages: Math.ceil(total / limit) };
}

module.exports = { initializeAuditSchema, insertAuditLog, attachAuditLog, listAuditLogs };
