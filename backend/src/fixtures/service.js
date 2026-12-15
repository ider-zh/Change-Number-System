const TYPES = new Set(['FT', 'AM', 'TL']);

class FixtureInputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function normalizeProject(value) {
  const firstSegment = typeof value === 'string' ? value.trim().toUpperCase().split('-')[0] : '';
  if (!/^[A-Z0-9]+$/.test(firstSegment)) {
    throw new FixtureInputError('请选择有效的项目代号');
  }
  return firstSegment;
}

function resolveFixtureDocumentScope(db, input) {
  if (input.mode === 'new') {
    const typeCode = typeof input.type_code === 'string' ? input.type_code.trim().toUpperCase() : '';
    if (!TYPES.has(typeCode)) throw new FixtureInputError('类型代码须为 FT、AM 或 TL');
    const selectedProject = typeof input.project_code === 'string' ? input.project_code.trim() : '';
    if (input.omit_type_separator === true && selectedProject) {
      throw new FixtureInputError('特殊类别不需要选择项目代号');
    }
    return {
      source: 'fixture', category: typeCode,
      projectCode: input.omit_type_separator === true ? '' : normalizeProject(input.project_code),
    };
  }
  if (input.mode === 'existing' || input.mode === 'replica') {
    const baseNumber = typeof input.base_number === 'string' ? input.base_number.trim().toUpperCase() : '';
    if (!/^(FT|AM|TL)(?:-?[A-Z0-9]+)?-\d{2,3}$/.test(baseNumber)) {
      throw new FixtureInputError('请输入系统内已有的种类编号，如 FT-CM-01 或 TL-02');
    }
    const kind = db.prepare('SELECT type_code, project_code FROM fixture_kinds WHERE base_number = ?').get(baseNumber);
    if (!kind) {
      const message = input.mode === 'replica'
        ? '未查询到匹配的种类编号，请从“全新种类”界面取号'
        : '该种类编号不在系统中，请先申请全新种类';
      throw new FixtureInputError(message, 404);
    }
    return { source: 'fixture', category: kind.type_code, projectCode: kind.project_code, baseNumber };
  }
  throw new FixtureInputError('请选择全新种类、复刻种类或已有种类');
}

function formatSerial(value) {
  return String(value).padStart(2, '0');
}

function takeAvailableSerials(usedSerials, deletedSerials, quantity, errorMessage) {
  const used = new Set(usedSerials.filter(Number.isInteger));
  const deleted = [...new Set(deletedSerials.filter(Number.isInteger))];
  const result = deleted.filter(serial => serial >= 1 && serial <= 999 && !used.has(serial))
    .sort((a, b) => a - b).slice(0, quantity);
  let next = Math.max(0, ...used, ...deleted) + 1;
  while (result.length < quantity && next <= 999) {
    result.push(next);
    next += 1;
  }
  if (result.length !== quantity) throw new FixtureInputError(errorMessage, 409);
  return result;
}

function serialFromNumber(value) {
  const match = typeof value === 'string' && value.match(/-(\d{2,3})$/);
  return match ? Number(match[1]) : null;
}

function listKinds(db, search = '') {
  const keyword = typeof search === 'string' ? search.trim().toUpperCase().slice(0, 60) : '';
  return db.prepare(`
    SELECT k.id, k.type_code, k.project_code, k.kind_serial, k.base_number, k.label, k.created_at,
      COALESCE((SELECT MAX(n.quantity_serial) FROM fixture_numbers n WHERE n.kind_id = k.id), 0) AS max_quantity_serial,
      (SELECT COUNT(*) FROM fixture_numbers n WHERE n.kind_id = k.id AND n.deleted_at IS NULL) AS issued_count,
      (SELECT COUNT(*) FROM fixture_requests r WHERE r.kind_id = k.id
        AND EXISTS (SELECT 1 FROM fixture_numbers n WHERE n.request_id = r.id AND n.deleted_at IS NULL)) AS request_count
    FROM fixture_kinds k
    WHERE ? = '' OR k.base_number LIKE ? OR UPPER(k.label) LIKE ?
    ORDER BY k.id DESC LIMIT 100
  `).all(keyword, `%${keyword}%`, `%${keyword}%`);
}

