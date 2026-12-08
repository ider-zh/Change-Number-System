import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

const publicPaths = new Set(['/', '/change-management', '/technical-document', '/fixtures', '/guide/ten-qna']);

export function FrontPageTracker() {
  const { pathname } = useLocation();
  const lastPath = useRef<string | null>(null);

  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    if (!publicPaths.has(pathname)) return;
    void fetch('/api/page-views', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: pathname }),
      keepalive: true,
    }).catch(() => { /* 统计失败不影响用户使用页面 */ });
  }, [pathname]);

  return null;
}
