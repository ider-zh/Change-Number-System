import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Search, Trash2 } from 'lucide-react';
import { Layout } from '../components/Layout';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { fixtureAPI, type FixtureRequest } from '../services';
import { formatBeijingTime } from '../utils/timezone';
import { isSuperAdminSession } from '../utils/adminSession';

interface RequestPage {
  data: FixtureRequest[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

interface DeletionLog {
  id: number;
  full_number: string;
  document_name: string;
  applicant_name: string;
  issued_at: string;
  deleted_by: string;
  deleted_at: string;
}

interface DeletionLogPage {
  data: DeletionLog[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const typeNames = { FT: '工装治具', AM: '辅助物料', TL: '工具' };

export function AdminFixturesPage() {
  const isSuperAdmin = isSuperAdminSession();
  const [records, setRecords] = useState<FixtureRequest[]>([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 10, total: 0, totalPages: 1 });
  const [page, setPage] = useState(1);
  const [draftSearch, setDraftSearch] = useState('');
  const [draftType, setDraftType] = useState('');
  const [search, setSearch] = useState('');
  const [typeCode, setTypeCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [logs, setLogs] = useState<DeletionLog[]>([]);
  const [logPage, setLogPage] = useState(1);
  const [logPagination, setLogPagination] = useState({ page: 1, limit: 10, total: 0, totalPages: 1 });
  const [logError, setLogError] = useState('');

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fixtureAPI.getAdminRequests({ page, limit: 10, search, type_code: typeCode });
      const result = (response as { data: RequestPage }).data;
      if (page > result.pagination.totalPages) {
        setPage(result.pagination.totalPages);
        return;
      }
      setRecords(result.data);
      setPagination(result.pagination);
    } catch (caught) {
      setError((caught as { message?: string }).message || '加载编号记录失败');
    } finally {
      setLoading(false);
    }
  }, [page, search, typeCode]);

  useEffect(() => { void loadRecords(); }, [loadRecords]);

  const loadLogs = useCallback(async () => {
    if (!isSuperAdmin) return;
    try {
      const response = await fixtureAPI.getDeletionLogs({ page: logPage, limit: 10 });
      const result = (response as { data: DeletionLogPage }).data;
      setLogs(result.data);
      setLogPagination(result.pagination);
      setLogError('');
    } catch (caught) {
      setLogError((caught as { message?: string }).message || '加载删除日志失败');
    }
  }, [isSuperAdmin, logPage]);

  useEffect(() => { void loadLogs(); }, [loadLogs]);

  const applyFilters = () => {
    setPage(1);
    setSearch(draftSearch.trim());
    setTypeCode(draftType);
  };

  const handleDelete = async (entry: { id: number; full_number: string }) => {
    if (!window.confirm(`确定删除编号 ${entry.full_number} 吗？删除后该编号可重新发放，操作会保留日志。`)) return;
    setDeletingId(entry.id);
    setMessage('');
    setError('');
    try {
      await fixtureAPI.deleteNumber(entry.id);
      setMessage(`已删除编号 ${entry.full_number}`);
      await loadRecords();
      if (logPage === 1) await loadLogs();
      else setLogPage(1);
    } catch (caught) {
      setError((caught as { message?: string }).message || '删除编号失败');
    } finally {
      setDeletingId(null);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    setError('');
    try {
      await fixtureAPI.exportCSV();
    } catch {
      setError('导出失败，请重新登录后重试');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Layout>
      <div className="max-w-7xl mx-auto p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-slate-900">工装治具编号管理</h1>
            <p className="mt-1 text-sm text-muted-foreground">查找 FT、AM、TL 编号；超级管理员删除误录编号后，该号码可重新发放，并保留删除日志。</p>
          </div>
          <div className="flex gap-2">
            <Link to="/fixtures"><Button variant="outline">查看申请页面</Button></Link>
            <Button onClick={handleExport} disabled={exporting} className="gap-2">
              <Download size={16} />{exporting ? '导出中...' : '导出记录'}
            </Button>
          </div>
        </div>

        <Card>
          <CardHeader><CardTitle>申请记录与编号</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <div className="flex flex-wrap gap-3">
              <Input value={draftSearch} onChange={event => setDraftSearch(event.target.value)}
                onKeyDown={event => { if (event.key === 'Enter') applyFilters(); }}
                placeholder="搜索完整编号、工装治具名称、种类或申请人" className="min-w-64 flex-1" />
              <select value={draftType} onChange={event => setDraftType(event.target.value)}
                className="h-10 rounded-md border border-input bg-background px-3 text-sm">
                <option value="">全部类别</option>
                <option value="FT">FT · 工装治具</option>
                <option value="AM">AM · 辅助物料</option>
                <option value="TL">TL · 工具</option>
              </select>
              <Button onClick={applyFilters} className="gap-2"><Search size={16} />查询</Button>
            </div>

            {message && <p role="status" className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{message}</p>}
            {error && <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

            {loading ? <p className="py-10 text-center text-muted-foreground">加载中...</p> : records.length === 0 ? (
              <p className="py-10 text-center text-muted-foreground">没有找到匹配的编号</p>
            ) : (
              <div className="space-y-4">
                {records.map(record => (
                  <div key={record.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-base font-semibold text-slate-900">{record.base_number}</span>
                          <span className="rounded-full bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-700">{typeNames[record.type_code]}</span>
                          {record.label && <span className="text-sm text-slate-600">{record.label}</span>}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">申请 #{record.id} · {record.applicant_name} · {formatBeijingTime(record.created_at)} · {record.quantity} 个编号</p>
                        <p className="mt-1 text-sm text-slate-700">工装治具名称：{record.document_name || '未填写（旧记录）'}</p>
                      </div>
                    </div>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {(record.number_entries || []).map(entry => (
                        <div key={entry.id} className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                          <span className="min-w-0 break-all font-mono text-sm font-medium text-slate-800">{entry.full_number}</span>
                          {isSuperAdmin && <Button variant="ghost" size="sm" className="shrink-0 text-red-600 hover:bg-red-50 hover:text-red-700"
                            disabled={deletingId !== null} onClick={() => handleDelete(entry)}
                            aria-label={`删除 ${entry.full_number}`} title={`删除 ${entry.full_number}`}>
                            <Trash2 size={16} />
                          </Button>}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between gap-4 text-sm text-muted-foreground">
              <span>共 {pagination.total} 条申请 · 第 {pagination.page} / {pagination.totalPages} 页</span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={loading || page <= 1} onClick={() => setPage(page - 1)}>上一页</Button>
                <Button variant="outline" size="sm" disabled={loading || page >= pagination.totalPages} onClick={() => setPage(page + 1)}>下一页</Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {isSuperAdmin && <Card>
          <CardHeader><CardTitle>编号删除日志</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {logError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{logError}</p>}
            {logs.length === 0 ? <p className="py-8 text-center text-muted-foreground">暂无删除记录</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b bg-slate-50 text-slate-600"><tr>
                    <th className="px-4 py-3">删除时间</th><th className="px-4 py-3">编号</th>
                    <th className="px-4 py-3">工装治具名称</th><th className="px-4 py-3">原申请人</th><th className="px-4 py-3">操作人</th>
                  </tr></thead>
                  <tbody>{logs.map(log => <tr key={log.id} className="border-b last:border-0">
                    <td className="px-4 py-3 whitespace-nowrap">{formatBeijingTime(log.deleted_at)}</td>
                    <td className="px-4 py-3 font-mono font-medium">{log.full_number}</td>
                    <td className="px-4 py-3">{log.document_name || '-'}</td>
                    <td className="px-4 py-3">{log.applicant_name}</td>
                    <td className="px-4 py-3">{log.deleted_by}</td>
                  </tr>)}</tbody>
                </table>
              </div>
            )}
            <div className="flex items-center justify-between gap-4 text-sm text-muted-foreground">
              <span>共 {logPagination.total} 条 · 第 {logPagination.page} / {logPagination.totalPages} 页</span>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={logPage <= 1} onClick={() => setLogPage(logPage - 1)}>上一页</Button>
                <Button variant="outline" size="sm" disabled={logPage >= logPagination.totalPages} onClick={() => setLogPage(logPage + 1)}>下一页</Button>
              </div>
            </div>
          </CardContent>
        </Card>}
      </div>
    </Layout>
  );
}
