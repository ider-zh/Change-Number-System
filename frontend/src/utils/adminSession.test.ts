import { beforeEach, describe, expect, it } from 'vitest';
import { isSuperAdminSession } from './adminSession';

const token = (username: string, exp?: number) =>
  `header.${btoa(JSON.stringify({ isAdmin: true, username, exp }))}.signature`;

describe('超级管理员会话识别', () => {
  beforeEach(() => localStorage.clear());

  it('旧登录会话没有 adminRole 字段时也能显示超级管理员入口', () => {
    localStorage.setItem('isAdmin', 'true');
    localStorage.setItem('adminToken', token('admin'));
    expect(isSuperAdminSession()).toBe(true);
  });

  it('普通管理员或过期令牌不显示超级管理员入口', () => {
    localStorage.setItem('isAdmin', 'true');
    localStorage.setItem('adminToken', token('manager'));
    expect(isSuperAdminSession()).toBe(false);
    localStorage.setItem('adminToken', token('admin', 1));
    expect(isSuperAdminSession()).toBe(false);
  });
});
