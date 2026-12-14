const express = require('express');
const {
  requestPasswordReset,
  resendPasswordResetOtp,
  verifyPasswordResetOtp,
  resetPassword,
} = require('../controller/reset_password_controller');

const router = express.Router();

router.post('/request', requestPasswordReset);
router.post('/resend', resendPasswordResetOtp);
router.post('/verify', verifyPasswordResetOtp);
router.post('/reset', resetPassword);

module.exports = router;
