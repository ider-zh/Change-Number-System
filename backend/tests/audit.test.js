const { setupTestEnv, generateAdminToken, createAdminInDb, request } = require('./testHelper');
const { initializeFixtureSchema } = require('../src/fixtures/schema');
const { initializeAuditSchema } = require('../src/audit/service');
const fixtureRoutes = require('../src/fixtures/routes');
const { issueNumbers } = require('../src/fixtures/service');

describe('后台统一操作日志', () => {
  let app;
  let db;
  let close;
  const token = generateAdminToken('manager');

  beforeEach(() => {
    ({ app, db, close } = setupTestEnv());
    initializeFixtureSchema(db);
    app.use('/api/fixtures', fixtureRoutes);
  });
  afterEach(() => close());

  test('跨页面记录管理员增删改，删除前保留对象编号且失败操作不入日志', async () => {
    const create = await request(app).post('/api/projects').set('Authorization', `Bearer ${token}`)
      .send({ code: 'AUDIT', name: '审计项目' });
    expect(create.status).toBe(200);
    const id = create.body.data.id;

    const update = await request(app).put(`/api/projects/${id}`).set('Authorization', `Bearer ${token}`)
      .send({ code: 'AUDIT', name: '更新名称' });
    expect(update.status).toBe(200);
    const remove = await request(app).delete(`/api/projects/${id}`).set('Authorization', `Bearer ${token}`);
    expect(remove.status).toBe(200);
    const missing = await request(app).delete('/api/projects/99999').set('Authorization', `Bearer ${token}`);
    expect(missing.status).toBe(404);

    const keyword = await request(app).post('/api/technical-documents/keywords').set('Authorization', `Bearer ${token}`)
      .send({ keyword: 'AUDITKEY', description: '测试' });
    expect(keyword.status).toBe(200);

    const logs = await request(app).get('/api/admin/operation-logs').set('Authorization', `Bearer ${token}`);
    expect(logs.status).toBe(200);
    expect(logs.body.data.total).toBe(4);
    expect(logs.body.data.data).toEqual(expect.arrayContaining([
      expect.objectContaining({ actor: 'manager', resource: '项目代号', action: '删除', target: `AUDIT (#${id})` }),
      expect.objectContaining({ actor: 'manager', resource: '技术文件关键字', action: '新增', target: 'AUDITKEY' }),
    ]));
    expect(JSON.stringify(logs.body.data)).not.toContain('99999');
  });

  test('只有已认证管理员能看日志，密码不进入日志', async () => {
    await createAdminInDb(db);
    const login = await request(app).post('/api/admin/login').send({ username: 'admin', password: 'Aa123456' });
    expect(login.status).toBe(200);
    const denied = await request(app).get('/api/admin/operation-logs');
    expect(denied.status).toBe(401);
    const allowed = await request(app).get('/api/admin/operation-logs').set('Authorization', `Bearer ${login.body.data.token}`);
    expect(allowed.body.data.data[0]).toEqual(expect.objectContaining({ actor: 'admin', action: '登录' }));
    expect(JSON.stringify(allowed.body.data)).not.toContain('Aa123456');
  });

  test('旧工装删除记录合入统一日志且重复初始化不重复', async () => {
    db.prepare(`INSERT INTO fixture_number_deletion_log
      (number_id, full_number, base_number, type_code, project_code, applicant_name, issued_at, deleted_by)
      VALUES (101, 'FT-CM-01-01', 'FT-CM-01', 'FT', 'CM', '工程师', CURRENT_TIMESTAMP, 'admin')`).run();
    initializeAuditSchema(db);
    initializeAuditSchema(db);
    const logs = await request(app).get('/api/admin/operation-logs?action=%E5%88%A0%E9%99%A4').set('Authorization', `Bearer ${token}`);
    expect(logs.body.data.total).toBe(1);
    expect(logs.body.data.data[0]).toEqual(expect.objectContaining({ resource: '工装治具', action: '删除', target: 'FT-CM-01-01' }));
  });

  test('新工装删除在统一日志中只出现一次', async () => {
    issueNumbers(db, { mode: 'new', applicant_name: '工程师', type_code: 'TL', project_code: 'CM', quantity: 1 });
    const number = db.prepare('SELECT id, full_number FROM fixture_numbers').get();
    const removed = await request(app).delete(`/api/fixtures/admin/numbers/${number.id}`)
      .set('Authorization', `Bearer ${generateAdminToken()}`);
    expect(removed.status).toBe(200);
    initializeAuditSchema(db);
    const logs = await request(app).get('/api/admin/operation-logs?action=%E5%88%A0%E9%99%A4')
      .set('Authorization', `Bearer ${token}`);
    expect(logs.body.data.total).toBe(1);
    expect(logs.body.data.data[0]).toEqual(expect.objectContaining({ target: number.full_number, actor: 'admin' }));
  });
});
