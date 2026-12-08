import React from 'react';
import { Navigate } from 'react-router-dom';
import { isSuperAdminSession } from '../utils/adminSession';

interface ProtectedRouteProps {
  children: React.ReactNode;
  superAdmin?: boolean;
}

export function ProtectedRoute({ children, superAdmin = false }: ProtectedRouteProps) {
  const isAdmin = localStorage.getItem('isAdmin') === 'true';
  const token = localStorage.getItem('adminToken');

  if (!isAdmin || !token) {
    return <Navigate to="/admin/login" replace />;
  }
  if (superAdmin && !isSuperAdminSession()) {
    return <Navigate to="/admin/dashboard" replace />;
  }

  return <>{children}</>;
}
