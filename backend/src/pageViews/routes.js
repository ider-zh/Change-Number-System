const express = require('express');
const { getDatabase } = require('../db/connection');
const { successResponse, errorResponse } = require('../middlewares/response');
const { authMiddleware, superAdminMiddleware } = require('../middlewares/auth');
const { recordPageView, getPageViewSummary } = require('./service');

const router = express.Router();

router.post('/', (req, res) => {
  try {
    if (!recordPageView(getDatabase(), req.body?.path)) return errorResponse(res, 400, '页面路径无效');
    return successResponse(res, null, '访问已记录');
  } catch (error) {
    console.error('Record page view error:', error);
    return errorResponse(res, 500, '记录访问量失败');
  }
});

router.get('/summary', authMiddleware, superAdminMiddleware, (req, res) => {
  try {
    return successResponse(res, getPageViewSummary(getDatabase()));
  } catch (error) {
    console.error('Get page view summary error:', error);
    return errorResponse(res, 500, '获取访问量失败');
  }
});

module.exports = router;
