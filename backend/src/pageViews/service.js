const PAGES = [
  { path: '/', name: '首页' },
  { path: '/change-management', name: '变更管理' },
  { path: '/technical-document', name: '技术文件' },
  { path: '/fixtures', name: '工装治具' },
  { path: '/guide/ten-qna', name: '使用指南' },
];

function initializePageViewSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS page_views (
      page_path TEXT NOT NULL,
      view_date TEXT NOT NULL,
      view_count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (page_path, view_date)
    );
  `);
}

function recordPageView(db, path) {
  if (typeof path !== 'string' || !PAGES.some(page => page.path === path)) return false;
  db.prepare(`
    INSERT INTO page_views (page_path, view_date, view_count)
    VALUES (?, date('now', '+8 hours'), 1)
    ON CONFLICT(page_path, view_date) DO UPDATE SET view_count = view_count + 1
  `).run(path);
  return true;
}

function getPageViewSummary(db) {
  const totals = db.prepare(`
    SELECT page_path, SUM(view_count) AS total,
      SUM(CASE WHEN view_date = date('now', '+8 hours') THEN view_count ELSE 0 END) AS today,
      SUM(CASE WHEN view_date >= date('now', '+8 hours', '-29 days') THEN view_count ELSE 0 END) AS last_30_days
    FROM page_views GROUP BY page_path
  `).all();
  const byPath = new Map(totals.map(row => [row.page_path, row]));
  const daily = db.prepare(`
    SELECT page_path, view_date, view_count FROM page_views
    WHERE view_date >= date('now', '+8 hours', '-29 days')
    ORDER BY view_date DESC, page_path
  `).all();
  return {
    pages: PAGES.map(page => ({
      ...page,
      total: byPath.get(page.path)?.total || 0,
      today: byPath.get(page.path)?.today || 0,
      last_30_days: byPath.get(page.path)?.last_30_days || 0,
    })),
    daily,
  };
}

module.exports = { PAGES, initializePageViewSchema, recordPageView, getPageViewSummary };