function issueNumbers(db, input) {
  const applicant = typeof input.applicant_name === 'string' ? input.applicant_name.trim() : '';
  const documentName = typeof input.document_name === 'string' ? input.document_name.trim() : '';
  if (!applicant || applicant.length > 100) throw new FixtureInputError('请填写 1–100 字的申请人姓名');

  const quantity = input.quantity;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
    throw new FixtureInputError('申请数量须为 1–999');
  }
  if (input.mode === 'replica' && input.include_quantity === false) {
    throw new FixtureInputError('复刻种类必须启用数量流水号');
  }
  const scope = resolveFixtureDocumentScope(db, input);

  let typeCode;
  let projectCode;
  let label = '';
  let existingBase = '';
  let includeQuantity = true;
  if (input.mode === 'new') {
    typeCode = scope.category;
    projectCode = scope.projectCode;
    label = typeof input.label === 'string' ? input.label.trim() : '';
    if (label.length > 100) throw new FixtureInputError('种类名称不能超过 100 字');
    if (input.include_quantity === false) {
      if (quantity !== 1) throw new FixtureInputError('多套工装必须启用数量流水号');
      includeQuantity = false;
    }
  }
  if (input.mode !== 'new') {
    existingBase = scope.baseNumber;
  }

  return db.transaction(() => {
    let kind;
    if (input.mode === 'new') {
      const usedKinds = db.prepare(`
        SELECT kind_serial AS serial FROM fixture_kinds
        WHERE type_code = ? AND project_code = ?
      `).all(typeCode, projectCode);
      const deletedKinds = db.prepare(`
        SELECT DISTINCT base_number FROM fixture_number_deletion_log
        WHERE type_code = ? AND project_code = ?
      `).all(typeCode, projectCode);
      const next = takeAvailableSerials(
        usedKinds.map(row => row.serial), deletedKinds.map(row => serialFromNumber(row.base_number)),
        1, '该类型与项目的种类流水号已用完')[0];
      const prefix = projectCode ? `${typeCode}-${projectCode}` : typeCode;
      const baseNumber = `${prefix}-${formatSerial(next)}`;
      const result = db.prepare(`
        INSERT INTO fixture_kinds (type_code, project_code, kind_serial, base_number, label)
        VALUES (?, ?, ?, ?, ?)
      `).run(typeCode, projectCode, next, baseNumber, label);
      kind = { id: Number(result.lastInsertRowid), base_number: baseNumber, type_code: typeCode, project_code: projectCode, kind_serial: next, label };
    } else {
      kind = db.prepare('SELECT * FROM fixture_kinds WHERE base_number = ?').get(existingBase);
      if (!kind) {
        const message = input.mode === 'replica'
          ? '未查询到匹配的种类编号，请从“全新种类”界面取号'
          : '该种类编号不在系统中，请先申请全新种类';
        throw new FixtureInputError(message, 404);
      }
    }

    const serials = includeQuantity
      ? takeAvailableSerials(
        db.prepare('SELECT quantity_serial AS serial FROM fixture_numbers WHERE kind_id = ?')
          .all(kind.id).map(row => row.serial).filter(value => value !== null),
        db.prepare('SELECT DISTINCT full_number FROM fixture_number_deletion_log WHERE base_number = ?')
          .all(kind.base_number).map(row => row.full_number.startsWith(`${kind.base_number}-`)
            ? serialFromNumber(row.full_number) : null).filter(value => value !== null),
        quantity, '该种类的数量流水号已用完')
      : [];
    const request = db.prepare('INSERT INTO fixture_requests (kind_id, applicant_name, document_name, quantity) VALUES (?, ?, ?, ?)')
      .run(kind.id, applicant, documentName, quantity);
    const requestId = Number(request.lastInsertRowid);
    const insert = db.prepare('INSERT INTO fixture_numbers (kind_id, request_id, quantity_serial, full_number, applicant_name) VALUES (?, ?, ?, ?, ?)');
    const numbers = [];
    for (let offset = 0; offset < quantity; offset += 1) {
      const serial = includeQuantity ? serials[offset] : null;
      const fullNumber = serial === null ? kind.base_number : `${kind.base_number}-${formatSerial(serial)}`;
      insert.run(kind.id, requestId, serial, fullNumber, applicant);
      numbers.push(fullNumber);
    }
    return { request_id: requestId, base_number: kind.base_number, numbers, label: kind.label };
  }).immediate();
}

