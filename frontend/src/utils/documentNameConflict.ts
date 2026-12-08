export interface SimilarDocument {
  document_name: string;
  full_number: string;
}

export interface DocumentNameConflict {
  message: string;
  matches: SimilarDocument[];
}

export function getDocumentNameConflict(error: unknown): DocumentNameConflict | null {
  if (!error || typeof error !== 'object') return null;
  const response = error as { response?: { data?: unknown } };
  const payload = (response.response?.data || error) as { message?: string; error?: { conflict?: boolean; matches?: unknown; existing?: SimilarDocument } };
  if (payload.error?.conflict !== true) return null;
  const raw = Array.isArray(payload.error.matches)
    ? payload.error.matches
    : payload.error.existing ? [payload.error.existing] : [];
  return {
    message: typeof payload.message === 'string' ? payload.message : '系统中已存在类似文档名称，请确认是否仍要取号',
    matches: raw.filter((item): item is SimilarDocument =>
      item && typeof item === 'object' && typeof item.document_name === 'string' && typeof item.full_number === 'string'),
  };
}
