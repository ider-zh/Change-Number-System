const CONFLICT_MESSAGE = '系统中已存在类似文档名称，请确认是否仍要取号';
const EXACT_CONFLICT_MESSAGE = '当前项目已存在同名文件';

function normalizeName(value) {
  return typeof value === 'string'
    ? value.normalize('NFKC').toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '').slice(0, 200)
    : '';
}

function editDistanceWithin(left, right, limit) {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    let smallest = row;
    for (let column = 1; column <= right.length; column += 1) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      current[column] = Math.min(previous[column] + 1, current[column - 1] + 1, previous[column - 1] + cost);
      smallest = Math.min(smallest, current[column]);
    }
    if (smallest > limit) return limit + 1;
    previous = current;
  }
  return previous[right.length];
}

function similarity(left, right) {
  if (left === right) return 1;
  const longer = Math.max(left.length, right.length);
  const shorter = Math.min(left.length, right.length);
  if (shorter < 3) return 0;
  if (left.includes(right) || right.includes(left)) {
    const proportion = shorter / longer;
    if (shorter >= 4 && proportion >= 0.65) return proportion;
  }
  if (longer < 4) return 0;
  const limit = Math.floor(longer * 0.25);
  if (longer - shorter > limit) return 0;
  const distance = editDistanceWithin(left, right, limit);
  return distance <= limit ? 1 - distance / longer : 0;
}

function findSimilarDocumentNames(db, value, scope, maxResults = 3) {
  const requested = normalizeName(value);
  if (!requested || typeof scope?.projectCode !== 'string' || (scope.source === 'fixture' && !scope.category)) return [];
  const candidates = scope.source === 'fixture'
    ? db.prepare(`
      SELECT r.document_name,
        (SELECT n.full_number FROM fixture_numbers n
         WHERE n.request_id = r.id AND n.deleted_at IS NULL ORDER BY n.id LIMIT 1) AS full_number
      FROM fixture_requests r JOIN fixture_kinds k ON k.id = r.kind_id
      WHERE k.project_code = ? AND (? != '' OR k.type_code = ?)
        AND r.id != ? AND TRIM(r.document_name) != ''
        AND EXISTS (SELECT 1 FROM fixture_numbers n WHERE n.request_id = r.id AND n.deleted_at IS NULL)
    `).all(scope.projectCode, scope.projectCode, scope.category, scope.excludeRequestId || 0)
    : db.prepare(`
      SELECT document_name, full_number FROM applications
      WHERE project_code = ? AND document_name IS NOT NULL AND TRIM(document_name) != ''
    `).all(scope.projectCode);
  return candidates.map(candidate => ({
    ...candidate,
    score: similarity(requested, normalizeName(candidate.document_name)),
  })).filter(candidate => candidate.score >= 0.65 && candidate.full_number)
    .sort((left, right) => right.score - left.score || left.full_number.localeCompare(right.full_number))
    .slice(0, maxResults)
    .map(({ document_name, full_number }) => ({ document_name, full_number }));
}

module.exports = { CONFLICT_MESSAGE, EXACT_CONFLICT_MESSAGE, normalizeName, findSimilarDocumentNames };
