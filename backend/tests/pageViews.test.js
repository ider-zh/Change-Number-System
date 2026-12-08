const { setupTestEnv, generateAdminToken, request } = require('./testHelper');

describe('前台访问量统计', () => {
  let app;
  let db;
  let close;

  beforeEach(() => { ({ app, db, close } = setupTestEnv()); });
  afterEach(() => close());

  test('只统计白名单中的前台页面，按北京时间日期累计', async () => {
    expect((await request(app).post('/api/page-views').send({ path: '/admin/dashboard' })).status).toBe(400);
    expect((await request(app).post('/api/page-views').send({ path: '/fixtures' })).status).toBe(200);
    expect((await request(app).post('/api/page-views').send({ path: '/fixtures' })).status).toBe(200);
    expect((await request(app).post('/api/page-views').send({ path: '/' })).status).toBe(200);
    db.prepare("INSERT INTO page_views (page_path, view_date, view_count) VALUES ('/fixtures', '2020-01-01', 7)").run();
    expect(db.prepare("SELECT view_count FROM page_views WHERE page_path = '/fixtures' AND view_date <> '2020-01-01'").get().view_count).toBe(2);
    expect(db.prepare("SELECT view_date FROM page_views WHERE page_path = '/fixtures' AND view_date <> '2020-01-01'").get().view_date)
      .toBe(db.prepare("SELECT date('now', '+8 hours') AS today").get().today);
    const summary = await request(app).get('/api/page-views/summary')
      .set('Authorization', `Bearer ${generateAdminToken()}`);
    expect(summary.body.data.pages.find(page => page.path === '/fixtures'))
      .toEqual(expect.objectContaining({ total: 9, today: 2, last_30_days: 2 }));
  });

  test('访问量明细仅超级管理员可查看，含全部页面及近三十天记录', async () => {
    await request(app).post('/api/page-views').send({ path: '/technical-document' });
    expect((await request(app).get('/api/page-views/summary')).status).toBe(401);
    expect((await request(app).get('/api/page-views/summary')
      .set('Authorization', `Bearer ${generateAdminToken('manager')}`)).status).toBe(403);
    const result = await request(app).get('/api/page-views/summary')
      .set('Authorization', `Bearer ${generateAdminToken()}`);
    expect(result.status).toBe(200);
    expect(result.body.data.pages.find(page => page.path === '/technical-document'))
      .toEqual(expect.objectContaining({ name: '技术文件', total: 1, today: 1, last_30_days: 1 }));
    expect(result.body.data.pages.find(page => page.path === '/fixtures').total).toBe(0);
    expect(result.body.data.daily).toEqual([expect.objectContaining({ page_path: '/technical-document', view_count: 1 })]);
  });
});
