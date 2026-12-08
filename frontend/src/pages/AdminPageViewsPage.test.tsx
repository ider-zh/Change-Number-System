import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AdminPageViewsPage } from './AdminPageViewsPage';
import { pageViewAPI } from '../services';

vi.mock('../components/Layout', () => ({ Layout: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock('../services', () => ({ pageViewAPI: { getSummary: vi.fn() } }));

describe('超级管理员访问量页面', () => {
  it('显示各页面累计、今日及近 30 天访问次数', async () => {
    vi.mocked(pageViewAPI.getSummary).mockResolvedValue({ data: {
      pages: [{ path: '/fixtures', name: '工装治具', total: 12, today: 2, last_30_days: 5 }],
      daily: [{ page_path: '/fixtures', view_date: '2026-12-08', view_count: 2 }],
    } });
    render(<AdminPageViewsPage />);
    await screen.findByText('今日 2 · 近 30 天 5');
    expect(screen.getAllByText('12')).toHaveLength(2);
    expect(screen.getByText('2026-12-08')).toBeInTheDocument();
  });
});
