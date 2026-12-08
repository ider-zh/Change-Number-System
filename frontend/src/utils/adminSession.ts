// 仅用于决定是否显示超级管理员入口；实际权限始终由后端验证 JWT。
export function isSuperAdminSession(): boolean {
  if (localStorage.getItem('isAdmin') !== 'true') return false;
  const token = localStorage.getItem('adminToken');
  if (!token) return false;
  try {
    const encoded = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, '=')));
    return payload.isAdmin === true && payload.username === 'admin'
      && (typeof payload.exp !== 'number' || payload.exp > Date.now() / 1000);
  } catch {
    return false;
  }
}
