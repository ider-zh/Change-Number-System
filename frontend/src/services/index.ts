import api from './api';
import axios from 'axios';

export interface Project {
  id: number;
  code: string;
  name: string;
  status: string;
  created_by?: string;
  created_at: string;
  approved_at?: string;
  project_code?: string;
  project_name?: string;
  user_id?: string;
}

export interface NumberType {
  id: number;
  type_code: string;
  type_name: string;
  description: string;
  status: string;
  created_by?: string;
  created_at: string;
  approved_at?: string;
  user_id?: string;
}

export interface TechnicalDocumentKeyword {
  id: number;
  keyword: string;
  description?: string;
  status: string;
  created_by?: string;
  created_at: string;
  approved_at?: string;
}

export interface QualitySystemCode {
  id: number;
  code: string;
  created_at: string;
}

export interface Application {
  id: number;
  applicant_name: string;
  applicant_type?: string;
  document_name?: string;
  project_code: string;
  number_type: string;
  category?: string;
  sub_category?: string;
  serial_number: number;
  full_number: string;
  source_number?: string;
  ip_address?: string;
  created_at: string;
  dcp_template_id?: number | null; // 申请时间当日或之前发布的 DCP 模板版本 id（用于判断是否可下载）
  impact_template_id?: number | null; // 《变更影响评估表》对应模板版本 id
  risk_template_id?: number | null; // 《风险登记册》对应模板版本 id
}


export interface ChangeProgress {
  id: number;
  project_code?: string;
  project_name?: string;
  cr_no: string;
  dcp_no: string;
  cn_no: string;
  change_description: string;
  affects_regulation: number; // 0 or 1
  regulation_content: string;
  cr_progress: string;
  cn_progress: string;
  created_at: string;
  updated_at: string;
}

export const projectAPI = {
  getAll: (status?: string) => {
    const params = status ? { status } : undefined;
    return api.get('/projects', { params });
  },
  getPending: () => api.get('/projects/requests'),
  create: (data: { code: string; name: string }) => api.post('/projects', data),
  update: (id: number, data: Partial<Project>) => api.put(`/projects/${id}`, data),
  delete: (id: number) => api.delete(`/projects/${id}`),
  request: (data: { project_code: string; project_name: string; applicant_name: string }) =>
    api.post('/projects/request', data),
  review: (id: number, data: { status: string; reviewer_note?: string }) =>
    api.put(`/projects/${id}/review`, data),
};

export const numberTypeAPI = {
  getAll: (status?: string) => {
    const params = status ? { status } : undefined;
    return api.get('/number-types', { params });
  },
  getPending: () => api.get('/number-types/requests'),
  create: (data: { type_code: string; type_name: string; description?: string }) =>
    api.post('/number-types', data),
  update: (id: number, data: Partial<NumberType>) => api.put(`/number-types/${id}`, data),
  delete: (id: number) => api.delete(`/number-types/${id}`),
  request: (data: { type_code: string; type_name: string; description?: string; applicant_name: string }) =>
    api.post('/number-types/request', data),
  review: (id: number, data: { status: string; reviewer_note?: string }) =>
    api.put(`/number-types/${id}/review`, data),
};

export const applicationAPI = {
  create: (data: { applicant_name: string; document_name?: string; project_code?: string; number_type?: string; category?: string; source_number?: string; applicant_type?: string; capToken?: string; confirmDuplicate?: boolean }) =>
    api.post('/applications', data),
  getAll: (params: { page?: number; limit?: number; keyword?: string; project_code?: string; number_type?: string; exclude_type?: string; category?: string; start_date?: string; end_date?: string; applicant_name?: string; ip_address?: string; sort_by?: string; sort_order?: string }) => api.get('/applications', { params }),
  update: (id: number, data: Partial<Application>) => api.put(`/applications/${id}`, data),
  getStats: () => api.get('/applications/stats'),
  delete: (id: number) => api.delete(`/applications/${id}`),
  batchDelete: (ids: number[]) => api.delete('/applications', { data: { ids } }),
  exportCSV: async () => {
    // 使用原始axios实例，绕过响应拦截器
    const token = localStorage.getItem('adminToken');
    const response = await axios.get('/api/applications/export', {
      responseType: 'blob',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });

    const blob = new Blob([response.data]);
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const date = new Date().toISOString().split('T')[0];
    link.setAttribute('download', `applications_${date}.csv`);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  },
};

export interface FixtureKind {
  id: number;
  type_code: 'FT' | 'AM' | 'TL';
  project_code: string;
  base_number: string;
  label: string;
  created_at: string;
  max_quantity_serial: number;
  issued_count: number;
  request_count: number;
}

