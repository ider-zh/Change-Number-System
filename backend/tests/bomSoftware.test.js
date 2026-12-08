const { setupTestEnv, closeTestDb, request } = require('./testHelper');

describe('BOM 子类型编号', () => {
  let app;
  let db;

  beforeEach(() => {
    ({ app, db } = setupTestEnv());
    db.prepare("INSERT INTO projects (code, name) VALUES ('QCI', '测试项目'), ('CM', '通用项目')").run();
    db.exec('CREATE TABLE doc_templates (id INTEGER PRIMARY KEY, template_type TEXT, published_at TEXT)');
  });

  afterEach(() => closeTestDb(db));

  const apply = (app, category, projectCode, ip) => request(app)
    .post('/api/applications')
    .set('X-Forwarded-For', ip)
    .send({
      applicant_name: '测试用户', document_name: `BOM ${ip}`,
      category, project_code: projectCode, confirmDuplicate: true,
    });

  test('仪器/模块沿用通用流水号，软件清单从 S0900001 独立续号', async () => {
    db.prepare(`
      INSERT INTO applications (applicant_name, project_code, number_type, serial_number, full_number, category)
      VALUES ('历史用户', 'QCI', 'QTD', 141, 'QTD-QCI-000141', 'PRODUCT_TECH')
    `).run();

    const software1 = await apply(app, 'BOM_SOFT', 'QCI', '192.0.2.1');
    const software2 = await apply(app, 'BOM_SOFT', 'CM', '192.0.2.2');
    const instrument = await apply(app, 'BOM', 'QCI', '192.0.2.3');
    const pcba = await apply(app, 'BOM_PCBA', 'QCI', '192.0.2.4');

    expect(software1.status).toBe(200);
    expect(software1.body.data).toMatchObject({
      number_type: 'BOM', category: 'BOM_SOFT', serial_number: 900001,
      full_number: 'BOM-QCI-S0900001',
    });
    expect(software2.body.data.full_number).toBe('BOM-CM-S0900002');
    expect(instrument.body.data.full_number).toBe('BOM-QCI-000142');
    expect(pcba.body.data.full_number).toBe('BOM-PCBA-000143');

    const instrumentList = await request(app).get('/api/applications?category=BOM');
    expect(instrumentList.body.data.data.map(row => row.full_number)).toEqual(['BOM-QCI-000142']);
    const softwareList = await request(app).get('/api/applications?category=BOM_SOFT');
    expect(softwareList.body.data.data.map(row => row.full_number).sort())
      .toEqual(['BOM-CM-S0900002', 'BOM-QCI-S0900001']);
  });

  test('已有 S0 编号即使导入类别或流水字段不正确，也从实际最大号继续', async () => {
    db.prepare(`
      INSERT INTO applications (applicant_name, project_code, number_type, serial_number, full_number, category)
      VALUES ('历史用户', 'QCI', 'HISTORICAL', 1, 'BOM-QCI-S0900007', 'HISTORICAL')
    `).run();
    const next = await apply(app, 'BOM_SOFT', 'CM', '192.0.2.5');
    expect(next.status).toBe(200);
    expect(next.body.data.full_number).toBe('BOM-CM-S0900008');
  });

  test('六位流水号到 999999 时阻止继续发号', async () => {
    db.prepare(`
      INSERT INTO applications (applicant_name, project_code, number_type, serial_number, full_number)
      VALUES ('历史用户', 'QCI', 'HISTORICAL', 1, 'BOM-QCI-S0999999')
    `).run();
    const result = await apply(app, 'BOM_SOFT', 'CM', '192.0.2.6');
    expect(result.status).toBe(409);
    expect(result.body.message).toContain('六位流水号已用完');
    expect(db.prepare('SELECT COUNT(*) AS count FROM applications').get().count).toBe(1);
  });
});
