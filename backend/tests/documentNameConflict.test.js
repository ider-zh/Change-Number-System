const { setupTestEnv, closeTestDb, request, generateAdminToken } = require('./testHelper');
const { initializeFixtureSchema } = require('../src/fixtures/schema');
const fixtureRoutes = require('../src/fixtures/routes');
const cap = require('../src/cap');
const Database = require('better-sqlite3');

jest.mock('../src/cap', () => ({
  validateToken: jest.fn(async token => ({ success: token === 'valid-token' })),
}));

describe('技术文件与工装治具文档名称查重', () => {
  let app;
  let db;

  beforeEach(() => {
    jest.clearAllMocks();
    ({ app, db } = setupTestEnv());
    initializeFixtureSchema(db);
    app.use('/api/fixtures', fixtureRoutes);
    db.prepare("INSERT INTO projects (code, name) VALUES ('QCI', '测试项目'), ('CM', '其他项目')").run();
  });
  afterEach(() => closeTestDb(db));

  const technical = (app, name, ip, extra = {}) => request(app)
    .post('/api/applications').set('X-Forwarded-For', ip)
    .send({ applicant_name: '技术工程师', document_name: name, category: 'PRODUCT_TECH', project_code: 'QCI', ...extra });
  const fixture = (app, name, extra = {}) => request(app)
    .post('/api/fixtures/issue')
    .send({ mode: 'new', applicant_name: '工装工程师', document_name: name,
      type_code: 'FT', project_code: 'QCI', quantity: 1, capToken: 'valid-token', ...extra });

  test('技术文件相似名称先提示，确认后连续发号', async () => {
    const first = await technical(app, '定位治具装配图', '192.0.2.1');
    expect(first.status).toBe(200);
    const conflict = await technical(app, '定位治具装配图纸', '192.0.2.2');
    expect(conflict.status).toBe(409);
    expect(conflict.body.message).toBe('系统中已存在类似文档名称，请确认是否仍要取号');
    expect(conflict.body.error.matches).toEqual([{
      document_name: '定位治具装配图', full_number: first.body.data.full_number,
    }]);
    expect(db.prepare('SELECT COUNT(*) AS count FROM applications').get().count).toBe(1);
    const confirmed = await technical(app, '定位治具装配图纸', '192.0.2.2', { confirmDuplicate: true });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.serial_number).toBe(first.body.data.serial_number + 1);
  });

  test('同项目同类别同名使用独立提示，确认前不发新号', async () => {
    const first = await technical(app, '定位治具装配图', '192.0.2.11');
    expect(first.status).toBe(200);
    const duplicate = await technical(app, '定位治具装配图', '192.0.2.12');
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.message).toBe('当前项目已存在同名文件');
    expect(duplicate.body.error.matches).toEqual([{
      document_name: '定位治具装配图', full_number: first.body.data.full_number,
    }]);
    expect(db.prepare('SELECT COUNT(*) AS count FROM applications').get().count).toBe(1);
    const confirmed = await technical(app, '定位治具装配图', '192.0.2.12', { confirmDuplicate: true });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.full_number).not.toBe(first.body.data.full_number);
  });

  test('同项目跨技术文件类别的同名和相似名称均提示，其他项目可使用同名', async () => {
    const first = await technical(app, '产品需求规格说明书', '192.0.2.20');
    expect(first.status).toBe(200);

    const exact = await technical(app, '产品需求规格说明书', '192.0.2.21', { category: 'DHF' });
    expect(exact.status).toBe(409);
    expect(exact.body.message).toBe('当前项目已存在同名文件');
    expect(exact.body.error.matches).toEqual([{
      document_name: '产品需求规格说明书', full_number: first.body.data.full_number,
    }]);

    const similar = await technical(app, '产品需求规格说明书修订版', '192.0.2.22', { category: 'BOM' });
    expect(similar.status).toBe(409);
    expect(similar.body.message).toBe('系统中已存在类似文档名称，请确认是否仍要取号');
    expect(similar.body.error.matches[0].full_number).toBe(first.body.data.full_number);
    expect(db.prepare('SELECT COUNT(*) AS count FROM applications').get().count).toBe(1);

    const otherProject = await technical(app, '产品需求规格说明书', '192.0.2.23', { category: 'DHF', project_code: 'CM' });
    expect(otherProject.status).toBe(200);
    const confirmed = await technical(app, '产品需求规格说明书', '192.0.2.21', { category: 'DHF', confirmDuplicate: true });
    expect(confirmed.status).toBe(200);
  });

  test('同类别同项目的工装相似名称先提示，不消耗验证码，确认后保存名称并可搜索导出', async () => {
    const existing = await fixture(app, 'FT-CM 校准治具');
    expect(existing.status).toBe(200);
    const conflict = await fixture(app, 'ft cm校准治具');
    expect(conflict.status).toBe(409);
    expect(conflict.body.message).toBe('当前项目已存在同名文件');
    expect(conflict.body.error.matches[0].full_number).toBe(existing.body.data.numbers[0]);
    expect(cap.validateToken).toHaveBeenCalledTimes(1);
    expect(db.prepare('SELECT COUNT(*) AS count FROM fixture_numbers').get().count).toBe(1);

    const confirmed = await fixture(app, 'ft cm校准治具', { confirmDuplicate: true });
    expect(confirmed.status).toBe(200);
    expect(cap.validateToken).toHaveBeenCalledTimes(2);
    const history = await request(app).get('/api/fixtures/requests?search=%E6%A0%A1%E5%87%86%E6%B2%BB%E5%85%B7');
    expect(history.body.data.data[0].document_name).toBe('ft cm校准治具');
    expect(db.prepare('SELECT document_name FROM fixture_requests ORDER BY id DESC LIMIT 1').get().document_name).toBe('ft cm校准治具');
    const exported = await request(app).get('/api/fixtures/export')
      .set('Authorization', `Bearer ${generateAdminToken()}`);
    expect(exported.status).toBe(200);
    expect(exported.text).toContain('"工装治具名称"');
    expect(exported.text).toContain('"ft cm校准治具"');
  });

  test('工装与技术文件分别查重，双方都在同项目跨类别查重', async () => {
    const fixtureQci = await fixture(app, '输液泵定位治具');
    expect(fixtureQci.status).toBe(200);
    const technicalQci = await technical(app, '输液泵定位治具', '192.0.2.4');
    expect(technicalQci.status).toBe(200);
    const fixtureAm = await fixture(app, '输液泵定位治具', { type_code: 'AM' });
    expect(fixtureAm.status).toBe(409);
    expect(fixtureAm.body.error.matches[0].full_number).toBe(fixtureQci.body.data.numbers[0]);
    const fixtureCm = await fixture(app, '输液泵定位治具', { project_code: 'CM' });
    expect(fixtureCm.status).toBe(200);
    const technicalBom = await technical(app, '输液泵定位治具', '192.0.2.5', { category: 'BOM' });
    expect(technicalBom.status).toBe(409);
    expect(technicalBom.body.error.matches[0].full_number).toBe(technicalQci.body.data.full_number);
    const technicalCm = await technical(app, '输液泵定位治具', '192.0.2.6', { project_code: 'CM' });
    expect(technicalCm.status).toBe(200);
    expect(cap.validateToken).toHaveBeenCalledTimes(2);
  });

  test('复刻种类按原种类的类别和项目查重', async () => {
    const first = await fixture(app, '输液泵定位治具');
    expect(first.status).toBe(200);
    const conflict = await fixture(app, '输液泵定位治具 V2', {
      mode: 'replica', base_number: first.body.data.base_number,
    });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.matches[0].full_number).toBe(first.body.data.numbers[0]);
    expect(cap.validateToken).toHaveBeenCalledTimes(1);
    const confirmed = await fixture(app, '输液泵定位治具 V2', {
      mode: 'replica', base_number: first.body.data.base_number, confirmDuplicate: true,
    });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.data.numbers[0]).toBe(`${first.body.data.base_number}-02`);
  });

  test('工装项目代号按实际发号代号匹配，特殊类别独立查重', async () => {
    const first = await fixture(app, '测量工具清单', { project_code: 'QCI-ABC' });
    expect(first.status).toBe(200);
    expect(first.body.data.base_number).toBe('FT-QCI-01');
    const sameProject = await fixture(app, '测量工具清单', { project_code: 'QCI' });
    expect(sameProject.status).toBe(409);
    const special = await fixture(app, '测量工具清单', {
      project_code: '', omit_type_separator: true,
    });
    expect(special.status).toBe(200);
    const sameSpecial = await fixture(app, '测量工具清单', {
      project_code: '', omit_type_separator: true,
    });
    expect(sameSpecial.status).toBe(409);
    expect(sameSpecial.body.error.matches[0].full_number).toBe(special.body.data.numbers[0]);
  });

  test('工装申请必须提供文档名称', async () => {
    const missing = await fixture(app, '');
    expect(missing.status).toBe(400);
    expect(db.prepare('SELECT COUNT(*) AS count FROM fixture_numbers').get().count).toBe(0);
    const requestColumns = db.prepare('PRAGMA table_info(fixture_requests)').all().map(column => column.name);
    const logColumns = db.prepare('PRAGMA table_info(fixture_number_deletion_log)').all().map(column => column.name);
    expect(requestColumns).toContain('document_name');
    expect(logColumns).toContain('document_name');
  });

  test('旧版工装表保留申请记录并新增文档名称列', () => {
    const legacy = new Database(':memory:');
    try {
      legacy.exec(`
        CREATE TABLE fixture_requests (
          id INTEGER PRIMARY KEY, kind_id INTEGER NOT NULL, applicant_name TEXT NOT NULL,
          quantity INTEGER NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        INSERT INTO fixture_requests (id, kind_id, applicant_name, quantity) VALUES (1, 7, '历史用户', 2);
        CREATE TABLE fixture_number_deletion_log (
          id INTEGER PRIMARY KEY, number_id INTEGER NOT NULL UNIQUE, request_id INTEGER,
          full_number TEXT NOT NULL, base_number TEXT NOT NULL, type_code TEXT NOT NULL,
          project_code TEXT NOT NULL, kind_label TEXT NOT NULL DEFAULT '', applicant_name TEXT NOT NULL,
          issued_at DATETIME NOT NULL, deleted_by TEXT NOT NULL,
          deleted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, reason TEXT NOT NULL DEFAULT '误录编号'
        );
      `);
      initializeFixtureSchema(legacy);
      initializeFixtureSchema(legacy);
      expect(legacy.prepare('SELECT id, applicant_name, document_name, quantity FROM fixture_requests').get())
        .toEqual({ id: 1, applicant_name: '历史用户', document_name: '', quantity: 2 });
      expect(legacy.prepare('PRAGMA table_info(fixture_number_deletion_log)').all().map(column => column.name))
        .toContain('document_name');
    } finally {
      legacy.close();
    }
  });
});
