const { setupTestEnv, closeTestDb, request } = require('./testHelper');

describe('技术文件组合搜索', () => {
  let app;
  let db;

  beforeEach(() => {
    ({ app, db } = setupTestEnv());
    db.exec(`
      CREATE TABLE doc_templates (
        id INTEGER PRIMARY KEY,
        template_type TEXT NOT NULL,
        published_at DATETIME NOT NULL
      )
    `);
    const insert = db.prepare(`
      INSERT INTO applications (applicant_name, document_name, project_code, number_type, category, serial_number, full_number)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insert.run('张三', '控制计划', 'ALPHA01', 'QTD', 'PRODUCT_TECH', 1, 'QTD-ALPHA01-000001');
    insert.run('张三', '测试报告', 'ALPHA01', 'QTD', 'PRODUCT_TECH', 2, 'QTD-ALPHA01-000002');
    insert.run('张三', '控制计划', 'BETA01', 'QTD', 'PRODUCT_TECH', 3, 'QTD-BETA01-000003');
    insert.run('李四', '控制计划', 'ALPHA01', 'QTD', 'PRODUCT_TECH', 4, 'QTD-ALPHA01-000004');
    insert.run('张三', '控制计划', 'ALPHA01', 'CR', null, 5, 'CR-ALPHA01-000005');
  });

  afterEach(() => closeTestDb(db));

  test('项目代号、模糊关键词、申请人和类别共同筛选，并返回正确分页总数', async () => {
    const res = await request(app).get('/api/applications').query({
      project_code: 'alpha',
      keyword: '控制',
      applicant_name: '张',
      category: 'PRODUCT_TECH',
      number_type: 'QTD,DHF,SOP,SOFT,BOM,DRW,QST,HISTORICAL',
      page: 1,
      limit: 1,
    });

    expect(res.status).toBe(200);
    expect(res.body.data.pagination).toMatchObject({ total: 1, totalPages: 1 });
    expect(res.body.data.data.map(record => record.full_number)).toEqual(['QTD-ALPHA01-000001']);
  });

  test('模糊关键词可匹配文档编号和文档名称', async () => {
    const byNumber = await request(app).get('/api/applications').query({ project_code: 'ALPHA', keyword: '000002' });
    const byName = await request(app).get('/api/applications').query({ project_code: 'ALPHA', keyword: '测试报' });

    expect(byNumber.body.data.data.map(record => record.full_number)).toEqual(['QTD-ALPHA01-000002']);
    expect(byName.body.data.data.map(record => record.full_number)).toEqual(['QTD-ALPHA01-000002']);
  });
});
