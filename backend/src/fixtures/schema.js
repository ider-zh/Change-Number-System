function initializeFixtureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS fixture_kinds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type_code TEXT NOT NULL CHECK(type_code IN ('FT', 'AM', 'TL')),
      project_code TEXT NOT NULL,
      kind_serial INTEGER NOT NULL CHECK(kind_serial BETWEEN 1 AND 999),
      base_number TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL DEFAULT '',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(type_code, project_code, kind_serial)
    );

    CREATE TABLE IF NOT EXISTS fixture_numbers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind_id INTEGER NOT NULL REFERENCES fixture_kinds(id),
      quantity_serial INTEGER CHECK(quantity_serial BETWEEN 1 AND 999),
      full_number TEXT NOT NULL UNIQUE,
      applicant_name TEXT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(kind_id, quantity_serial)
    );

    CREATE TABLE IF NOT EXISTS fixture_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind_id INTEGER NOT NULL REFERENCES fixture_kinds(id),
      applicant_name TEXT NOT NULL,
      document_name TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 999),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_fixture_numbers_kind ON fixture_numbers(kind_id);

    CREATE TABLE IF NOT EXISTS fixture_number_deletion_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      number_id INTEGER NOT NULL UNIQUE,
      request_id INTEGER,
      full_number TEXT NOT NULL,
      base_number TEXT NOT NULL,
      type_code TEXT NOT NULL,
      project_code TEXT NOT NULL,
      kind_label TEXT NOT NULL DEFAULT '',
      applicant_name TEXT NOT NULL,
      document_name TEXT NOT NULL DEFAULT '',
      issued_at DATETIME NOT NULL,
      deleted_by TEXT NOT NULL,
      deleted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      reason TEXT NOT NULL DEFAULT '误录编号'
    );
    CREATE INDEX IF NOT EXISTS idx_fixture_deletion_log_time ON fixture_number_deletion_log(deleted_at DESC);
  `);

  const columns = db.prepare('PRAGMA table_info(fixture_numbers)').all();
  const requestColumns = db.prepare('PRAGMA table_info(fixture_requests)').all();
  if (!requestColumns.some(column => column.name === 'document_name')) {
    db.exec("ALTER TABLE fixture_requests ADD COLUMN document_name TEXT NOT NULL DEFAULT ''");
  }
  const deletionColumns = db.prepare('PRAGMA table_info(fixture_number_deletion_log)').all();
  if (!deletionColumns.some(column => column.name === 'document_name')) {
    db.exec("ALTER TABLE fixture_number_deletion_log ADD COLUMN document_name TEXT NOT NULL DEFAULT ''");
  }
  if (!columns.some(column => column.name === 'request_id')) {
    db.exec('ALTER TABLE fixture_numbers ADD COLUMN request_id INTEGER REFERENCES fixture_requests(id)');
  }
  if (!columns.some(column => column.name === 'deleted_at')) {
    db.exec('ALTER TABLE fixture_numbers ADD COLUMN deleted_at DATETIME');
  }
  if (!columns.some(column => column.name === 'deleted_by')) {
    db.exec('ALTER TABLE fixture_numbers ADD COLUMN deleted_by TEXT');
  }

  // 旧版没有申请批次。保留每个已发放编号，并将其各计为一次历史申请。
  const legacyNumbers = db.prepare('SELECT id, kind_id, applicant_name, created_at FROM fixture_numbers WHERE request_id IS NULL').all();
  if (legacyNumbers.length > 0) {
    const insertRequest = db.prepare('INSERT INTO fixture_requests (kind_id, applicant_name, quantity, created_at) VALUES (?, ?, 1, ?)');
    const linkNumber = db.prepare('UPDATE fixture_numbers SET request_id = ? WHERE id = ?');
    db.transaction(() => {
      for (const number of legacyNumbers) {
        const request = insertRequest.run(number.kind_id, number.applicant_name, number.created_at);
        linkNumber.run(request.lastInsertRowid, number.id);
      }
    }).immediate();
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_fixture_numbers_request ON fixture_numbers(request_id);
    CREATE INDEX IF NOT EXISTS idx_fixture_requests_created ON fixture_requests(created_at);
  `);

  // 兼容旧版软删除：先保留审计信息，再释放已删除编号及空的申请/种类。
  const deletedNumbers = db.prepare(`
    SELECT n.id, n.request_id, n.kind_id, n.full_number, n.applicant_name, n.created_at,
      n.deleted_by, n.deleted_at, k.base_number, k.type_code, k.project_code, k.label
    FROM fixture_numbers n JOIN fixture_kinds k ON k.id = n.kind_id
    WHERE n.deleted_at IS NOT NULL
  `).all();
  if (deletedNumbers.length) {
    const insertLog = db.prepare(`
      INSERT OR IGNORE INTO fixture_number_deletion_log
        (number_id, request_id, full_number, base_number, type_code, project_code,
         kind_label, applicant_name, issued_at, deleted_by, deleted_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const deleteNumber = db.prepare('DELETE FROM fixture_numbers WHERE id = ?');
    const deleteEmptyRequests = db.prepare(`
      DELETE FROM fixture_requests WHERE kind_id = ?
        AND NOT EXISTS (SELECT 1 FROM fixture_numbers WHERE request_id = fixture_requests.id)
    `);
    const deleteEmptyKind = db.prepare(`
      DELETE FROM fixture_kinds WHERE id = ?
        AND NOT EXISTS (SELECT 1 FROM fixture_numbers WHERE kind_id = ?)
        AND NOT EXISTS (SELECT 1 FROM fixture_requests WHERE kind_id = ?)
    `);
    db.transaction(() => {
      for (const number of deletedNumbers) {
        insertLog.run(number.id, number.request_id, number.full_number, number.base_number,
          number.type_code, number.project_code, number.label, number.applicant_name,
          number.created_at, number.deleted_by || 'admin', number.deleted_at);
        deleteNumber.run(number.id);
      }
      for (const kindId of new Set(deletedNumbers.map(number => number.kind_id))) {
        deleteEmptyRequests.run(kindId);
        deleteEmptyKind.run(kindId, kindId, kindId);
      }
    }).immediate();
  }
}

module.exports = { initializeFixtureSchema };
