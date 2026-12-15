import React, { useState, useEffect, useCallback } from 'react';
import { projectAPI, applicationAPI, settingsAPI, technicalDocumentAPI } from '../services';
import type { QualitySystemCode } from '../services';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { FilterableProjectSelector } from './FilterableProjectSelector';
import { CapVerification } from './CapVerification';
import { Copy, Check } from 'lucide-react';
import { TECH_CATEGORIES, BOM_SUBTYPES } from './technicalDocumentConstants';
import { getDocumentNameConflict, type DocumentNameConflict } from '../utils/documentNameConflict';

interface ProjectItem {
  id: number;
  code: string;
  name: string;
  status: string;
  created_at: string;
}

interface TechnicalDocumentFormProps {
  onApplicationSubmitted?: () => void;
}

export function TechnicalDocumentForm({ onApplicationSubmitted }: TechnicalDocumentFormProps) {
  const [formData, setFormData] = useState({
    applicant_name: '',
    document_name: '',
    category: '',
    bomSubType: 'BOM' as string,
    project_code: '',
    source_number: '',
  });
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [qualityCodes, setQualityCodes] = useState<QualitySystemCode[]>([{ id: 0, code: 'CM', created_at: '' }]);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [isCoolingDown, setIsCoolingDown] = useState(false);
  const [cooldownConfig, setCooldownConfig] = useState(10);
  const [copiedNumber, setCopiedNumber] = useState<string | null>(null);
  const [captchaKey, setCaptchaKey] = useState(0);
  const [capToken, setCapToken] = useState<string | null>(null);
  const [dupConflict, setDupConflict] = useState<DocumentNameConflict | null>(null);
  const [pendingPayload, setPendingPayload] = useState<Record<string, unknown> | null>(null);

  const selectedCategory = TECH_CATEGORIES.find(c => c.code === formData.category);
  const needProject = selectedCategory?.needProject ?? false;
  const needKeyword = formData.category === 'OTHER_QUALITY_SYSTEM';

  const handleCaptchaReset = useCallback(() => {
    setCapToken(null);
  }, []);

  const loadProjects = useCallback(async () => {
    try {
      const projectsRes = await projectAPI.getAll('approved,pending');
      const rawProjects = (projectsRes as { data: ProjectItem[] }).data || [];
      setProjects(rawProjects);
    } catch (err) {
      console.error('加载项目失败', err);
    }
  }, []);

  const loadQualityCodes = useCallback(async () => {
    try {
      const res = await technicalDocumentAPI.getQualitySystemCodes();
      setQualityCodes((res as { data: QualitySystemCode[] }).data || []);
    } catch (err) {
      console.error('加载关键代号失败', err);
    }
  }, []);

  const loadCooldown = useCallback(async () => {
    try {
      const res = await settingsAPI.getCooldown();
      const cooldown = (res as { data: { cooldown_seconds: number } }).data?.cooldown_seconds;
      if (cooldown) {
        setCooldownConfig(cooldown);
      }
    } catch (err) {
      console.error('加载冷却时间失败', err);
    }
  }, []);

  useEffect(() => {
    loadProjects();
    loadCooldown();
    loadQualityCodes();
  }, [loadProjects, loadCooldown, loadQualityCodes]);

  const startCooldown = useCallback((seconds?: number) => {
    const cooldownTime = seconds || cooldownConfig;
    setIsCoolingDown(true);
    setCooldownSeconds(cooldownTime);
    const interval = setInterval(() => {
      setCooldownSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setIsCoolingDown(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [cooldownConfig]);

  const copyToClipboard = useCallback(async (number: string) => {
    try {
      await navigator.clipboard.writeText(number);
      setCopiedNumber(number);
      setTimeout(() => setCopiedNumber(null), 2000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = number;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopiedNumber(number);
      setTimeout(() => setCopiedNumber(null), 2000);
    }
  }, []);

  const submitApplication = useCallback(async (payload: Record<string, unknown>) => {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const response = await applicationAPI.create(payload as Parameters<typeof applicationAPI.create>[0]);
      const fullNumber = (response as { data: { full_number: string } }).data?.full_number || '申请成功';
      setResult(fullNumber);

      if (onApplicationSubmitted) {
        onApplicationSubmitted();
      }

      startCooldown();
      setFormData(prev => ({ ...prev, project_code: prev.category === 'OTHER_QUALITY_SYSTEM' ? 'CM' : '', source_number: '' }));
      setCapToken(null);
      setCaptchaKey(prev => prev + 1);
      setDupConflict(null);
      setPendingPayload(null);
    } catch (err: unknown) {
      const info = err as {
        response?: { status: number; data?: { message?: string; error?: { retryAfter?: number } } };
        error?: { retryAfter?: number };
        message?: string;
      };
      const conflict = getDocumentNameConflict(err);
      if (conflict) {
        setDupConflict(conflict);
        setPendingPayload(payload);
      } else if (info.response?.status === 429 || info.error?.retryAfter) {
        const retryAfter = info.response?.data?.error?.retryAfter || info.error?.retryAfter || cooldownConfig;
        setError(`请求过于频繁，请等待 ${retryAfter} 秒后再次取号`);
        startCooldown(retryAfter);
      } else {
        setError(info.response?.data?.message || info.message || '提交申请失败');
      }
    } finally {
      setLoading(false);
    }
  }, [onApplicationSubmitted, cooldownConfig, startCooldown]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.applicant_name.trim()) {
      setError('请填写申请人姓名');
      return;
    }
    if (!formData.document_name.trim()) {
      setError('请填写文档名称');
      return;
    }
    if (!formData.category) {
      setError('请选择文件类别');
      return;
    }
    if (needProject && !formData.project_code.trim()) {
      setError('请选择项目代号');
      return;
    }
    if (needKeyword && !formData.project_code.trim()) {
      setError('请选择关键代号');
      return;
    }
    if (formData.category === 'RECORD_FORM' && !formData.source_number.trim()) {
      setError('请填写源文件编号');
      return;
    }
    if (!capToken) {
      setError('请完成人机验证');
      return;
    }
    if (isCoolingDown) {
      setError(`请等待 ${cooldownSeconds} 秒后可再次取号`);
      return;
    }

    // BOM 类别提交其子类型 code，其余提交类别 code 本身
    const finalCategory = formData.category === 'BOM' ? formData.bomSubType : formData.category;
    const projectCode = needProject || needKeyword ? formData.project_code.trim() : '';
    const payload: Record<string, unknown> = {
      applicant_name: formData.applicant_name.trim(),
      document_name: formData.document_name.trim(),
      category: finalCategory,
      capToken,
    };
    if (formData.category === 'RECORD_FORM') {
      payload.source_number = formData.source_number.trim();
    } else {
      payload.project_code = projectCode;
    }

    await submitApplication(payload);
  };

  return (
    <>
    <Card className="w-full max-w-full relative overflow-hidden border-2 border-sky-300/30 shadow-2xl shadow-sky-200/40">
      <div className="absolute inset-0 bg-gradient-to-br from-sky-50 via-transparent to-white pointer-events-none" />
      <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-sky-500 via-cyan-500 to-blue-500 animate-pulse" />
      <CardHeader className="relative bg-gradient-to-r from-sky-50 via-cyan-50 to-slate-50 border-b border-sky-200/60">
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center w-10 h-10 rounded-full bg-sky-200/40 border-2 border-sky-300">
            <span className="text-2xl">📄</span>
          </div>
          <div>
            <CardTitle className="text-2xl font-bold text-slate-900">技术文件编号申请</CardTitle>
            <p className="text-sm text-muted-foreground mt-1">DHF / SOP / BOM / 程序 / 产品技术文件 / 通用技术 / 其他图纸 / 其他质量体系文件</p>
          </div>
        </div>
      </CardHeader>
      <CardContent className="relative pt-6 px-4 sm:px-6 space-y-6">
        {error && (
          <div className="bg-red-50 border-2 border-red-200 text-red-800 px-5 py-4 rounded-lg">
            <div className="flex items-start gap-2">
              <span className="text-xl">⚠️</span>
              <div className="flex-1 font-medium">{error}</div>
            </div>
          </div>
        )}
        {result && (
          <div className="bg-gradient-to-r from-emerald-500/10 via-emerald-500/5 to-teal-500/10 border-2 border-emerald-500/30 rounded-2xl p-5 shadow-xl shadow-emerald-500/5 animate-in zoom-in-95 duration-200">
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-800 mb-2.5 flex items-center gap-1.5 select-none">
              <span>🎉</span>
              <span>成功生成技术文件编号</span>
            </div>
            
            <div className="flex items-center justify-between gap-4 bg-slate-900 text-emerald-400 border-2 border-slate-800 rounded-xl px-5 py-4 font-mono shadow-inner relative group overflow-hidden">
              <div className="absolute inset-0 bg-gradient-to-r from-emerald-500/5 to-transparent pointer-events-none" />
              <span className="relative z-10 text-xl sm:text-2xl md:text-3xl font-extrabold tracking-wider break-all select-all">
                {result}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-10 w-10 p-0 border-emerald-500/30 bg-slate-900 hover:bg-slate-800 hover:border-emerald-400 shrink-0 relative z-10 shadow-sm transition-all"
                onClick={() => copyToClipboard(result)}
                title="复制编号"
              >
                {copiedNumber === result ? (
                  <Check className="h-5 w-5 text-emerald-400" />
                ) : (
                  <Copy className="h-5 w-5 text-emerald-400" />
                )}
              </Button>
            </div>
            {copiedNumber === result && (
              <div className="mt-2 text-xs text-emerald-700 font-semibold text-center select-none flex items-center justify-center gap-1">
                <span>✓</span>
                <span>已成功复制到剪贴板，可直接粘贴使用</span>
              </div>
            )}
          </div>
        )}

       
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="space-y-2 p-4 rounded-2xl border border-slate-200 bg-white">
            <label className="text-sm font-semibold flex items-center gap-2">
              <span className="text-lg">👤</span>
              申请人姓名
              <span className="text-destructive">*</span>
            </label>
            <Input
              value={formData.applicant_name}
              onChange={(e) => setFormData(prev => ({ ...prev, applicant_name: e.target.value }))}
              placeholder="请输入申请人姓名"
              required
              className="border-2 focus:border-sky-400"
            />
          </div>

          <div className="space-y-2 p-4 rounded-2xl border border-slate-200 bg-white">
            <label className="text-sm font-semibold flex items-center gap-2">
              <span className="text-lg">📝</span>
              文档名称
              <span className="text-destructive">*</span>
            </label>
            <Input
              value={formData.document_name}
              onChange={(e) => setFormData(prev => ({ ...prev, document_name: e.target.value }))}
              placeholder="请输入文档名称"
              required
              className="border-2 focus:border-sky-400"
            />
          </div>

          <div className="space-y-2 p-4 rounded-2xl border border-slate-200 bg-white">
            <label className="text-sm font-semibold flex items-center gap-2">
              <span className="text-lg">🧭</span>
              文件类别
              <span className="text-destructive">*</span>
            </label>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {TECH_CATEGORIES.map(cat => (
                <button
                  key={cat.code}
                  type="button"
                  className={`rounded-xl border p-3 text-left transition ${formData.category === cat.code ? 'border-sky-500 bg-sky-50 shadow-sm' : 'border-slate-200 bg-white hover:border-sky-300'}`}
                  onClick={() => {
                    setFormData(prev => ({ ...prev, category: cat.code, project_code: cat.code === 'OTHER_QUALITY_SYSTEM' ? 'CM' : '' }));
                    if (cat.code === 'OTHER_QUALITY_SYSTEM') loadQualityCodes();
                  }}
                >
                  <div className="text-sm font-semibold">{cat.name}</div>
                  <div className="text-[11px] text-slate-500 mt-1 break-all">{cat.format}</div>
                </button>
              ))}
            </div>

            {formData.category === 'BOM' && (
              <div className="mt-3 space-y-2">
                <label className="text-xs font-semibold text-slate-700">BOM 子类型</label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {BOM_SUBTYPES.map(sub => (
                    <button
                      key={sub.code}
                      type="button"
                      className={`rounded-lg border p-2.5 text-left transition ${formData.bomSubType === sub.code ? 'border-sky-500 bg-sky-50 shadow-sm' : 'border-slate-200 bg-white hover:border-sky-300'}`}
                      onClick={() => setFormData(prev => ({ ...prev, bomSubType: sub.code }))}
                    >
                      <div className="text-xs font-semibold">{sub.name}</div>
                      <div className="text-[10px] text-slate-500 mt-0.5 break-all">{sub.format}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {selectedCategory?.hint && (
              <p className="mt-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                💡 {selectedCategory.hint}
              </p>
            )}
          </div>

          {needProject && (
            <div className="space-y-2 p-4 rounded-2xl border border-slate-200 bg-white">
              <label className="text-sm font-semibold flex items-center gap-2">
                <span className="text-lg">🗂️</span>
                选择项目代号
                <span className="text-destructive">*</span>
              </label>
              <FilterableProjectSelector
                projects={projects}
                value={formData.project_code}
                onChange={(code) => setFormData(prev => ({ ...prev, project_code: code }))}
                placeholder="请选择项目代号"
              />
            </div>
          )}

          {needKeyword && (
            <div className="space-y-2 p-4 rounded-2xl border border-slate-200 bg-white">
              <label htmlFor="quality-keyword" className="text-sm font-semibold flex items-center gap-2">
                <span className="text-lg">🔑</span>
                关键代号
                <span className="text-destructive">*</span>
              </label>
              <select
                id="quality-keyword"
                value={formData.project_code}
                onChange={(e) => setFormData(prev => ({ ...prev, project_code: e.target.value }))}
                className="w-full rounded-md border-2 border-slate-200 bg-white px-3 py-2 text-sm focus:border-sky-400"
              >
                {qualityCodes.map(({ id, code }) => <option key={id} value={code}>{code}</option>)}
              </select>
            </div>
          )}

          {formData.category === 'RECORD_FORM' && (
            <div className="space-y-2 p-4 rounded-2xl border border-slate-200 bg-white">
              <label className="text-sm font-semibold flex items-center gap-2">
                <span className="text-lg">🔗</span>
                源文件编号
                <span className="text-destructive">*</span>
              </label>
              <Input
                value={formData.source_number}
                onChange={(e) => setFormData(prev => ({ ...prev, source_number: e.target.value }))}
                placeholder="请输入源文件编号，如 SOP-CM-000001"
                className="border-2 focus:border-sky-400"
              />
              <p className="mt-1 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                💡 记录表单将从该文件编号派生，生成如 {formData.source_number.trim() || 'SOP-CM-000001'}-R001 的编号（同一文件可派生 R001、R002…）
              </p>
            </div>
          )}

          <div className="space-y-2 p-4 rounded-2xl border border-slate-200 bg-white">
            <label className="text-sm font-semibold flex items-center gap-2">
              <span className="text-lg">🔒</span>
              人机验证
              <span className="text-destructive">*</span>
            </label>
            <CapVerification
              key={captchaKey}
              endpoint="/cap/"
              onSolve={(token) => {
                setCapToken(token);
                setError(null);
              }}
              onReset={handleCaptchaReset}
              onError={(msg) => {
                setCapToken(null);
                setError(msg);
              }}
            />
          </div>

          <Button
            type="submit"
            loading={loading}
            size="lg"
            className="w-full h-14 text-lg font-bold bg-gradient-to-r from-sky-600 to-cyan-600 hover:from-sky-700 hover:to-cyan-700 text-white shadow-xl"
            disabled={isCoolingDown || loading || !capToken}
          >
            {isCoolingDown ? `请等待 ${cooldownSeconds}s 后再次取号` : '提交申请'}
          </Button>
        </form>
      </CardContent>
    </Card>

    {dupConflict !== null && (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="technical-duplicate-title"
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200"
        onClick={() => { setDupConflict(null); setPendingPayload(null); }}
      >
        <div
          className="relative w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-6 py-4 bg-gradient-to-r from-amber-50 to-slate-50 border-b border-amber-100 flex items-center gap-3">
            <span className="text-2xl">⚠️</span>
            <h3 id="technical-duplicate-title" className="text-lg font-bold text-slate-900">{dupConflict.message === '当前项目已存在同名文件' ? dupConflict.message : '发现相似文档名称'}</h3>
          </div>
          <div className="p-6 space-y-3 text-sm text-slate-700">
            <p>{dupConflict.message === '当前项目已存在同名文件' ? '系统中已有以下同名记录，请确认是否仍要取号。' : dupConflict.message}</p>
            {dupConflict.matches.map(match => <div key={match.full_number} className="bg-slate-50 border border-slate-100 rounded-lg px-3 py-2">
              <div className="font-medium">{match.document_name}</div>
              <div className="font-mono text-xs text-slate-500 mt-0.5">{match.full_number}</div>
            </div>)}
          </div>
          <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex justify-end gap-3">
            <Button autoFocus className="min-w-24 font-semibold shadow-sm" onClick={() => { setDupConflict(null); setPendingPayload(null); }}>不再取号</Button>
            <Button
              variant="outline"
              className="min-w-24 text-slate-600"
              onClick={() => {
                const p = pendingPayload;
                setDupConflict(null);
                setPendingPayload(null);
                if (p) submitApplication({ ...p, confirmDuplicate: true });
              }}
            >
              仍要取号
            </Button>
          </div>
        </div>
      </div>
    )}
    </>
  );
}
