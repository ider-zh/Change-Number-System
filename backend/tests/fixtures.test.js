const { setupTestEnv, generateAdminToken, request } = require('./testHelper');
const { initializeFixtureSchema } = require('../src/fixtures/schema');
const fixtureRoutes = require('../src/fixtures/routes');
const { issueNumbers } = require('../src/fixtures/service');

jest.mock('../src/cap', () => ({
  validateToken: jest.fn(async token => ({ success: token === 'valid-token' })),
}));

describe('工装治具取号', () => {
  let app;
  let db;
  let close;

  beforeEach(() => {
    ({ app, db, close } = setupTestEnv());
    initializeFixtureSchema(db);
    app.use('/api/fixtures', fixtureRoutes);
  });

  afterEach(() => close());

  test('已取号记录可修改名称和种类名称，并同步更新同种类记录', async () => {
    const first = issueNumbers(db, { mode: 'new', applicant_name: '张三', type_code: 'FT', project_code: 'QCI', label: '旧种类', quantity: 1, document_name: '旧治具' });
    const second = issueNumbers(db, { mode: 'replica', applicant_name: '李四', base_number: first.base_number, quantity: 1, document_name: '另一个治具' });
    const response = await request(app).put(`/api/fixtures/requests/${first.request_id}`).send({ document_name: '新治具', label: '新种类' });
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ document_name: '新治具', label: '新种类' });
    const rows = (await request(app).get('/api/fixtures/requests')).body.data.data;
    expect(rows.find(row => row.id === first.request_id)).toMatchObject({ document_name: '新治具', label: '新种类', numbers: first.numbers });
    expect(rows.find(row => row.id === second.request_id)).toMatchObject({ document_name: '另一个治具', label: '新种类', numbers: second.numbers });
    expect(db.prepare('SELECT document_name FROM fixture_requests WHERE id = ?').get(first.request_id).document_name).toBe('新治具');
    expect(db.prepare('SELECT label FROM fixture_kinds WHERE base_number = ?').get(first.base_number).label).toBe('新种类');
  });

  test('修改名称时跨类别查重，排除自身，确认后才保存', async () => {
    const ft = issueNumbers(db, { mode: 'new', applicant_name: '张三', type_code: 'FT', project_code: 'QCI', quantity: 1, document_name: '定位治具' });
    const am = issueNumbers(db, { mode: 'new', applicant_name: '李四', type_code: 'AM', project_code: 'QCI', quantity: 1, document_name: '其他辅料' });
    const self = await request(app).put(`/api/fixtures/requests/${ft.request_id}`).send({ document_name: '定位治具', label: '新标签' });
    expect(self.status).toBe(200);
    const conflict = await request(app).put(`/api/fixtures/requests/${am.request_id}`).send({ document_name: '定位治具', label: '辅料标签' });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.matches[0].full_number).toBe(ft.numbers[0]);
    expect(db.prepare('SELECT document_name FROM fixture_requests WHERE id = ?').get(am.request_id).document_name).toBe('其他辅料');
    const confirmed = await request(app).put(`/api/fixtures/requests/${am.request_id}`).send({ document_name: '定位治具', label: '辅料标签', confirmDuplicate: true });
    expect(confirmed.status).toBe(200);
    expect(db.prepare('SELECT document_name FROM fixture_requests WHERE id = ?').get(am.request_id).document_name).toBe('定位治具');
    const labelOnly = await request(app).put(`/api/fixtures/requests/${am.request_id}`).send({ document_name: '定位治具', label: '新辅料标签' });
    expect(labelOnly.status).toBe(200);
    expect((await request(app).put('/api/fixtures/requests/99999').send({ document_name: '不存在', label: '' })).status).toBe(404);
  });

  test('全新种类按申请数量发放，已有种类从历史最大数量流水号继续', async () => {
    const first = await request(app).post('/api/fixtures/issue').send({
      mode: 'new', applicant_name: '张三', type_code: 'FT', project_code: 'QCI-ABC',
      label: '定位治具', quantity: 3, document_name: '编号规则测试', confirmDuplicate: true, capToken: 'valid-token',
    });
    expect(first.status).toBe(200);
    expect(first.body.data.numbers).toEqual(['FT-QCI-01-01', 'FT-QCI-01-02', 'FT-QCI-01-03']);

    const list = await request(app).get('/api/fixtures/kinds?search=定位');
    expect(list.body.data).toEqual([expect.objectContaining({
      base_number: 'FT-QCI-01', max_quantity_serial: 3, issued_count: 3, request_count: 1,
      created_at: expect.any(String),
    })]);

    const next = await request(app).post('/api/fixtures/issue').send({
      mode: 'existing', applicant_name: '李四', base_number: 'ft-qci-01',
      quantity: 2, document_name: '编号规则测试', confirmDuplicate: true, capToken: 'valid-token',
    });
    expect(next.status).toBe(200);
    expect(next.body.data.numbers).toEqual(['FT-QCI-01-04', 'FT-QCI-01-05']);
    expect(db.prepare('SELECT COUNT(*) AS count FROM fixture_numbers').get().count).toBe(5);
    expect(db.prepare('SELECT COUNT(*) AS count FROM fixture_requests').get().count).toBe(2);

    db.prepare("UPDATE fixture_requests SET created_at = '2026-04-12 10:00:00'").run();
    const stats = await request(app).get('/api/fixtures/stats');
    expect(stats.body.data).toEqual([{ month: '2026-04', type_code: 'FT', applications: 2, numbers: 5 }]);
    const history = await request(app).get('/api/fixtures/requests?month=2026-04&type_code=FT&page=1&limit=1');
    expect(history.status).toBe(200);
    expect(history.body.data.pagination).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });
    expect(history.body.data.data[0].numbers).toEqual(['FT-QCI-01-04', 'FT-QCI-01-05']);
  });

  test('项目代号、模糊查询、申请人和类别可组合筛选申请记录', async () => {
    issueNumbers(db, { mode: 'new', applicant_name: '张三', document_name: '定位控制文档', type_code: 'FT', project_code: 'QCI', label: '定位治具', quantity: 1 });
    issueNumbers(db, { mode: 'new', applicant_name: '李四', document_name: '检验文档', type_code: 'FT', project_code: 'QCI', label: '定位治具', quantity: 1 });
    issueNumbers(db, { mode: 'new', applicant_name: '张三', document_name: '安装文档', type_code: 'FT', project_code: 'BETA', label: '定位治具', quantity: 1 });
    issueNumbers(db, { mode: 'new', applicant_name: '张三', document_name: '工具文档', type_code: 'TL', project_code: 'QCI', label: '定位治具', quantity: 1 });
    issueNumbers(db, { mode: 'new', applicant_name: '张三', document_name: '测试文档', type_code: 'FT', project_code: 'QCI', label: '测试治具', quantity: 1 });

    const combined = await request(app).get('/api/fixtures/requests').query({
      project_code: 'qci', search: '定位', applicant_name: '张', type_code: 'FT', page: 1, limit: 1,
    });
    expect(combined.status).toBe(200);
    expect(combined.body.data.pagination).toMatchObject({ total: 1, totalPages: 1 });
    expect(combined.body.data.data[0].numbers).toEqual(['FT-QCI-01-01']);

    const byNumber = await request(app).get('/api/fixtures/requests').query({ project_code: 'QCI', search: '02-01' });
    expect(byNumber.status).toBe(200);
    expect(byNumber.body.data.data.map(record => record.applicant_name)).toEqual(['李四']);

    const byDocumentName = await request(app).get('/api/fixtures/requests').query({ project_code: 'QCI', search: '控制文档' });
    expect(byDocumentName.status).toBe(200);
    expect(byDocumentName.body.data.data.map(record => record.document_name)).toEqual(['定位控制文档']);
  });

  test('类型和项目分别分配种类流水，单套可省略数量流水', () => {
    const first = issueNumbers(db, { mode: 'new', applicant_name: 'A', type_code: 'FT', project_code: 'QCI', quantity: 1, include_quantity: false });
    const second = issueNumbers(db, { mode: 'new', applicant_name: 'A', type_code: 'FT', project_code: 'QCI', quantity: 1 });
    const third = issueNumbers(db, { mode: 'new', applicant_name: 'A', type_code: 'AM', project_code: 'QCI', quantity: 1 });
    expect(first.numbers).toEqual(['FT-QCI-01']);
    expect(second.numbers).toEqual(['FT-QCI-02-01']);
    expect(third.numbers).toEqual(['AM-QCI-01-01']);
  });

  test('项目列表中的长代号和数字可以取号并继续领取数量流水', async () => {
    const first = await request(app).post('/api/fixtures/issue').send({
      mode: 'new', applicant_name: '张三', type_code: 'FT', project_code: 'QCIPLAT9-ABC',
      quantity: 1, document_name: '编号规则测试', confirmDuplicate: true, capToken: 'valid-token',
    });
    expect(first.status).toBe(200);
    expect(first.body.data.numbers).toEqual(['FT-QCIPLAT9-01-01']);

    const continuation = await request(app).post('/api/fixtures/issue').send({
      mode: 'existing', applicant_name: '李四', base_number: 'FT-QCIPLAT9-01',
      quantity: 1, document_name: '编号规则测试', confirmDuplicate: true, capToken: 'valid-token',
    });
    expect(continuation.status).toBe(200);
    expect(continuation.body.data.numbers).toEqual(['FT-QCIPLAT9-01-02']);
  });

  test('省略项目代号后按类型分配种类流水，已有种类可继续发号', async () => {
    const first = await request(app).post('/api/fixtures/issue').send({
      mode: 'new', applicant_name: '张三', type_code: 'TL', omit_type_separator: true,
      quantity: 1, document_name: '编号规则测试', confirmDuplicate: true, capToken: 'valid-token',
    });
    expect(first.status).toBe(200);
    expect(first.body.data.numbers).toEqual(['TL-01-01']);

    issueNumbers(db, { mode: 'new', applicant_name: '甲', type_code: 'TL', project_code: 'QCI', quantity: 1 });
    const second = await request(app).post('/api/fixtures/issue').send({
      mode: 'new', applicant_name: '李四', type_code: 'TL', project_code: '',
      omit_type_separator: true, quantity: 2, document_name: '编号规则测试', confirmDuplicate: true, capToken: 'valid-token',
    });
    expect(second.status).toBe(200);
    expect(second.body.data.numbers).toEqual(['TL-02-01', 'TL-02-02']);
    expect(db.prepare("SELECT project_code FROM fixture_kinds WHERE base_number = 'TL-02'").get().project_code).toBe('');

    const continuation = await request(app).post('/api/fixtures/issue').send({
      mode: 'existing', applicant_name: '王五', base_number: 'tl-02',
      quantity: 1, document_name: '编号规则测试', confirmDuplicate: true, capToken: 'valid-token',
    });
    expect(continuation.status).toBe(200);
    expect(continuation.body.data.numbers).toEqual(['TL-02-03']);
    expect(() => issueNumbers(db, { mode: 'new', applicant_name: '甲', type_code: 'TL', quantity: 1 })).toThrow('项目代号');
    expect(() => issueNumbers(db, { mode: 'new', applicant_name: '甲', type_code: 'TL', project_code: 'QCI', omit_type_separator: true, quantity: 1 })).toThrow('特殊类别不需要选择项目代号');
  });

  test('流水号超过 99 时自动扩为三位', () => {
    db.prepare("INSERT INTO fixture_kinds (type_code, project_code, kind_serial, base_number) VALUES ('FT', 'QCI', 99, 'FT-QCI-99')").run();
    const next = issueNumbers(db, { mode: 'new', applicant_name: 'A', type_code: 'FT', project_code: 'QCI', quantity: 1 });
    expect(next.numbers).toEqual(['FT-QCI-100-01']);
    db.prepare('UPDATE fixture_numbers SET quantity_serial = 99, full_number = ? WHERE full_number = ?').run('FT-QCI-100-99', next.numbers[0]);
    expect(issueNumbers(db, { mode: 'existing', applicant_name: 'B', base_number: next.base_number, quantity: 1 }).numbers).toEqual(['FT-QCI-100-100']);
  });

  test('TL-CM 种类和数量流水号从两位开始并在 99 后扩为三位', () => {
    const first = issueNumbers(db, { mode: 'new', applicant_name: '甲', type_code: 'TL', project_code: 'CM', quantity: 1 });
    expect(first.numbers).toEqual(['TL-CM-01-01']);
    db.prepare("INSERT INTO fixture_kinds (type_code, project_code, kind_serial, base_number) VALUES ('TL', 'CM', 99, 'TL-CM-99')").run();
    const hundredth = issueNumbers(db, { mode: 'new', applicant_name: '甲', type_code: 'TL', project_code: 'CM', quantity: 1 });
    expect(hundredth.numbers).toEqual(['TL-CM-100-01']);
    db.prepare('UPDATE fixture_numbers SET quantity_serial = 99, full_number = ? WHERE full_number = ?').run('TL-CM-100-99', hundredth.numbers[0]);
    expect(issueNumbers(db, { mode: 'existing', applicant_name: '乙', base_number: hundredth.base_number, quantity: 1 }).numbers)
      .toEqual(['TL-CM-100-100']);
  });

  test('复刻种类须输入系统内完整编号，并从历史最大数量号续发', async () => {
    issueNumbers(db, { mode: 'new', applicant_name: '甲', type_code: 'TL', project_code: 'CM', quantity: 9 });
    const existing = await request(app).post('/api/fixtures/issue').send({
      mode: 'replica', applicant_name: '乙',
      base_number: 'tl-cm-01', quantity: 2, document_name: '编号规则测试', confirmDuplicate: true, capToken: 'valid-token',
    });
    expect(existing.status).toBe(200);
    expect(existing.body.data.numbers).toEqual(['TL-CM-01-10', 'TL-CM-01-11']);

    const missing = await request(app).post('/api/fixtures/issue').send({
      mode: 'replica', applicant_name: '丙',
      base_number: 'TL-CM-03', quantity: 5, document_name: '编号规则测试', confirmDuplicate: true, capToken: 'valid-token',
    });
    expect(missing.status).toBe(404);
    expect(missing.body.message).toContain('请从“全新种类”界面取号');
    expect(db.prepare('SELECT COUNT(*) AS count FROM fixture_kinds').get().count).toBe(1);
    expect(db.prepare('SELECT COUNT(*) AS count FROM fixture_requests').get().count).toBe(2);

    issueNumbers(db, { mode: 'new', applicant_name: '甲', type_code: 'TL', project_code: 'CM', quantity: 1 });
    issueNumbers(db, { mode: 'new', applicant_name: '甲', type_code: 'TL', project_code: 'CM', quantity: 5 });
    expect(issueNumbers(db, { mode: 'replica', applicant_name: '丁', base_number: 'TL-CM-03', quantity: 1 }).numbers)
      .toEqual(['TL-CM-03-06']);
    expect(db.prepare("SELECT COUNT(*) AS count FROM fixture_kinds WHERE type_code = 'TL' AND project_code = 'CM'").get().count).toBe(3);
    expect(issueNumbers(db, { mode: 'new', applicant_name: '戊', type_code: 'TL', project_code: 'CM', quantity: 1 }).numbers)
      .toEqual(['TL-CM-04-01']);
  });

  test('FT、AM、TL 均可复刻，按类型和项目分别续发数量流水号', () => {
    for (const typeCode of ['FT', 'AM', 'TL']) {
      for (let index = 1; index <= 3; index += 1) {
        issueNumbers(db, { mode: 'new', applicant_name: '甲', type_code: typeCode, project_code: 'CM', quantity: 1 });
      }
    }
    for (const typeCode of ['FT', 'AM', 'TL']) {
      const next = issueNumbers(db, { mode: 'replica', applicant_name: '乙', base_number: `${typeCode}-CM-03`, quantity: 1 });
      expect(next.numbers).toEqual([`${typeCode}-CM-03-02`]);
    }
    issueNumbers(db, { mode: 'new', applicant_name: '丙', type_code: 'AM', project_code: 'QCI', quantity: 1 });
    expect(issueNumbers(db, { mode: 'replica', applicant_name: '丁', base_number: 'AM-QCI-01', quantity: 1 }).numbers)
      .toEqual(['AM-QCI-01-02']);
  });

  test('复刻取号仅依赖完整种类编号，并要求数量流水号', () => {
    const payload = { mode: 'replica', applicant_name: '甲', quantity: 1 };
    expect(() => issueNumbers(db, { ...payload, base_number: 'TL-CM-1' })).toThrow('已有的种类编号');
    expect(() => issueNumbers(db, { ...payload, base_number: 'TL-CM-01', include_quantity: false })).toThrow('必须启用数量流水号');
    issueNumbers(db, { mode: 'new', applicant_name: '甲', type_code: 'TL', project_code: 'CM', quantity: 1 });
    expect(issueNumbers(db, { ...payload, base_number: 'TL-CM-01' }).numbers).toEqual(['TL-CM-01-02']);
    expect(db.prepare('SELECT COUNT(*) AS count FROM fixture_kinds').get().count).toBe(1);
  });

  test('无效种类、非法数量和流水号耗尽均不会留下半批编号', async () => {
    const missing = await request(app).post('/api/fixtures/issue').send({ mode: 'existing', applicant_name: 'A', base_number: 'FT-QCI-01', quantity: 1, document_name: '编号规则测试', confirmDuplicate: true, capToken: 'valid-token' });
    expect(missing.status).toBe(404);
    expect(() => issueNumbers(db, { mode: 'new', applicant_name: 'A', type_code: 'FT', project_code: 'QCI', quantity: 2, include_quantity: false })).toThrow('多套工装');

    const first = issueNumbers(db, { mode: 'new', applicant_name: 'A', type_code: 'FT', project_code: 'QCI', quantity: 1 });
    db.prepare('UPDATE fixture_numbers SET quantity_serial = 999, full_number = ? WHERE full_number = ?').run('FT-QCI-01-999', first.numbers[0]);
    expect(() => issueNumbers(db, { mode: 'existing', applicant_name: 'A', base_number: first.base_number, quantity: 2 })).toThrow('已用完');
    expect(db.prepare('SELECT COUNT(*) AS count FROM fixture_numbers').get().count).toBe(1);
  });

  test('取号接口要求有效人机验证', async () => {
    const payload = { mode: 'new', applicant_name: 'A', document_name: '验证码测试', type_code: 'FT', project_code: 'QCI', quantity: 1 };
    expect((await request(app).post('/api/fixtures/issue').send(payload)).status).toBe(400);
    expect((await request(app).post('/api/fixtures/issue').send({ ...payload, capToken: 'invalid' })).status).toBe(400);
    expect(db.prepare('SELECT COUNT(*) AS count FROM fixture_kinds').get().count).toBe(0);
  });

  test('仅管理员可导出全部申请，批量编号保持在同一行并安全转义', async () => {
    issueNumbers(db, { mode: 'new', applicant_name: '=SUM(1,1)', type_code: 'FT', project_code: 'QCI', label: '定位,"治具"', quantity: 2 });
    for (let index = 0; index < 9; index += 1) {
      issueNumbers(db, { mode: 'existing', applicant_name: `申请人${index}`, base_number: 'FT-QCI-01', quantity: 1 });
    }

    expect((await request(app).get('/api/fixtures/export')).status).toBe(401);
    const result = await request(app).get('/api/fixtures/export').set('Authorization', `Bearer ${generateAdminToken()}`);
    expect(result.status).toBe(200);
    expect(result.headers['content-type']).toMatch(/text\/csv/);
    expect(result.headers['content-disposition']).toMatch(/fixture_requests_.*\.csv/);
    expect(result.text.charCodeAt(0)).toBe(0xfeff);
    const lines = result.text.slice(1).split('\n');
    expect(lines).toHaveLength(11);
    expect(lines[0]).toContain('发放编号');
    expect(lines[1]).toContain('FT-QCI-01-11');
    expect(lines[10]).toContain('FT-QCI-01-01; FT-QCI-01-02');
    expect(lines[10]).toContain("'=SUM(1,1)");
    expect(lines[10]).toContain('定位,""治具""');
  });

  test('仅超级管理员可逐个删除误录编号，记录和统计更新并保留审计日志，编号可重用', async () => {
    const first = issueNumbers(db, { mode: 'new', applicant_name: '甲', type_code: 'FT', project_code: 'CM', quantity: 3 });
    const token = generateAdminToken();
    const path = '/api/fixtures/admin/requests';
    expect((await request(app).get(path)).status).toBe(401);

    const before = await request(app).get(path).set('Authorization', `Bearer ${token}`);
    expect(before.status).toBe(200);
    expect(before.body.data.data[0].number_entries.map(entry => entry.full_number)).toEqual(first.numbers);
    const id = before.body.data.data[0].number_entries[1].id;
    expect((await request(app).delete(`/api/fixtures/admin/numbers/${id}`)).status).toBe(401);
    expect((await request(app).delete(`/api/fixtures/admin/numbers/${id}`)
      .set('Authorization', `Bearer ${generateAdminToken('manager')}`)).status).toBe(403);
    expect((await request(app).get('/api/fixtures/admin/deletions')
      .set('Authorization', `Bearer ${generateAdminToken('manager')}`)).status).toBe(403);

    const removed = await request(app).delete(`/api/fixtures/admin/numbers/${id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(removed.status).toBe(200);
    expect(removed.body.data.full_number).toBe('FT-CM-01-02');
    expect((await request(app).delete(`/api/fixtures/admin/numbers/${id}`)
      .set('Authorization', `Bearer ${token}`)).status).toBe(404);
    expect(db.prepare('SELECT id FROM fixture_numbers WHERE id = ?').get(id)).toBeUndefined();
    const audit = await request(app).get('/api/fixtures/admin/deletions').set('Authorization', `Bearer ${token}`);
    expect(audit.body.data.data[0]).toEqual(expect.objectContaining({
      number_id: id, full_number: 'FT-CM-01-02', applicant_name: '甲', deleted_by: 'admin',
      deleted_at: expect.any(String),
    }));

    const current = await request(app).get('/api/fixtures/requests?search=FT-CM-01-01');
    expect(current.body.data.data[0]).toEqual(expect.objectContaining({ quantity: 2, numbers: ['FT-CM-01-01', 'FT-CM-01-03'] }));
    expect((await request(app).get('/api/fixtures/requests?search=FT-CM-01-02')).body.data.pagination.total).toBe(0);
    expect((await request(app).get('/api/fixtures/stats')).body.data[0]).toEqual(expect.objectContaining({ applications: 1, numbers: 2 }));
    const exported = await request(app).get('/api/fixtures/export').set('Authorization', `Bearer ${token}`);
    expect(exported.text).toContain('FT-CM-01-01');
    expect(exported.text).not.toContain('FT-CM-01-02');
    expect(issueNumbers(db, { mode: 'existing', applicant_name: '乙', base_number: first.base_number, quantity: 1 }).numbers)
      .toEqual(['FT-CM-01-02']);
    expect((await request(app).get('/api/fixtures/admin/deletions').set('Authorization', `Bearer ${token}`))
      .body.data.pagination.total).toBe(1);
  });

  test('申请中全部编号删除后释放种类号，其他申请和导出不受影响', async () => {
    const first = issueNumbers(db, { mode: 'new', applicant_name: '甲', type_code: 'AM', project_code: 'CM', quantity: 1 });
    const token = generateAdminToken();
    const adminList = await request(app).get('/api/fixtures/admin/requests').set('Authorization', `Bearer ${token}`);
    const id = adminList.body.data.data[0].number_entries[0].id;
    expect((await request(app).delete('/api/fixtures/admin/numbers/invalid').set('Authorization', `Bearer ${token}`)).status).toBe(400);
    expect((await request(app).delete(`/api/fixtures/admin/numbers/${id}`).set('Authorization', `Bearer ${token}`)).status).toBe(200);
    expect((await request(app).get('/api/fixtures/requests')).body.data.pagination.total).toBe(0);
    expect((await request(app).get('/api/fixtures/stats')).body.data).toEqual([]);
    expect((await request(app).get('/api/fixtures/kinds')).body.data).toEqual([]);
    const exported = await request(app).get('/api/fixtures/export').set('Authorization', `Bearer ${token}`);
    expect(exported.text).not.toContain(first.base_number);
    expect(issueNumbers(db, { mode: 'new', applicant_name: '乙', type_code: 'AM', project_code: 'CM', quantity: 1 }).numbers)
      .toEqual(['AM-CM-01-01']);
    expect(db.prepare('SELECT COUNT(*) AS count FROM fixture_number_deletion_log').get().count).toBe(1);
  });

  test('旧版软删除记录迁移到日志后释放编号，迁移可重复执行', () => {
    const issued = issueNumbers(db, { mode: 'new', applicant_name: '甲', type_code: 'TL', project_code: 'CM', quantity: 2 });
    db.prepare("UPDATE fixture_numbers SET deleted_at = '2026-12-08 08:00:00', deleted_by = 'admin' WHERE full_number = ?")
      .run(issued.numbers[0]);
    initializeFixtureSchema(db);
    initializeFixtureSchema(db);
    expect(db.prepare('SELECT COUNT(*) AS count FROM fixture_number_deletion_log').get().count).toBe(1);
    expect(issueNumbers(db, { mode: 'existing', applicant_name: '乙', base_number: issued.base_number, quantity: 2 }).numbers)
      .toEqual(['TL-CM-01-01', 'TL-CM-01-03']);
  });
});
