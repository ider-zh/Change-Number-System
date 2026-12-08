import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter } from 'react-router-dom';
import { FrontPageTracker } from './FrontPageTracker';

describe('前台访问量记录', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true })); });

  it('进入前台页面时记录一次，后台页面不计入', async () => {
    render(<MemoryRouter initialEntries={['/']}>
      <FrontPageTracker />
      <Link to="/fixtures">工装</Link>
      <Link to="/admin/dashboard">后台</Link>
    </MemoryRouter>);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByText('工装'));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(fetch).toHaveBeenLastCalledWith('/api/page-views', expect.objectContaining({ body: JSON.stringify({ path: '/fixtures' }) }));
    fireEvent.click(screen.getByText('后台'));
    expect(fetch).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByText('工装'));
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  });
});
