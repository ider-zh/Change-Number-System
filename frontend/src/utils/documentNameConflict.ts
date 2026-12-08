export interface SimilarDocument {
  document_name: string;
  full_number: string;
}

export function getDocumentNameConflict(error: unknown): SimilarDocument[] | null {
  if (!error || typeof error !== 'object') return null;
  const response = error as { response?: { data?: unknown } };
  const payload = (response.response?.data || error) as { error?: { conflict?: boolean; matches?: unknown; existing?: SimilarDocument } };
  if (payload.error?.conflict !== true) return null;
  const raw = Array.isArray(payload.error.matches)
    ? payload.error.matches
    : payload.error.existing ? [payload.error.existing] : [];
  return raw.filter((item): item is SimilarDocument =>
    item && typeof item === 'object' && typeof item.document_name === 'string' && typeof item.full_number === 'string');
}
