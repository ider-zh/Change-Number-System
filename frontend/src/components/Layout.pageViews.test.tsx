import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Layout } from './Layout';

const token = (username: string) => `header.${btoa(JSON.stringify({ isAdmin: true, username }))}.signature`;

describe('后台访问量入口', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('isAdmin', 'true');
  });

  it('旧 admin 登录令牌也能看到访问量入口', () => {
    localStorage.setItem('adminToken', token('admin'));
    render(<MemoryRouter initialEntries={['/admin/dashboard']}><Layout>后台</Layout></MemoryRouter>);
    expect(screen.getByRole('link', { name: /访问量/ })).toHaveAttribute('href', '/admin/page-views');
  });

  it('普通管理员看不到访问量入口', () => {
    localStorage.setItem('adminToken', token('manager'));
    render(<MemoryRouter initialEntries={['/admin/dashboard']}><Layout>后台</Layout></MemoryRouter>);
    expect(screen.queryByRole('link', { name: /访问量/ })).not.toBeInTheDocument();
  });
});