export interface FixtureRequest {
  id: number;
  applicant_name: string;
  document_name: string;
  quantity: number;
  created_at: string;
  type_code: 'FT' | 'AM' | 'TL';
  project_code: string;
  base_number: string;
  label: string;
  numbers: string[];
  number_entries?: Array<{ id: number; full_number: string }>;
}

export interface FixtureStatsRow {
  month: string;
  type_code: 'FT' | 'AM' | 'TL';
  applications: number;
  numbers: number;
}

export const fixtureAPI = {
  getKinds: (search = '') => api.get('/fixtures/kinds', { params: { search } }),
  getRequests: (params: { page?: number; limit?: number; month?: string; type_code?: string; project_code?: string; applicant_name?: string; search?: string } = {}) =>
    api.get('/fixtures/requests', { params }),
  updateRequest: (id: number, data: { document_name: string; label: string; confirmDuplicate?: boolean }) =>
    api.put(`/fixtures/requests/${id}`, data),
  getStats: () => api.get('/fixtures/stats'),
  getAdminRequests: (params: { page?: number; limit?: number; type_code?: string; search?: string } = {}) =>
    api.get('/fixtures/admin/requests', { params }),
  deleteNumber: (id: number) => api.delete(`/fixtures/admin/numbers/${id}`),
  getDeletionLogs: (params: { page?: number; limit?: number; search?: string } = {}) =>
    api.get('/fixtures/admin/deletions', { params }),
  exportCSV: async () => {
    const token = localStorage.getItem('adminToken');
    const response = await axios.get('/api/fixtures/export', {
      responseType: 'blob',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    const url = window.URL.createObjectURL(response.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = `fixture_requests_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  },
  issue: (data: {
    mode: 'new' | 'replica' | 'existing';
    applicant_name: string;
    document_name: string;
    quantity: number;
    type_code?: string;
    project_code?: string;
    label?: string;
    base_number?: string;
    include_quantity?: boolean;
    omit_type_separator?: boolean;
    capToken: string;
    confirmDuplicate?: boolean;
  }) => api.post('/fixtures/issue', data),
};

export const dcpAPI = {
  getTemplateMeta: (type: 'DCP' | 'IMPACT' | 'RISK' | 'VERIFY' | 'IMPLEMENT') => api.get(`/dcp/doc-template?type=${type}`),
  uploadTemplate: (type: 'DCP' | 'IMPACT' | 'RISK' | 'VERIFY' | 'IMPLEMENT', formData: FormData) =>
    api.post(`/dcp/doc-template?type=${type}`, formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
        Authorization: localStorage.getItem('adminToken') ? `Bearer ${localStorage.getItem('adminToken')}` : '',
      },
    }),
  // 后台更新某类型模板显示名称（不改内容/版本）
  renameTemplate: (type: 'DCP' | 'IMPACT' | 'RISK' | 'VERIFY' | 'IMPLEMENT', name: string) =>
    api.post(`/dcp/doc-template/rename?type=${type}`, { name }, {
      headers: {
        Authorization: localStorage.getItem('adminToken') ? `Bearer ${localStorage.getItem('adminToken')}` : '',
      },
    }),
  // 工程师直接下载某类最新空白模板（不填编号，占位符保留）
  downloadTemplateFile: (type: 'DCP' | 'IMPACT' | 'RISK' | 'VERIFY' | 'IMPLEMENT') => {
    const a = document.createElement('a');
    a.href = `/api/dcp/doc-template/file?type=${type}`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  },
  // 触发浏览器下载已填充的 DCP《设计变更方案》.docx（文件名由后端 Content-Disposition 指定）
  download: (id: number) => {
    const a = document.createElement('a');
    a.href = `/api/dcp/${id}`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  },
  // 按类型下载已填充文档（type: DCP / IMPACT / RISK / VERIFY / IMPLEMENT），版本按申请时间对应
  downloadDoc: (type: 'DCP' | 'IMPACT' | 'RISK' | 'VERIFY' | 'IMPLEMENT', id: number) => {
    const a = document.createElement('a');
    a.href = `/api/dcp/doc/${type}/${id}`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  },
  // 一键打包下载三类表单（ZIP，以 DCP 编号命名文件夹）
  downloadBundle: (id: number) => {
    const a = document.createElement('a');
    a.href = `/api/dcp/doc-bundle/${id}`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  },
};

export const adminAPI = {
  login: (data: { username: string; password: string }) => api.post('/admin/login', data),
  logout: () => api.post('/admin/logout', undefined, { timeout: 1500 }),
  changePassword: (data: { currentPassword: string; newPassword: string }) => api.post('/admin/change-password', data),
  deleteApplication: (id: number) => api.delete(`/admin/applications/${id}`),
  batchDeleteApplications: (ids: number[]) => api.delete('/admin/applications/batch', { data: { ids } }),
};

export interface PageViewSummary {
  pages: Array<{ path: string; name: string; total: number; today: number; last_30_days: number }>;
  daily: Array<{ page_path: string; view_date: string; view_count: number }>;
}

export const pageViewAPI = {
  getSummary: () => api.get('/page-views/summary'),
};

export const technicalDocumentAPI = {
  getQualitySystemCodes: () => api.get('/technical-documents/quality-system-codes'),
  createQualitySystemCode: (code: string) => api.post('/technical-documents/quality-system-codes', { code }),
  updateQualitySystemCode: (id: number, code: string) => api.put(`/technical-documents/quality-system-codes/${id}`, { code }),
  deleteQualitySystemCode: (id: number) => api.delete(`/technical-documents/quality-system-codes/${id}`),
  getKeywords: (status?: string) => {
    const params = status ? { status } : undefined;
    return api.get('/technical-documents/keywords', { params });
  },
  createKeyword: (data: { keyword: string; description?: string }) => api.post('/technical-documents/keywords', data),
  updateKeyword: (id: number, data: Partial<TechnicalDocumentKeyword>) => api.put(`/technical-documents/keywords/${id}`, data),
  deleteKeyword: (id: number) => api.delete(`/technical-documents/keywords/${id}`),
  import: (data: { entries: string[]; applicant_name?: string; project_code?: string }) => api.post('/technical-documents/import', data),
};

export const settingsAPI = {
  getFeatureToggles: () => api.get('/settings/feature-toggles'),
  updateFeatureToggles: (data: { allow_request_project?: boolean; allow_request_number_type?: boolean }) =>
    api.put('/settings/feature-toggles', data),
  getCooldown: () => api.get('/settings/cooldown'),
  updateCooldown: (data: { cooldown_seconds: number }) =>
    api.put('/settings/cooldown', data),
};

export const changeProgressAPI = {
  getAll: (keyword?: string) => api.get('/change-progress', { params: { keyword } }),
  create: (data: Partial<ChangeProgress>) => api.post('/change-progress', data),
  update: (id: number, data: Partial<ChangeProgress>) => api.put(`/change-progress/${id}`, data),
  delete: (id: number) => api.delete(`/change-progress/${id}`),
  import: (data: { entries: Partial<ChangeProgress>[] }) =>
    api.post('/change-progress/import', data),
  exportCSV: async (keyword?: string) => {
    const token = localStorage.getItem('adminToken');
    const response = await axios.get('/api/change-progress/export', {
      responseType: 'blob',
      params: keyword ? { keyword } : undefined,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    const blob = new Blob([response.data]);
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const date = new Date().toISOString().split('T')[0];
    link.setAttribute('download', `change_progress_${date}.csv`);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  },
};

export interface Contributor {
  id: number;
  name: string;
  points: number;
  description?: string;
  created_at: string;
  updated_at: string;
}

export const contributorAPI = {
  getAll: () => api.get('/contributors'),
  create: (data: { name: string; points?: number; description?: string }) => api.post('/contributors', data),
  update: (id: number, data: Partial<Contributor>) => api.put(`/contributors/${id}`, data),
  delete: (id: number) => api.delete(`/contributors/${id}`),
};

// ===== 10 问 10 答管理 =====

export interface GuideQna {
  id?: number;
  sort_order: number;
  question: string;
  answer: string;
  status?: 'draft' | 'published';
  updated_at?: string;
}

export interface GuideQnaPublished {
  items: GuideQna[];
  published_at: string | null;
}

export interface GuideQnaHistory {
  id: number;
  version_label: string;
  content_hash_short: string;
  published_at: string;
}

export interface GuideQnaHistoryDetail {
  id: number;
  version_label: string;
  content_hash_short: string;
  published_at: string;
  items: { question: string; answer: string; sort_order: number }[];
}

export const guideQnaAPI = {
  getPublished: () => api.get('/guide-qna'),
  getDraft: () => api.get('/guide-qna/draft'),
  saveDraft: (data: { items: Partial<GuideQna>[] }) => api.put('/guide-qna/draft', data),
  publish: () => api.post('/guide-qna/publish', {}),
  getHistoryList: () => api.get('/guide-qna/history'),
  getHistoryDetail: (id: number) => api.get(`/guide-qna/history/${id}`),
  deleteHistory: (id: number) => api.delete(`/guide-qna/history/${id}`),
};

export interface AdminOperationLog {
  id: number;
  actor: string;
  resource: string;
  action: string;
  target: string;
  path: string;
  created_at: string;
}

export interface AdminOperationLogResult {
  data: AdminOperationLog[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export const adminLogAPI = {
  getAll: (params: { page: number; action?: string; resource?: string }) =>
    api.get('/admin/operation-logs', { params }),
};
