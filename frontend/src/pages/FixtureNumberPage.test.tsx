import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FixtureNumberPage } from './FixtureNumberPage';
import { fixtureAPI } from '../services';

vi.mock('../components/Layout', () => ({ Layout: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock('../components/FixtureNumberForm', () => ({ FixtureNumberForm: () => <div>申请表单</div> }));
vi.mock('../services', () => ({ fixtureAPI: { getRequests: vi.fn(), getStats: vi.fn(), exportCSV: vi.fn(), updateRequest: vi.fn() } }));

describe('工装治具申请记录', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.mocked(fixtureAPI.getRequests).mockResolvedValue({ data: {
      data: [], pagination: { page: 1, limit: 8, total: 0, totalPages: 1 },
    } });
    vi.mocked(fixtureAPI.getStats).mockResolvedValue({ data: [] });
    vi.mocked(fixtureAPI.exportCSV).mockResolvedValue(undefined);
    vi.mocked(fixtureAPI.updateRequest).mockResolvedValue({ data: {} });
  });

  it('管理员登录后可以导出记录', async () => {
    localStorage.setItem('isAdmin', 'true');
    render(<FixtureNumberPage />);
    const button = await screen.findByRole('button', { name: '导出记录' });
    fireEvent.click(button);
    await waitFor(() => expect(fixtureAPI.exportCSV).toHaveBeenCalledOnce());
  });

  it('未登录管理员时不显示导出入口', async () => {
    render(<FixtureNumberPage />);
    await screen.findByText('暂无记录');
    expect(screen.queryByRole('button', { name: '导出记录' })).not.toBeInTheDocument();
  });

  it('组合提交项目代号、模糊查询、申请人和类别，清空模糊查询后不再传递它', async () => {
    render(<FixtureNumberPage />);
    await screen.findByText('暂无记录');

    fireEvent.change(screen.getByRole('textbox', { name: '项目代号' }), { target: { value: ' qci ' } });
    fireEvent.change(screen.getByRole('textbox', { name: '模糊查询' }), { target: { value: ' 定位 ' } });
    fireEvent.change(screen.getByRole('textbox', { name: '申请人姓名' }), { target: { value: ' 张 ' } });
    fireEvent.change(screen.getByRole('combobox', { name: '工装类别' }), { target: { value: 'FT' } });
    fireEvent.click(screen.getByRole('button', { name: '查询' }));

    await waitFor(() => expect(fixtureAPI.getRequests).toHaveBeenCalledWith(expect.objectContaining({
      page: 1,
      project_code: 'qci',
      search: '定位',
      applicant_name: '张',
      type_code: 'FT',
    })));

    fireEvent.change(screen.getByRole('textbox', { name: '模糊查询' }), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: '查询' }));

    await waitFor(() => {
      const calls = vi.mocked(fixtureAPI.getRequests).mock.calls;
      expect(calls.at(-1)?.[0]).toMatchObject({ project_code: 'qci', applicant_name: '张', type_code: 'FT' });
      expect(calls.at(-1)?.[0]).not.toHaveProperty('search');
    });
  });

  it('修改已取号记录并保存到接口，成功后刷新列表', async () => {
    vi.mocked(fixtureAPI.getRequests).mockResolvedValue({ data: {
      data: [{ id: 7, applicant_name: '张三', document_name: '旧治具', label: '旧种类', type_code: 'FT', project_code: 'QCI', base_number: 'FT-QCI-01', quantity: 1, numbers: ['FT-QCI-01-01'], created_at: '2026-11-01 08:00:00' }],
      pagination: { page: 1, limit: 8, total: 1, totalPages: 1 },
    } });
    render(<FixtureNumberPage />);
    fireEvent.click(await screen.findByRole('button', { name: '修改' }));
    expect(screen.getByText(/该种类的所有申请记录会同步显示新名称/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: /工装治具名称/ }), { target: { value: '新治具' } });
    fireEvent.change(screen.getByRole('textbox', { name: '种类名称' }), { target: { value: '新种类' } });
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
    await waitFor(() => expect(fixtureAPI.updateRequest).toHaveBeenCalledWith(7, { document_name: '新治具', label: '新种类' }));
    await waitFor(() => expect(fixtureAPI.getRequests).toHaveBeenCalledTimes(2));
  });
});
