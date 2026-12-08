import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TechnicalDocumentForm } from './TechnicalDocumentForm';
import { applicationAPI, projectAPI, settingsAPI, technicalDocumentAPI } from '../services';

vi.mock('../services', () => ({
  applicationAPI: { create: vi.fn() },
  projectAPI: { getAll: vi.fn() },
  settingsAPI: { getCooldown: vi.fn() },
  technicalDocumentAPI: { getQualitySystemCodes: vi.fn() },
}));
vi.mock('./FilterableProjectSelector', () => ({
  FilterableProjectSelector: ({ onChange }: { onChange: (code: string) => void }) =>
    <button type="button" onClick={() => onChange('QCI')}>选择 QCI 项目</button>,
}));
vi.mock('./CapVerification', () => ({
  CapVerification: ({ onSolve }: { onSolve: (token: string) => void }) =>
    <button type="button" onClick={() => onSolve('test-token')}>完成人机验证</button>,
}));

describe('BOM 子类型申请', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(projectAPI.getAll).mockResolvedValue({ data: [{ id: 1, code: 'QCI', name: '测试项目', status: 'approved', created_at: '' }] });
    vi.mocked(settingsAPI.getCooldown).mockResolvedValue({ data: { cooldown_seconds: 10 } });
    vi.mocked(technicalDocumentAPI.getQualitySystemCodes).mockResolvedValue({ data: [] });
    vi.mocked(applicationAPI.create).mockRejectedValue({ message: '测试到此为止' });
  });

  it('BOM 下分别显示仪器/模块与软件清单，软件清单提交独立类别', async () => {
    render(<TechnicalDocumentForm />);
    fireEvent.click(screen.getByText('BOM', { selector: 'div' }).closest('button')!);
    expect(screen.getByText('仪器/模块')).toBeInTheDocument();
    expect(screen.getByText('软件清单')).toBeInTheDocument();
    expect(screen.getByText('BOM-项目代号-S0<6位流水号>')).toBeInTheDocument();
    expect(screen.queryByText(/从 900001 开始/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('软件清单').closest('button')!);
    fireEvent.change(screen.getByPlaceholderText('请输入申请人姓名'), { target: { value: '张三' } });
    fireEvent.change(screen.getByPlaceholderText('请输入文档名称'), { target: { value: '软件清单 A' } });
    fireEvent.click(screen.getByText('选择 QCI 项目'));
    fireEvent.click(screen.getByText('完成人机验证'));
    fireEvent.click(screen.getByRole('button', { name: '提交申请' }));
    await waitFor(() => expect(applicationAPI.create).toHaveBeenCalledWith(expect.objectContaining({
      applicant_name: '张三', document_name: '软件清单 A', project_code: 'QCI', category: 'BOM_SOFT',
    })));
  });

  it('相似名称提示后允许继续申请，保留同一次验证结果', async () => {
    vi.mocked(applicationAPI.create)
      .mockRejectedValueOnce({
        success: false,
        message: '系统中已存在类似文档名称，请确认是否仍要取号',
        error: { conflict: true, matches: [{ document_name: '软件清单 A', full_number: 'BOM-QCI-S0900001' }] },
      })
      .mockResolvedValueOnce({ data: { full_number: 'BOM-QCI-S0900002' } });
    render(<TechnicalDocumentForm />);
    fireEvent.click(screen.getByText('BOM', { selector: 'div' }).closest('button')!);
    fireEvent.click(screen.getByText('软件清单').closest('button')!);
    fireEvent.change(screen.getByPlaceholderText('请输入申请人姓名'), { target: { value: '张三' } });
    fireEvent.change(screen.getByPlaceholderText('请输入文档名称'), { target: { value: '软件清单 A 修订版' } });
    fireEvent.click(screen.getByText('选择 QCI 项目'));
    fireEvent.click(screen.getByText('完成人机验证'));
    fireEvent.click(screen.getByRole('button', { name: '提交申请' }));

    expect(await screen.findByRole('dialog', { name: '发现相似文档名称' })).toHaveTextContent('BOM-QCI-S0900001');
    fireEvent.click(screen.getByRole('button', { name: '仍要取号' }));
    await waitFor(() => expect(applicationAPI.create).toHaveBeenCalledTimes(2));
    expect(vi.mocked(applicationAPI.create).mock.calls[1][0]).toMatchObject({
      document_name: '软件清单 A 修订版', capToken: 'test-token', confirmDuplicate: true,
    });
    expect(await screen.findByText('BOM-QCI-S0900002')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('同项目同名时弹出独立窗口，不再取号会直接取消', async () => {
    vi.mocked(applicationAPI.create).mockRejectedValueOnce({
      success: false,
      message: '当前项目已存在同名文件',
      error: { conflict: true, existing: { document_name: '软件清单 A', full_number: 'BOM-QCI-S0900001' } },
    });
    render(<TechnicalDocumentForm />);
    fireEvent.click(screen.getByText('BOM', { selector: 'div' }).closest('button')!);
    fireEvent.click(screen.getByText('软件清单').closest('button')!);
    fireEvent.change(screen.getByPlaceholderText('请输入申请人姓名'), { target: { value: '张三' } });
    fireEvent.change(screen.getByPlaceholderText('请输入文档名称'), { target: { value: '软件清单 A' } });
    fireEvent.click(screen.getByText('选择 QCI 项目'));
    fireEvent.click(screen.getByText('完成人机验证'));
    fireEvent.click(screen.getByRole('button', { name: '提交申请' }));

    const dialog = await screen.findByRole('dialog', { name: '当前项目已存在同名文件' });
    expect(dialog).toHaveTextContent('BOM-QCI-S0900001');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '不再取号' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(applicationAPI.create).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('BOM-QCI-S0900002')).not.toBeInTheDocument();
  });
});
