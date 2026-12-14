const bcrypt = require('bcrypt');
const crypto = require('crypto');
const db = require('../config/db');
const { kirimEmailOtp } = require('../services/mailtrap');
const inMemoryResetRequests = new Map();
const inMemoryOtpSendAttempts = new Map();

const OTP_RESEND_LIMIT = 3;
const OTP_SEND_LIMIT = OTP_RESEND_LIMIT + 1;
const OTP_SEND_WINDOW_MS = 60 * 1000;
const OTP_VALIDITY_MS = 60 * 1000;
const OTP_SEND_LIMIT_MESSAGE = 'Batas pengiriman tercapai, coba 1 menit lagi';

const validateResetRequest = ({ email, role }) =>
  typeof email === 'string' &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) &&
  (role === 'Pembeli' || role === 'Penjual');

const getResetKey = (email, role) => `${role}:${email.toLowerCase().trim()}`;

const isOtpSendLimitReached = (resetKey, limit = OTP_SEND_LIMIT) => {
  const now = Date.now();
  const recentAttempts = (inMemoryOtpSendAttempts.get(resetKey) || []).filter(
    (timestamp) => now - timestamp < OTP_SEND_WINDOW_MS
  );
  if (recentAttempts.length >= limit) {
    inMemoryOtpSendAttempts.set(resetKey, recentAttempts);
    return true;
  }

  recentAttempts.push(now);
  inMemoryOtpSendAttempts.set(resetKey, recentAttempts);
  return false;
};

const getUserByEmail = async (email, role) => {
  const table = role === 'Pembeli' ? 'Pembeli' : 'Penjual';
  const idColumn = role === 'Pembeli' ? 'idPembeli' : 'idPenjual';
  const [rows] = await db.execute(
    `SELECT ${idColumn} AS id, password FROM ${table} WHERE email = ?`,
    [email]
  );
  return rows[0] || null;
};

const sendPasswordResetOtp = async (req, res, { resendOnly = false } = {}) => {
  const { email, role } = req.body || {};
  if (!validateResetRequest({ email, role })) {
    return res.status(400).json({
      success: false,
      message: 'Email dan peran (Pembeli/Penjual) wajib diisi dengan valid.',
    });
  }

  const normalizedEmail = email.toLowerCase().trim();
  const resetKey = getResetKey(normalizedEmail, role);
  try {
    if (resendOnly && !inMemoryResetRequests.has(resetKey)) {
      return res.status(409).json({
        success: false,
        message: 'Minta kode OTP terlebih dahulu sebelum mengirim ulang.',
      });
    }

    const user = await getUserByEmail(normalizedEmail, role);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: `Email belum terdaftar sebagai akun ${role}.`,
      });
    }

    if (
      (resendOnly &&
        isOtpSendLimitReached(`${resetKey}:resend`, OTP_RESEND_LIMIT)) ||
      isOtpSendLimitReached(resetKey, OTP_SEND_LIMIT)
    ) {
      return res.status(429).json({
        success: false,
        message: OTP_SEND_LIMIT_MESSAGE,
      });
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    await kirimEmailOtp(normalizedEmail, otp, 'reset_password');
    inMemoryResetRequests.set(resetKey, {
      otp,
      expiresAt: Date.now() + OTP_VALIDITY_MS,
      verified: false,
    });

    return res.status(200).json({
      success: true,
      message: resendOnly
        ? 'Kode OTP baru telah dikirim melalui email. Kode sebelumnya tidak berlaku.'
        : 'Kode OTP reset password telah dikirim melalui email.',
    });
  } catch (error) {
    console.error('[requestPasswordReset] Error:', error);
    return res.status(502).json({
      success: false,
      message: 'Kode OTP gagal dikirim. Periksa konfigurasi Mailtrap atau coba kembali.',
    });
  }
};

const requestPasswordReset = (req, res) => sendPasswordResetOtp(req, res);
const resendPasswordResetOtp = (req, res) =>
  sendPasswordResetOtp(req, res, { resendOnly: true });

const verifyPasswordResetOtp = (req, res) => {
  const { email, role, kodeOtp } = req.body;
  if (!validateResetRequest({ email, role }) || !/^\d{6}$/.test(kodeOtp || '')) {
    return res.status(400).json({
      success: false,
      message: 'Email, peran, dan kode OTP 6 digit wajib diisi dengan valid.',
    });
  }

  const normalizedEmail = email.toLowerCase().trim();
  const resetKey = getResetKey(normalizedEmail, role);
  const request = inMemoryResetRequests.get(resetKey);
  if (!request || request.expiresAt <= Date.now() || request.otp !== kodeOtp) {
    return res.status(400).json({
      success: false,
      message: 'Kode OTP tidak valid atau sudah kadaluarsa.',
    });
  }

  const resetToken = crypto.randomBytes(32).toString('hex');
  inMemoryResetRequests.set(resetKey, {
    ...request,
    verified: true,
    resetToken,
  });

  return res.status(200).json({
    success: true,
    message: 'OTP berhasil diverifikasi.',
    resetToken,
  });
};

const resetPassword = async (req, res) => {
  const { email, role, resetToken, newPassword } = req.body;
  if (
    !validateResetRequest({ email, role }) ||
    typeof resetToken !== 'string' ||
    !resetToken ||
    typeof newPassword !== 'string' ||
    newPassword.length < 8
  ) {
    return res.status(400).json({
      success: false,
      message: 'Email, peran, token reset, dan password baru minimal 8 karakter wajib diisi.',
    });
  }

  const normalizedEmail = email.toLowerCase().trim();
  const resetKey = getResetKey(normalizedEmail, role);
  const request = inMemoryResetRequests.get(resetKey);
  if (
    !request ||
    !request.verified ||
    request.expiresAt <= Date.now() ||
    request.resetToken !== resetToken
  ) {
    return res.status(400).json({
      success: false,
      message: 'Sesi reset password tidak valid atau sudah kadaluarsa.',
    });
  }

  try {
    const user = await getUserByEmail(normalizedEmail, role);
    if (!user) {
      inMemoryResetRequests.delete(resetKey);
      return res.status(404).json({
        success: false,
        message: 'Email tidak lagi terdaftar pada akun tersebut.',
      });
    }

    if (await bcrypt.compare(newPassword, user.password)) {
      return res.status(400).json({
        success: false,
        message: 'Password baru tidak boleh sama dengan password yang sedang digunakan.',
      });
    }

    const table = role === 'Pembeli' ? 'Pembeli' : 'Penjual';
    const idColumn = role === 'Pembeli' ? 'idPembeli' : 'idPenjual';
    const hashedPassword = await bcrypt.hash(newPassword, 12);
    await db.execute(
      `UPDATE ${table} SET password = ? WHERE ${idColumn} = ?`,
      [hashedPassword, user.id]
    );
    inMemoryResetRequests.delete(resetKey);

    return res.status(200).json({
      success: true,
      message: 'Password berhasil diubah. Silakan login dengan password baru.',
    });
  } catch (error) {
    console.error('[resetPassword] Error:', error);
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan pada server saat mengubah password.',
    });
  }
};

module.exports = {
  requestPasswordReset,
  resendPasswordResetOtp,
  verifyPasswordResetOtp,
  resetPassword,
};
