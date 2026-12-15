import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AdminFixturesPage } from './AdminFixturesPage';
import { fixtureAPI } from '../services';

vi.mock('../components/Layout', () => ({ Layout: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock('../services', () => ({ fixtureAPI: { getAdminRequests: vi.fn(), getDeletionLogs: vi.fn(), deleteNumber: vi.fn(), exportCSV: vi.fn() } }));

const record = {
  id: 5, applicant_name: '张三', quantity: 2, created_at: '2026-12-08 08:00:00',
  type_code: 'FT', project_code: 'CM', base_number: 'FT-CM-01', label: '定位治具',
  numbers: ['FT-CM-01-01', 'FT-CM-01-02'],
  number_entries: [{ id: 11, full_number: 'FT-CM-01-01' }, { id: 12, full_number: 'FT-CM-01-02' }],
};

const adminToken = (username: string) => `header.${btoa(JSON.stringify({ isAdmin: true, username }))}.signature`;

describe('工装治具编号管理', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('isAdmin', 'true');
    localStorage.setItem('adminToken', adminToken('admin'));
    vi.mocked(fixtureAPI.getAdminRequests).mockResolvedValue({ data: {
      data: [record], pagination: { page: 1, limit: 10, total: 1, totalPages: 1 },
    } });
    vi.mocked(fixtureAPI.deleteNumber).mockResolvedValue({ success: true });
    vi.mocked(fixtureAPI.getDeletionLogs).mockResolvedValue({ data: {
      data: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 1 },
    } });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  it('按完整编号查找并删除指定编号', async () => {
    render(<MemoryRouter><AdminFixturesPage /></MemoryRouter>);
    await screen.findByRole('button', { name: '删除 FT-CM-01-02' });
    fireEvent.change(screen.getByPlaceholderText('搜索完整编号、工装治具名称、种类或申请人'), { target: { value: 'FT-CM-01-02' } });
    fireEvent.click(screen.getByRole('button', { name: '查询' }));
    await waitFor(() => expect(fixtureAPI.getAdminRequests).toHaveBeenCalledWith({ page: 1, limit: 10, search: 'FT-CM-01-02', type_code: '' }));
    fireEvent.click(await screen.findByRole('button', { name: '删除 FT-CM-01-02' }));
    await waitFor(() => expect(fixtureAPI.deleteNumber).toHaveBeenCalledWith(12));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('FT-CM-01-02'));
    expect(fixtureAPI.getDeletionLogs).toHaveBeenCalled();
  });

  it('普通管理员只能查看编号，不能看到删除按钮和日志', async () => {
    localStorage.setItem('adminToken', adminToken('manager'));
    render(<MemoryRouter><AdminFixturesPage /></MemoryRouter>);
    await screen.findByText('FT-CM-01-02');
    expect(screen.queryByRole('button', { name: '删除 FT-CM-01-02' })).not.toBeInTheDocument();
    expect(screen.queryByText('编号删除日志')).not.toBeInTheDocument();
  });
});
