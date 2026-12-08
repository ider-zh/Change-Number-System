import { useEffect, useState } from 'react';
import { Layout } from '../components/Layout';
import { MaintenanceTabs } from '../components/MaintenanceTabs';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { adminLogAPI, type AdminOperationLogResult } from '../services';
import { formatBeijingTime } from '../utils/timezone';

const actions = ['全部操作', '删除', '新增', '修改', '审核', '导入', '上传', '发布', '改名', '登录', '登出', '修改密码'];
const resources = ['全部页面', '申请记录', '工装治具', '项目代号', '编号类型', '技术文件', '技术文件关键字', '质量体系代号', '变更进度', '贡献者', '指南问答', '文档模板', '系统设置', '管理员账户'];

export function AdminLogsPage() {
  const [action, setAction] = useState('');
  const [resource, setResource] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<AdminOperationLogResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    adminLogAPI.getAll({ page, action: action || undefined, resource: resource || undefined })
      .then(response => { if (active) { setResult((response as { data: AdminOperationLogResult }).data); setError(''); } })
      .catch((caught: { message?: string }) => { if (active) setError(caught.message || '加载日志失败'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [page, action, resource]);

  return (
    <Layout>
      <div className="max-w-7xl mx-auto p-6">
        <MaintenanceTabs />
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-slate-900">操作日志</h1>
          <p className="mt-1 text-sm text-slate-500">查看各后台页面的删除记录和管理员操作。新操作从启用日志后开始记录，已有工装治具删除记录也会显示。</p>
        </div>
        <Card>
          <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle>日志记录{result ? ` · ${result.total} 条` : ''}</CardTitle>
            <div className="flex flex-wrap gap-2">
              <select aria-label="操作类型" value={action} onChange={event => { setLoading(true); setError(''); setAction(event.target.value); setPage(1); }}
                className="rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
                {actions.map((label, index) => <option key={label} value={index ? label : ''}>{label}</option>)}
              </select>
              <select aria-label="所属页面" value={resource} onChange={event => { setLoading(true); setError(''); setResource(event.target.value); setPage(1); }}
                className="rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
                {resources.map((label, index) => <option key={label} value={index ? label : ''}>{label}</option>)}
              </select>
            </div>
          </CardHeader>
          <CardContent>
            {error ? <p role="alert" className="rounded-lg bg-red-50 p-4 text-red-700">{error}</p> : loading ? (
              <p className="py-12 text-center text-slate-500">加载中...</p>
            ) : !result?.data.length ? (
              <p className="py-12 text-center text-slate-500">暂无符合条件的日志</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b bg-slate-50 text-slate-600"><tr>
                    <th className="px-4 py-3">时间（北京时间）</th>
                    <th className="px-4 py-3">操作人</th>
                    <th className="px-4 py-3">页面</th>
                    <th className="px-4 py-3">操作</th>
                    <th className="px-4 py-3">对象</th>
                  </tr></thead>
                  <tbody>
                    {result.data.map(row => (
                      <tr key={row.id} className="border-b last:border-0">
                        <td className="whitespace-nowrap px-4 py-3 text-slate-500">{formatBeijingTime(row.created_at)}</td>
                        <td className="px-4 py-3 font-medium text-slate-900">{row.actor}</td>
                        <td className="whitespace-nowrap px-4 py-3">{row.resource}</td>
                        <td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-xs font-medium ${row.action === '删除' ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-700'}`}>{row.action}</span></td>
                        <td className="max-w-sm break-all px-4 py-3 text-slate-600">{row.target || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!!result && result.totalPages > 1 && (
              <div className="mt-5 flex items-center justify-end gap-3 text-sm">
                <Button variant="outline" size="sm" disabled={page <= 1 || loading} onClick={() => { setLoading(true); setError(''); setPage(page - 1); }}>上一页</Button>
                <span>{page} / {result.totalPages}</span>
                <Button variant="outline" size="sm" disabled={page >= result.totalPages || loading} onClick={() => { setLoading(true); setError(''); setPage(page + 1); }}>下一页</Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </Layout>
  );
}