function listRequests(db, query = {}, includeNumberEntries = false) {
  const page = Number(query.page || 1);
  const limit = Number(query.limit || 10);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new FixtureInputError('分页参数无效');
  }

  const clauses = [];
  const params = [];
  if (query.month) {
    if (typeof query.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(query.month)) {
      throw new FixtureInputError('月份格式须为 YYYY-MM');
    }
    clauses.push("strftime('%Y-%m', r.created_at) = ?");
    params.push(query.month);
  }
  if (query.type_code) {
    const typeCode = String(query.type_code).toUpperCase();
    if (!TYPES.has(typeCode)) throw new FixtureInputError('类型代码须为 FT、AM 或 TL');
    clauses.push('k.type_code = ?');
    params.push(typeCode);
  }
  if (query.project_code) {
    const projectCode = String(query.project_code).trim().slice(0, 60);
    clauses.push('LOWER(k.project_code) LIKE LOWER(?)');
    params.push(`%${projectCode}%`);
  }
  if (query.applicant_name) {
    const applicantName = String(query.applicant_name).trim().slice(0, 60);
    clauses.push('LOWER(r.applicant_name) LIKE LOWER(?)');
    params.push(`%${applicantName}%`);
  }
  if (query.search) {
    const keyword = String(query.search).trim().slice(0, 60);
    clauses.push(`(r.applicant_name LIKE ? OR r.document_name LIKE ? OR k.base_number LIKE ? OR k.project_code LIKE ? OR k.label LIKE ?
      OR EXISTS (SELECT 1 FROM fixture_numbers n WHERE n.request_id = r.id AND n.deleted_at IS NULL AND n.full_number LIKE ?))`);
    params.push(...Array(6).fill(`%${keyword}%`));
  }
  clauses.push('EXISTS (SELECT 1 FROM fixture_numbers n WHERE n.request_id = r.id AND n.deleted_at IS NULL)');
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const from = `FROM fixture_requests r JOIN fixture_kinds k ON k.id = r.kind_id ${where}`;
  const total = db.prepare(`SELECT COUNT(*) AS count ${from}`).get(...params).count;
  const rows = db.prepare(`
    SELECT r.id, r.applicant_name, r.document_name, r.created_at,
      k.type_code, k.project_code, k.base_number, k.label,
      (SELECT COUNT(*) FROM fixture_numbers n WHERE n.request_id = r.id AND n.deleted_at IS NULL) AS quantity,
      (SELECT GROUP_CONCAT(full_number, char(10)) FROM
        (SELECT full_number FROM fixture_numbers WHERE request_id = r.id AND deleted_at IS NULL ORDER BY id)) AS numbers_text
    ${from}
    ORDER BY r.id DESC LIMIT ? OFFSET ?
  `).all(...params, limit, (page - 1) * limit);
  let entriesByRequest = new Map();
  if (includeNumberEntries && rows.length) {
    const ids = rows.map(row => row.id);
    const entries = db.prepare(`
      SELECT id, request_id, full_number FROM fixture_numbers
      WHERE deleted_at IS NULL AND request_id IN (${ids.map(() => '?').join(',')}) ORDER BY id
    `).all(...ids);
    entriesByRequest = new Map(ids.map(id => [id, []]));
    for (const entry of entries) {
      entriesByRequest.get(entry.request_id).push({ id: entry.id, full_number: entry.full_number });
    }
  }
  return {
    data: rows.map(({ numbers_text, ...row }) => ({
      ...row,
      numbers: numbers_text ? numbers_text.split('\n') : [],
      ...(includeNumberEntries ? { number_entries: entriesByRequest.get(row.id) || [] } : {}),
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
  };
}

function updateRequestNames(db, requestId, input) {
  const id = Number(requestId);
  if (!Number.isInteger(id) || id < 1) throw new FixtureInputError('申请记录编号无效');
  const documentName = typeof input.document_name === 'string' ? input.document_name.trim() : '';
  const label = typeof input.label === 'string' ? input.label.trim() : '';
  if (!documentName || documentName.length > 150) throw new FixtureInputError('请填写 1–150 字的工装治具名称');
  if (label.length > 100) throw new FixtureInputError('种类名称不能超过 100 字');
  return db.transaction(() => {
    const record = db.prepare(`SELECT r.id, r.kind_id, k.type_code, k.project_code
      FROM fixture_requests r JOIN fixture_kinds k ON k.id = r.kind_id
      WHERE r.id = ? AND EXISTS (SELECT 1 FROM fixture_numbers n WHERE n.request_id = r.id AND n.deleted_at IS NULL)`).get(id);
    if (!record) throw new FixtureInputError('未找到已取号的工装申请记录', 404);
    db.prepare('UPDATE fixture_requests SET document_name = ? WHERE id = ?').run(documentName, id);
    db.prepare('UPDATE fixture_kinds SET label = ? WHERE id = ?').run(label, record.kind_id);
    return { id, document_name: documentName, label };
  }).immediate();
}

function getRequestStats(db) {
  return db.prepare(`
    SELECT strftime('%Y-%m', r.created_at) AS month, k.type_code,
      COUNT(*) AS applications,
      SUM((SELECT COUNT(*) FROM fixture_numbers n WHERE n.request_id = r.id AND n.deleted_at IS NULL)) AS numbers
    FROM fixture_requests r JOIN fixture_kinds k ON k.id = r.kind_id
    WHERE EXISTS (SELECT 1 FROM fixture_numbers n WHERE n.request_id = r.id AND n.deleted_at IS NULL)
    GROUP BY month, k.type_code ORDER BY month ASC
  `).all();
}

function exportRequestsCSV(db) {
  const rows = db.prepare(`
    SELECT r.id, r.applicant_name, r.document_name, r.created_at,
      k.type_code, k.project_code, k.base_number, k.label,
      (SELECT COUNT(*) FROM fixture_numbers n WHERE n.request_id = r.id AND n.deleted_at IS NULL) AS quantity,
      (SELECT GROUP_CONCAT(full_number, '; ') FROM
        (SELECT full_number FROM fixture_numbers WHERE request_id = r.id AND deleted_at IS NULL ORDER BY id)) AS numbers_text
    FROM fixture_requests r JOIN fixture_kinds k ON k.id = r.kind_id
    WHERE EXISTS (SELECT 1 FROM fixture_numbers n WHERE n.request_id = r.id AND n.deleted_at IS NULL)
    ORDER BY r.id DESC
  `).all();
  const headers = ['申请ID', '申请人', '工装治具名称', '类型代码', '项目代号', '种类编号', '种类名称', '申请数量', '发放编号', '申请时间'];
  const escapeCell = value => {
    const text = String(value ?? '');
    // 避免 Excel 将用户输入的申请人或种类名称作为公式执行。
    const safe = /^\s*[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return '\uFEFF' + [headers, ...rows.map(row => [
    row.id, row.applicant_name, row.document_name, row.type_code, row.project_code, row.base_number,
    row.label, row.quantity, row.numbers_text || '', row.created_at,
  ])].map(row => row.map(escapeCell).join(',')).join('\n');
}

function deleteFixtureNumber(db, id, adminName) {
  const numberId = Number(id);
  if (!Number.isSafeInteger(numberId) || numberId < 1) throw new FixtureInputError('编号 ID 无效');
  return db.transaction(() => {
    const number = db.prepare(`
      SELECT n.id, n.request_id, n.kind_id, n.full_number, n.applicant_name, n.created_at,
        COALESCE(r.document_name, '') AS document_name,
        k.base_number, k.type_code, k.project_code, k.label
      FROM fixture_numbers n JOIN fixture_kinds k ON k.id = n.kind_id
      LEFT JOIN fixture_requests r ON r.id = n.request_id
      WHERE n.id = ? AND n.deleted_at IS NULL
    `).get(numberId);
    if (!number) throw new FixtureInputError('编号不存在或已删除', 404);
    db.prepare(`
      INSERT INTO fixture_number_deletion_log
        (number_id, request_id, full_number, base_number, type_code, project_code,
         kind_label, applicant_name, document_name, issued_at, deleted_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(number.id, number.request_id, number.full_number, number.base_number,
      number.type_code, number.project_code, number.label, number.applicant_name, number.document_name,
      number.created_at, adminName || 'admin');
    db.prepare('DELETE FROM fixture_numbers WHERE id = ?').run(numberId);
    if (number.request_id) {
      db.prepare(`DELETE FROM fixture_requests WHERE id = ?
        AND NOT EXISTS (SELECT 1 FROM fixture_numbers WHERE request_id = ?)`)
        .run(number.request_id, number.request_id);
    }
    db.prepare(`DELETE FROM fixture_kinds WHERE id = ?
      AND NOT EXISTS (SELECT 1 FROM fixture_numbers WHERE kind_id = ?)
      AND NOT EXISTS (SELECT 1 FROM fixture_requests WHERE kind_id = ?)`)
      .run(number.kind_id, number.kind_id, number.kind_id);
    return { id: number.id, full_number: number.full_number };
  }).immediate();
}

function listDeletionLogs(db, query = {}) {
  const page = Number(query.page || 1);
  const limit = Number(query.limit || 20);
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new FixtureInputError('分页参数无效');
  }
  const search = typeof query.search === 'string' ? query.search.trim().slice(0, 60) : '';
  const where = search ? 'WHERE full_number LIKE ? OR applicant_name LIKE ? OR deleted_by LIKE ?' : '';
  const params = search ? Array(3).fill(`%${search}%`) : [];
  const total = db.prepare(`SELECT COUNT(*) AS count FROM fixture_number_deletion_log ${where}`).get(...params).count;
  const data = db.prepare(`SELECT * FROM fixture_number_deletion_log ${where} ORDER BY id DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, (page - 1) * limit);
  return { data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 } };
}

module.exports = { FixtureInputError, resolveFixtureDocumentScope, listKinds, issueNumbers, listRequests, updateRequestNames, getRequestStats, exportRequestsCSV, deleteFixtureNumber, listDeletionLogs };
