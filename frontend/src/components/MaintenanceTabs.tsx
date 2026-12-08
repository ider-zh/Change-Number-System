import { Link, useLocation } from 'react-router-dom';

const tabs = [
  { path: '/admin/review', label: '人工审核' },
  { path: '/admin/change-progress', label: '变更进度' },
  { path: '/admin/contributors', label: '贡献者' },
  { path: '/admin/logs', label: '操作日志' },
];

export function MaintenanceTabs() {
  const { pathname } = useLocation();
  return (
    <nav aria-label="维护" className="mb-6 flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1.5">
      {tabs.map(tab => (
        <Link key={tab.path} to={tab.path} aria-current={pathname === tab.path ? 'page' : undefined}
          className={`rounded-lg px-5 py-2.5 text-sm font-medium transition-colors ${pathname === tab.path
            ? 'bg-white text-primary shadow-sm'
            : 'text-slate-600 hover:bg-white hover:text-slate-900'}`}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
