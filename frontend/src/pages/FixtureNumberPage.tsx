import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Layout } from '../components/Layout';
import { FixtureNumberForm } from '../components/FixtureNumberForm';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { fixtureAPI, type FixtureRequest, type FixtureStatsRow } from '../services';
import { formatBeijingTime } from '../utils/timezone';
import { getDocumentNameConflict, type DocumentNameConflict } from '../utils/documentNameConflict';

const TYPE_NAMES = { FT: '工装治具', AM: '辅助物料', TL: '工具' } as const;
const TYPES = ['FT', 'AM', 'TL'] as const;

interface RequestPage {
  data: FixtureRequest[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

interface RequestFilters {
  projectCode: string;
  search: string;
  applicantName: string;
  typeCode: string;
}

export function FixtureNumberPage() {
  const [records, setRecords] = useState<FixtureRequest[]>([]);
  const [stats, setStats] = useState<FixtureStatsRow[]>([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 8, total: 0, totalPages: 1 });
  const [draftProject, setDraftProject] = useState('');
  const [draftSearch, setDraftSearch] = useState('');
  const [draftApplicant, setDraftApplicant] = useState('');
  const [draftType, setDraftType] = useState('');
  const [filters, setFilters] = useState<RequestFilters>({ projectCode: '', search: '', applicantName: '', typeCode: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [editing, setEditing] = useState<FixtureRequest | null>(null);
  const [editName, setEditName] = useState('');
  const [editLabel, setEditLabel] = useState('');
  const [editError, setEditError] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editConflict, setEditConflict] = useState<DocumentNameConflict | null>(null);
  const isAdmin = localStorage.getItem('isAdmin') === 'true';

  const loadRecords = useCallback(async (page: number, appliedFilters: RequestFilters) => {
    setLoading(true);
    setError('');
    try {
      const params: Parameters<typeof fixtureAPI.getRequests>[0] = { page, limit: pagination.limit };
      if (appliedFilters.projectCode) params.project_code = appliedFilters.projectCode;
      if (appliedFilters.search) params.search = appliedFilters.search;
      if (appliedFilters.applicantName) params.applicant_name = appliedFilters.applicantName;
      if (appliedFilters.typeCode) params.type_code = appliedFilters.typeCode;
      const [recordsResponse, statsResponse] = await Promise.all([
        fixtureAPI.getRequests(params),
        fixtureAPI.getStats(),
      ]);
      const recordPage = (recordsResponse as { data: RequestPage }).data;
      setRecords(recordPage.data || []);
      setPagination(recordPage.pagination);
      setStats((statsResponse as { data: FixtureStatsRow[] }).data || []);
    } catch {
      setError('加载工装申请记录失败');
    } finally {
      setLoading(false);
    }
  }, [pagination.limit]);

  useEffect(() => {
    loadRecords(pagination.page, filters);
  }, [loadRecords, pagination.page, filters]);

  const applyFilter = () => {
    setFilters({
      projectCode: draftProject.trim(),
      search: draftSearch.trim(),
      applicantName: draftApplicant.trim(),
      typeCode: draftType,
    });
    setPagination(previous => ({ ...previous, page: 1 }));
  };

  const onApplicationSubmitted = () => {
    setPagination(previous => ({ ...previous, page: 1 }));
    loadRecords(1, filters);
  };

  const handleExport = async () => {
    setExporting(true);
    setExportError('');
    try {
      await fixtureAPI.exportCSV();
    } catch {
      setExportError('导出工装申请记录失败，请重新登录后重试');
    } finally {
      setExporting(false);
    }
  };

  const beginEdit = (record: FixtureRequest) => {
    setEditing(record);
    setEditName(record.document_name);
    setEditLabel(record.label);
    setEditError('');
    setEditConflict(null);
  };

  const saveEdit = async (confirmDuplicate = false) => {
    if (!editing || editSaving) return;
    const documentName = editName.trim();
    if (!documentName || documentName.length > 150) { setEditError('请填写 1–150 字的工装治具名称'); return; }
    if (editLabel.trim().length > 100) { setEditError('种类名称不能超过 100 字'); return; }
    setEditSaving(true);
    setEditError('');
    try {
      await fixtureAPI.updateRequest(editing.id, { document_name: documentName, label: editLabel.trim(), ...(confirmDuplicate ? { confirmDuplicate: true } : {}) });
      setEditing(null);
      setEditConflict(null);
      await loadRecords(pagination.page, filters);
    } catch (cause: unknown) {
      const conflict = getDocumentNameConflict(cause);
      if (conflict) setEditConflict(conflict);
      else setEditError(cause && typeof cause === 'object' && 'message' in cause ? String(cause.message) : '修改失败，请重试');
    } finally {
      setEditSaving(false);
    }
  };

  const totalApplications = stats.reduce((sum, row) => sum + row.applications, 0);
  const typeTotals = Object.fromEntries(TYPES.map(type => [type, stats.filter(row => row.type_code === type).reduce((sum, row) => sum + row.applications, 0)])) as Record<typeof TYPES[number], number>;

  return (
    <Layout>
      <div className="max-w-6xl mx-auto p-6 space-y-6">
        <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr] min-h-[calc(100vh-7rem)]">
          <div className="min-w-0">
            <FixtureNumberForm onApplicationSubmitted={onApplicationSubmitted} />
          </div>
          <div className="min-w-0">
            <Card>
              <CardHeader>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <CardTitle>工装治具申请记录</CardTitle>
                  {isAdmin && <Button variant="default" onClick={handleExport} disabled={exporting}>{exporting ? '导出中...' : '导出记录'}</Button>}
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {exportError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{exportError}</p>}
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-3 bg-sky-50/60 border border-sky-100 rounded-lg px-3 py-2 text-center shadow-sm flex items-center justify-between">
                    <span className="text-[11px] text-slate-500 font-bold uppercase tracking-wider">总申请数量</span>
                    <span className="text-xl font-black font-mono text-sky-600">{totalApplications}</span>
                  </div>
                  {TYPES.map(type => <div key={type} className="bg-slate-50 border border-slate-100 rounded-lg px-2 py-1.5 text-center shadow-sm">
                    <span className="block text-[10px] text-slate-500 font-medium">{TYPE_NAMES[type]}</span>
                    <span className="block text-sm font-bold font-mono text-slate-700">{typeTotals[type]}</span>
                  </div>)}
                </div>

                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input aria-label="项目代号" value={draftProject} onChange={event => setDraftProject(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') applyFilter(); }} placeholder="请输入项目代号，如QCI" />
                    <Input aria-label="模糊查询" value={draftSearch} onChange={event => setDraftSearch(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') applyFilter(); }} placeholder="模糊查询编号、工装治具名称、种类名称或申请人" />
                    <Input aria-label="申请人姓名" value={draftApplicant} onChange={event => setDraftApplicant(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') applyFilter(); }} placeholder="输入申请人姓名" />
                    <select aria-label="工装类别" value={draftType} onChange={event => setDraftType(event.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-sky-500 focus:ring-1 focus:ring-sky-500">
                      <option value="">全部类别</option>
                      {TYPES.map(type => <option key={type} value={type}>{TYPE_NAMES[type]} · {type}</option>)}
                    </select>
                  </div>
                  <div className="flex justify-end">
                    <Button onClick={applyFilter} className="w-full sm:w-auto">查询</Button>
                  </div>
                </div>

                {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
                {loading ? <div className="text-center py-10 text-muted-foreground">加载中...</div> :
                  <div className="overflow-x-auto rounded-lg border shadow-sm">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-muted text-xs md:text-sm"><tr>
                        <th className="px-3.5 py-3 font-semibold whitespace-nowrap">申请人</th>
                        <th className="px-3.5 py-3 font-semibold whitespace-nowrap">工装编号</th>
                        <th className="px-3.5 py-3 font-semibold whitespace-nowrap">工装治具名称</th>
                        <th className="px-3.5 py-3 font-semibold whitespace-nowrap">种类名称</th>
                        <th className="px-3.5 py-3 font-semibold whitespace-nowrap">操作</th>
                      </tr></thead>
                      <tbody className="text-xs md:text-sm">
                        {records.length === 0 ? <tr><td colSpan={5} className="px-3.5 py-8 text-center text-muted-foreground">暂无记录</td></tr> : records.map(record =>
                          <tr key={record.id} className="border-b align-top hover:bg-muted/50">
                            <td className="px-3.5 py-3 whitespace-nowrap text-slate-700"><div>{record.applicant_name}</div><div className="mt-1 text-[10px] text-slate-400">{formatBeijingTime(record.created_at)}</div></td>
                            <td className="px-3.5 py-3 font-medium text-slate-800 font-mono">{record.numbers.map(number => <div key={number} className="whitespace-nowrap select-all">{number}</div>)}<span className="text-[10px] font-sans text-sky-700">{record.quantity} 个编号</span></td>
                            <td className="px-3.5 py-3 text-slate-700">{record.document_name || '-'}</td>
                            <td className="px-3.5 py-3 text-slate-600">{record.label || '-'}</td>
                            <td className="px-3.5 py-3"><Button type="button" variant="outline" size="sm" onClick={() => beginEdit(record)}>修改</Button></td>
                          </tr>)}
                      </tbody>
                    </table>
                  </div>}
                {!loading && pagination.total > 0 && <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pt-3 border-t border-slate-200">
                  <span className="text-sm text-slate-600">共 {pagination.total} 条申请记录</span>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" disabled={pagination.page <= 1} onClick={() => setPagination(previous => ({ ...previous, page: previous.page - 1 }))}>上一页</Button>
                    <span className="text-sm text-slate-700">第 {pagination.page} / {pagination.totalPages} 页</span>
                    <Button variant="outline" size="sm" disabled={pagination.page >= pagination.totalPages} onClick={() => setPagination(previous => ({ ...previous, page: previous.page + 1 }))}>下一页</Button>
                  </div>
                </div>}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
      {editing && <div role="dialog" aria-modal="true" aria-labelledby="fixture-edit-title" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
        <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
          <div className="border-b border-slate-100 px-6 py-4"><h2 id="fixture-edit-title" className="text-lg font-bold text-slate-900">修改工装申请记录</h2><p className="mt-1 font-mono text-xs text-slate-500">{editing.numbers.join('、')}</p></div>
          <form onSubmit={(event: FormEvent) => { event.preventDefault(); void saveEdit(); }} className="space-y-4 p-6">
            <label className="block text-sm font-medium text-slate-700">工装治具名称 <span className="text-red-600">*</span><Input className="mt-1" value={editName} maxLength={150} required onChange={event => { setEditName(event.target.value); setEditConflict(null); }} /></label>
            <label className="block text-sm font-medium text-slate-700">种类名称<Input className="mt-1" value={editLabel} maxLength={100} onChange={event => setEditLabel(event.target.value)} /></label>
            <p className="text-xs leading-5 text-slate-500">种类名称属于种类编号 {editing.base_number}，修改后该种类的所有申请记录会同步显示新名称。</p>
            {editError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{editError}</p>}
            <div className="flex justify-end gap-3 pt-2"><Button type="button" variant="outline" onClick={() => setEditing(null)} disabled={editSaving}>取消</Button><Button type="submit" disabled={editSaving}>{editSaving ? '保存中...' : '保存修改'}</Button></div>
          </form>
        </div>
      </div>}
      {editing && editConflict && <div role="dialog" aria-modal="true" aria-labelledby="fixture-edit-duplicate-title" className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
        <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
          <div className="flex items-center gap-3 border-b border-amber-100 bg-amber-50 px-6 py-4"><span className="text-2xl">⚠️</span><h2 id="fixture-edit-duplicate-title" className="text-lg font-bold text-slate-900">{editConflict.message === '当前项目已存在同名文件' ? '当前项目已存在同名工装治具' : '发现相似工装治具名称'}</h2></div>
          <div className="space-y-3 p-6 text-sm text-slate-700"><p>同一项目中已有以下记录，请确认是否仍要保存。</p>{editConflict.matches.map(match => <div key={match.full_number} className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2"><div className="font-medium">{match.document_name}</div><div className="mt-0.5 font-mono text-xs text-slate-500">{match.full_number}</div></div>)}</div>
          <div className="flex justify-end gap-3 border-t border-slate-100 bg-slate-50 px-6 py-4"><Button type="button" autoFocus onClick={() => setEditConflict(null)}>不再保存</Button><Button type="button" variant="outline" onClick={() => { setEditConflict(null); void saveEdit(true); }} disabled={editSaving}>仍要保存</Button></div>
        </div>
      </div>}
    </Layout>
  );
}
