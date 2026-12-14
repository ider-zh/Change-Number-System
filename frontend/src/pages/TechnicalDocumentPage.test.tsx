import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TechnicalDocumentPage } from './TechnicalDocumentPage';
import { applicationAPI } from '../services';

vi.mock('../components/Layout', () => ({ Layout: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock('../components/TechnicalDocumentForm', () => ({ TechnicalDocumentForm: () => <div>申请表单</div> }));
vi.mock('../components/DifyChatbotEmbed', () => ({ DifyChatbotEmbed: () => null }));
vi.mock('../hooks/useTour', () => ({ useTour: () => ({ startTour: vi.fn() }) }));
vi.mock('../services', () => ({ applicationAPI: { getAll: vi.fn() } }));

describe('技术文件申请记录搜索', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.mocked(applicationAPI.getAll).mockResolvedValue({
      data: { data: [], pagination: { page: 1, limit: 6, total: 0, totalPages: 0 } },
    });
  });

  it('组合提交项目代号、模糊关键词、申请人和类别，清空关键词后不再传递它', async () => {
    render(<TechnicalDocumentPage />);
    await screen.findByText('暂无记录');

    fireEvent.change(screen.getByRole('textbox', { name: '项目代号' }), { target: { value: ' alpha ' } });
    fireEvent.change(screen.getByRole('textbox', { name: '模糊查询' }), { target: { value: ' 控制 ' } });
    fireEvent.change(screen.getByRole('textbox', { name: '申请人姓名' }), { target: { value: ' 张 ' } });
    fireEvent.change(screen.getByRole('combobox', { name: '文件类别' }), { target: { value: 'PRODUCT_TECH' } });
    fireEvent.click(screen.getByRole('button', { name: '查询' }));

    await waitFor(() => expect(applicationAPI.getAll).toHaveBeenCalledWith(expect.objectContaining({
      page: 1,
      project_code: 'alpha',
      keyword: '控制',
      applicant_name: '张',
      category: 'PRODUCT_TECH',
    })));

    fireEvent.change(screen.getByRole('textbox', { name: '模糊查询' }), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: '查询' }));

    await waitFor(() => {
      const calls = vi.mocked(applicationAPI.getAll).mock.calls;
      expect(calls.at(-1)?.[0]).toMatchObject({ project_code: 'alpha', applicant_name: '张', category: 'PRODUCT_TECH' });
      expect(calls.at(-1)?.[0]).not.toHaveProperty('keyword');
    });
  });
});
