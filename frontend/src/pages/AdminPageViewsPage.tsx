import { useEffect, useState } from 'react';
import { Layout } from '../components/Layout';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { pageViewAPI, type PageViewSummary } from '../services';

export function AdminPageViewsPage() {
  const [summary, setSummary] = useState<PageViewSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    pageViewAPI.getSummary().then(response => {
      if (active) setSummary((response as { data: PageViewSummary }).data);
    }).catch((caught: { message?: string }) => {
      if (active) setError(caught.message || '加载访问量失败');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const names = new Map(summary?.pages.map(page => [page.path, page.name]) || []);
  const allVisits = summary?.pages.reduce((sum, page) => sum + page.total, 0) || 0;

  return (
    <Layout>
      <div className="max-w-7xl mx-auto p-6 space-y-6">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">前台访问量</h1>
          <p className="mt-1 text-sm text-muted-foreground">这里统计网页被打开或进入的累计次数，不统计取号数量。日期以北京时间为准；从启用后开始累计。</p>
        </div>
        {loading ? <p className="py-12 text-center text-muted-foreground">加载中...</p> : error ? (
          <p role="alert" className="rounded-lg bg-red-50 p-4 text-red-700">{error}</p>
        ) : summary && (
          <>
            <Card>
              <CardHeader><CardTitle>访问概览</CardTitle></CardHeader>
              <CardContent>
                <div className="mb-5 rounded-xl border border-sky-100 bg-sky-50 p-4">
                  <p className="text-sm text-sky-700">前台累计访问</p>
                  <p className="mt-1 text-3xl font-bold text-sky-900">{allVisits.toLocaleString()}</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {summary.pages.map(page => (
                    <div key={page.path} className="rounded-xl border border-slate-200 bg-white p-4">
                      <p className="font-semibold text-slate-900">{page.name}</p>
                      <p className="mt-1 font-mono text-xs text-slate-500">{page.path}</p>
                      <p className="mt-4 text-2xl font-bold text-slate-900">{page.total.toLocaleString()}</p>
                      <p className="mt-1 text-xs text-slate-500">今日 {page.today} · 近 30 天 {page.last_30_days}</p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>近 30 天每日记录</CardTitle></CardHeader>
              <CardContent>
                {summary.daily.length === 0 ? <p className="py-8 text-center text-muted-foreground">暂无访问记录</p> : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b bg-slate-50 text-slate-600"><tr>
                        <th className="px-4 py-3">日期</th><th className="px-4 py-3">页面</th><th className="px-4 py-3 text-right">访问次数</th>
                      </tr></thead>
                      <tbody>
                        {summary.daily.map(row => (
                          <tr key={`${row.view_date}:${row.page_path}`} className="border-b last:border-0">
                            <td className="px-4 py-3 font-mono">{row.view_date}</td>
                            <td className="px-4 py-3">{names.get(row.page_path) || row.page_path}</td>
                            <td className="px-4 py-3 text-right font-semibold">{row.view_count}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </Layout>
  );
}
