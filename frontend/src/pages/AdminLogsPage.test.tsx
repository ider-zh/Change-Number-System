import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AdminLogsPage } from './AdminLogsPage';
import { adminLogAPI } from '../services';

vi.mock('../components/Layout', () => ({ Layout: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock('../services', () => ({ adminLogAPI: { getAll: vi.fn() } }));

describe('维护操作日志', () => {
  it('显示跨页面删除记录并按操作筛选', async () => {
    vi.mocked(adminLogAPI.getAll).mockResolvedValue({ data: {
      data: [
        { id: 2, actor: 'admin', resource: '工装治具', action: '删除', target: 'FT-CM-01-01', path: '/api/fixtures/admin/numbers/5', created_at: '2026-12-08 08:00:00' },
        { id: 1, actor: 'manager', resource: '项目代号', action: '删除', target: 'QCI (#7)', path: '/api/projects/7', created_at: '2026-12-08 07:00:00' },
      ], total: 2, page: 1, limit: 20, totalPages: 1,
    } });
    render(<MemoryRouter initialEntries={['/admin/logs']}><AdminLogsPage /></MemoryRouter>);
    await screen.findByText('FT-CM-01-01');
    expect(screen.getByText('QCI (#7)')).toBeInTheDocument();
    expect(screen.getByText('admin')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: '操作类型' }), { target: { value: '删除' } });
    await waitFor(() => expect(adminLogAPI.getAll).toHaveBeenCalledWith({ page: 1, action: '删除', resource: undefined }));
  });
});
