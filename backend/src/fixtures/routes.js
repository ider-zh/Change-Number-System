const express = require('express');
const { getDatabase } = require('../db/connection');
const { successResponse, errorResponse } = require('../middlewares/response');
const { authMiddleware, superAdminMiddleware } = require('../middlewares/auth');
const { CONFLICT_MESSAGE, EXACT_CONFLICT_MESSAGE, normalizeName, findSimilarDocumentNames } = require('../utils/documentNameConflict');
const { FixtureInputError, resolveFixtureDocumentScope, listKinds, issueNumbers, listRequests, updateRequestNames, getRequestStats, exportRequestsCSV, deleteFixtureNumber, listDeletionLogs } = require('./service');

const router = express.Router();

router.get('/kinds', (req, res) => {
  try {
    return successResponse(res, listKinds(getDatabase(), req.query.search));
  } catch (error) {
    console.error('List fixture kinds error:', error);
    return errorResponse(res, 500, '获取工装种类失败');
  }
});

router.get('/requests', (req, res) => {
  try {
    return successResponse(res, listRequests(getDatabase(), req.query));
  } catch (error) {
    if (error instanceof FixtureInputError) return errorResponse(res, error.status, error.message);
    console.error('List fixture requests error:', error);
    return errorResponse(res, 500, '获取工装申请记录失败');
  }
});

router.put('/requests/:id', (req, res) => {
  try {
    const db = getDatabase();
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) throw new FixtureInputError('申请记录编号无效');
    const record = db.prepare(`SELECT r.id, r.document_name, k.type_code, k.project_code FROM fixture_requests r
      JOIN fixture_kinds k ON k.id = r.kind_id WHERE r.id = ?
      AND EXISTS (SELECT 1 FROM fixture_numbers n WHERE n.request_id = r.id AND n.deleted_at IS NULL)`).get(id);
    if (!record) throw new FixtureInputError('未找到已取号的工装申请记录', 404);
    const documentName = typeof req.body?.document_name === 'string' ? req.body.document_name.trim() : '';
    if (!documentName || documentName.length > 150) throw new FixtureInputError('请填写 1–150 字的工装治具名称');
    if (req.body.confirmDuplicate !== true && normalizeName(documentName) !== normalizeName(record.document_name)) {
      const matches = findSimilarDocumentNames(db, documentName, {
        source: 'fixture', category: record.type_code, projectCode: record.project_code, excludeRequestId: id,
      });
      if (matches.length) {
        const exact = matches.find(match => normalizeName(match.document_name) === normalizeName(documentName));
        return errorResponse(res, 409, exact ? EXACT_CONFLICT_MESSAGE : CONFLICT_MESSAGE, {
          conflict: true, matches: exact ? [exact] : matches,
        });
      }
    }
    return successResponse(res, updateRequestNames(db, id, req.body), '修改成功');
  } catch (error) {
    if (error instanceof FixtureInputError) return errorResponse(res, error.status, error.message);
    console.error('Update fixture request error:', error);
    return errorResponse(res, 500, '修改工装申请记录失败');
  }
});

router.get('/admin/requests', authMiddleware, (req, res) => {
  try {
    return successResponse(res, listRequests(getDatabase(), req.query, true));
  } catch (error) {
    if (error instanceof FixtureInputError) return errorResponse(res, error.status, error.message);
    console.error('List admin fixture requests error:', error);
    return errorResponse(res, 500, '获取工装编号记录失败');
  }
});

router.get('/admin/deletions', authMiddleware, superAdminMiddleware, (req, res) => {
  try {
    return successResponse(res, listDeletionLogs(getDatabase(), req.query));
  } catch (error) {
    if (error instanceof FixtureInputError) return errorResponse(res, error.status, error.message);
    console.error('List fixture deletion log error:', error);
    return errorResponse(res, 500, '获取删除日志失败');
  }
});

router.delete('/admin/numbers/:id', authMiddleware, superAdminMiddleware, (req, res) => {
  try {
    return successResponse(res, deleteFixtureNumber(getDatabase(), req.params.id, req.admin.username), '编号已删除');
  } catch (error) {
    if (error instanceof FixtureInputError) return errorResponse(res, error.status, error.message);
    console.error('Delete fixture number error:', error);
    return errorResponse(res, 500, '删除工装编号失败');
  }
});

router.get('/stats', (req, res) => {
  try {
    return successResponse(res, getRequestStats(getDatabase()));
  } catch (error) {
    console.error('Get fixture stats error:', error);
    return errorResponse(res, 500, '获取工装申请统计失败');
  }
});

router.get('/export', authMiddleware, (req, res) => {
  try {
    const csv = exportRequestsCSV(getDatabase());
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="fixture_requests_${new Date().toISOString().slice(0, 10)}.csv"`);
    return res.status(200).send(csv);
  } catch (error) {
    console.error('Export fixture requests error:', error);
    return errorResponse(res, 500, '导出工装申请记录失败');
  }
});

router.post('/issue', async (req, res) => {
  try {
    const documentName = typeof req.body?.document_name === 'string' ? req.body.document_name.trim() : '';
    if (!documentName || documentName.length > 150) {
      return errorResponse(res, 400, '请填写 1–150 字的工装治具名称');
    }
    const db = getDatabase();
    const scope = resolveFixtureDocumentScope(db, req.body);
    if (req.body.confirmDuplicate !== true) {
      const matches = findSimilarDocumentNames(db, documentName, scope);
      if (matches.length) {
        const exact = matches.find(match => normalizeName(match.document_name) === normalizeName(documentName));
        return errorResponse(res, 409, exact ? EXACT_CONFLICT_MESSAGE : CONFLICT_MESSAGE, {
          conflict: true, matches: exact ? [exact] : matches,
        });
      }
    }
    const capToken = req.body?.capToken;
    if (typeof capToken !== 'string' || !capToken) {
      return errorResponse(res, 400, '请完成人机验证');
    }
    const cap = require('../cap');
    const { success } = await cap.validateToken(capToken, { keepToken: false });
    if (!success) return errorResponse(res, 400, '人机验证失败，请重新验证');
    return successResponse(res, issueNumbers(db, req.body), '取号成功');
  } catch (error) {
    if (error instanceof FixtureInputError) return errorResponse(res, error.status, error.message);
    console.error('Issue fixture numbers error:', error);
    return errorResponse(res, 500, '工装取号失败');
  }
});

module.exports = router;
