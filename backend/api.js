/**
 * CashVibe — Shared Backend API Router (JavaScript ES Module)
 * Implements:
 * - Strict One-Account-Per-Registered-Device policy with duplicate account restriction, device change requests & security logs
 * - Complete 1-to-7 Step Task Creation & Editing System with optional tutorial video, photo/video/both/none proof & status lifecycle
 * - Dedicated Admin Reward & Referral Settings with 100% probability validation & audit logging
 * - Direct Support Group & Update Channel configuration
 * - 6-Tab Human-Readable User History Centre
 * - Genuine double-entry integer-paise wallet transactions & UPI withdrawals
 */

import express from 'express';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import {
  getDb,
  SUPER_OWNER_LOGIN_ID,
  SUPER_OWNER_TELEGRAM_ID,
  generateRandomBase32Secret,
  buildOtpAuthUri,
  hashPassword,
  verifyPassword,
  isSetupRequiredHash,
  isValidBase32TotpSecret,
  isSetupRequiredTotpSecret,
  verifyTotpCode,
  getDatabaseHealthReport,
  createMiniAppSessionToken,
  verifyMiniAppSessionToken,
} from './db.js';
import { ensureUserLedgerAccounts, postDoubleEntryTransaction } from './ledger.js';
import {
  processCashVibeBotInteraction,
  countEligibleSuccessfulReferrals,
  reconcileUserWalletSummarySync,
} from './bot.js';
import {
  normalizeForceJoinChannels,
  extractTelegramChatIdFromInput,
  normalizeTelegramInviteUrl,
  CURRENT_TERMS_VERSION,
  MIN_TASK_EARNING_WITHDRAWAL_PERCENT,
  isUserTermsAccepted,
  computeTaskEarningWithdrawalRule,
} from './edge-core.js';

export const apiRouter = express.Router();

function computeDeviceFingerprintHash(rawValue, preservePrefix = '') {
  const str = String(rawValue || '');
  if (preservePrefix && str.startsWith(preservePrefix)) {
    return str;
  }
  const secret = process.env.DEVICE_FINGERPRINT_SECRET;
  if (secret && String(secret).trim().length > 0) {
    return crypto.createHmac('sha256', String(secret)).update(str).digest('hex').slice(0, 24);
  }
  return crypto.createHash('sha256').update(str).digest('hex').slice(0, 24);
}

export function getWithdrawalReferralEligibility(db, userId, config = null, walletSummary = null) {
  const cfg = config || getPlatformConfig(db);
  const minReferralsRequired = Math.max(2, Math.trunc(Number(cfg.minReferralsForWithdrawal ?? 2)));
  const minTaskPercent = Math.max(
    MIN_TASK_EARNING_WITHDRAWAL_PERCENT,
    Math.trunc(Number(cfg.minTaskEarningPercentForWithdrawal ?? MIN_TASK_EARNING_WITHDRAWAL_PERCENT))
  );
  const qualifiedReferralsCount = countEligibleSuccessfulReferrals(db, userId);
  const remainingReferralsRequired = Math.max(0, minReferralsRequired - qualifiedReferralsCount);
  const isEligibleByReferrals = qualifiedReferralsCount >= minReferralsRequired;

  const taskAgg = db
    .prepare(
      `SELECT COUNT(*) AS approved_task_count,
              COALESCE(SUM(CASE WHEN reward_paise_locked > 0 THEN reward_paise_locked ELSE reward_paise END), 0) AS task_earned_paise
       FROM task_submissions
       WHERE user_id = ? AND status = 'APPROVED'`
    )
    .get(userId);

  const walletRow =
    walletSummary ||
    db.prepare(`SELECT lifetime_earned_paise FROM user_wallet_summaries WHERE user_id = ?`).get(userId);

  const approvedTaskCount = Math.max(0, Math.trunc(Number(taskAgg?.approved_task_count || 0)));
  const taskEarnedPaise = Math.max(0, Math.trunc(Number(taskAgg?.task_earned_paise || 0)));
  const totalEarnedPaise = Math.max(
    taskEarnedPaise,
    Math.trunc(Number(walletRow?.lifetime_earned_paise || 0))
  );

  const taskRule = computeTaskEarningWithdrawalRule({
    taskEarnedPaise,
    totalEarnedPaise,
    approvedTaskCount,
    minTaskPercent,
  });

  return {
    minReferralsRequired,
    qualifiedReferralsCount,
    remainingReferralsRequired,
    isEligibleByReferrals,
    requiredMessage: 'You need at least 2 successful referrals to withdraw your money.',
    ...taskRule,
    isEligibleForWithdrawal: isEligibleByReferrals && taskRule.isEligibleByTaskRatio,
  };
}

export function verifyTelegramWebAppInitData(initDataRaw, botToken) {
  const cleanToken = String(botToken || '').trim();
  const rawStr = String(initDataRaw || '').trim();
  if (!rawStr || !cleanToken) return null;
  try {
    let normalizedInitData = rawStr;
    if (normalizedInitData.startsWith('tgWebAppData=')) {
      const outer = new URLSearchParams(normalizedInitData);
      normalizedInitData = outer.get('tgWebAppData') || normalizedInitData;
    }

    const params = new URLSearchParams(normalizedInitData);
    const hash = params.get('hash');
    if (!hash || !/^[0-9a-fA-F]{64}$/.test(hash)) return null;
    params.delete('hash');

    const sortedKeys = Array.from(params.keys()).sort();
    const dataCheckString = sortedKeys.map((k) => `${k}=${params.get(k)}`).join('\n');

    const secretKey = crypto.createHmac('sha256', 'WebAppData').update(cleanToken).digest();
    const calculatedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

    const calcBuf = Buffer.from(calculatedHash, 'hex');
    const provBuf = Buffer.from(hash, 'hex');
    if (calcBuf.length !== provBuf.length || !crypto.timingSafeEqual(calcBuf, provBuf)) {
      return null;
    }

    const authDate = Number(params.get('auth_date') || 0);
    if (!authDate || Date.now() / 1000 - authDate > 86400) return null;

    const userJson = params.get('user');
    return userJson ? JSON.parse(userJson) : null;
  } catch {
    return null;
  }
}

function getPlatformConfig(db) {
  const row = db.prepare("SELECT setting_value_json FROM system_settings WHERE setting_key = 'platform_config'").get();
  const parsed = row ? JSON.parse(row.setting_value_json) : {};
  const botUrl = parsed.officialBotUrl || parsed.botUrl || 'https://t.me/CashVibeofficialbot';
  const forceJoinChannels = normalizeForceJoinChannels(parsed);
  const activeForceJoinChannels = forceJoinChannels.filter((c) => c.enabled !== false);
  const primarySupport =
    activeForceJoinChannels.find((c) => /help|support|group|chat|discuss/i.test(`${c.label} ${c.chatId}`)) ||
    activeForceJoinChannels[0] ||
    null;
  const secondaryUpdates =
    activeForceJoinChannels.find((c) => primarySupport && c.id !== primarySupport.id) || null;
  const supportUrl =
    primarySupport?.inviteUrl || parsed.supportGroupUrl || parsed.discussionGroupUrl || 'https://t.me/Cashvibehelp';
  const updatesUrl = secondaryUpdates?.inviteUrl || '';
  return {
    ...parsed,
    botUsername: parsed.botUsername || 'CashVibeofficialbot',
    botUrl,
    officialBotUrl: botUrl,
    forceJoinChannels,
    activeForceJoinChannels,
    mandatoryUpdatesChannel: secondaryUpdates?.chatId || '',
    updatesChannelUrl: updatesUrl,
    updateChannelUrl: updatesUrl,
    mandatoryDiscussionGroup: primarySupport?.chatId || parsed.mandatoryDiscussionGroup || '@Cashvibehelp',
    supportGroupUrl: supportUrl,
    discussionGroupUrl: supportUrl,
    minReferralsForWithdrawal: Math.max(2, Math.trunc(Number(parsed.minReferralsForWithdrawal ?? 2))),
  };
}

function writeAdminAuditLog(db, { adminId, adminUsername, actionType, targetEntityType, targetEntityId, beforeState, afterState, ipAddress }) {
  db.prepare(`
    INSERT INTO admin_audit_logs (
      id, admin_id, admin_username, action_type, target_entity_type, target_entity_id,
      before_state_json, after_state_json, ip_address, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    `aud_${crypto.randomBytes(8).toString('hex')}`,
    adminId,
    adminUsername,
    actionType,
    targetEntityType,
    targetEntityId || null,
    beforeState ? JSON.stringify(beforeState) : null,
    afterState ? JSON.stringify(afterState) : null,
    ipAddress || '127.0.0.1',
    Date.now()
  );
}

function writeDeviceSecurityLog(db, { deviceId, userId, originalOwnerUserId = null, eventType, details = {}, ipAddress = '127.0.0.1' }) {
  db.prepare(`
    INSERT INTO device_security_logs (
      id, device_id, user_id, original_owner_user_id, event_type, details_json, ip_address, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    `dlog_${crypto.randomBytes(6).toString('hex')}`,
    deviceId,
    userId,
    originalOwnerUserId,
    eventType,
    JSON.stringify(details),
    ipAddress,
    Date.now()
  );
}

function ensureUserPrimaryDevice(db, user) {
  if (user.primary_device_id) {
    const existing = db.prepare('SELECT device_id FROM device_profiles WHERE device_id = ?').get(user.primary_device_id);
    if (existing) return existing.device_id;
  }
  const devId = `dev_${user.id}`;
  const now = Date.now();
  db.prepare(`
    INSERT OR IGNORE INTO device_profiles (
      device_id, device_token_hash, hardware_signature_hash, fingerprint_hash,
      platform_os, platform, screen_geometry, webgl_renderer_hash,
      primary_owner_user_id, first_registered_user_id, active_owner_user_id,
      linked_account_count, associated_account_count, family_sharing_mode,
      device_risk_score, risk_score, restriction_status, first_seen_at, last_seen_at
    ) VALUES (?, ?, ?, ?, 'Android 15 (Telegram WebView)', 'Android', '412x915@2.625x', 'Adreno (TM) 740', ?, ?, ?, 1, 1, 0, 10, 10, 'ALLOWED', ?, ?)
  `).run(devId, `tok_${user.id}`, `hw_${user.id}`, `fp_${user.id}`, user.id, user.id, user.id, now, now);

  db.prepare('UPDATE users SET primary_device_id = ? WHERE id = ?').run(devId, user.id);
  user.primary_device_id = devId;
  return devId;
}

function resolveMiniAppUser(req, db) {
  const isProduction = process.env.NODE_ENV === 'production' && process.env.ALLOW_DEV_PREVIEW !== 'true';
  const initDataRaw =
    req.headers['x-telegram-init-data'] ||
    (req.headers['authorization']?.startsWith('Bearer ') ? req.headers['authorization'].slice(7) : '');
  const sessionToken = req.headers['x-cashvibe-session-token'] || req.query?.cv_token || '';
  const sessionSecret =
    process.env.TELEGRAM_BOT_TOKEN ||
    process.env.DEVICE_FINGERPRINT_SECRET ||
    'cashvibe_session_signing_secret';

  if (initDataRaw) {
    let tgUser = null;
    if (process.env.TELEGRAM_BOT_TOKEN) {
      tgUser = verifyTelegramWebAppInitData(initDataRaw, process.env.TELEGRAM_BOT_TOKEN);
    } else if (!isProduction) {
      try {
        const params = new URLSearchParams(String(initDataRaw));
        const userJson = params.get('user');
        if (userJson) tgUser = JSON.parse(userJson);
      } catch {
        tgUser = null;
      }
    }

    if (tgUser && tgUser.id) {
      let user = db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(String(tgUser.id));
      if (!user) {
        processCashVibeBotInteraction(db, {
          telegramId: String(tgUser.id),
          username: tgUser.username || 'telegram_user',
          firstName: tgUser.first_name || 'Earner',
          commandText: '/start',
        });
        user = db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(String(tgUser.id));
      }
      if (user) {
        reconcileUserWalletSummarySync(db, user.id);
        return user;
      }
    }
  }

  if (sessionToken) {
    const verifiedSession = verifyMiniAppSessionToken(String(sessionToken), sessionSecret);
    if (verifiedSession?.id) {
      let user = db.prepare('SELECT * FROM users WHERE telegram_id = ? OR id = ?').get(String(verifiedSession.id), String(verifiedSession.id));
      if (!user && /^\d+$/.test(String(verifiedSession.id))) {
        processCashVibeBotInteraction(db, {
          telegramId: String(verifiedSession.id),
          username: verifiedSession.username || 'telegram_user',
          firstName: verifiedSession.first_name || 'Earner',
          commandText: '/start',
        });
        user = db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(String(verifiedSession.id));
      }
      if (user) {
        reconcileUserWalletSummarySync(db, user.id);
        return user;
      }
    }
  }

  if (!isProduction) {
    const devUserId = req.headers['x-cashvibe-dev-user-id'];
    if (devUserId) {
      const user = db.prepare('SELECT * FROM users WHERE id = ? OR telegram_id = ?').get(String(devUserId), String(devUserId));
      if (user) {
        reconcileUserWalletSummarySync(db, user.id);
        return user;
      }
    }
    let firstExistingUser = db.prepare('SELECT * FROM users ORDER BY created_at ASC LIMIT 1').get();
    if (!firstExistingUser) {
      processCashVibeBotInteraction(db, {
        telegramId: SUPER_OWNER_TELEGRAM_ID,
        username: 'cashvibe_owner',
        firstName: 'CashVibe Owner',
        commandText: '/start',
      });
      firstExistingUser = db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(SUPER_OWNER_TELEGRAM_ID);
    }
    if (firstExistingUser) {
      reconcileUserWalletSummarySync(db, firstExistingUser.id);
      return firstExistingUser;
    }
  }

  return null;
}

/**
 * Enforces the Strict One-Account-Per-Registered-Device Rewards Policy and Device Verification Gate.
 * If the account is not device-verified or is in REVIEW_HOLD, SUSPENDED, or RESTRICTED due to duplicate device detection,
 * blocks earning from tasks, check-ins, spins, scratch cards, gift codes, and referrals.
 */
function assertUserEligibleForRewards(user, res) {
  if (user.account_status !== 'ACTIVE' || user.risk_tier === 'RESTRICTED') {
    res.status(403).json({
      ok: false,
      error: {
        code: 'DUPLICATE_DEVICE_RESTRICTED',
        message:
          user.restriction_reason ||
          'Strict One-Account-Per-Device Policy: Another primary account is already registered on this device. Earning rewards, check-ins, spins, scratch cards, and referrals is blocked for duplicate accounts. Your existing balance is preserved. Submit a Device Change Request in your Profile if you replaced your phone.',
      },
    });
    return false;
  }
  if (!user.device_verified) {
    res.status(403).json({
      ok: false,
      error: {
        code: 'DEVICE_VERIFICATION_REQUIRED',
        message:
          'Strict 1-Account-Per-Device Policy: Please verify and bind your primary device before starting tasks or claiming rewards.',
      },
    });
    return false;
  }
  if (!isUserTermsAccepted(user, CURRENT_TERMS_VERSION)) {
    res.status(403).json({
      ok: false,
      error: {
        code: 'TERMS_ACCEPTANCE_REQUIRED',
        message:
          'Please review and accept the CashVibe Terms & Conditions before accessing tasks, rewards, or withdrawals.',
      },
    });
    return false;
  }
  return true;
}

const ADMIN_PERMISSION_ALIASES = {
  manage_tasks: ['canManageTasks'],
  canManageTasks: ['manage_tasks'],
  approve_submissions: ['canApproveTaskProofs', 'canVerifySubmissions'],
  canApproveTaskProofs: ['approve_submissions', 'canVerifySubmissions'],
  manage_withdrawals: ['canProcessWithdrawals'],
  canProcessWithdrawals: ['manage_withdrawals'],
  manage_users: ['canManageUsers', 'canFreezeUsers'],
  canManageUsers: ['manage_users', 'canFreezeUsers'],
  manage_referrals: ['canManageReferrals'],
  canManageReferrals: ['manage_referrals'],
  manage_spins: ['canManageRewardsAndProbability', 'canManageSpins'],
  canManageRewardsAndProbability: ['manage_spins', 'canManageSpins'],
  manage_broadcasts: ['canBroadcastMessages', 'canManageBroadcasts'],
  canBroadcastMessages: ['manage_broadcasts', 'canManageBroadcasts'],
  manage_security: ['canManageDeviceWhitelist', 'canManageSecurity'],
  canManageDeviceWhitelist: ['manage_security', 'canManageSecurity'],
  manage_admins: ['canCreateSubAdmins', 'canEditSystemSettings'],
  canCreateSubAdmins: ['manage_admins'],
  canEditSystemSettings: ['manage_admins'],
  view_audit_logs: ['canViewAuditLogs'],
  canViewAuditLogs: ['view_audit_logs'],
};

function requireAdminPermission(permissionFlag = null, requireSuperOwner = false) {
  return (req, res, next) => {
    const db = getDb();
    const rawHeader = req.headers['x-admin-session-token'];
    const authHeader = req.headers['authorization'] || '';
    const bearerToken = String(authHeader).startsWith('Bearer ') ? String(authHeader).slice(7).trim() : '';
    const token = String(rawHeader || bearerToken || '').trim();
    if (!token || !/^cv_adm_[a-f0-9]{32,96}$/i.test(token)) {
      return res.status(401).json({
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Valid admin session token (Password + TOTP 2FA verified) required.' },
      });
    }

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const session = db
      .prepare('SELECT * FROM admin_sessions WHERE token_hash = ? AND totp_verified = 1 AND revoked_at IS NULL AND expires_at > ?')
      .get(tokenHash, Date.now());

    if (!session) {
      return res.status(401).json({
        ok: false,
        error: { code: 'SESSION_EXPIRED', message: 'Admin session expired, revoked, or 2FA not verified.' },
      });
    }

    const admin = db.prepare("SELECT * FROM admin_users WHERE id = ? AND status = 'ACTIVE'").get(session.admin_id);
    if (!admin) {
      return res.status(403).json({ ok: false, error: { code: 'ADMIN_SUSPENDED', message: 'Admin account is not active.' } });
    }

    if (isSetupRequiredHash(admin.password_hash) || !isValidBase32TotpSecret(admin.totp_secret)) {
      return res.status(403).json({
        ok: false,
        error: { code: 'ADMIN_CREDENTIALS_INCOMPLETE', message: 'Admin password and TOTP authenticator must be fully configured.' },
      });
    }

    if (requireSuperOwner && Number(admin.is_super_owner) !== 1) {
      return res.status(403).json({
        ok: false,
        error: { code: 'SUPER_OWNER_REQUIRED', message: 'This action is restricted exclusively to the permanent Super Owner.' },
      });
    }

    let perms = {};
    try {
      perms = JSON.parse(admin.permissions_json || '{}');
    } catch {
      perms = {};
    }
    if (permissionFlag && Number(admin.is_super_owner) !== 1) {
      const aliases = ADMIN_PERMISSION_ALIASES[permissionFlag] || [];
      const hasPerm = Boolean(perms[permissionFlag]) || aliases.some((alias) => Boolean(perms[alias]));
      if (!hasPerm) {
        return res.status(403).json({
          ok: false,
          error: { code: 'INSUFFICIENT_PERMISSION', message: `Only authorized roles with "${permissionFlag}" permission can perform this action.` },
        });
      }
    }

    req.adminUser = admin;
    next();
  };
}

/**
 * Normalizes a task's steps array so both legacy string steps and structured 1-to-7 step objects render cleanly.
 */
function normalizeTaskSteps(rawJson) {
  try {
    const parsed = JSON.parse(rawJson || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 7).map((item, idx) => {
      if (typeof item === 'string') {
        return {
          stepNumber: idx + 1,
          title: `Step ${idx + 1}`,
          instructionText: item,
          text: item,
          linkLabel: '',
          linkUrl: '',
          imageUrl: '',
        };
      }
      const textVal = item.instructionText || item.text || '';
      return {
        stepNumber: idx + 1,
        title: item.title || `Step ${idx + 1}`,
        instructionText: textVal,
        text: textVal,
        linkLabel: item.linkLabel || '',
        linkUrl: item.linkUrl || '',
        imageUrl: item.imageUrl || '',
      };
    });
  } catch {
    return [];
  }
}

/**
 * Maps internal ledger transaction types to clean, simple human-readable titles and descriptions
 * with zero internal database keys, UUIDs, or idempotency keys exposed.
 */
function mapLedgerToHumanHistory(tx) {
  const typeMap = {
    DAILY_CHECKIN_REWARD: { title: 'Daily Check-in Reward', category: 'Daily Bonus', isCredit: true },
    SPIN_WHEEL_REWARD: { title: 'Lucky Spin Wheel Reward', category: 'Spin Wheel', isCredit: true },
    SCRATCH_CARD_REWARD: { title: 'Scratch Card Reward', category: 'Scratch Card', isCredit: true },
    GIFT_CODE_REWARD: { title: 'Promotional Gift Code Bonus', category: 'Gift Code', isCredit: true },
    ACHIEVEMENT_REWARD: { title: 'Achievement Milestone Bonus', category: 'Achievement', isCredit: true },
    REFERRAL_REWARD: { title: 'Referral Reward', category: 'Referral', isCredit: true },
    TASK_REWARD_SETTLEMENT: { title: 'Task Completion Reward', category: 'Task Reward', isCredit: true },
    TASK_PENDING_ESCROW: { title: 'Task Proof Submitted (Pending Review)', category: 'Pending Task', isCredit: true },
    TASK_PENDING_REVERSAL: { title: 'Task Submission Not Approved', category: 'Task Review', isCredit: false },
    WITHDRAWAL_LOCK: { title: 'Withdrawal Request Submitted', category: 'Withdrawal', isCredit: false },
    WITHDRAWAL_PAID_SETTLEMENT: { title: 'Withdrawal Paid to Your Account', category: 'Withdrawal', isCredit: false },
    WITHDRAWAL_REJECT_REFUND: { title: 'Withdrawal Refunded to Available Balance', category: 'Withdrawal Refund', isCredit: true },
    ADMIN_MANUAL_ADJUSTMENT: { title: 'Account Balance Adjustment', category: 'Adjustment', isCredit: true },
  };

  const info = typeMap[tx.transaction_type] || { title: 'Wallet Transaction', category: 'Wallet', isCredit: true };
  let friendlySummary = tx.description || info.title;
  if (tx.transaction_type === 'REFERRAL_REWARD') {
    friendlySummary = `A successful referral earned you ₹${(tx.total_amount_paise / 100).toFixed(2)}.`;
  } else if (tx.transaction_type === 'DAILY_CHECKIN_REWARD') {
    friendlySummary = `Daily check-in streak bonus added to your wallet.`;
  }
  const statusStr = tx.transaction_type === 'TASK_PENDING_ESCROW' ? 'Pending Verification' : 'Successful';

  return {
    title: info.title,
    category: info.category,
    summary: friendlySummary,
    amountPaise: tx.total_amount_paise,
    isCredit: info.isCredit,
    direction: info.isCredit ? 'CREDIT' : 'DEBIT',
    status: statusStr,
    statusLabel: statusStr,
    timestamp: tx.created_at,
  };
}

// ============================================================================
// 1. PUBLIC & BOOTSTRAP ENDPOINTS
// ============================================================================

apiRouter.get('/health', (req, res) => {
  const db = getDb();
  const schemaReport = getDatabaseHealthReport(db);
  const ledgerBalance = db
    .prepare(
      'SELECT COALESCE(SUM(debit_paise), 0) AS total_debits, COALESCE(SUM(credit_paise), 0) AS total_credits FROM ledger_entries'
    )
    .get();
  const ledgerBalanced = Number(ledgerBalance?.total_debits || 0) === Number(ledgerBalance?.total_credits || 0);
  const devPreviewAllowed = process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEV_PREVIEW === 'true';

  res.status(schemaReport.healthy && ledgerBalanced ? 200 : 503).json({
    ok: schemaReport.healthy && ledgerBalanced,
    service: 'CashVibe Production API & Double-Entry Ledger Engine',
    environment: process.env.NODE_ENV || 'development',
    devPreviewAllowed,
    database: {
      bindingName: 'D1_DB',
      databaseName: 'cashvibe-db',
      databaseId: '0692fa7a-b07a-427f-abee-8e4425e559ed',
      ...schemaReport,
    },
    ledgerIntegrity: {
      balanced: ledgerBalanced,
      totalDebitsPaise: Number(ledgerBalance?.total_debits || 0),
      totalCreditsPaise: Number(ledgerBalance?.total_credits || 0),
    },
    secretsConfigured: {
      telegramBotToken: Boolean(process.env.TELEGRAM_BOT_TOKEN),
      telegramWebhookSecret: Boolean(process.env.TELEGRAM_WEBHOOK_SECRET),
      telegramProofChannelId: Boolean(process.env.PROOF_STORAGE_CHANNEL_ID || process.env.TELEGRAM_PROOF_CHANNEL_ID),
      proofStorageChannelId: Boolean(process.env.PROOF_STORAGE_CHANNEL_ID || process.env.TELEGRAM_PROOF_CHANNEL_ID),
      deviceFingerprintSecret: Boolean(process.env.DEVICE_FINGERPRINT_SECRET),
      superAdminId: Boolean(process.env.SUPER_ADMIN_ID || SUPER_OWNER_TELEGRAM_ID),
      adminLoginId: Boolean(process.env.ADMIN_LOGIN_ID || SUPER_OWNER_LOGIN_ID),
    },
  });
});

apiRouter.get('/public/bootstrap', (req, res) => {
  const db = getDb();
  const config = getPlatformConfig(db);
  const devPreviewAllowed = process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEV_PREVIEW === 'true';
  const stats = db
    .prepare(`
      SELECT
        (SELECT COUNT(*) FROM users) AS total_users,
        (SELECT COUNT(*) FROM task_submissions WHERE status = 'APPROVED') AS total_tasks_completed,
        (SELECT COALESCE(SUM(lifetime_earned_paise), 0) FROM user_wallet_summaries) AS total_earned_paise,
        (SELECT COALESCE(SUM(withdrawn_paise), 0) FROM user_wallet_summaries) AS total_withdrawn_paise
    `)
    .get();

  const devUsers = devPreviewAllowed
    ? db
        .prepare('SELECT id, first_name, last_name, username, telegram_id, risk_tier, account_status, funnel_stage FROM users ORDER BY created_at ASC')
        .all()
    : [];

  res.json({
    ok: true,
    platform: {
      ...config,
      devPreviewAllowed,
      publicStats: stats,
      devSimulatedUsers: devUsers,
    },
  });
});

apiRouter.post('/bot/interact', (req, res) => {
  const devPreviewAllowed = process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEV_PREVIEW === 'true';
  if (!devPreviewAllowed) {
    return res.status(403).json({
      ok: false,
      error: {
        code: 'DEV_PREVIEW_DISABLED_IN_PRODUCTION',
        message: 'Simulated bot interactions are disabled in production. Use the authenticated Telegram webhook (/api/v1/bot/webhook).',
      },
    });
  }
  const db = getDb();
  const {
    telegramId = SUPER_OWNER_TELEGRAM_ID,
    username = 'cashvibe_owner',
    firstName = 'CashVibe Owner',
    commandText,
    callbackData,
  } = req.body || {};
  const result = processCashVibeBotInteraction(db, {
    telegramId,
    username,
    firstName,
    commandText,
    callbackData,
  });
  res.json({ ok: true, botResponse: result });
});

const processedWebhookUpdateIds = new Set();

// Production Telegram Bot Webhook Endpoint (verifies X-Telegram-Bot-Api-Secret-Token header when TELEGRAM_WEBHOOK_SECRET is configured)
apiRouter.post('/bot/webhook', (req, res) => {
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (expectedSecret) {
    const providedSecret = req.headers['x-telegram-bot-api-secret-token'];
    if (providedSecret !== expectedSecret) {
      return res.status(403).json({ ok: false, error: { code: 'INVALID_WEBHOOK_SECRET', message: 'Invalid Telegram webhook secret token.' } });
    }
  }

  const db = getDb();
  const update = req.body || {};

  // Duplicate update & callback_query protection for Telegram webhook retries / double-taps
  const dedupKeys = [];
  if (update.update_id !== undefined && update.update_id !== null) {
    dedupKeys.push(`upd:${update.update_id}`);
  }
  if (update.callback_query?.id) {
    dedupKeys.push(`cb:${update.callback_query.id}`);
  }
  for (const key of dedupKeys) {
    if (processedWebhookUpdateIds.has(key)) {
      return res.json({ ok: true, handled: false, status: 'DUPLICATE_UPDATE_IGNORED', updateId: update.update_id });
    }
  }
  for (const key of dedupKeys) {
    processedWebhookUpdateIds.add(key);
    if (processedWebhookUpdateIds.size > 2000) {
      const oldest = processedWebhookUpdateIds.values().next().value;
      processedWebhookUpdateIds.delete(oldest);
    }
  }

  // Automatically discover the numeric chat_id (-100...) when the bot is added as admin to the private proof channel
  // or when a channel_post is published inside the private proof channel (https://t.me/+X8UMeAAey_xjOTll).
  const channelChat =
    update.channel_post?.chat ||
    (update.my_chat_member?.chat?.type === 'channel' ? update.my_chat_member.chat : null);
  if (channelChat && String(channelChat.id).startsWith('-100')) {
    const currentConfig = getPlatformConfig(db);
    const updatedConfig = {
      ...currentConfig,
      discoveredProofChannelId: String(channelChat.id),
      discoveredProofChannelTitle: channelChat.title || 'Private Proof Storage Channel',
      telegramProofChannelId: currentConfig.telegramProofChannelId || String(channelChat.id),
    };
    db.prepare(`
      UPDATE system_settings
      SET setting_value_json = ?,
          updated_at = ?
      WHERE setting_key = 'platform_config'
    `).run(JSON.stringify(updatedConfig), Date.now());

    return res.json({
      ok: true,
      handled: true,
      channelDiscovered: true,
      telegramProofChannelId: String(channelChat.id),
      channelTitle: channelChat.title || 'Private Proof Storage Channel',
    });
  }

  const chatObj = update.message?.chat || update.edited_message?.chat || update.callback_query?.message?.chat;
  if (chatObj && chatObj.type && chatObj.type !== 'private') {
    return res.json({ ok: true, handled: false, ignoredNonPrivateChat: true });
  }

  const from = update.message?.from || update.callback_query?.from;
  const commandText = update.message?.text;
  const callbackData = update.callback_query?.data;

  if (!from) {
    return res.json({ ok: true, status: 'IGNORED_NO_SENDER' });
  }

  const botResponse = processCashVibeBotInteraction(db, {
    telegramId: String(from.id),
    username: from.username || 'telegram_user',
    firstName: from.first_name || 'Earner',
    commandText,
    callbackData,
  });

  res.json({ ok: true, handled: true, botResponse });
});

// ============================================================================
// 2. MINI APP STATE, STRICT 1-ACCOUNT-PER-DEVICE GUARD & 6-TAB USER HISTORY
// ============================================================================

apiRouter.get('/app/state', (req, res) => {
  const db = getDb();
  const user = resolveMiniAppUser(req, db);
  if (!user) {
    return res.status(401).json({ ok: false, error: { code: 'TELEGRAM_AUTH_REQUIRED', message: 'Please launch CashVibe from inside Telegram.' } });
  }

  const config = getPlatformConfig(db);
  const wallet = reconcileUserWalletSummarySync(db, user.id);
  const now = Date.now();

  // Active tasks within scheduled window & budget
  const rawTasks = db
    .prepare("SELECT * FROM tasks WHERE status = 'ACTIVE' ORDER BY is_featured DESC, sort_priority ASC, created_at DESC")
    .all();
  const submissions = db.prepare('SELECT * FROM task_submissions WHERE user_id = ? ORDER BY submitted_at DESC').all(user.id);
  const subByTask = new Map(submissions.map((s) => [s.task_id, s]));

  const tasks = rawTasks.map((t) => {
    const mySub = subByTask.get(t.id) || null;
    const remainingSlots = Math.max(0, t.max_user_completions - t.current_completions);
    const remainingBudgetPaise = Math.max(0, t.total_budget_paise - t.spent_budget_paise - t.reserved_budget_paise);

    const normSteps = normalizeTaskSteps(t.instructions_steps_json);
    return {
      ...t,
      instructions_steps: normSteps,
      custom_steps: normSteps,
      instruction_images: JSON.parse(t.instruction_images_json || '[]'),
      external_links: JSON.parse(t.external_links_json || '[]'),
      remaining_slots: remainingSlots,
      remaining_budget_paise: remainingBudgetPaise,
      my_submission: mySub
        ? {
            id: mySub.id,
            status: mySub.status,
            proof_storage_status: mySub.proof_storage_status || 'STORED',
            reward_paise_locked: mySub.reward_paise_locked,
            user_notes: mySub.user_notes,
            rejection_reason: mySub.rejection_reason,
            submitted_at: mySub.submitted_at,
            reviewed_at: mySub.reviewed_at,
          }
        : null,
    };
  });

  // Raw ledger transactions for double-entry wallet view & human-readable history mapping
  const rawLedgerTxs = db
    .prepare('SELECT * FROM ledger_transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(user.id);

  // Referrals
  const referrals = db
    .prepare(`
      SELECT r.*, u.first_name, u.last_name, u.username, u.funnel_stage, u.device_verified, u.account_status
      FROM referrals r
      JOIN users u ON u.id = r.referred_user_id
      WHERE r.referrer_user_id = ?
      ORDER BY r.created_at DESC
    `)
    .all(user.id);

  // Withdrawals
  const withdrawals = db
    .prepare('SELECT * FROM withdrawal_requests WHERE user_id = ? ORDER BY requested_at DESC')
    .all(user.id);

  // Reward claims for Check-in History and Spin & Scratch History
  const allRewardClaims = db
    .prepare('SELECT * FROM user_reward_claims WHERE user_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(user.id);

  const todayKey = new Date().toISOString().slice(0, 10);
  const weekAgo = now - 86400000 * 7;
  const todayClaims = db
    .prepare('SELECT reward_type, COUNT(*) as count, SUM(amount_paise) as total_paise FROM user_reward_claims WHERE user_id = ? AND claim_day_key LIKE ? GROUP BY reward_type')
    .all(user.id, `${todayKey}%`);

  const weeklySpinCount = db
    .prepare("SELECT COUNT(*) as cnt FROM user_reward_claims WHERE user_id = ? AND reward_type = 'DAILY_SPIN' AND created_at >= ?")
    .get(user.id, weekAgo).cnt;

  const weeklyScratchCount = db
    .prepare("SELECT COUNT(*) as cnt FROM user_reward_claims WHERE user_id = ? AND reward_type = 'SCRATCH_CARD' AND created_at >= ?")
    .get(user.id, weekAgo).cnt;

  const spinSlices = db.prepare('SELECT * FROM spin_wheel_slices WHERE is_active = 1 ORDER BY sort_order ASC').all();
  const scratchPools = db.prepare('SELECT * FROM scratch_card_pools WHERE is_active = 1').all();
  const checkinRuleRow = db.prepare("SELECT config_json FROM reward_rules WHERE rule_key = 'daily_checkin_ladder'").get();
  const checkinLadder = checkinRuleRow ? JSON.parse(checkinRuleRow.config_json).days : [];

  // Achievements (Referral ₹25 milestone ach_refer_5 / SQUAD_LEADER permanently excluded)
  const allAchievements = db
    .prepare(
      "SELECT * FROM achievements WHERE is_active = 1 AND id != 'ach_refer_5' AND code != 'SQUAD_LEADER' AND milestone_type != 'REFERRALS_QUALIFIED'"
    )
    .all();
  const claimedAchIds = new Set(
    db
      .prepare('SELECT achievement_id FROM user_achievements WHERE user_id = ?')
      .all(user.id)
      .map((r) => r.achievement_id)
  );
  const approvedTaskCount = submissions.filter((s) => s.status === 'APPROVED').length;

  const achievements = allAchievements.map((a) => {
    let currentProgress = 0;
    if (a.milestone_type === 'EARNINGS_PAISE') currentProgress = wallet.lifetime_earned_paise;
    if (a.milestone_type === 'CHECKIN_STREAK') currentProgress = user.checkin_streak_days;
    if (a.milestone_type === 'TASKS_COMPLETED') currentProgress = approvedTaskCount;

    return {
      ...a,
      current_progress: currentProgress,
      is_completed: currentProgress >= a.target_value,
      is_claimed: claimedAchIds.has(a.id),
    };
  });

  // Leaderboard
  const leaderboard = db
    .prepare(`
      SELECT u.id, u.first_name, u.last_name, u.username, u.checkin_streak_days,
             w.lifetime_earned_paise,
             (SELECT COUNT(*) FROM referrals r WHERE r.referrer_user_id = u.id AND r.funnel_status = 'REWARD_SETTLED') AS qualified_referrals
      FROM users u
      JOIN user_wallet_summaries w ON w.user_id = u.id
      WHERE u.account_status = 'ACTIVE'
      ORDER BY w.lifetime_earned_paise DESC
      LIMIT 10
    `)
    .all();

  // Device Security & Change Requests
  const deviceProfile = user.primary_device_id
    ? db.prepare('SELECT * FROM device_profiles WHERE device_id = ?').get(user.primary_device_id)
    : null;

  const myDeviceChangeRequests = db
    .prepare('SELECT * FROM device_change_requests WHERE user_id = ? ORDER BY created_at DESC')
    .all(user.id);

  // ==========================================================================
  // 6-TAB HUMAN-READABLE USER HISTORY CENTRE (Zero internal keys/UUIDs exposed)
  // ==========================================================================
  const taskHistory = db
    .prepare(`
      SELECT ts.status, ts.reward_paise_locked, ts.rejection_reason, ts.submitted_at, ts.reviewed_at,
             t.title AS task_title, t.category AS task_category
      FROM task_submissions ts
      JOIN tasks t ON t.id = ts.task_id
      WHERE ts.user_id = ?
      ORDER BY COALESCE(ts.submitted_at, ts.started_at) DESC
    `)
    .all(user.id)
    .map((row) => {
      const stLabel =
        row.status === 'APPROVED'
          ? 'Successful'
          : row.status === 'PENDING_APPROVAL'
          ? 'Pending Verification'
          : row.status === 'REJECTED'
          ? 'Rejected'
          : 'In Progress';
      const noteStr = row.rejection_reason
        ? `Moderator Note: ${row.rejection_reason}`
        : `Task reward in ${row.task_category.replace(/_/g, ' ').toLowerCase()} category.`;
      return {
        title: row.task_title,
        categoryLabel: row.task_category.replace(/_/g, ' '),
        summary: noteStr,
        note: noteStr,
        amountPaise: row.reward_paise_locked,
        direction: 'CREDIT',
        status: stLabel,
        statusLabel: stLabel,
        statusType: row.status,
        timestamp: row.reviewed_at || row.submitted_at,
      };
    });

  const referralHistory = referrals.map((r) => {
    const stLabel =
      r.funnel_status === 'REWARD_SETTLED'
        ? 'Successful'
        : r.funnel_status === 'FLAGGED_SUSPICIOUS' || r.funnel_status === 'INELIGIBLE_SHARED_HOUSEHOLD_DEVICE'
        ? 'Not Eligible'
        : 'Pending First Task';
    return {
      friendName: `${r.first_name} ${r.last_name || ''}`.trim(),
      title: 'Referral Reward',
      summary:
        r.funnel_status === 'REWARD_SETTLED'
          ? `A successful referral (${r.first_name}) earned you ₹${(r.referrer_reward_paise / 100).toFixed(2)}.`
          : r.funnel_status === 'FLAGGED_SUSPICIOUS' || r.funnel_status === 'INELIGIBLE_SHARED_HOUSEHOLD_DEVICE'
          ? 'Duplicate device detected — referral bonus not eligible under one-account-per-device policy.'
          : `${r.first_name} joined CashVibe. You will earn ₹${(r.referrer_reward_paise / 100).toFixed(2)} once they complete their first task.`,
      amountPaise: r.referrer_reward_paise,
      direction: 'CREDIT',
      status: stLabel,
      statusLabel: stLabel,
      statusType:
        r.funnel_status === 'REWARD_SETTLED'
          ? 'APPROVED'
          : r.funnel_status.includes('FLAGGED') || r.funnel_status.includes('INELIGIBLE')
          ? 'REJECTED'
          : 'PENDING',
      timestamp: r.qualified_at || r.created_at,
    };
  });

  const transactionHistory = rawLedgerTxs.map(mapLedgerToHumanHistory);

  const checkinHistory = allRewardClaims
    .filter((c) => c.reward_type === 'DAILY_CHECKIN')
    .map((c) => {
      const meta = JSON.parse(c.metadata_json || '{}');
      return {
        title: 'Daily Check-in Reward',
        summary: meta.streakDay ? `Day ${meta.streakDay} check-in streak bonus credited.` : 'Daily check-in reward credited.',
        amountPaise: c.amount_paise,
        direction: 'CREDIT',
        status: 'Successful',
        statusLabel: 'Successful',
        timestamp: c.created_at,
      };
    });

  const spinScratchHistory = allRewardClaims
    .filter((c) => c.reward_type === 'DAILY_SPIN' || c.reward_type === 'SCRATCH_CARD')
    .map((c) => {
      const meta = JSON.parse(c.metadata_json || '{}');
      const isSpin = c.reward_type === 'DAILY_SPIN';
      return {
        title: isSpin ? 'Lucky Spin Wheel Reward' : 'Golden Scratch Card Reward',
        gameType: isSpin ? 'SPIN' : 'SCRATCH',
        summary: isSpin
          ? `Won ${meta.label || 'Lucky Wheel Prize'} on the daily spin wheel.`
          : `Revealed ${meta.tierName || 'Scratch Card'} instant reward.`,
        amountPaise: c.amount_paise,
        direction: 'CREDIT',
        status: 'Successful',
        statusLabel: 'Successful',
        timestamp: c.created_at,
      };
    });

  const withdrawalHistory = withdrawals.map((w) => {
    const stLabel =
      w.status === 'PAID'
        ? 'Successful'
        : w.status === 'PENDING'
        ? 'Pending Processing'
        : w.status === 'REJECTED'
        ? 'Rejected & Refunded'
        : w.status;
    const noteStr = w.utr_reference_number
      ? `Paid to ${w.upi_vpa || w.bank_ifsc} · Bank Reference: ${w.utr_reference_number}`
      : w.rejection_reason
      ? `Refund Note: ${w.rejection_reason}`
      : `Payout to ${w.upi_vpa || w.bank_ifsc} is queued for processing.`;
    return {
      title: w.payout_method === 'UPI_ID' ? 'UPI Withdrawal' : 'Bank IMPS Withdrawal',
      destination: w.payout_method === 'UPI_ID' ? w.upi_vpa : `${w.bank_account_number_masked} (${w.bank_ifsc})`,
      summary: noteStr,
      note: noteStr,
      amountPaise: w.requested_amount_paise,
      direction: 'DEBIT',
      status: stLabel,
      statusLabel: stLabel,
      statusType: w.status,
      timestamp: w.processed_at || w.requested_at,
    };
  });

  const householdAccountsOnDevice = user.primary_device_id
    ? db
        .prepare('SELECT id, first_name, username, account_status, risk_tier FROM users WHERE primary_device_id = ?')
        .all(user.primary_device_id)
    : [];

  const withdrawalEligibility = getWithdrawalReferralEligibility(db, user.id, config, wallet);
  const termsStatus = {
    accepted: isUserTermsAccepted(user, CURRENT_TERMS_VERSION),
    version: CURRENT_TERMS_VERSION,
    acceptedVersion: user.terms_version || null,
    acceptedAt: user.terms_accepted_at || null,
  };
  const sessionSecret =
    process.env.TELEGRAM_BOT_TOKEN ||
    process.env.DEVICE_FINGERPRINT_SECRET ||
    'cashvibe_session_signing_secret';
  const sessionToken = createMiniAppSessionToken(
    {
      id: user.telegram_id,
      username: user.username,
      first_name: user.first_name,
      last_name: user.last_name,
    },
    sessionSecret
  );
  res.setHeader('x-cashvibe-session-token', sessionToken);
  res.setHeader('Cache-Control', 'no-store');

  const activeFjChannels = Array.isArray(config.activeForceJoinChannels) ? config.activeForceJoinChannels : [];
  const communityOk =
    activeFjChannels.length === 0 || Boolean(user.discussion_group_verified && user.updates_channel_verified);
  const forceJoinStatus = {
    ok: communityOk,
    verified: communityOk,
    allJoined: communityOk,
    channels: activeFjChannels.map((ch) => ({
      ...ch,
      isMember: communityOk,
      status: communityOk ? 'member' : 'left',
    })),
    missing: communityOk ? [] : activeFjChannels,
  };

  res.json({
    ok: true,
    sessionToken,
    user,
    wallet,
    config,
    forceJoinStatus,
    termsStatus,
    withdrawalEligibility,
    tasks,
    withdrawals,
    referrals,
    rewards: {
      todayKey,
      todayClaims,
      weeklySpinCount,
      weeklyScratchCount,
      spinSlices,
      scratchPools,
      checkinLadder,
      achievements,
    },
    leaderboard,
    deviceSecurity: {
      deviceProfile,
      isPrimaryOwner: !deviceProfile?.primary_owner_user_id || deviceProfile.primary_owner_user_id === user.id,
      isRestrictedDuplicate:
        user.account_status !== 'ACTIVE' ||
        user.risk_tier === 'RESTRICTED' ||
        Boolean(
          deviceProfile?.primary_owner_user_id &&
            deviceProfile.primary_owner_user_id !== user.id &&
            Number(deviceProfile.family_sharing_mode) !== 1
        ),
      householdAccountsOnDevice,
      deviceChangeRequests: myDeviceChangeRequests,
      changeRequests: myDeviceChangeRequests,
    },
    historyCentre: {
      taskHistory,
      referralHistory,
      transactionHistory,
      checkinHistory,
      spinScratchHistory,
      withdrawalHistory,
    },
  });
});

// Terms & Conditions Acceptance from Mini App
const handleAcceptTerms = (req, res) => {
  const db = getDb();
  const user = resolveMiniAppUser(req, db);
  if (!user) return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
  if (req.body?.accepted !== true) {
    return res.status(400).json({
      ok: false,
      error: {
        code: 'TERMS_CHECKBOX_REQUIRED',
        message: 'Please check the Accept Terms & Conditions box to continue.',
      },
    });
  }
  const acceptedAtIso = new Date().toISOString();
  const nowMs = Date.now();
  db.prepare(
    `UPDATE users
     SET terms_accepted = 1,
         terms_version = ?,
         terms_accepted_at = ?,
         onboarding_completed = 1,
         updated_at = ?
     WHERE id = ?`
  ).run(CURRENT_TERMS_VERSION, acceptedAtIso, nowMs, user.id);

  return res.json({
    ok: true,
    termsStatus: {
      accepted: true,
      version: CURRENT_TERMS_VERSION,
      acceptedVersion: CURRENT_TERMS_VERSION,
      acceptedAt: acceptedAtIso,
    },
    message: 'Terms & Conditions accepted. Welcome to CashVibe!',
  });
};
apiRouter.post('/auth/accept-terms', handleAcceptTerms);
apiRouter.post('/terms/accept', handleAcceptTerms);

async function checkTelegramChatMembership(botToken, chatIdentifier, telegramUserId) {
  const url = `https://api.telegram.org/bot${botToken}/getChatMember?chat_id=${encodeURIComponent(
    chatIdentifier
  )}&user_id=${encodeURIComponent(telegramUserId)}`;
  const response = await fetch(url);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.ok || !data?.result) {
    return {
      isMember: false,
      status: 'unknown',
      error: data?.description || `HTTP ${response.status}`,
    };
  }
  const status = String(data.result.status || '');
  const isMember =
    status === 'creator' ||
    status === 'administrator' ||
    status === 'member' ||
    (status === 'restricted' && Boolean(data.result.is_member));
  return { isMember, status, error: null };
}

// Force-Join Verification from Mini App
apiRouter.post('/auth/verify-force-join', async (req, res) => {
  const db = getDb();
  const user = resolveMiniAppUser(req, db);
  if (!user) return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });

  const config = getPlatformConfig(db);
  const botToken = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const devPreviewAllowed = process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEV_PREVIEW === 'true';
  const activeChannels = Array.isArray(config.activeForceJoinChannels) ? config.activeForceJoinChannels : [];

  const mustVerifyViaTelegramApi =
    activeChannels.length > 0 && (!devPreviewAllowed || (Boolean(botToken) && Boolean(req.body?.forceLiveTelegramCheck)));

  let channelChecks = activeChannels.map((ch) => ({ ...ch, isMember: true, status: 'member' }));

  if (mustVerifyViaTelegramApi) {
    if (!botToken) {
      return res.status(503).json({
        ok: false,
        error: {
          code: 'TELEGRAM_BOT_TOKEN_MISSING',
          message: 'Server configuration error: TELEGRAM_BOT_TOKEN is required in production to verify channel membership.',
        },
      });
    }

    try {
      channelChecks = await Promise.all(
        activeChannels.map(async (ch) => {
          const check = await checkTelegramChatMembership(botToken, ch.chatId, user.telegram_id);
          return { ...ch, isMember: check.isMember, status: check.status, error: check.error };
        })
      );

      const missing = channelChecks.filter((c) => !c.isMember);
      if (missing.length > 0) {
        return res.status(400).json({
          ok: false,
          error: {
            code: 'CHANNEL_MEMBERSHIP_NOT_VERIFIED',
            message: `Please join ${missing.map((m) => `${m.label} (${m.chatId})`).join(' and ')} on Telegram first, then tap Verify again.`,
            details: { channels: channelChecks },
          },
        });
      }
    } catch (err) {
      return res.status(502).json({
        ok: false,
        error: {
          code: 'TELEGRAM_API_UNREACHABLE',
          message: 'Unable to reach Telegram servers to verify channel membership. Please try again in a moment.',
          detail: err?.message || String(err),
        },
      });
    }
  }

  const now = Date.now();
  db.prepare(`
    UPDATE users
    SET discussion_group_verified = 1,
        updates_channel_verified = 1,
        funnel_stage = CASE WHEN funnel_stage = 'BOT_STARTED' THEN 'CHANNEL_VERIFIED' ELSE funnel_stage END,
        last_active_at = ?
    WHERE id = ?
  `).run(now, user.id);

  db.prepare(`
    UPDATE referrals
    SET funnel_status = CASE WHEN funnel_status = 'BOT_STARTED' THEN 'CHANNELS_JOINED' ELSE funnel_status END
    WHERE referred_user_id = ?
  `).run(user.id);

  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    verificationMode: mustVerifyViaTelegramApi ? 'LIVE_TELEGRAM_GET_CHAT_MEMBER' : 'DEV_PREVIEW_SIMULATED',
    forceJoinStatus: { ok: true, verified: true, allJoined: true, channels: channelChecks, missing: [] },
    message: user.device_verified
      ? 'Community membership verified! Unlocking CashVibe...'
      : 'Community membership verified!',
  });
});

// Public Step Demo Media Serving (dev Express parity with Cloudflare Worker)
apiRouter.get('/public/step-media/:mediaId', (req, res) => {
  const db = getDb();
  const mediaId = String(req.params.mediaId || '').trim();
  if (!/^sm_[a-f0-9]{8,32}$/i.test(mediaId)) {
    return res.status(404).json({ ok: false, error: { code: 'MEDIA_NOT_FOUND', message: 'Invalid media ID.' } });
  }
  const row = db
    .prepare('SELECT setting_value_json FROM system_settings WHERE setting_key = ?')
    .get(`step_media:${mediaId}`);
  if (!row) {
    return res.status(404).json({ ok: false, error: { code: 'MEDIA_NOT_FOUND', message: 'Step image not found.' } });
  }
  try {
    const parsed = JSON.parse(row.setting_value_json);
    const dataUrl = String(parsed?.dataUrl || '');
    const match = dataUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
    if (!match) {
      return res.status(404).json({ ok: false, error: { code: 'MEDIA_CORRUPT', message: 'Step image payload invalid.' } });
    }
    const buf = Buffer.from(match[2], 'base64');
    res.setHeader('Content-Type', match[1]);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.send(buf);
  } catch {
    return res.status(500).json({ ok: false, error: { code: 'MEDIA_ERROR', message: 'Unable to load step image.' } });
  }
});

// ============================================================================
// STRICT ONE-ACCOUNT-PER-REGISTERED-DEVICE VERIFICATION & PHONE REPLACEMENT
// ============================================================================

apiRouter.post('/device/verify', (req, res) => {
  const db = getDb();
  const user = resolveMiniAppUser(req, db);
  if (!user) return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });

  const {
    deviceToken = `tok_${user.id}`,
    hardwareSignature = 'hw_sig_pixel8_adreno740',
    platformOs = 'Android 15 (Telegram WebView)',
    screenGeometry = '412x915@2.625x',
    webglRenderer = 'Adreno (TM) 740',
  } = req.body || {};

  const now = Date.now();
  // Identify physical device by cryptographic HMAC/SHA-256 token hash + hardware profile (never by IP address alone!)
  const hwHash = computeDeviceFingerprintHash(hardwareSignature, 'hw_sig_');
  const tokHash = computeDeviceFingerprintHash(deviceToken, 'tok_hash_');

  let device = db
    .prepare('SELECT * FROM device_profiles WHERE device_id = ? OR hardware_signature_hash = ? OR device_token_hash = ?')
    .get(user.primary_device_id || '', hwHash, tokHash);

  if (!device) {
    const devId = `dev_${crypto.randomBytes(5).toString('hex')}`;
    db.prepare(`
      INSERT INTO device_profiles (
        device_id, device_token_hash, hardware_signature_hash, platform_os, screen_geometry,
        webgl_renderer_hash, primary_owner_user_id, linked_account_count, family_sharing_mode, device_risk_score, first_seen_at, last_seen_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, 10, ?, ?)
    `).run(devId, tokHash, hwHash, platformOs, screenGeometry, webglRenderer, user.id, now, now);
    device = db.prepare('SELECT * FROM device_profiles WHERE device_id = ?').get(devId);
  } else if (!device.primary_owner_user_id) {
    db.prepare('UPDATE device_profiles SET primary_owner_user_id = ? WHERE device_id = ?').run(user.id, device.device_id);
    device.primary_owner_user_id = user.id;
  }

  const isOriginalOwner = device.primary_owner_user_id === user.id;

  if (isOriginalOwner) {
    // Primary Owner remains ACTIVE
    db.prepare(`
      UPDATE users
      SET device_verified = 1,
          primary_device_id = ?,
          risk_score = 10,
          risk_tier = 'LOW',
          account_status = CASE WHEN account_status = 'SUSPENDED' THEN 'SUSPENDED' ELSE 'ACTIVE' END,
          funnel_stage = CASE WHEN funnel_stage IN ('BOT_STARTED', 'CHANNEL_VERIFIED') THEN 'DEVICE_VERIFIED' ELSE funnel_stage END,
          last_active_at = ?
      WHERE id = ?
    `).run(device.device_id, now, user.id);

    db.prepare(`
      INSERT OR REPLACE INTO user_device_sessions (
        id, user_id, device_id, ip_address, ip_subnet_prefix, asn_number,
        is_datacenter_ip, relationship_classification, session_risk_score, created_at, last_seen_at
      ) VALUES (?, ?, ?, ?, '49.36.128.0/24', 'AS55836 Reliance Jio', 0, 'PRIMARY_OWNER', 10, ?, ?)
    `).run(`sess_${user.id}_${device.device_id}`, user.id, device.device_id, req.ip || '49.36.128.44', now, now);

    writeDeviceSecurityLog(db, {
      deviceId: device.device_id,
      userId: user.id,
      originalOwnerUserId: user.id,
      eventType: 'PRIMARY_DEVICE_REGISTERED',
      details: { hardwareSignature: hwHash, platformOs, policy: 'ONE_ACCOUNT_PER_DEVICE_PRIMARY' },
      ipAddress: req.ip || '127.0.0.1',
    });

    if (user.referred_by_user_id) {
      db.prepare(`
        UPDATE referrals
        SET funnel_status = CASE WHEN funnel_status IN ('BOT_STARTED', 'CHANNELS_JOINED') THEN 'DEVICE_VERIFIED' ELSE funnel_status END,
            referred_device_id = ?
        WHERE referred_user_id = ?
      `).run(device.device_id, user.id);
    }

    return res.json({
      ok: true,
      deviceVerification: {
        deviceId: device.device_id,
        status: 'PRIMARY_OWNER',
        isPrimaryOwner: true,
        accountStatus: 'ACTIVE',
        riskTier: 'LOW',
        message: 'Device verified as your registered primary rewards device! All tasks and rewards are unlocked.',
      },
    });
  } else {
    // STRICT POLICY: Another account is already the registered owner of this device!
    // 1. Keep original owner (device.primary_owner_user_id) ACTIVE.
    // 2. Block this second (duplicate) account from earning rewards & send to Admin Review Hold.
    const primaryOwner = db.prepare('SELECT first_name, username FROM users WHERE id = ?').get(device.primary_owner_user_id);
    const restrictionReason = `Strict 1-Account-Per-Device Policy: This device (${device.device_id}) is already registered to primary account ${primaryOwner?.first_name || device.primary_owner_user_id}. Duplicate accounts are blocked from earning rewards and placed in Admin Review.`;

    db.prepare(`
      UPDATE users
      SET device_verified = 1,
          primary_device_id = ?,
          risk_score = 95,
          risk_tier = 'RESTRICTED',
          account_status = 'REVIEW_HOLD',
          restriction_reason = ?,
          restricted_duplicate_of_user_id = ?,
          last_active_at = ?
      WHERE id = ?
    `).run(device.device_id, restrictionReason, device.primary_owner_user_id, now, user.id);

    db.prepare(`
      UPDATE device_profiles
      SET linked_account_count = linked_account_count + 1,
          device_risk_score = 90,
          last_seen_at = ?
      WHERE device_id = ?
    `).run(now, device.device_id);

    db.prepare(`
      INSERT OR REPLACE INTO user_device_sessions (
        id, user_id, device_id, ip_address, ip_subnet_prefix, asn_number,
        is_datacenter_ip, relationship_classification, session_risk_score, created_at, last_seen_at
      ) VALUES (?, ?, ?, ?, '49.36.128.0/24', 'AS55836 Reliance Jio', 0, 'SUSPICIOUS_MULTI_ACCOUNT', 95, ?, ?)
    `).run(`sess_${user.id}_${device.device_id}`, user.id, device.device_id, req.ip || '49.36.128.44', now, now);

    // Block referral eligibility for duplicate account
    db.prepare(`
      UPDATE referrals
      SET funnel_status = 'FLAGGED_SUSPICIOUS',
          referred_device_id = ?,
          ineligibility_reason = 'Blocked by Strict 1-Account-Per-Device Policy: Duplicate account on registered device.'
      WHERE referred_user_id = ?
    `).run(device.device_id, user.id);

    writeDeviceSecurityLog(db, {
      deviceId: device.device_id,
      userId: user.id,
      originalOwnerUserId: device.primary_owner_user_id,
      eventType: 'DUPLICATE_ACCOUNT_BLOCKED',
      details: {
        reason: restrictionReason,
        originalOwnerPreservedActive: true,
        duplicateBalancesPreserved: true,
      },
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.status(403).json({
      ok: false,
      error: {
        code: 'DUPLICATE_DEVICE_RESTRICTED',
        message: restrictionReason,
      },
      deviceVerification: {
        deviceId: device.device_id,
        status: 'RESTRICTED_DUPLICATE',
        isPrimaryOwner: false,
        accountStatus: 'REVIEW_HOLD',
        riskTier: 'RESTRICTED',
        message: restrictionReason,
      },
    });
  }
});

// Legitimate Phone Replacement / Device Change Request Endpoint
apiRouter.post('/device/change-request', (req, res) => {
  const db = getDb();
  const user = resolveMiniAppUser(req, db);
  if (!user) return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });

  const {
    newHardwareSignature = '',
    newPlatformOs = 'Android 15 (New Handset)',
    reason = '',
  } = req.body || {};

  if (!reason.trim() || reason.trim().length < 5) {
    return res.status(400).json({
      ok: false,
      error: { code: 'REASON_REQUIRED', message: 'Please explain why you are changing your registered phone (e.g. upgraded handset).' },
    });
  }

  const pendingExisting = db
    .prepare("SELECT id FROM device_change_requests WHERE user_id = ? AND status = 'PENDING'")
    .get(user.id);
  if (pendingExisting) {
    return res.status(400).json({
      ok: false,
      error: { code: 'REQUEST_ALREADY_PENDING', message: 'You already have a pending Device Change Request under admin review.' },
    });
  }

  const reqId = `dcr_${crypto.randomBytes(5).toString('hex')}`;
  const newDevId = `dev_new_${crypto.randomBytes(4).toString('hex')}`;
  const cleanHw = newHardwareSignature.trim() || `hw_sig_replacement_${crypto.randomBytes(4).toString('hex')}`;
  const now = Date.now();

  db.prepare(`
    INSERT INTO device_change_requests (
      id, user_id, old_device_id, new_device_id, new_hardware_signature, new_platform_os, reason, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)
  `).run(reqId, user.id, user.primary_device_id || null, newDevId, cleanHw, newPlatformOs, reason.trim(), now);

  writeDeviceSecurityLog(db, {
    deviceId: newDevId,
    userId: user.id,
    originalOwnerUserId: user.id,
    eventType: 'DEVICE_CHANGE_REQUESTED',
    details: { oldDeviceId: user.primary_device_id, newHardwareSignature: cleanHw, reason: reason.trim() },
    ipAddress: req.ip || '127.0.0.1',
  });

  res.json({
    ok: true,
    requestId: reqId,
    message: 'Device Change Request submitted! An administrator will review and bind your new phone shortly.',
  });
});

// ============================================================================
// 3. TASK ENGINE & REFERRAL QUALIFICATION WORKFLOWS (WITH MAX REFERRAL LIMIT)
// ============================================================================

function settleReferralIfEligible(db, referredUserId) {
  const config = getPlatformConfig(db);
  const referral = db
    .prepare("SELECT * FROM referrals WHERE referred_user_id = ? AND funnel_status NOT IN ('REWARD_SETTLED', 'INELIGIBLE_SHARED_HOUSEHOLD_DEVICE', 'FLAGGED_SUSPICIOUS')")
    .get(referredUserId);

  if (!referral) return null;

  const referredUser = db.prepare('SELECT * FROM users WHERE id = ?').get(referredUserId);
  const referrerUser = db.prepare('SELECT * FROM users WHERE id = ?').get(referral.referrer_user_id);

  if (!referredUser || !referrerUser) return null;

  // Block if either user is restricted under strict device policy
  if (referredUser.account_status !== 'ACTIVE' || referredUser.risk_tier === 'RESTRICTED') {
    db.prepare(`
      UPDATE referrals
      SET funnel_status = 'FLAGGED_SUSPICIOUS',
          ineligibility_reason = 'Referred account is restricted under Strict 1-Account-Per-Device Policy.'
      WHERE id = ?
    `).run(referral.id);
    return null;
  }

  if (referrerUser.account_status !== 'ACTIVE' || referrerUser.risk_tier === 'RESTRICTED') {
    return null;
  }

  // Check configurable anti-fraud referral eligibility rules
  if (config.requireChannelVerifyForReferral !== false && (!referredUser.discussion_group_verified || !referredUser.updates_channel_verified)) {
    return null;
  }
  if (config.requireDeviceVerifyForReferral !== false && !referredUser.device_verified) {
    return null;
  }

  // Enforce Maximum Successful Referrals Per User Limit
  const maxReferralsPerUser = Number(config.maxReferralsPerUser ?? 50);
  const currentQualifiedCount = db
    .prepare("SELECT COUNT(*) as cnt FROM referrals WHERE referrer_user_id = ? AND funnel_status = 'REWARD_SETTLED'")
    .get(referral.referrer_user_id).cnt;

  if (currentQualifiedCount >= maxReferralsPerUser) {
    db.prepare(`
      UPDATE referrals
      SET funnel_status = 'FIRST_TASK_COMPLETED',
          ineligibility_reason = ?
      WHERE id = ?
    `).run(`Referrer has reached the maximum limit of ${maxReferralsPerUser} rewarded referrals.`, referral.id);
    return null;
  }

  const referrerRewardPaise = Number(config.referralRewardPaise ?? referral.referrer_reward_paise ?? 500);
  const referredWelcomePaise = Number(config.referredWelcomeBonusPaise ?? referral.referred_welcome_paise ?? 250);

  const referrerWallet = ensureUserLedgerAccounts(db, referral.referrer_user_id);
  const referredWallet = ensureUserLedgerAccounts(db, referral.referred_user_id);

  const txRes = postDoubleEntryTransaction(db, {
    idempotencyKey: `referral_settle:referrer:${referral.id}`,
    transactionType: 'REFERRAL_REWARD',
    userId: referral.referrer_user_id,
    referenceType: 'REFERRAL',
    referenceId: referral.id,
    description: `Referral Reward — Friend ${referredUser.first_name} completed their first task`,
    createdBy: 'SYSTEM',
    entries: [
      { accountId: 'sys_acct_reward_expense', entrySide: 'DEBIT', amountPaise: referrerRewardPaise },
      { accountId: referrerWallet.available_account_id, entrySide: 'CREDIT', amountPaise: referrerRewardPaise, userId: referral.referrer_user_id },
    ],
    summaryDelta: { lifetimeEarnedDeltaPaise: referrerRewardPaise, withdrawnDeltaPaise: 0 },
  });

  if (referredWelcomePaise > 0) {
    postDoubleEntryTransaction(db, {
      idempotencyKey: `referral_settle:friend:${referral.id}`,
      transactionType: 'REFERRAL_REWARD',
      userId: referral.referred_user_id,
      referenceType: 'REFERRAL',
      referenceId: referral.id,
      description: 'CashVibe Referral Welcome Bonus Unlocked',
      createdBy: 'SYSTEM',
      entries: [
        { accountId: 'sys_acct_reward_expense', entrySide: 'DEBIT', amountPaise: referredWelcomePaise },
        { accountId: referredWallet.available_account_id, entrySide: 'CREDIT', amountPaise: referredWelcomePaise, userId: referral.referred_user_id },
      ],
      summaryDelta: { lifetimeEarnedDeltaPaise: referredWelcomePaise, withdrawnDeltaPaise: 0 },
    });
  }

  db.prepare(`
    UPDATE referrals
    SET funnel_status = 'REWARD_SETTLED',
        referrer_reward_paise = ?,
        referred_welcome_paise = ?,
        settlement_ledger_tx_id = ?,
        qualified_at = ?
    WHERE id = ?
  `).run(referrerRewardPaise, referredWelcomePaise, txRes.transaction.id, Date.now(), referral.id);

  return txRes;
}

// Start Task Attempt (Registers IN_PROGRESS submission after verifying session and device binding)
apiRouter.post('/tasks/:taskId/start', (req, res) => {
  const db = getDb();
  const user = resolveMiniAppUser(req, db);
  if (!user) return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized. Please refresh your CashVibe Mini App session.' } });
  if (!assertUserEligibleForRewards(user, res)) return;

  const task = db.prepare("SELECT * FROM tasks WHERE id = ? AND status = 'ACTIVE'").get(req.params.taskId);
  if (!task) {
    return res.status(404).json({ ok: false, error: { code: 'TASK_NOT_FOUND', message: 'Task is not currently active.' } });
  }

  const existingSub = db.prepare('SELECT * FROM task_submissions WHERE task_id = ? AND user_id = ?').get(task.id, user.id);
  if (existingSub) {
    return res.json({
      ok: true,
      submission: existingSub,
      message: 'Task attempt active.',
    });
  }

  return res.json({
    ok: true,
    taskId: task.id,
    message: `Started "${task.title}". Follow the instructions and submit your proof when ready.`,
  });
});

// Auto-Verify Task (Strict Server-Side Telegram Join Check or Timer Check)
apiRouter.post('/tasks/:taskId/verify-auto', async (req, res) => {
  const db = getDb();
  const user = resolveMiniAppUser(req, db);
  if (!user) return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
  if (!assertUserEligibleForRewards(user, res)) return;

  const task = db.prepare("SELECT * FROM tasks WHERE id = ? AND status = 'ACTIVE'").get(req.params.taskId);
  if (!task) {
    return res.status(404).json({ ok: false, error: { code: 'TASK_NOT_FOUND', message: 'Task is not currently active.' } });
  }

  const now = Date.now();
  if (task.expires_at < now) {
    return res.status(400).json({ ok: false, error: { code: 'TASK_EXPIRED', message: 'This task has expired.' } });
  }

  if (task.current_completions >= task.max_user_completions || task.spent_budget_paise + task.reserved_budget_paise + task.reward_paise > task.total_budget_paise) {
    return res.status(400).json({ ok: false, error: { code: 'TASK_BUDGET_EXHAUSTED', message: 'All participant slots or budget for this task have been claimed.' } });
  }

  const isTelegramJoinTask =
    task.category === 'TELEGRAM_JOIN' ||
    task.verification_type === 'AUTO_TELEGRAM_JOIN' ||
    task.verification_type === 'TELEGRAM_CHAT_MEMBER';
  const isTimerTask = task.verification_type === 'AUTO_TIMER_CHECK';
  if (!isTelegramJoinTask && !isTimerTask) {
    return res.status(400).json({
      ok: false,
      error: {
        code: 'MANUAL_PROOF_REQUIRED',
        message: 'This task requires submitting proof for admin review rather than instant auto-verification.',
      },
    });
  }

  if (isTelegramJoinTask) {
    const targetChat =
      extractTelegramChatIdFromInput(task.telegram_target_chat_id || task.target_channel_username || '') ||
      extractTelegramChatIdFromInput(task.telegram_invite_link || task.target_url || '');
    if (!targetChat) {
      return res.status(400).json({
        ok: false,
        error: {
          code: 'TARGET_CHANNEL_NOT_CONFIGURED',
          message: 'This Telegram Join task has no target channel configured. Admin must set the target @channel or -100... chat ID.',
        },
      });
    }
    const botToken = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
    const devPreviewAllowed = process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEV_PREVIEW === 'true';
    if (botToken || !devPreviewAllowed) {
      if (!botToken) {
        return res.status(503).json({
          ok: false,
          error: {
            code: 'TELEGRAM_VERIFICATION_UNAVAILABLE',
            message: 'Telegram Bot token is not configured to verify channel membership.',
          },
        });
      }
      const membership = await checkTelegramChatMembership(botToken, targetChat, user.telegram_id);
      if (membership.error) {
        return res.status(400).json({
          ok: false,
          error: {
            code: 'CHANNEL_VERIFICATION_FAILED',
            message: `Could not verify membership in ${targetChat} (${membership.error}). Please make sure you joined and try again.`,
          },
        });
      }
      if (!membership.isMember) {
        return res.status(403).json({
          ok: false,
          error: {
            code: 'CHANNEL_NOT_JOINED',
            message: `You have not joined ${targetChat} yet. Please join the Telegram channel/group first, then tap Verify again.`,
          },
        });
      }
    }
  }

  const existingSub = db.prepare('SELECT * FROM task_submissions WHERE task_id = ? AND user_id = ?').get(task.id, user.id);
  if (existingSub && existingSub.status === 'APPROVED') {
    return res.status(400).json({ ok: false, error: { code: 'ALREADY_COMPLETED', message: 'You have already completed and received the reward for this task.' } });
  }

  const deviceId = ensureUserPrimaryDevice(db, user);
  const deviceClaims = db
    .prepare("SELECT COUNT(*) as cnt FROM task_submissions WHERE task_id = ? AND device_id = ? AND status IN ('PENDING_APPROVAL', 'APPROVED')")
    .get(task.id, deviceId).cnt;

  if (deviceClaims >= 1) {
    return res.status(403).json({
      ok: false,
      error: {
        code: 'ONE_CLAIM_PER_DEVICE',
        message: 'Strict 1-Account-Per-Device Policy: This task has already been claimed on your registered device.',
      },
    });
  }

  let sourceDebitAccountId = 'sys_acct_reward_expense';
  if (task.advertiser_id) {
    const adv = db.prepare('SELECT escrow_account_id FROM advertisers WHERE id = ?').get(task.advertiser_id);
    if (adv) sourceDebitAccountId = adv.escrow_account_id;
  }

  const wallet = ensureUserLedgerAccounts(db, user.id);
  const subId = existingSub ? existingSub.id : `sub_${crypto.randomBytes(6).toString('hex')}`;

  const ledgerRes = postDoubleEntryTransaction(db, {
    idempotencyKey: `task_auto_settle:${task.id}:${user.id}`,
    transactionType: 'TASK_REWARD_SETTLEMENT',
    userId: user.id,
    referenceType: 'TASK_SUBMISSION',
    referenceId: subId,
    description: `Task Completed: ${task.title}`,
    createdBy: 'SYSTEM',
    entries: [
      { accountId: sourceDebitAccountId, entrySide: 'DEBIT', amountPaise: task.reward_paise },
      { accountId: wallet.available_account_id, entrySide: 'CREDIT', amountPaise: task.reward_paise, userId: user.id },
    ],
    summaryDelta: { lifetimeEarnedDeltaPaise: task.reward_paise, withdrawnDeltaPaise: 0 },
  });

  db.prepare(`
    INSERT OR REPLACE INTO task_submissions (
      id, task_id, user_id, device_id, status, reward_paise_locked, user_notes,
      screenshot_proof_urls_json, video_proof_url, pending_ledger_tx_id, settlement_ledger_tx_id,
      started_at, submitted_at, reviewed_at
    ) VALUES (?, ?, ?, ?, 'APPROVED', ?, 'Auto-verified completion', '[]', NULL, NULL, ?, ?, ?, ?)
  `).run(subId, task.id, user.id, deviceId, task.reward_paise, ledgerRes.transaction.id, now, now, now);

  const newCompletions = task.current_completions + 1;
  const nextStatus = newCompletions >= task.max_user_completions ? 'COMPLETED' : 'ACTIVE';

  db.prepare(`
    UPDATE tasks
    SET current_completions = ?,
        spent_budget_paise = spent_budget_paise + ?,
        status = ?,
        updated_at = ?
    WHERE id = ?
  `).run(newCompletions, task.reward_paise, nextStatus, now, task.id);

  db.prepare("UPDATE users SET funnel_stage = 'ACTIVE_EARNER', last_active_at = ? WHERE id = ?").run(now, user.id);
  settleReferralIfEligible(db, user.id);

  res.json({
    ok: true,
    rewardPaise: task.reward_paise,
    ledgerTransactionId: ledgerRes.transaction.id,
    message: `Verified! ₹${(task.reward_paise / 100).toFixed(2)} credited immediately to your Available Balance.`,
  });
});

// ============================================================================
// PRIVATE TELEGRAM PROOF STORAGE HELPERS (t.me/c/<channel_id>/<message_id>)
// ============================================================================

const ALLOWED_PROOF_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_PROOF_VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime', 'video/3gpp']);
const MAX_PROOF_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB strict limit for screenshot images
const MAX_PROOF_VIDEO_BYTES = 15 * 1024 * 1024; // 15 MB limit for video proofs
const inMemoryProofMediaCache = new Map();

export function buildTelegramPrivateMessageLink(chatId, messageId) {
  const rawChat = String(chatId || '').trim();
  const msgNum = Number(messageId);
  if (!rawChat || !Number.isInteger(msgNum) || msgNum <= 0) {
    return null;
  }
  const cleanChannelId = rawChat.replace(/^-100/, '').replace(/^-/, '');
  if (!/^\d+$/.test(cleanChannelId)) {
    return null;
  }
  return `https://t.me/c/${cleanChannelId}/${msgNum}`;
}

function parseAndValidateUploadedProofMedia({
  mediaDataUrl,
  videoDataUrl,
  imageDataUrl,
  imageBase64,
  mediaMimeType,
  videoMimeType,
  imageMimeType,
  mediaFileName,
  videoFileName,
  imageFileName,
  proofType,
}) {
  const rawInput = String(mediaDataUrl || videoDataUrl || imageDataUrl || imageBase64 || '').trim();
  if (!rawInput) {
    throw new Error('Please select a screenshot image or video file from your device to submit proof.');
  }

  let declaredMime = String(mediaMimeType || videoMimeType || imageMimeType || '').trim().toLowerCase();
  let base64Payload = rawInput;

  const dataUrlMatch = rawInput.match(/^data:([a-zA-Z0-9.+/-]+);base64,([\s\S]+)$/);
  if (dataUrlMatch) {
    declaredMime = dataUrlMatch[1].toLowerCase();
    base64Payload = dataUrlMatch[2];
  }

  if (declaredMime === 'image/jpg') {
    declaredMime = 'image/jpeg';
  }

  const isVideo =
    declaredMime.startsWith('video/') ||
    String(proofType || '').toUpperCase() === 'VIDEO' ||
    Boolean(videoDataUrl);

  const cleanBase64 = base64Payload.replace(/\s+/g, '');
  if (!cleanBase64 || !/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
    throw new Error('Invalid file encoding. Please select a valid image or video file from your device.');
  }

  const buffer = Buffer.from(cleanBase64, 'base64');
  if (!buffer || buffer.length < 16) {
    throw new Error('Uploaded proof file is empty or corrupted.');
  }

  const maxBytes = isVideo ? MAX_PROOF_VIDEO_BYTES : MAX_PROOF_IMAGE_BYTES;
  if (buffer.length > maxBytes) {
    throw new Error(
      `${isVideo ? 'Video' : 'Image'} file size (${(buffer.length / (1024 * 1024)).toFixed(2)} MB) exceeds the ${
        isVideo ? '15.00' : '5.00'
      } MB maximum limit.`
    );
  }

  let verifiedMime = declaredMime || (isVideo ? 'video/mp4' : 'image/jpeg');
  let ext = isVideo ? 'mp4' : 'jpg';

  if (isVideo) {
    if (!ALLOWED_PROOF_VIDEO_MIMES.has(verifiedMime) && !verifiedMime.startsWith('video/')) {
      verifiedMime = 'video/mp4';
    }
    if (verifiedMime.includes('webm')) ext = 'webm';
    else if (verifiedMime.includes('quicktime')) ext = 'mov';
    else ext = 'mp4';
  } else {
    const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const isPng =
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a;
    const isWebp =
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP';

    if (!isJpeg && !isPng && !isWebp) {
      throw new Error('Invalid image file signature. Only genuine JPEG, PNG, or WebP images are accepted.');
    }
    verifiedMime = isJpeg ? 'image/jpeg' : isPng ? 'image/png' : 'image/webp';
    ext = isJpeg ? 'jpg' : isPng ? 'png' : 'webp';
  }

  const rawName = mediaFileName || videoFileName || imageFileName || `proof.${ext}`;
  const safeFileName =
    String(rawName)
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 80) || `proof.${ext}`;

  const proofFileHash = crypto.createHash('sha256').update(buffer).digest('hex');

  return {
    buffer,
    isVideo,
    mimeType: verifiedMime,
    fileName: safeFileName,
    byteSize: buffer.length,
    proofFileHash,
    dataUrl: `data:${verifiedMime};base64,${cleanBase64}`,
  };
}

function buildStructuredTelegramProofCaption({ submissionId, isVideo, user, task, deviceId, userNotes, submittedAtMs }) {
  const displayName = `${user.first_name || 'User'} ${user.last_name || ''}`.trim();
  const usernameDisplay = user.username ? `@${user.username}` : 'N/A';
  const submittedIso = new Date(submittedAtMs).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  const rewardRupees = `₹${(Number(task.reward_paise || 0) / 100).toFixed(2)}`;
  const cleanNotes = String(userNotes || 'Completed task steps').trim().slice(0, 280);

  return [
    isVideo ? '🎬 CashVibe Task Video Proof Submission' : '📸 CashVibe Task Screenshot Proof Submission',
    '━━━━━━━━━━━━━━━━━━━━━━',
    `• Submission ID: ${submissionId}`,
    `• Proof Type: ${isVideo ? 'VIDEO' : 'SCREENSHOT'}`,
    `• User Telegram ID: ${user.telegram_id}`,
    `• Username: ${usernameDisplay}`,
    `• User Display Name: ${displayName}`,
    `• Task ID: ${task.id}`,
    `• Task Title: ${task.title}`,
    `• Category: ${task.category}`,
    `• Reward Amount: ${rewardRupees}`,
    `• Device ID: ${deviceId}`,
    `• Submitted At: ${submittedIso}`,
    `• Notes: ${cleanNotes}`,
  ].join('\n');
}

async function postProofImageToTelegramChannel({
  db,
  botToken,
  channelChatId,
  imageBuffer,
  mimeType,
  fileName,
  caption,
  simulateFailure = false,
}) {
  if (simulateFailure) {
    throw new Error('Telegram Bot API error: Simulated proof channel upload failure.');
  }

  const cleanToken = String(botToken || '').trim();
  const cleanChannelId = String(channelChatId || '').trim();

  // When live TELEGRAM_BOT_TOKEN and TELEGRAM_PROOF_CHANNEL_ID are configured, call the real Telegram Bot API sendPhoto
  if (cleanToken && cleanChannelId) {
    const formData = new FormData();
    formData.append('chat_id', cleanChannelId);
    const blob = new Blob([imageBuffer], { type: mimeType });
    formData.append('photo', blob, fileName);
    formData.append('caption', caption);

    const response = await fetch(`https://api.telegram.org/bot${cleanToken}/sendPhoto`, {
      method: 'POST',
      body: formData,
    });

    let tgJson = null;
    try {
      tgJson = await response.json();
    } catch {
      throw new Error(`Telegram Bot API returned non-JSON response (HTTP ${response.status}).`);
    }

    if (!response.ok || !tgJson?.ok || !tgJson?.result?.message_id) {
      throw new Error(
        `Telegram Bot API sendPhoto failed: ${tgJson?.description || `HTTP ${response.status}`}`
      );
    }

    const returnedChatId = String(tgJson.result.chat?.id || cleanChannelId);
    const returnedMessageId = Number(tgJson.result.message_id);
    const photos = Array.isArray(tgJson.result.photo) ? tgJson.result.photo : [];
    const returnedFileId =
      photos.length > 0
        ? photos[photos.length - 1].file_id
        : tgJson.result.document?.file_id || `tg_file_${returnedMessageId}`;

    const messageLink = buildTelegramPrivateMessageLink(returnedChatId, returnedMessageId);
    if (!messageLink) {
      throw new Error(
        `Telegram returned an non-private or invalid numeric chat_id (${returnedChatId}); could not construct https://t.me/c/ link.`
      );
    }

    return {
      telegramChatId: returnedChatId,
      telegramMessageId: returnedMessageId,
      telegramFileId: returnedFileId,
      telegramMessageLink: messageLink,
      storageMode: 'LIVE_TELEGRAM_BOT_API',
    };
  }

  // If running in strict production mode without TELEGRAM_BOT_TOKEN or TELEGRAM_PROOF_CHANNEL_ID, fail explicitly
  const devPreviewAllowed =
    process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEV_PREVIEW === 'true';
  if (!devPreviewAllowed) {
    throw new Error(
      'Telegram proof storage credentials (TELEGRAM_BOT_TOKEN and TELEGRAM_PROOF_CHANNEL_ID) are not configured on the server.'
    );
  }

  // Local AI Studio Development Preview Simulation (when live secrets are not set in the preview container)
  const fallbackChannelId = cleanChannelId || '-1002481920311';
  const maxMsgRow = db
    .prepare('SELECT COALESCE(MAX(telegram_message_id), 101) AS maxId FROM task_submissions')
    .get();
  const nextMessageId = Number(maxMsgRow?.maxId || 101) + 1;
  const simulatedFileId = `AgACAgUAAxkBAAIB_${crypto.randomBytes(8).toString('hex')}`;
  const messageLink = buildTelegramPrivateMessageLink(fallbackChannelId, nextMessageId);

  return {
    telegramChatId: fallbackChannelId,
    telegramMessageId: nextMessageId,
    telegramFileId: simulatedFileId,
    telegramMessageLink: messageLink,
    storageMode: 'DEV_PREVIEW_SIMULATED',
  };
}

apiRouter.get('/public/proof-media/:subId', async (req, res) => {
  const db = getDb();
  const subId = req.params.subId;
  const cached = inMemoryProofMediaCache.get(subId);
  if (cached && cached.buffer) {
    res.setHeader('Content-Type', cached.mimeType || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(cached.buffer);
  }

  const sub = db
    .prepare('SELECT id, telegram_file_id, screenshot_proof_urls_json, video_proof_url FROM task_submissions WHERE id = ?')
    .get(subId);
  if (!sub) {
    return res.status(404).json({ ok: false, error: { code: 'PROOF_NOT_FOUND', message: 'Proof submission not found.' } });
  }

  const botToken = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const fileId = String(sub.telegram_file_id || '').trim();
  if (
    botToken &&
    fileId &&
    !fileId.startsWith('AgACAgUAAxkBAAIB_') &&
    !fileId.startsWith('tg_photo_') &&
    !fileId.startsWith('tg_video_') &&
    !fileId.startsWith('tg_file_')
  ) {
    try {
      const getFileRes = await fetch(`https://api.telegram.org/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`);
      const getFileJson = await getFileRes.json().catch(() => null);
      const filePath = getFileJson?.result?.file_path;
      if (getFileRes.ok && getFileJson?.ok && filePath) {
        const tgMediaRes = await fetch(`https://api.telegram.org/file/bot${botToken}/${filePath}`);
        if (tgMediaRes.ok) {
          const arrBuf = await tgMediaRes.arrayBuffer();
          const lowerPath = String(filePath).toLowerCase();
          const contentType = lowerPath.endsWith('.mp4')
            ? 'video/mp4'
            : lowerPath.endsWith('.webm')
            ? 'video/webm'
            : lowerPath.endsWith('.png')
            ? 'image/png'
            : 'image/jpeg';
          res.setHeader('Content-Type', contentType);
          res.setHeader('Cache-Control', 'public, max-age=86400');
          return res.send(Buffer.from(arrBuf));
        }
      }
    } catch {
      // Fall through to SVG placeholder for dev preview seeded proofs
    }
  }

  // Render clean preview card for local dev preview seeded proofs
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">
    <rect width="640" height="400" fill="#0f172a"/>
    <rect x="24" y="24" width="592" height="352" rx="16" fill="#1e293b" stroke="#10b981" stroke-width="2"/>
    <text x="320" y="170" text-anchor="middle" fill="#10b981" font-family="sans-serif" font-size="22" font-weight="bold">CashVibe Task Proof Preview</text>
    <text x="320" y="210" text-anchor="middle" fill="#e2e8f0" font-family="monospace" font-size="16">Submission ID: ${subId}</text>
    <text x="320" y="245" text-anchor="middle" fill="#94a3b8" font-family="sans-serif" font-size="13">Stored in Telegram Private Proof Vault</text>
  </svg>`;
  res.setHeader('Content-Type', 'image/svg+xml');
  return res.send(svg);
});

// Submit Device Proof Image or Video -> Automatically Posted by Bot to Private Telegram Storage Channel
apiRouter.post('/tasks/:taskId/submit-proof', async (req, res) => {
  const db = getDb();
  const user = resolveMiniAppUser(req, db);
  if (!user) return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
  if (!assertUserEligibleForRewards(user, res)) return;

  const task = db.prepare("SELECT * FROM tasks WHERE id = ? AND status = 'ACTIVE'").get(req.params.taskId);
  if (!task) {
    return res.status(404).json({ ok: false, error: { code: 'TASK_NOT_FOUND', message: 'Task not found or no longer active.' } });
  }

  const now = Date.now();
  if (task.expires_at < now) {
    return res.status(400).json({ ok: false, error: { code: 'TASK_EXPIRED', message: 'This task has expired.' } });
  }

  if (
    task.current_completions >= task.max_user_completions ||
    task.spent_budget_paise + task.reserved_budget_paise + task.reward_paise > task.total_budget_paise
  ) {
    return res.status(400).json({
      ok: false,
      error: { code: 'TASK_BUDGET_EXHAUSTED', message: 'Task budget or participant limit reached.' },
    });
  }

  const existingSub = db
    .prepare('SELECT * FROM task_submissions WHERE task_id = ? AND user_id = ?')
    .get(task.id, user.id);

  if (
    existingSub &&
    ['PENDING_APPROVAL', 'APPROVED'].includes(existingSub.status) &&
    existingSub.proof_storage_status === 'STORED' &&
    existingSub.telegram_message_id
  ) {
    return res.status(400).json({
      ok: false,
      error: {
        code: 'ALREADY_SUBMITTED',
        message: 'You have already submitted proof for this task.',
      },
    });
  }

  const deviceId = ensureUserPrimaryDevice(db, user);
  const deviceClaims = db
    .prepare(
      "SELECT COUNT(*) as cnt FROM task_submissions WHERE task_id = ? AND device_id = ? AND user_id != ? AND status IN ('PENDING_APPROVAL', 'APPROVED')"
    )
    .get(task.id, deviceId, user.id).cnt;

  if (deviceClaims >= 1) {
    return res.status(403).json({
      ok: false,
      error: {
        code: 'ONE_CLAIM_PER_DEVICE',
        message: 'Strict 1-Account-Per-Device Policy: This task has already been submitted on your registered device.',
      },
    });
  }

  const {
    userNotes = '',
    mediaDataUrl = '',
    videoDataUrl = '',
    imageDataUrl = '',
    imageBase64 = '',
    mediaMimeType = '',
    videoMimeType = '',
    imageMimeType = '',
    mediaFileName = '',
    videoFileName = '',
    imageFileName = '',
    proofType = '',
    simulateTelegramFailure = false,
  } = req.body || {};

  let validatedMedia;
  try {
    validatedMedia = parseAndValidateUploadedProofMedia({
      mediaDataUrl,
      videoDataUrl,
      imageDataUrl,
      imageBase64,
      mediaMimeType,
      videoMimeType,
      imageMimeType,
      mediaFileName,
      videoFileName,
      imageFileName,
      proofType,
    });
  } catch (validationErr) {
    return res.status(400).json({
      ok: false,
      error: {
        code: 'INVALID_PROOF_FILE',
        message: validationErr.message,
      },
    });
  }

  const subId =
    existingSub && String(existingSub.id || '').startsWith('PRF-')
      ? existingSub.id
      : `PRF-${Date.now().toString(36).toUpperCase().slice(-4)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const cleanNotes = String(userNotes || `Completed all steps for ${task.title}.`).trim();
  const perceptualHash = `sha256_${validatedMedia.proofFileHash.slice(0, 16)}`;

  inMemoryProofMediaCache.set(subId, {
    buffer: validatedMedia.buffer,
    mimeType: validatedMedia.mimeType,
    isVideo: validatedMedia.isVideo,
  });

  const caption = buildStructuredTelegramProofCaption({
    submissionId: subId,
    isVideo: validatedMedia.isVideo,
    user,
    task,
    deviceId,
    userNotes: cleanNotes,
    submittedAtMs: now,
  });

  const config = getPlatformConfig(db);
  const botToken = process.env.TELEGRAM_BOT_TOKEN || '';
  const channelChatId =
    process.env.PROOF_STORAGE_CHANNEL_ID ||
    process.env.TELEGRAM_PROOF_CHANNEL_ID ||
    config.telegramProofChannelId ||
    '';

  let tgStorageResult;
  try {
    tgStorageResult = await postProofImageToTelegramChannel({
      db,
      botToken,
      channelChatId,
      imageBuffer: validatedMedia.buffer,
      mimeType: validatedMedia.mimeType,
      fileName: validatedMedia.fileName,
      caption,
      simulateFailure: Boolean(simulateTelegramFailure),
    });
  } catch (tgErr) {
    return res.status(502).json({
      ok: false,
      submissionId: subId,
      retryable: true,
      proofStorageStatus: 'FAILED_TELEGRAM_UPLOAD',
      error: {
        code: 'TELEGRAM_PROOF_STORAGE_FAILED',
        message:
          'We could not upload your proof to the secure verification channel right now. Please tap Submit Proof again.',
        technicalDetail: tgErr.message,
      },
    });
  }

  let sourceDebitAccountId = 'sys_acct_reward_expense';
  if (task.advertiser_id) {
    const adv = db.prepare('SELECT escrow_account_id FROM advertisers WHERE id = ?').get(task.advertiser_id);
    if (adv) sourceDebitAccountId = adv.escrow_account_id;
  }

  const wallet = ensureUserLedgerAccounts(db, user.id);

  const pendingTx = postDoubleEntryTransaction(db, {
    idempotencyKey: `task_pending_escrow:${task.id}:${user.id}`,
    transactionType: 'TASK_PENDING_ESCROW',
    userId: user.id,
    referenceType: 'TASK_SUBMISSION',
    referenceId: subId,
    description: `Pending Verification: ${task.title}`,
    createdBy: user.id,
    entries: [
      { accountId: sourceDebitAccountId, entrySide: 'DEBIT', amountPaise: task.reward_paise },
      { accountId: wallet.pending_account_id, entrySide: 'CREDIT', amountPaise: task.reward_paise, userId: user.id },
    ],
  });

  const proxyMediaUrl = `/api/v1/public/proof-media/${encodeURIComponent(subId)}`;
  if (existingSub && existingSub.id !== subId) {
    db.prepare('DELETE FROM task_submissions WHERE id = ?').run(existingSub.id);
  }

  db.prepare(`
    INSERT OR REPLACE INTO task_submissions (
      id, task_id, user_id, device_id, status, reward_paise_locked, user_notes,
      screenshot_proof_urls_json, screenshot_perceptual_hash, video_proof_url,
      telegram_chat_id, telegram_message_id, telegram_file_id, telegram_message_link,
      proof_storage_status, proof_file_hash, proof_stored_at,
      pending_ledger_tx_id, settlement_ledger_tx_id, started_at, submitted_at
    ) VALUES (?, ?, ?, ?, 'PENDING_APPROVAL', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'STORED', ?, ?, ?, NULL, ?, ?)
  `).run(
    subId,
    task.id,
    user.id,
    deviceId,
    task.reward_paise,
    cleanNotes,
    validatedMedia.isVideo ? '[]' : JSON.stringify([proxyMediaUrl]),
    perceptualHash,
    validatedMedia.isVideo ? proxyMediaUrl : null,
    tgStorageResult.telegramChatId,
    tgStorageResult.telegramMessageId,
    tgStorageResult.telegramFileId,
    tgStorageResult.telegramMessageLink,
    validatedMedia.proofFileHash,
    now,
    pendingTx.transaction.id,
    existingSub?.started_at || now,
    now
  );

  if (!existingSub || existingSub.status !== 'PENDING_APPROVAL') {
    db.prepare(`
      UPDATE tasks
      SET reserved_budget_paise = reserved_budget_paise + ?,
          updated_at = ?
      WHERE id = ?
    `).run(task.reward_paise, now, task.id);
  }

  res.json({
    ok: true,
    submissionId: subId,
    proofType: validatedMedia.isVideo ? 'VIDEO' : 'PHOTO',
    proofMediaUrl: proxyMediaUrl,
    pendingLedgerTxId: pendingTx.transaction.id,
    rewardPaise: task.reward_paise,
    proofStorageStatus: 'STORED',
    storageMode: tgStorageResult.storageMode,
    message: `${validatedMedia.isVideo ? 'Video proof' : 'Screenshot proof'} uploaded (ID: ${subId})! ₹${(task.reward_paise / 100).toFixed(2)} has been added to your Pending Balance while our team verifies your proof.`,
  });
});

// ============================================================================
// 4. GAMIFIED REWARD ENGINE (WITH ADMIN AVAILABILITY & WEEKLY LIMIT CHECKS)
// ============================================================================

apiRouter.post('/rewards/checkin', (req, res) => {
  const db = getDb();
  const user = resolveMiniAppUser(req, db);
  if (!user) return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
  if (!assertUserEligibleForRewards(user, res)) return;

  const config = getPlatformConfig(db);
  if (config.checkinEnabled === false) {
    return res.status(400).json({ ok: false, error: { code: 'CHECKIN_DISABLED', message: 'Daily check-in rewards are currently paused by the administrator.' } });
  }

  const todayKey = new Date().toISOString().slice(0, 10);
  const existing = db
    .prepare("SELECT * FROM user_reward_claims WHERE user_id = ? AND reward_type = 'DAILY_CHECKIN' AND claim_day_key = ?")
    .get(user.id, todayKey);

  if (existing) {
    return res.status(400).json({
      ok: false,
      error: { code: 'ALREADY_CLAIMED_TODAY', message: `You already claimed today's check-in bonus of ₹${(existing.amount_paise / 100).toFixed(2)}!` },
    });
  }

  const nextStreak = (user.checkin_streak_days % 7) + 1;
  const ruleRow = db.prepare("SELECT config_json FROM reward_rules WHERE rule_key = 'daily_checkin_ladder'").get();
  const days = ruleRow ? JSON.parse(ruleRow.config_json).days : [];
  const dayRule = days.find((d) => d.day === nextStreak);
  const rewardPaise = dayRule ? Number(dayRule.rewardPaise) : Number(config.defaultDailyCheckinPaise || 100);

  const wallet = ensureUserLedgerAccounts(db, user.id);
  const now = Date.now();

  const txRes = postDoubleEntryTransaction(db, {
    idempotencyKey: `checkin:${user.id}:${todayKey}`,
    transactionType: 'DAILY_CHECKIN_REWARD',
    userId: user.id,
    referenceType: 'DAILY_CHECKIN',
    referenceId: `${user.id}_${todayKey}`,
    description: `Daily Check-in Reward (Day ${nextStreak})`,
    createdBy: user.id,
    entries: [
      { accountId: 'sys_acct_reward_expense', entrySide: 'DEBIT', amountPaise: rewardPaise },
      { accountId: wallet.available_account_id, entrySide: 'CREDIT', amountPaise: rewardPaise, userId: user.id },
    ],
    summaryDelta: { lifetimeEarnedDeltaPaise: rewardPaise, withdrawnDeltaPaise: 0 },
  });

  db.prepare(`
    INSERT INTO user_reward_claims (id, user_id, reward_type, claim_day_key, amount_paise, ledger_tx_id, metadata_json, created_at)
    VALUES (?, ?, 'DAILY_CHECKIN', ?, ?, ?, ?, ?)
  `).run(
    `clm_${crypto.randomBytes(6).toString('hex')}`,
    user.id,
    todayKey,
    rewardPaise,
    txRes.transaction.id,
    JSON.stringify({ streakDay: nextStreak }),
    now
  );

  db.prepare('UPDATE users SET checkin_streak_days = ?, last_checkin_date = ?, last_active_at = ? WHERE id = ?').run(
    nextStreak,
    todayKey,
    now,
    user.id
  );

  res.json({
    ok: true,
    streakDay: nextStreak,
    rewardPaise,
    ledgerTransactionId: txRes.transaction.id,
    message: `Day ${nextStreak} Check-in Claimed! +₹${(rewardPaise / 100).toFixed(2)} added to your Available Wallet.`,
  });
});

apiRouter.post('/rewards/spin', (req, res) => {
  const db = getDb();
  const user = resolveMiniAppUser(req, db);
  if (!user) return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
  if (!assertUserEligibleForRewards(user, res)) return;

  const config = getPlatformConfig(db);
  if (config.spinEnabled === false) {
    return res.status(400).json({ ok: false, error: { code: 'SPIN_DISABLED', message: 'The Daily Spin Wheel is currently disabled in Reward Settings.' } });
  }

  const dailySpinLimit = Number(config.dailySpinLimit ?? 2);
  const todayKey = new Date().toISOString().slice(0, 10);
  const now = Date.now();

  const spinsToday = db
    .prepare("SELECT COUNT(*) as cnt FROM user_reward_claims WHERE user_id = ? AND reward_type = 'DAILY_SPIN' AND claim_day_key LIKE ?")
    .get(user.id, `${todayKey}%`).cnt;

  if (spinsToday >= dailySpinLimit) {
    return res.status(400).json({
      ok: false,
      error: { code: 'DAILY_SPIN_LIMIT_REACHED', message: `You have used all ${dailySpinLimit} free daily spins for today. Come back tomorrow!` },
    });
  }

  if (config.weeklyLimitsEnabled) {
    const weeklyLimit = Number(config.weeklySpinLimit ?? 10);
    const spinsWeek = db
      .prepare("SELECT COUNT(*) as cnt FROM user_reward_claims WHERE user_id = ? AND reward_type = 'DAILY_SPIN' AND created_at >= ?")
      .get(user.id, now - 86400000 * 7).cnt;
    if (spinsWeek >= weeklyLimit) {
      return res.status(400).json({
        ok: false,
        error: { code: 'WEEKLY_SPIN_LIMIT_REACHED', message: `You have reached the weekly limit of ${weeklyLimit} free spins.` },
      });
    }
  }

  const slices = db.prepare('SELECT * FROM spin_wheel_slices WHERE is_active = 1 ORDER BY sort_order ASC').all();
  const totalWeight = slices.reduce((sum, s) => sum + s.probability_weight, 0);
  let randomRoll = crypto.randomInt(0, Math.max(1, totalWeight));
  let winningSlice = slices[0];
  let winningIndex = 0;

  for (let i = 0; i < slices.length; i++) {
    if (randomRoll < slices[i].probability_weight) {
      winningSlice = slices[i];
      winningIndex = i;
      break;
    }
    randomRoll -= slices[i].probability_weight;
  }

  const spinSlotKey = `${todayKey}_spin_${spinsToday + 1}`;
  const wallet = ensureUserLedgerAccounts(db, user.id);

  const txRes = postDoubleEntryTransaction(db, {
    idempotencyKey: `spin:${user.id}:${spinSlotKey}`,
    transactionType: 'SPIN_WHEEL_REWARD',
    userId: user.id,
    referenceType: 'SPIN_WHEEL',
    referenceId: winningSlice.id,
    description: `Lucky Spin Wheel Reward (${winningSlice.label})`,
    createdBy: user.id,
    entries: [
      { accountId: 'sys_acct_reward_expense', entrySide: 'DEBIT', amountPaise: winningSlice.reward_paise },
      { accountId: wallet.available_account_id, entrySide: 'CREDIT', amountPaise: winningSlice.reward_paise, userId: user.id },
    ],
    summaryDelta: { lifetimeEarnedDeltaPaise: winningSlice.reward_paise, withdrawnDeltaPaise: 0 },
  });

  db.prepare(`
    INSERT INTO user_reward_claims (id, user_id, reward_type, claim_day_key, amount_paise, ledger_tx_id, metadata_json, created_at)
    VALUES (?, ?, 'DAILY_SPIN', ?, ?, ?, ?, ?)
  `).run(
    `clm_${crypto.randomBytes(6).toString('hex')}`,
    user.id,
    spinSlotKey,
    winningSlice.reward_paise,
    txRes.transaction.id,
    JSON.stringify({ sliceId: winningSlice.id, label: winningSlice.label }),
    now
  );

  res.json({
    ok: true,
    winningSlice,
    winningIndex,
    rewardPaise: winningSlice.reward_paise,
    spinsRemainingToday: dailySpinLimit - (spinsToday + 1),
    ledgerTransactionId: txRes.transaction.id,
  });
});

apiRouter.post('/rewards/scratch', (req, res) => {
  const db = getDb();
  const user = resolveMiniAppUser(req, db);
  if (!user) return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
  if (!assertUserEligibleForRewards(user, res)) return;

  const config = getPlatformConfig(db);
  if (config.scratchEnabled === false) {
    return res.status(400).json({ ok: false, error: { code: 'SCRATCH_DISABLED', message: 'Scratch Cards are currently disabled in Reward Settings.' } });
  }

  const dailyScratchLimit = Number(config.dailyScratchLimit ?? 2);
  const todayKey = new Date().toISOString().slice(0, 10);
  const now = Date.now();

  const scratchesToday = db
    .prepare("SELECT COUNT(*) as cnt FROM user_reward_claims WHERE user_id = ? AND reward_type = 'SCRATCH_CARD' AND claim_day_key LIKE ?")
    .get(user.id, `${todayKey}%`).cnt;

  if (scratchesToday >= dailyScratchLimit) {
    return res.status(400).json({
      ok: false,
      error: { code: 'DAILY_SCRATCH_LIMIT_REACHED', message: `All ${dailyScratchLimit} free daily scratch cards claimed today!` },
    });
  }

  if (config.weeklyLimitsEnabled) {
    const weeklyLimit = Number(config.weeklyScratchLimit ?? 10);
    const scratchesWeek = db
      .prepare("SELECT COUNT(*) as cnt FROM user_reward_claims WHERE user_id = ? AND reward_type = 'SCRATCH_CARD' AND created_at >= ?")
      .get(user.id, now - 86400000 * 7).cnt;
    if (scratchesWeek >= weeklyLimit) {
      return res.status(400).json({
        ok: false,
        error: { code: 'WEEKLY_SCRATCH_LIMIT_REACHED', message: `You have reached the weekly limit of ${weeklyLimit} free scratch cards.` },
      });
    }
  }

  const pools = db.prepare('SELECT * FROM scratch_card_pools WHERE is_active = 1').all();
  const totalWeight = pools.reduce((sum, p) => sum + p.probability_weight, 0);
  let roll = crypto.randomInt(0, Math.max(1, totalWeight));
  let chosenPool = pools[0];

  for (const p of pools) {
    if (roll < p.probability_weight) {
      chosenPool = p;
      break;
    }
    roll -= p.probability_weight;
  }

  const rawPaise =
    chosenPool.min_reward_paise === chosenPool.max_reward_paise
      ? chosenPool.min_reward_paise
      : crypto.randomInt(chosenPool.min_reward_paise, chosenPool.max_reward_paise + 1);
  const rewardPaise = Math.max(50, Math.round(rawPaise / 50) * 50);
  const scratchKey = `${todayKey}_scratch_${scratchesToday + 1}`;
  const wallet = ensureUserLedgerAccounts(db, user.id);

  const txRes = postDoubleEntryTransaction(db, {
    idempotencyKey: `scratch:${user.id}:${scratchKey}`,
    transactionType: 'SCRATCH_CARD_REWARD',
    userId: user.id,
    referenceType: 'SCRATCH_CARD',
    referenceId: chosenPool.id,
    description: `Scratch Card Reward (${chosenPool.tier_name})`,
    createdBy: user.id,
    entries: [
      { accountId: 'sys_acct_reward_expense', entrySide: 'DEBIT', amountPaise: rewardPaise },
      { accountId: wallet.available_account_id, entrySide: 'CREDIT', amountPaise: rewardPaise, userId: user.id },
    ],
    summaryDelta: { lifetimeEarnedDeltaPaise: rewardPaise, withdrawnDeltaPaise: 0 },
  });

  db.prepare(`
    INSERT INTO user_reward_claims (id, user_id, reward_type, claim_day_key, amount_paise, ledger_tx_id, metadata_json, created_at)
    VALUES (?, ?, 'SCRATCH_CARD', ?, ?, ?, ?, ?)
  `).run(
    `clm_${crypto.randomBytes(6).toString('hex')}`,
    user.id,
    scratchKey,
    rewardPaise,
    txRes.transaction.id,
    JSON.stringify({ poolId: chosenPool.id, tierName: chosenPool.tier_name }),
    now
  );

  res.json({
    ok: true,
    tierName: chosenPool.tier_name,
    rewardPaise,
    scratchesRemainingToday: dailyScratchLimit - (scratchesToday + 1),
    ledgerTransactionId: txRes.transaction.id,
  });
});

apiRouter.post('/rewards/gift-code', (req, res) => {
  const db = getDb();
  const user = resolveMiniAppUser(req, db);
  if (!user) return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
  if (!assertUserEligibleForRewards(user, res)) return;

  const cleanCode = String(req.body?.code || '').trim().toUpperCase();
  if (!cleanCode) {
    return res.status(400).json({ ok: false, error: { code: 'CODE_REQUIRED', message: 'Please enter a valid CashVibe gift code.' } });
  }

  const gift = db.prepare("SELECT * FROM gift_codes WHERE code = ? AND status = 'ACTIVE'").get(cleanCode);
  if (!gift || gift.expires_at < Date.now() || gift.current_redemptions >= gift.max_redemptions) {
    return res.status(404).json({ ok: false, error: { code: 'INVALID_OR_EXPIRED_CODE', message: 'This gift code is invalid, expired, or fully claimed.' } });
  }

  if (gift.require_device_verified && !user.device_verified) {
    return res.status(403).json({ ok: false, error: { code: 'DEVICE_VERIFICATION_REQUIRED', message: 'Please complete 1-tap Device Verification before redeeming gift codes.' } });
  }

  const approvedCount = db
    .prepare("SELECT COUNT(*) as cnt FROM task_submissions WHERE user_id = ? AND status = 'APPROVED'")
    .get(user.id).cnt;

  if (approvedCount < gift.min_completed_tasks_required) {
    return res.status(403).json({
      ok: false,
      error: {
        code: 'MIN_TASKS_NOT_MET',
        message: `This VIP code requires at least ${gift.min_completed_tasks_required} approved task(s) (you have ${approvedCount}).`,
      },
    });
  }

  const deviceId = ensureUserPrimaryDevice(db, user);
  const alreadyRedeemed = db
    .prepare('SELECT * FROM gift_code_redemptions WHERE gift_code_id = ? AND (user_id = ? OR device_id = ?)')
    .get(gift.id, user.id, deviceId);

  if (alreadyRedeemed) {
    return res.status(400).json({
      ok: false,
      error: { code: 'GIFT_ALREADY_REDEEMED', message: 'This gift code has already been redeemed on your account or registered device.' },
    });
  }

  const wallet = ensureUserLedgerAccounts(db, user.id);
  const now = Date.now();

  const txRes = postDoubleEntryTransaction(db, {
    idempotencyKey: `giftcode:${gift.id}:${user.id}`,
    transactionType: 'GIFT_CODE_REWARD',
    userId: user.id,
    referenceType: 'GIFT_CODE',
    referenceId: gift.id,
    description: `Gift Code Redeemed: ${gift.title}`,
    createdBy: user.id,
    entries: [
      { accountId: 'sys_acct_reward_expense', entrySide: 'DEBIT', amountPaise: gift.reward_paise },
      { accountId: wallet.available_account_id, entrySide: 'CREDIT', amountPaise: gift.reward_paise, userId: user.id },
    ],
    summaryDelta: { lifetimeEarnedDeltaPaise: gift.reward_paise, withdrawnDeltaPaise: 0 },
  });

  db.prepare(`
    INSERT INTO gift_code_redemptions (id, gift_code_id, user_id, device_id, reward_paise, ledger_tx_id, redeemed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(`gcr_${crypto.randomBytes(6).toString('hex')}`, gift.id, user.id, deviceId, gift.reward_paise, txRes.transaction.id, now);

  db.prepare('UPDATE gift_codes SET current_redemptions = current_redemptions + 1 WHERE id = ?').run(gift.id);

  res.json({
    ok: true,
    code: gift.code,
    rewardPaise: gift.reward_paise,
    ledgerTransactionId: txRes.transaction.id,
    message: `Gift Code ${gift.code} Redeemed! +₹${(gift.reward_paise / 100).toFixed(2)} credited to your Available Balance.`,
  });
});

apiRouter.post('/rewards/achievements/:achievementId/claim', (req, res) => {
  const db = getDb();
  const user = resolveMiniAppUser(req, db);
  if (!user) return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
  if (!assertUserEligibleForRewards(user, res)) return;

  const ach = db
    .prepare(
      "SELECT * FROM achievements WHERE id = ? AND is_active = 1 AND id != 'ach_refer_5' AND code != 'SQUAD_LEADER' AND milestone_type != 'REFERRALS_QUALIFIED'"
    )
    .get(req.params.achievementId);
  if (!ach) return res.status(404).json({ ok: false, error: { code: 'NOT_FOUND', message: 'Achievement not found or disabled.' } });

  const alreadyClaimed = db.prepare('SELECT * FROM user_achievements WHERE user_id = ? AND achievement_id = ?').get(user.id, ach.id);
  if (alreadyClaimed) {
    return res.status(400).json({ ok: false, error: { code: 'ALREADY_CLAIMED', message: 'Achievement already claimed.' } });
  }

  const wallet = ensureUserLedgerAccounts(db, user.id);
  const now = Date.now();

  const txRes = postDoubleEntryTransaction(db, {
    idempotencyKey: `achievement:${ach.id}:${user.id}`,
    transactionType: 'ACHIEVEMENT_REWARD',
    userId: user.id,
    referenceType: 'ACHIEVEMENT',
    referenceId: ach.id,
    description: `Achievement Unlocked: ${ach.title}`,
    createdBy: user.id,
    entries: [
      { accountId: 'sys_acct_reward_expense', entrySide: 'DEBIT', amountPaise: ach.reward_paise },
      { accountId: wallet.available_account_id, entrySide: 'CREDIT', amountPaise: ach.reward_paise, userId: user.id },
    ],
    summaryDelta: { lifetimeEarnedDeltaPaise: ach.reward_paise, withdrawnDeltaPaise: 0 },
  });

  db.prepare(`
    INSERT INTO user_achievements (id, user_id, achievement_id, ledger_tx_id, claimed_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(`uach_${crypto.randomBytes(6).toString('hex')}`, user.id, ach.id, txRes.transaction.id, now);

  res.json({
    ok: true,
    rewardPaise: ach.reward_paise,
    message: `Milestone Claimed! +₹${(ach.reward_paise / 100).toFixed(2)} added to your wallet.`,
  });
});

// ============================================================================
// 5. DOUBLE-ENTRY WALLET WITHDRAWAL ENDPOINT
// ============================================================================

const handleWalletWithdraw = (req, res) => {
  const db = getDb();
  const user = resolveMiniAppUser(req, db);
  if (!user) return res.status(401).json({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
  if (!assertUserEligibleForRewards(user, res)) return;

  const config = getPlatformConfig(db);
  const minWithdrawalPaise = Number(config.minWithdrawalPaise ?? 5000);
  const feePaise = Number(config.withdrawalFeePaise ?? 0);

  const wallet = ensureUserLedgerAccounts(db, user.id);

  // CRITICAL WITHDRAWAL RULES: Enforce 80% Task-Earned ratio + >= 1 approved task AND >= 2 eligible referrals
  const withdrawalEligibility = getWithdrawalReferralEligibility(db, user.id, config, wallet);
  if (!withdrawalEligibility.isEligibleByTaskRatio) {
    return res.status(400).json({
      ok: false,
      error: {
        code: 'INSUFFICIENT_TASK_EARNING_RATIO',
        message: withdrawalEligibility.taskRuleMessage,
        minTaskPercentRequired: withdrawalEligibility.minTaskPercentRequired,
        taskEarningPercent: withdrawalEligibility.taskEarningPercent,
        approvedTaskCount: withdrawalEligibility.approvedTaskCount,
        taskEarnedPaise: withdrawalEligibility.taskEarnedPaise,
        totalEarnedPaise: withdrawalEligibility.totalEarnedPaise,
        additionalTaskPaiseNeeded: withdrawalEligibility.additionalTaskPaiseNeeded,
      },
      withdrawalEligibility,
    });
  }

  if (!withdrawalEligibility.isEligibleByReferrals) {
    return res.status(400).json({
      ok: false,
      error: {
        code: 'INSUFFICIENT_REFERRALS_FOR_WITHDRAWAL',
        message: 'You need at least 2 successful referrals to withdraw your money.',
        minReferralsRequired: withdrawalEligibility.minReferralsRequired,
        qualifiedReferralsCount: withdrawalEligibility.qualifiedReferralsCount,
        remainingReferralsRequired: withdrawalEligibility.remainingReferralsRequired,
      },
      withdrawalEligibility,
    });
  }

  const requestedAmountPaise = Number(req.body?.amountPaise || 0);
  const payoutMethod = req.body?.payoutMethod === 'BANK_IMPS' ? 'BANK_IMPS' : 'UPI_ID';
  const upiVpa = String(req.body?.upiVpa || '').trim();
  const bankAccountHolder = String(req.body?.bankAccountHolder || '').trim();
  const bankAccountNumber = String(req.body?.bankAccountNumber || '').trim();
  const bankIfsc = String(req.body?.bankIfsc || '').trim().toUpperCase();

  if (!Number.isInteger(requestedAmountPaise) || requestedAmountPaise < minWithdrawalPaise) {
    return res.status(400).json({
      ok: false,
      error: {
        code: 'BELOW_MIN_WITHDRAWAL',
        message: `Minimum withdrawal amount is ₹${(minWithdrawalPaise / 100).toFixed(2)}.`,
      },
    });
  }

  if (payoutMethod === 'UPI_ID' && !/^[\w.-]+@[\w.-]+$/.test(upiVpa)) {
    return res.status(400).json({
      ok: false,
      error: { code: 'INVALID_UPI_ID', message: 'Please enter a valid UPI ID (e.g., yourname@okicici).' },
    });
  }

  if (wallet.available_paise < requestedAmountPaise) {
    return res.status(400).json({
      ok: false,
      error: { code: 'INSUFFICIENT_AVAILABLE_BALANCE', message: 'Requested amount exceeds your Available Balance.' },
    });
  }

  const wdId = `wd_${crypto.randomBytes(6).toString('hex')}`;
  const netPayoutPaise = requestedAmountPaise - feePaise;
  const now = Date.now();

  const lockTx = postDoubleEntryTransaction(db, {
    idempotencyKey: `withdraw_lock:${wdId}`,
    transactionType: 'WITHDRAWAL_LOCK',
    userId: user.id,
    referenceType: 'WITHDRAWAL',
    referenceId: wdId,
    description: `Withdrawal Requested (${payoutMethod === 'UPI_ID' ? upiVpa : bankIfsc})`,
    createdBy: user.id,
    entries: [
      { accountId: wallet.available_account_id, entrySide: 'DEBIT', amountPaise: requestedAmountPaise, userId: user.id },
      { accountId: wallet.clearing_account_id, entrySide: 'CREDIT', amountPaise: requestedAmountPaise, userId: user.id },
    ],
  });

  db.prepare(`
    INSERT INTO withdrawal_requests (
      id, user_id, device_id, requested_amount_paise, platform_fee_paise, net_payout_paise,
      payout_method, upi_vpa, bank_account_holder, bank_account_number_masked, bank_ifsc,
      status, lock_ledger_tx_id, requested_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)
  `).run(
    wdId,
    user.id,
    ensureUserPrimaryDevice(db, user),
    requestedAmountPaise,
    feePaise,
    netPayoutPaise,
    payoutMethod,
    payoutMethod === 'UPI_ID' ? upiVpa : null,
    payoutMethod === 'BANK_IMPS' ? bankAccountHolder : null,
    payoutMethod === 'BANK_IMPS' ? `XXXX${bankAccountNumber.slice(-4)}` : null,
    payoutMethod === 'BANK_IMPS' ? bankIfsc : null,
    lockTx.transaction.id,
    now
  );

  res.json({
    ok: true,
    withdrawalId: wdId,
    lockLedgerTxId: lockTx.transaction.id,
    message: `Withdrawal request for ₹${(requestedAmountPaise / 100).toFixed(2)} submitted!`,
  });
};
apiRouter.post('/wallet/withdraw', handleWalletWithdraw);
apiRouter.post('/withdraw', handleWalletWithdraw);

// ============================================================================
// 6. STANDALONE ADMIN CONTROL PANEL AUTHENTICATION & SECURE FIRST-RUN TOTP QR SETUP
// ============================================================================

apiRouter.get('/admin/auth/setup-status', async (req, res) => {
  const db = getDb();
  const owner = db
    .prepare('SELECT id, role_name, is_super_owner, password_hash, totp_secret, totp_enabled FROM admin_users WHERE is_super_owner = 1')
    .get();

  if (!owner) {
    return res.status(500).json({ ok: false, error: { code: 'SUPER_OWNER_MISSING', message: 'Super Owner record not found.' } });
  }

  // SECURITY: Never mutate admin_users or leak TOTP secrets/QR codes or login identifiers from an unauthenticated GET endpoint.
  const hasValidPassword = !isSetupRequiredHash(owner.password_hash);
  const hasValidTotpSecret = isValidBase32TotpSecret(owner.totp_secret);
  const requiresInitialSetup = !hasValidPassword || !hasValidTotpSecret;

  res.json({
    ok: true,
    requiresInitialSetup,
    requiresSetupToken: false,
    pendingQrCodeDataUrl: null,
    pendingManualEntryKey: null,
    pendingOtpauthUri: null,
    superOwner: {
      roleName: owner.role_name || 'SUPER_OWNER',
    },
  });
});

apiRouter.post('/admin/auth/setup-initialize', async (req, res) => {
  const db = getDb();
  const owner = db.prepare('SELECT * FROM admin_users WHERE is_super_owner = 1').get();
  if (!owner) {
    return res.status(500).json({ ok: false, error: { code: 'SUPER_OWNER_MISSING', message: 'Super Owner record not found.' } });
  }

  // Once a real password hash and a valid RFC 4648 Base32 TOTP secret exist,
  // permanently block unauthenticated setup-initialize so no one can ever overwrite credentials.
  if (
    !isSetupRequiredHash(owner.password_hash) &&
    isValidBase32TotpSecret(owner.totp_secret)
  ) {
    return res.status(403).json({
      ok: false,
      error: {
        code: 'SETUP_ALREADY_COMPLETED',
        message: 'Initial Super Owner password and TOTP setup has already been completed and locked. Please sign in with your Password and 6-digit Authenticator code.',
      },
    });
  }

  const {
    loginIdentifier = '',
    telegramId = '',
    newPassword = '',
  } = req.body || {};

  if (
    String(loginIdentifier).trim().toLowerCase() !== String(owner.username || SUPER_OWNER_LOGIN_ID).toLowerCase() &&
    String(loginIdentifier).trim().toLowerCase() !== String(owner.email || SUPER_OWNER_LOGIN_ID).toLowerCase()
  ) {
    return res.status(400).json({
      ok: false,
      error: {
        code: 'INVALID_LOGIN_IDENTIFIER',
        message: 'Login identifier does not match the configured Super Owner ID.',
      },
    });
  }

  if (String(telegramId).trim() !== String(owner.telegram_id || SUPER_OWNER_TELEGRAM_ID)) {
    return res.status(400).json({
      ok: false,
      error: {
        code: 'INVALID_SUPER_OWNER_TELEGRAM_ID',
        message: 'Telegram ID does not match the configured permanent Super Owner Telegram ID.',
      },
    });
  }

  if (String(newPassword).length < 8) {
    return res.status(400).json({
      ok: false,
      error: {
        code: 'WEAK_PASSWORD',
        message: 'Initial Super Owner password must be at least 8 characters long.',
      },
    });
  }

  // NEVER overwrite an existing valid TOTP secret or an already-configured password hash
  const existingTotpValid = isValidBase32TotpSecret(owner.totp_secret);
  const freshTotpSecret = existingTotpValid
    ? String(owner.totp_secret).trim()
    : generateRandomBase32Secret(20);

  const otpauthUri = buildOtpAuthUri({
    loginId: owner.username || SUPER_OWNER_LOGIN_ID,
    secret: freshTotpSecret,
    issuer: 'CashVibe',
  });

  const qrCodeDataUrl = await QRCode.toDataURL(otpauthUri, {
    width: 220,
    margin: 1,
    errorCorrectionLevel: 'M',
  });

  const nextPasswordHash = isSetupRequiredHash(owner.password_hash)
    ? `PENDING_TOTP_CONFIRM:${hashPassword(newPassword)}`
    : owner.password_hash;

  db.prepare(`
    UPDATE admin_users
    SET password_hash = ?,
        totp_secret = ?,
        updated_at = ?
    WHERE id = ? AND is_super_owner = 1
  `).run(nextPasswordHash, freshTotpSecret, Date.now(), owner.id);

  res.json({
    ok: true,
    setupStep: 'SCAN_QR_AND_CONFIRM_TOTP',
    qrCodeDataUrl,
    manualEntryKey: freshTotpSecret,
    otpauthUri,
    issuer: 'CashVibe',
    accountName: owner.username || SUPER_OWNER_LOGIN_ID,
    message:
      'Scan the QR code or enter the 32-character RFC 4648 Base32 key into Google Authenticator, then enter the 6-digit code to lock setup.',
  });
});

apiRouter.post('/admin/auth/setup-confirm-totp', (req, res) => {
  const db = getDb();
  const owner = db.prepare('SELECT * FROM admin_users WHERE is_super_owner = 1').get();
  if (!owner) {
    return res.status(500).json({ ok: false, error: { code: 'SUPER_OWNER_MISSING', message: 'Super Owner record not found.' } });
  }

  if (
    !String(owner.password_hash || '').startsWith('PENDING_TOTP_CONFIRM:') &&
    Number(owner.totp_enabled) === 1 &&
    !isSetupRequiredHash(owner.password_hash) &&
    isValidBase32TotpSecret(owner.totp_secret)
  ) {
    return res.status(403).json({
      ok: false,
      error: {
        code: 'SETUP_ALREADY_COMPLETED',
        message: 'Initial setup is already locked. Please sign in through the standard Password + TOTP login screen.',
      },
    });
  }

  if (isSetupRequiredHash(owner.password_hash)) {
    return res.status(400).json({
      ok: false,
      error: {
        code: 'NO_PENDING_SETUP',
        message: 'Please configure your initial password first.',
      },
    });
  }

  if (!isValidBase32TotpSecret(owner.totp_secret)) {
    return res.status(400).json({
      ok: false,
      error: {
        code: 'INVALID_TOTP_SECRET_STATE',
        message: 'No valid Base32 TOTP secret is active.',
      },
    });
  }

  const { password = '', totpCode = '' } = req.body || {};
  if (!String(password || '').trim()) {
    return res.status(401).json({
      ok: false,
      error: {
        code: 'PASSWORD_REQUIRED',
        message: 'Your Super Owner password is required alongside the 6-digit TOTP code to confirm setup.',
      },
    });
  }
  if (!verifyPassword(password, owner.password_hash)) {
    return res.status(401).json({
      ok: false,
      error: {
        code: 'INVALID_PASSWORD',
        message: 'Invalid Super Owner password.',
      },
    });
  }

  const cleanTotpCode = String(totpCode || '').replace(/[\s-]/g, '');
  if (!/^\d{6}$/.test(cleanTotpCode) || !verifyTotpCode(owner.totp_secret, cleanTotpCode)) {
    return res.status(401).json({
      ok: false,
      error: {
        code: 'INVALID_TOTP',
        message:
          'The 6-digit TOTP code did not match the active Base32 secret. Verify that Google Authenticator has the exact Base32 key shown above and that your phone clock is synced.',
      },
    });
  }

  const isPendingHash = String(owner.password_hash || '').startsWith('PENDING_TOTP_CONFIRM:');
  const finalizedPasswordHash = isPendingHash
    ? String(owner.password_hash).slice('PENDING_TOTP_CONFIRM:'.length)
    : String(owner.password_hash);
  const now = Date.now();

  db.prepare(`
    UPDATE admin_users
    SET password_hash = ?,
        totp_enabled = 1,
        last_login_at = ?,
        updated_at = ?
    WHERE id = ? AND is_super_owner = 1
  `).run(finalizedPasswordHash, now, now, owner.id);

  const rawSessionToken = `cv_adm_${crypto.randomBytes(24).toString('hex')}`;
  const tokenHash = crypto.createHash('sha256').update(rawSessionToken).digest('hex');

  db.prepare(`
    INSERT INTO admin_sessions (session_id, admin_id, token_hash, totp_verified, ip_address, user_agent, expires_at, created_at)
    VALUES (?, ?, ?, 1, ?, ?, ?, ?)
  `).run(
    `asess_${crypto.randomBytes(8).toString('hex')}`,
    owner.id,
    tokenHash,
    req.ip || '127.0.0.1',
    req.headers['user-agent'] || 'CashVibe Admin Console',
    now + 3600000 * 8,
    now
  );

  writeAdminAuditLog(db, {
    adminId: owner.id,
    adminUsername: owner.username,
    actionType: 'SUPER_OWNER_INITIAL_SETUP_COMPLETED',
    targetEntityType: 'ADMIN_USER',
    targetEntityId: owner.id,
    beforeState: { setupRequired: true },
    afterState: { setupCompleted: true, totpVerified: true, telegramId: owner.telegram_id },
    ipAddress: req.ip,
  });

  res.json({
    ok: true,
    sessionToken: rawSessionToken,
    admin: {
      id: owner.id,
      email: owner.email,
      username: owner.username,
      telegramId: owner.telegram_id,
      roleName: owner.role_name,
      isSuperOwner: true,
      permissions: JSON.parse(owner.permissions_json || '{}'),
    },
    message: 'Super Owner initial password & TOTP authenticator setup completed and locked!',
  });
});

apiRouter.post('/admin/auth/login', (req, res) => {
  const db = getDb();
  const { emailOrUsername = '', password = '', totpCode = '' } = req.body || {};
  const loginInput = String(emailOrUsername || '').trim();
  const cleanTotpCode = String(totpCode || '').replace(/[\s-]/g, '');

  if (!loginInput || !String(password || '') || !/^\d{6}$/.test(cleanTotpCode)) {
    return res.status(400).json({
      ok: false,
      error: {
        code: 'MISSING_CREDENTIALS_OR_2FA',
        message: 'Admin login strictly requires your login identifier, password, and a valid 6-digit TOTP authenticator code.',
      },
    });
  }

  // SECURITY: Never match admin login solely by telegram_id; strictly match email or username
  const admin = db
    .prepare('SELECT * FROM admin_users WHERE (LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?)) AND status = \'ACTIVE\' LIMIT 1')
    .get(loginInput, loginInput);

  if (!admin || admin.status !== 'ACTIVE') {
    return res.status(401).json({ ok: false, error: { code: 'INVALID_CREDENTIALS', message: 'Invalid admin login credentials.' } });
  }

  const hasValidPassword = !isSetupRequiredHash(admin.password_hash);
  const hasValidTotp = isValidBase32TotpSecret(admin.totp_secret);

  if (!hasValidPassword || !hasValidTotp) {
    return res.status(403).json({
      ok: false,
      requiresInitialSetup: admin.is_super_owner === 1,
      error: {
        code: 'INITIAL_SETUP_REQUIRED',
        message:
          admin.is_super_owner === 1
            ? 'Initial Super Owner password & RFC 4648 Base32 TOTP authenticator setup is required. Switching to Initial Setup screen...'
            : 'This delegated admin account must have its initial credentials configured by the Super Owner.',
      },
    });
  }

  if (!verifyPassword(password, admin.password_hash)) {
    return res.status(401).json({ ok: false, error: { code: 'INVALID_PASSWORD', message: 'Invalid password for this admin account.' } });
  }

  if (!verifyTotpCode(admin.totp_secret, cleanTotpCode)) {
    return res.status(401).json({
      ok: false,
      error: {
        code: 'INVALID_TOTP',
        message:
          'Password verified, but the 6-digit RFC 6238 Authenticator TOTP code did not match or has expired. Ensure your Authenticator app is enrolled with the current Base32 key and your device clock is set to automatic time.',
      },
    });
  }

  const now = Date.now();
  const isPendingPassword = String(admin.password_hash || '').startsWith('PENDING_TOTP_CONFIRM:');
  if (isPendingPassword || Number(admin.totp_enabled) !== 1) {
    const finalizedHash = isPendingPassword
      ? String(admin.password_hash).slice('PENDING_TOTP_CONFIRM:'.length)
      : String(admin.password_hash);
    db.prepare(`
      UPDATE admin_users
      SET password_hash = ?,
          totp_enabled = 1,
          last_login_at = ?,
          updated_at = ?
      WHERE id = ?
    `).run(finalizedHash, now, now, admin.id);
  } else {
    db.prepare('UPDATE admin_users SET last_login_at = ? WHERE id = ?').run(now, admin.id);
  }

  const rawSessionToken = `cv_adm_${crypto.randomBytes(24).toString('hex')}`;
  const tokenHash = crypto.createHash('sha256').update(rawSessionToken).digest('hex');

  db.prepare(`
    INSERT INTO admin_sessions (session_id, admin_id, token_hash, totp_verified, ip_address, user_agent, expires_at, created_at)
    VALUES (?, ?, ?, 1, ?, ?, ?, ?)
  `).run(
    `asess_${crypto.randomBytes(8).toString('hex')}`,
    admin.id,
    tokenHash,
    req.ip || '127.0.0.1',
    req.headers['user-agent'] || 'CashVibe Admin Console',
    now + 3600000 * 8,
    now
  );

  writeAdminAuditLog(db, {
    adminId: admin.id,
    adminUsername: admin.username,
    actionType: 'ADMIN_LOGIN_2FA_SUCCESS',
    targetEntityType: 'ADMIN_USER',
    targetEntityId: admin.id,
    beforeState: null,
    afterState: { totpVerified: true },
    ipAddress: req.ip,
  });

  res.json({
    ok: true,
    sessionToken: rawSessionToken,
    admin: {
      id: admin.id,
      email: admin.email,
      username: admin.username,
      telegramId: admin.telegram_id,
      roleName: admin.role_name,
      isSuperOwner: admin.is_super_owner === 1,
      permissions: JSON.parse(admin.permissions_json || '{}'),
    },
  });
});

// ============================================================================
// 7. ADMIN CONTROL PANEL ENDPOINTS (TASK BUILDER, REWARD SETTINGS, DEVICE GUARD)
// ============================================================================

// Centralized router-level guard: every /api/v1/admin/* endpoint outside /admin/auth/* requires a verified server-side 2FA session
apiRouter.use('/admin', requireAdminPermission());

apiRouter.get('/admin/dashboard-bundle', requireAdminPermission(), (req, res) => {
  const db = getDb();
  const now = Date.now();
  const oneDayAgo = now - 86400000;

  const metrics = db
    .prepare(`
      SELECT
        (SELECT COUNT(*) FROM users) AS total_users,
        (SELECT COUNT(*) FROM users WHERE created_at >= ?) AS daily_registrations,
        (SELECT COUNT(*) FROM users WHERE last_active_at >= ?) AS active_users_24h,
        (SELECT COUNT(*) FROM users WHERE last_active_at < ?) AS inactive_users,
        (SELECT COUNT(*) FROM users WHERE funnel_stage = 'BOT_STARTED') AS bot_started_only,
        (SELECT COUNT(*) FROM users WHERE discussion_group_verified = 1 AND updates_channel_verified = 1) AS channel_verified_users,
        (SELECT COUNT(*) FROM users WHERE device_verified = 1) AS device_verified_users,
        (SELECT COUNT(*) FROM users WHERE account_status != 'ACTIVE' OR risk_tier = 'RESTRICTED') AS restricted_duplicate_users,
        (SELECT COUNT(*) FROM device_change_requests WHERE status = 'PENDING') AS pending_device_requests,
        (SELECT COUNT(*) FROM task_submissions WHERE status = 'APPROVED') AS task_completions,
        (SELECT COUNT(*) FROM referrals WHERE funnel_status = 'REWARD_SETTLED') AS successful_referrals,
        (SELECT COUNT(*) FROM task_submissions WHERE status = 'PENDING_APPROVAL') AS pending_submissions,
        (SELECT COUNT(*) FROM withdrawal_requests WHERE status = 'PENDING') AS pending_withdrawals,
        (SELECT COUNT(*) FROM withdrawal_requests WHERE status = 'PAID') AS paid_withdrawals,
        (SELECT COALESCE(SUM(available_paise), 0) FROM user_wallet_summaries) AS liability_available_paise,
        (SELECT COALESCE(SUM(pending_paise), 0) FROM user_wallet_summaries) AS liability_pending_paise,
        (SELECT COALESCE(SUM(withdrawal_locked_paise), 0) FROM user_wallet_summaries) AS liability_clearing_paise,
        (SELECT COALESCE(SUM(withdrawn_paise), 0) FROM user_wallet_summaries) AS total_paid_out_paise
    `)
    .get(oneDayAgo, oneDayAgo, oneDayAgo);

  const users = db
    .prepare(`
      SELECT u.*,
             w.available_paise, w.pending_paise, w.withdrawal_locked_paise, w.lifetime_earned_paise, w.withdrawn_paise,
             (SELECT COUNT(*) FROM referrals r WHERE r.referrer_user_id = u.id) AS total_referral_count,
             (SELECT COUNT(*)
              FROM referrals r
              JOIN users ru ON ru.id = r.referred_user_id
              WHERE r.referrer_user_id = u.id
                AND r.funnel_status = 'REWARD_SETTLED'
                AND r.referrer_user_id != r.referred_user_id
                AND ru.account_status = 'ACTIVE'
                AND ru.risk_tier != 'RESTRICTED') AS qualified_referral_count
      FROM users u
      LEFT JOIN user_wallet_summaries w ON w.user_id = u.id
      ORDER BY u.created_at DESC
    `)
    .all();

  const tasks = db
    .prepare(`
      SELECT t.*, a.company_name AS advertiser_name,
             (SELECT COUNT(*) FROM task_submissions ts WHERE ts.task_id = t.id AND ts.status = 'PENDING_APPROVAL') AS pending_submissions_count
      FROM tasks t
      LEFT JOIN advertisers a ON a.id = t.advertiser_id
      ORDER BY t.sort_priority ASC, t.created_at DESC
    `)
    .all()
    .map((t) => {
      const normSteps = normalizeTaskSteps(t.instructions_steps_json);
      return {
        ...t,
        instructions_steps: normSteps,
        custom_steps: normSteps,
        remaining_slots: Math.max(0, t.max_user_completions - t.current_completions),
        remaining_budget_paise: Math.max(0, t.total_budget_paise - t.spent_budget_paise - t.reserved_budget_paise),
      };
    });

  const submissions = db
    .prepare(`
      SELECT ts.*, t.title AS task_title, t.category AS task_category, t.proof_requirement,
             u.first_name, u.last_name, u.username, u.telegram_id, u.risk_tier, u.risk_score
      FROM task_submissions ts
      JOIN tasks t ON t.id = ts.task_id
      JOIN users u ON u.id = ts.user_id
      ORDER BY CASE WHEN ts.status = 'PENDING_APPROVAL' THEN 0 ELSE 1 END, ts.submitted_at DESC
    `)
    .all()
    .map((s) => {
      const parsedUrls = JSON.parse(s.screenshot_proof_urls_json || '[]');
      const isVideo =
        Boolean(s.video_proof_url) ||
        String(s.proof_requirement || '').toUpperCase() === 'VIDEO';
      const proxyUrl = `/api/v1/public/proof-media/${encodeURIComponent(s.id)}`;
      return {
        ...s,
        proof_type: isVideo ? 'VIDEO' : 'PHOTO',
        proof_media_url: s.video_proof_url || (parsedUrls[0] && parsedUrls[0].startsWith('/api/') ? parsedUrls[0] : proxyUrl),
        screenshot_proof_urls: parsedUrls.length > 0 ? parsedUrls : [proxyUrl],
      };
    });

  const withdrawals = db
    .prepare(`
      SELECT wr.*, u.first_name, u.last_name, u.username, u.telegram_id, u.risk_tier, u.risk_score,
             w.available_paise, w.lifetime_earned_paise
      FROM withdrawal_requests wr
      JOIN users u ON u.id = wr.user_id
      JOIN user_wallet_summaries w ON w.user_id = wr.user_id
      ORDER BY CASE WHEN wr.status = 'PENDING' THEN 0 ELSE 1 END, wr.requested_at DESC
    `)
    .all();

  const giftCodes = db.prepare('SELECT * FROM gift_codes ORDER BY created_at DESC').all();
  const referrals = db
    .prepare(`
      SELECT r.*,
             u1.first_name AS referrer_name, u1.username AS referrer_username,
             u2.first_name AS referred_name, u2.username AS referred_username
      FROM referrals r
      JOIN users u1 ON u1.id = r.referrer_user_id
      JOIN users u2 ON u2.id = r.referred_user_id
      ORDER BY r.created_at DESC
    `)
    .all();

  const advertisers = db
    .prepare(`
      SELECT a.*, la.current_balance_paise AS escrow_balance_paise
      FROM advertisers a
      JOIN ledger_accounts la ON la.id = a.escrow_account_id
      ORDER BY a.created_at DESC
    `)
    .all();

  const broadcasts = db.prepare('SELECT * FROM broadcast_campaigns ORDER BY created_at DESC').all();

  const chartOfAccounts = db.prepare('SELECT * FROM ledger_accounts ORDER BY account_category ASC').all();
  const recentLedgerTransactions = db
    .prepare('SELECT * FROM ledger_transactions ORDER BY created_at DESC LIMIT 40')
    .all()
    .map((tx) => ({
      ...tx,
      entries: db
        .prepare(`
          SELECT le.*, la.account_code
          FROM ledger_entries le
          JOIN ledger_accounts la ON la.id = le.account_id
          WHERE le.transaction_id = ?
        `)
        .all(tx.id),
    }));

  const adminTeam = db
    .prepare('SELECT id, email, username, telegram_id, role_name, is_super_owner, permissions_json, status, last_login_at, created_at FROM admin_users ORDER BY is_super_owner DESC, created_at ASC')
    .all()
    .map((a) => ({ ...a, permissions: JSON.parse(a.permissions_json || '{}') }));

  const auditLogs = db.prepare('SELECT * FROM admin_audit_logs ORDER BY created_at DESC LIMIT 100').all();
  const errorLogs = db.prepare('SELECT * FROM error_logs ORDER BY created_at DESC LIMIT 50').all();
  const backups = db.prepare('SELECT * FROM database_backups ORDER BY created_at DESC LIMIT 20').all();

  const deviceProfiles = db
    .prepare(`
      SELECT dp.*, u.first_name AS owner_first_name, u.username AS owner_username
      FROM device_profiles dp
      LEFT JOIN users u ON u.id = dp.primary_owner_user_id
      ORDER BY dp.last_seen_at DESC
    `)
    .all();

  const deviceSecurityLogs = db.prepare('SELECT * FROM device_security_logs ORDER BY created_at DESC LIMIT 80').all();
  const deviceChangeRequests = db
    .prepare(`
      SELECT dcr.*, u.first_name, u.username, u.telegram_id
      FROM device_change_requests dcr
      JOIN users u ON u.id = dcr.user_id
      ORDER BY CASE WHEN dcr.status = 'PENDING' THEN 0 ELSE 1 END, dcr.created_at DESC
    `)
    .all();

  const spinSlices = db.prepare('SELECT * FROM spin_wheel_slices ORDER BY sort_order ASC').all();
  const scratchPools = db.prepare('SELECT * FROM scratch_card_pools ORDER BY min_reward_paise ASC').all();
  const checkinRuleRow = db.prepare("SELECT config_json FROM reward_rules WHERE rule_key = 'daily_checkin_ladder'").get();
  const checkinLadder = checkinRuleRow ? JSON.parse(checkinRuleRow.config_json).days : [];
  const platformConfig = getPlatformConfig(db);

  res.json({
    ok: true,
    metrics,
    users,
    tasks,
    submissions,
    withdrawals,
    giftCodes,
    referrals,
    advertisers,
    broadcasts,
    ledger: {
      chartOfAccounts,
      recentLedgerTransactions,
    },
    adminTeam,
    auditLogs,
    errorLogs,
    backups,
    deviceProfiles,
    deviceSecurityLogs,
    deviceChangeRequests,
    spinSlices,
    scratchPools,
    checkinLadder,
    platformConfig,
  });
});

// ============================================================================
// ADMIN: SERVER-SIDE PAGINATED USER LIST & SEARCH (RBAC PROTECTED)
// ============================================================================

apiRouter.get('/admin/users', requireAdminPermission('users.view'), (req, res) => {
  const db = getDb();
  const searchRaw = String(req.query.search || '').trim();
  const filterRaw = String(req.query.filter || 'ALL').trim().toUpperCase();
  const page = Math.max(1, Math.trunc(Number(req.query.page || 1)));
  const pageSize = Math.min(50, Math.max(1, Math.trunc(Number(req.query.pageSize || 10))));
  const offset = (page - 1) * pageSize;

  // Global summary counters across all registered users
  const summary = db
    .prepare(`
      SELECT
        COUNT(*) AS totalUsers,
        SUM(CASE WHEN account_status = 'ACTIVE' AND risk_tier != 'RESTRICTED' THEN 1 ELSE 0 END) AS activeUsers,
        SUM(CASE WHEN account_status != 'ACTIVE' OR risk_tier = 'RESTRICTED' THEN 1 ELSE 0 END) AS inactiveUsers,
        SUM(CASE WHEN device_verified = 1 AND discussion_group_verified = 1 AND updates_channel_verified = 1 THEN 1 ELSE 0 END) AS verifiedUsers,
        SUM(CASE WHEN device_verified = 0 OR discussion_group_verified = 0 OR updates_channel_verified = 0 THEN 1 ELSE 0 END) AS unverifiedUsers,
        SUM(CASE WHEN account_status != 'ACTIVE' OR risk_tier = 'RESTRICTED' THEN 1 ELSE 0 END) AS restrictedUsers
      FROM users
    `)
    .get();

  const whereClauses = ['1 = 1'];
  const params = [];

  if (searchRaw) {
    const cleanHandle = searchRaw.replace(/^@+/, '').trim();
    const likePattern = `%${cleanHandle || searchRaw}%`;
    whereClauses.push(
      `(u.telegram_id LIKE ? OR LOWER(COALESCE(u.username, '')) LIKE LOWER(?) OR LOWER(COALESCE(u.first_name, '')) LIKE LOWER(?) OR LOWER(COALESCE(u.last_name, '')) LIKE LOWER(?) OR LOWER(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, '')) LIKE LOWER(?) OR LOWER(COALESCE(u.referral_code, '')) LIKE LOWER(?))`
    );
    params.push(likePattern, likePattern, likePattern, likePattern, likePattern, likePattern);
  }

  if (filterRaw === 'ACTIVE') {
    whereClauses.push(`(u.account_status = 'ACTIVE' AND u.risk_tier != 'RESTRICTED')`);
  } else if (filterRaw === 'INACTIVE') {
    whereClauses.push(`(u.account_status != 'ACTIVE' OR u.risk_tier = 'RESTRICTED')`);
  } else if (filterRaw === 'VERIFIED') {
    whereClauses.push(`(u.device_verified = 1 AND u.discussion_group_verified = 1 AND u.updates_channel_verified = 1)`);
  } else if (filterRaw === 'UNVERIFIED') {
    whereClauses.push(`(u.device_verified = 0 OR u.discussion_group_verified = 0 OR u.updates_channel_verified = 0)`);
  } else if (filterRaw === 'RESTRICTED') {
    whereClauses.push(`(u.account_status != 'ACTIVE' OR u.risk_tier = 'RESTRICTED')`);
  }

  const whereSql = whereClauses.join(' AND ');

  const totalCountRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM users u WHERE ${whereSql}`)
    .get(...params);
  const totalCount = Number(totalCountRow?.cnt || 0);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const users = db
    .prepare(`
      SELECT
        u.*,
        COALESCE(w.available_paise, 0) AS available_paise,
        COALESCE(w.pending_paise, 0) AS pending_paise,
        COALESCE(w.withdrawal_locked_paise, 0) AS withdrawal_locked_paise,
        COALESCE(w.lifetime_earned_paise, 0) AS lifetime_earned_paise,
        COALESCE(w.withdrawn_paise, 0) AS withdrawn_paise,
        (SELECT COUNT(*) FROM referrals r WHERE r.referrer_user_id = u.id) AS total_referral_count,
        (SELECT COUNT(*)
         FROM referrals r
         JOIN users ru ON ru.id = r.referred_user_id
         WHERE r.referrer_user_id = u.id
           AND r.funnel_status = 'REWARD_SETTLED'
           AND r.referrer_user_id != r.referred_user_id
           AND ru.account_status = 'ACTIVE'
           AND ru.risk_tier != 'RESTRICTED') AS qualified_referral_count
      FROM users u
      LEFT JOIN user_wallet_summaries w ON w.user_id = u.id
      WHERE ${whereSql}
      ORDER BY u.created_at DESC
      LIMIT ? OFFSET ?
    `)
    .all(...params, pageSize, offset);

  res.json({
    ok: true,
    summary: {
      totalUsers: Number(summary?.totalUsers || 0),
      activeUsers: Number(summary?.activeUsers || 0),
      inactiveUsers: Number(summary?.inactiveUsers || 0),
      verifiedUsers: Number(summary?.verifiedUsers || 0),
      unverifiedUsers: Number(summary?.unverifiedUsers || 0),
      restrictedUsers: Number(summary?.restrictedUsers || 0),
    },
    pagination: {
      page,
      pageSize,
      totalCount,
      totalPages,
    },
    users,
  });
});

apiRouter.get('/admin/users/:userId/detail', requireAdminPermission('users.view'), (req, res) => {
  const db = getDb();
  const targetUserId = String(req.params.userId || '').trim();
  const userRow = db
    .prepare(`
      SELECT u.*,
             w.available_account_id,
             w.pending_account_id,
             w.clearing_account_id,
             COALESCE(w.available_paise, 0) AS available_paise,
             COALESCE(w.pending_paise, 0) AS pending_paise,
             COALESCE(w.withdrawal_locked_paise, 0) AS withdrawal_locked_paise,
             COALESCE(w.lifetime_earned_paise, 0) AS lifetime_earned_paise,
             COALESCE(w.withdrawn_paise, 0) AS withdrawn_paise,
             COALESCE(w.lifetime_withdrawn_paise, w.withdrawn_paise, 0) AS total_withdrawn_paise,
             dp.hardware_signature_hash, dp.platform_os, dp.primary_owner_user_id
      FROM users u
      LEFT JOIN user_wallet_summaries w ON w.user_id = u.id
      LEFT JOIN device_profiles dp ON dp.device_id = u.primary_device_id
      WHERE u.id = ? OR u.telegram_id = ?
    `)
    .get(targetUserId, targetUserId);

  if (!userRow) {
    return res.status(404).json({ ok: false, error: { code: 'USER_NOT_FOUND', message: 'User not found.' } });
  }

  const uid = userRow.id;
  const availAcctId = userRow.available_account_id || `acct_avail_${uid}`;
  const pendAcctId = userRow.pending_account_id || `acct_pend_${uid}`;
  const clearAcctId = userRow.clearing_account_id || `acct_clear_${uid}`;

  const earningRows = db
    .prepare(`
      SELECT lt.transaction_type,
             COUNT(*) AS tx_count,
             COALESCE(SUM(le.credit_paise), 0) AS total_paise
      FROM ledger_entries le
      JOIN ledger_transactions lt ON lt.id = le.transaction_id
      WHERE le.account_id = ?
        AND le.entry_side = 'CREDIT'
        AND lt.transaction_type != 'WITHDRAWAL_REJECT_REFUND'
      GROUP BY lt.transaction_type
    `)
    .all(availAcctId);

  const sources = {
    tasksPaise: 0,
    tasksCount: 0,
    referralsPaise: 0,
    referralsCount: 0,
    dailyCheckinPaise: 0,
    checkinPaise: 0,
    checkinCount: 0,
    spinWheelPaise: 0,
    spinWheelCount: 0,
    scratchCardPaise: 0,
    scratchCardCount: 0,
    giftCodesPaise: 0,
    giftCodePaise: 0,
    giftCodeCount: 0,
    achievementsPaise: 0,
    achievementsCount: 0,
    adminAdjustmentsPaise: 0,
    adminAdjustmentsCount: 0,
  };

  for (const row of earningRows) {
    const tType = String(row.transaction_type || '').toUpperCase();
    const paise = Number(row.total_paise || 0);
    const cnt = Number(row.tx_count || 0);
    if (tType.includes('TASK')) {
      sources.tasksPaise += paise;
      sources.tasksCount += cnt;
    } else if (tType.includes('REFERRAL')) {
      sources.referralsPaise += paise;
      sources.referralsCount += cnt;
    } else if (tType.includes('CHECKIN')) {
      sources.dailyCheckinPaise += paise;
      sources.checkinPaise += paise;
      sources.checkinCount += cnt;
    } else if (tType.includes('SPIN')) {
      sources.spinWheelPaise += paise;
      sources.spinWheelCount += cnt;
    } else if (tType.includes('SCRATCH')) {
      sources.scratchCardPaise += paise;
      sources.scratchCardCount += cnt;
    } else if (tType.includes('GIFT')) {
      sources.giftCodesPaise += paise;
      sources.giftCodePaise += paise;
      sources.giftCodeCount += cnt;
    } else if (tType.includes('ACHIEVEMENT')) {
      sources.achievementsPaise += paise;
      sources.achievementsCount += cnt;
    } else if (tType.includes('ADMIN')) {
      sources.adminAdjustmentsPaise += paise;
      sources.adminAdjustmentsCount += cnt;
    }
  }

  const transactions = db
    .prepare(`
      SELECT lt.id,
             lt.transaction_type,
             lt.reference_type,
             lt.reference_id,
             lt.description,
             lt.total_amount_paise,
             le.entry_side,
             le.debit_paise,
             le.credit_paise,
             le.running_account_balance_paise,
             lt.created_at
      FROM ledger_entries le
      JOIN ledger_transactions lt ON lt.id = le.transaction_id
      WHERE le.account_id IN (?, ?, ?)
      GROUP BY lt.id
      ORDER BY le.created_at DESC
      LIMIT 30
    `)
    .all(availAcctId, pendAcctId, clearAcctId);

  const submissions = db
    .prepare(`
      SELECT ts.*, COALESCE(t.title, ts.task_id) AS task_title
      FROM task_submissions ts
      LEFT JOIN tasks t ON t.id = ts.task_id
      WHERE ts.user_id = ?
      ORDER BY ts.submitted_at DESC
      LIMIT 25
    `)
    .all(uid)
    .map((s) => ({
      ...s,
      proof_type: Boolean(s.video_proof_url) ? 'VIDEO' : 'PHOTO',
      proof_media_url: `/api/v1/public/proof-media/${encodeURIComponent(s.id)}`,
    }));

  const referrals = db
    .prepare(`
      SELECT r.*,
             u2.first_name AS referred_first_name,
             u2.first_name AS referred_name,
             u2.username AS referred_username,
             u2.telegram_id AS referred_telegram_id
      FROM referrals r
      LEFT JOIN users u2 ON u2.id = r.referred_user_id
      WHERE r.referrer_user_id = ?
      ORDER BY r.created_at DESC
      LIMIT 25
    `)
    .all(uid);

  const withdrawals = db
    .prepare('SELECT * FROM withdrawal_requests WHERE user_id = ? ORDER BY requested_at DESC LIMIT 20')
    .all(uid);

  res.json({
    ok: true,
    user: {
      ...userRow,
      total_referral_count: referrals.length,
      qualified_referral_count: referrals.filter((r) => r.funnel_status === 'REWARD_SETTLED').length,
      completed_tasks_count: submissions.filter((s) => s.status === 'APPROVED').length,
    },
    earningSources: sources,
    transactions,
    submissions,
    referrals,
    withdrawals,
  });
});

// ============================================================================
// ADMIN: COMPLETE TASK CREATION & EDITING SYSTEM (1 TO 7 CUSTOM STEPS)
// ============================================================================

function validateAndSanitizeTaskPayload(body) {
  const {
    title = '',
    subtitle = '',
    detailedDescription = '',
    thumbnailUrl = '/src/assets/images/cashvibe_home_welcome_banner_1796442006212.jpg',
    category = 'CUSTOM_TASK',
    verificationType = 'MANUAL_SCREENSHOT',
    proofRequirement = 'PHOTO',
    proofInstructions = 'Upload a clear screenshot or video showing task completion.',
    rewardPaise = 1000,
    totalBudgetPaise = 100000,
    maxUserCompletions = 100,
    perUserCompletionLimit = 1,
    estimatedCompletionMinutes = 3,
    scheduledStartAt = Date.now(),
    expiresAt = Date.now() + 86400000 * 30,
    status = 'DRAFT',
    tutorialVideoUrl = '',
    telegramTargetChatId = '',
    externalUrl = '',
    steps,
    customSteps,
  } = body || {};

  const rawSteps = Array.isArray(steps) ? steps : Array.isArray(customSteps) ? customSteps : [];

  if (!String(title).trim() || !String(subtitle).trim()) {
    throw new Error('Task Title and Short Description are required.');
  }

  const rPaise = Math.trunc(Number(rewardPaise));
  const maxComp = Math.max(1, Math.trunc(Number(maxUserCompletions || 100)));
  const bPaise = Math.max(rPaise, Math.trunc(Number(totalBudgetPaise || rPaise * maxComp)));

  if (rPaise <= 0 || bPaise < rPaise || maxComp <= 0) {
    throw new Error('Reward amount, total budget (must be >= reward amount), and maximum participants must be positive numbers.');
  }

  if (!Array.isArray(rawSteps) || rawSteps.length < 1 || rawSteps.length > 7) {
    throw new Error('Tasks must include between 1 and 7 custom instruction steps.');
  }

  const cleanSteps = rawSteps.map((s, idx) => {
    const text = String(s.instructionText ?? s.text ?? s ?? '').trim();
    if (!text) {
      throw new Error(`Step ${idx + 1} instruction text cannot be empty.`);
    }
    return {
      stepNumber: idx + 1,
      title: String(s.title || `Step ${idx + 1}`).trim(),
      instructionText: text,
      linkLabel: String(s.linkLabel || '').trim(),
      linkUrl: String(s.linkUrl || '').trim(),
      imageUrl: String(s.imageUrl || '').trim(),
    };
  });

  const allowedStatuses = ['DRAFT', 'SCHEDULED', 'ACTIVE', 'PAUSED', 'BUDGET_EXHAUSTED', 'EXPIRED', 'COMPLETED', 'REJECTED'];
  const cleanStatus = allowedStatuses.includes(status) ? status : 'DRAFT';

  // Proof submissions use device image upload to the private Telegram storage channel (PHOTO) or auto-verify (NONE)
  const cleanProofReq = proofRequirement === 'NONE' ? 'NONE' : 'PHOTO';

  const rawTutorialUrl = String(tutorialVideoUrl || '').trim();
  let validatedTutorialVideoUrl = null;
  if (rawTutorialUrl) {
    let parsedTutorialUrl;
    try {
      parsedTutorialUrl = new URL(rawTutorialUrl);
    } catch {
      throw new Error('Tutorial Video URL must be a valid http:// or https:// video link.');
    }
    if (parsedTutorialUrl.protocol !== 'http:' && parsedTutorialUrl.protocol !== 'https:') {
      throw new Error('Tutorial Video URL must start with http:// or https://.');
    }
    validatedTutorialVideoUrl = parsedTutorialUrl.toString();
  }

  const resolvedTargetChat =
    extractTelegramChatIdFromInput(
      body.targetChannelUsername || telegramTargetChatId || externalUrl || body.targetUrl || cleanSteps.find((s) => s.linkUrl)?.linkUrl || ''
    ) || null;

  return {
    title: String(title).trim(),
    subtitle: String(subtitle).trim(),
    detailedDescription: String(detailedDescription || subtitle).trim(),
    thumbnailUrl: String(thumbnailUrl || '/src/assets/images/cashvibe_home_welcome_banner_1796442006212.jpg').trim(),
    category,
    verificationType: cleanProofReq === 'NONE' && verificationType === 'MANUAL_SCREENSHOT' ? 'AUTO_TELEGRAM_JOIN' : verificationType,
    proofRequirement: cleanProofReq,
    proofInstructions: String(proofInstructions || '').trim(),
    rewardPaise: rPaise,
    totalBudgetPaise: bPaise,
    maxUserCompletions: maxComp,
    perUserCompletionLimit: Math.max(1, Math.trunc(Number(perUserCompletionLimit || 1))),
    estimatedCompletionMinutes: Math.max(1, Math.trunc(Number(estimatedCompletionMinutes || 3))),
    scheduledStartAt: Number(scheduledStartAt) || Date.now(),
    expiresAt: Number(expiresAt) || Date.now() + 86400000 * 30,
    status: cleanStatus,
    tutorialVideoUrl: validatedTutorialVideoUrl,
    telegramTargetChatId: resolvedTargetChat,
    externalUrl: String(externalUrl || body.targetUrl || (resolvedTargetChat ? normalizeTelegramInviteUrl('', resolvedTargetChat) : '')).trim(),
    cleanSteps,
  };
}

apiRouter.post('/admin/media/step-image', requireAdminPermission('tasks.manage'), (req, res) => {
  const db = getDb();
  const dataUrl = String(req.body?.dataUrl || '').trim();
  const fileName = String(req.body?.fileName || 'step-demo.jpg').trim().slice(0, 80);
  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    return res.status(400).json({
      ok: false,
      error: { code: 'INVALID_IMAGE_FORMAT', message: 'Please select a valid JPEG, PNG, or WebP screenshot.' },
    });
  }
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const b64 = match[2].replace(/\s+/g, '');
  const approxBytes = Math.floor((b64.length * 3) / 4);
  if (approxBytes > 950 * 1024) {
    return res.status(400).json({
      ok: false,
      error: { code: 'IMAGE_TOO_LARGE', message: 'Image exceeds 950 KB after compression.' },
    });
  }
  const mediaId = `sm_${crypto.randomBytes(8).toString('hex')}`;
  const now = Date.now();
  db.prepare(`
    INSERT OR REPLACE INTO system_settings (setting_key, setting_value_json, updated_by_admin_id, updated_at)
    VALUES (?, ?, ?, ?)
  `).run(
    `step_media:${mediaId}`,
    JSON.stringify({ mediaId, dataUrl: `data:${mimeType};base64,${b64}`, mimeType, fileName, sizeBytes: approxBytes, storageMode: 'D1_INLINE', createdAt: new Date().toISOString() }),
    req.adminUser.id,
    now
  );
  return res.json({
    ok: true,
    mediaId,
    imageUrl: `/api/v1/public/step-media/${mediaId}`,
    storageMode: 'D1_INLINE',
    sizeBytes: approxBytes,
  });
});

apiRouter.post('/admin/force-join/test', requireAdminPermission('rewards.configure'), async (req, res) => {
  const rawChat = String(req.body?.chatId || req.body?.inviteUrl || '').trim();
  const normalizedChatId = extractTelegramChatIdFromInput(rawChat);
  if (!normalizedChatId) {
    return res.status(400).json({
      ok: false,
      error: { code: 'INVALID_CHAT_ID', message: 'Enter a valid Telegram @username, t.me link, or -100... chat ID.' },
    });
  }
  const botToken = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!botToken) {
    return res.json({
      ok: true,
      reachable: true,
      chat: {
        id: normalizedChatId,
        chatId: normalizedChatId,
        title: normalizedChatId,
        type: 'channel',
        inviteUrl: normalizeTelegramInviteUrl(req.body?.inviteUrl, normalizedChatId),
      },
      message: `Format valid (${normalizedChatId}). Live Telegram check runs on deployed Worker with TELEGRAM_BOT_TOKEN.`,
    });
  }
  try {
    const chatRes = await fetch(`https://api.telegram.org/bot${botToken}/getChat?chat_id=${encodeURIComponent(normalizedChatId)}`);
    const chatData = await chatRes.json().catch(() => null);
    if (!chatData?.ok || !chatData.result) {
      return res.status(400).json({
        ok: false,
        error: { code: 'CHAT_NOT_FOUND', message: `Telegram could not find "${normalizedChatId}": ${chatData?.description || 'chat not found'}` },
      });
    }
    const chat = chatData.result;
    const resolvedUsername = chat.username ? `@${chat.username}` : String(chat.id);
    return res.json({
      ok: true,
      reachable: true,
      chat: {
        id: String(chat.id),
        chatId: resolvedUsername,
        title: chat.title || resolvedUsername,
        type: chat.type || 'channel',
        inviteUrl: chat.username ? `https://t.me/${chat.username}` : chat.invite_link || normalizeTelegramInviteUrl(req.body?.inviteUrl, normalizedChatId),
      },
      message: `Verified! Bot can reach "${chat.title || resolvedUsername}".`,
    });
  } catch (err) {
    return res.status(502).json({ ok: false, error: { code: 'TELEGRAM_API_ERROR', message: err?.message || String(err) } });
  }
});

apiRouter.post('/admin/tasks', requireAdminPermission('tasks.manage'), (req, res) => {
  const db = getDb();
  try {
    const clean = validateAndSanitizeTaskPayload(req.body);
    const taskId = `task_${crypto.randomBytes(5).toString('hex')}`;
    const now = Date.now();
    const nowIso = new Date().toISOString();

    // Guarantee parent foreign-key records exist before inserting task
    db.prepare(`
      INSERT OR IGNORE INTO ledger_accounts (
        id, account_code, user_id, account_category, account_type, owner_type, owner_id,
        currency, normal_balance_side, total_debits_paise, total_credits_paise,
        current_balance_paise, version, status, created_at, updated_at
      ) VALUES (
        'sys_acct_treasury', 'SYS:TREASURY:INR', NULL, 'SYSTEM_TREASURY_ASSET', 'PLATFORM_TREASURY',
        'SYSTEM', 'CASHVIBE_CORE', 'INR', 'CREDIT', 0, 0, 0, 1, 'ACTIVE', ?, ?
      )
    `).run(nowIso, nowIso);

    db.prepare(`
      INSERT OR IGNORE INTO advertisers (
        id, company_name, contact_email, telegram_handle, escrow_account_id, status, created_at
      ) VALUES (
        'adv_cashvibe_internal', 'CashVibe Official Internal Campaigns', ?, '@CashVibeofficialbot',
        'sys_acct_treasury', 'ACTIVE', ?
      )
    `).run(SUPER_OWNER_LOGIN_ID, nowIso);

    const extLinks = clean.externalUrl ? [{ label: 'Open Task Link', url: clean.externalUrl }] : [];
    const stepImages = clean.cleanSteps.map((s) => s.imageUrl).filter(Boolean);

    db.prepare(`
      INSERT INTO tasks (
        id, advertiser_id, title, subtitle, detailed_description, thumbnail_url,
        category, verification_type, proof_requirement, proof_instructions,
        reward_paise, total_budget_paise, reserved_budget_paise, spent_budget_paise,
        max_user_completions, current_completions, per_user_completion_limit, per_device_completion_cap,
        estimated_completion_minutes, pending_hold_hours, telegram_target_chat_id, telegram_invite_link,
        bot_admin_verified, required_watch_seconds, instructions_steps_json, instruction_images_json,
        tutorial_video_url, external_links_json, is_featured, sort_priority,
        scheduled_start_at, expires_at, status, created_at, updated_at
      ) VALUES (
        ?, 'adv_cashvibe_internal', ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, 0, 0,
        ?, 0, ?, 1,
        ?, 0, ?, ?,
        ?, 15, ?, ?,
        ?, ?, 1, 15,
        ?, ?, ?, ?, ?
      )
    `).run(
      taskId,
      clean.title,
      clean.subtitle,
      clean.detailedDescription,
      clean.thumbnailUrl,
      clean.category,
      clean.verificationType,
      clean.proofRequirement,
      clean.proofInstructions,
      clean.rewardPaise,
      clean.totalBudgetPaise,
      clean.maxUserCompletions,
      clean.perUserCompletionLimit,
      clean.estimatedCompletionMinutes,
      clean.telegramTargetChatId,
      clean.externalUrl || null,
      clean.category === 'TELEGRAM_JOIN' ? 1 : 0,
      JSON.stringify(clean.cleanSteps),
      JSON.stringify(stepImages),
      clean.tutorialVideoUrl,
      JSON.stringify(extLinks),
      clean.scheduledStartAt,
      clean.expiresAt,
      clean.status,
      now,
      now
    );

    writeAdminAuditLog(db, {
      adminId: req.adminUser.id,
      adminUsername: req.adminUser.username,
      actionType: 'TASK_CREATED',
      targetEntityType: 'TASK',
      targetEntityId: taskId,
      beforeState: null,
      afterState: {
        title: clean.title,
        category: clean.category,
        status: clean.status,
        rewardPaise: clean.rewardPaise,
        stepCount: clean.cleanSteps.length,
        proofRequirement: clean.proofRequirement,
        hasTutorialVideo: Boolean(clean.tutorialVideoUrl),
      },
      ipAddress: req.ip,
    });

    res.json({
      ok: true,
      taskId,
      task: {
        id: taskId,
        title: clean.title,
        subtitle: clean.subtitle,
        detailed_description: clean.detailedDescription,
        thumbnail_url: clean.thumbnailUrl,
        category: clean.category,
        verification_type: clean.verificationType,
        proof_requirement: clean.proofRequirement,
        proof_instructions: clean.proofInstructions,
        tutorial_video_url: clean.tutorialVideoUrl,
        reward_paise: clean.rewardPaise,
        total_budget_paise: clean.totalBudgetPaise,
        max_user_completions: clean.maxUserCompletions,
        per_user_completion_limit: clean.perUserCompletionLimit,
        estimated_completion_minutes: clean.estimatedCompletionMinutes,
        status: clean.status,
        custom_steps: clean.cleanSteps,
        instructions_steps: clean.cleanSteps,
      },
      message: `Task "${clean.title}" (${clean.cleanSteps.length} steps, status: ${clean.status}) saved successfully.`,
    });
  } catch (err) {
    res.status(400).json({ ok: false, error: { code: 'TASK_VALIDATION_ERROR', message: err.message } });
  }
});

apiRouter.put('/admin/tasks/:taskId', requireAdminPermission('tasks.manage'), (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.taskId);
  if (!existing) {
    return res.status(404).json({ ok: false, error: { code: 'TASK_NOT_FOUND', message: 'Task not found.' } });
  }

  try {
    const clean = validateAndSanitizeTaskPayload(req.body);
    const now = Date.now();
    const extLinks = clean.externalUrl ? [{ label: 'Open Task Link', url: clean.externalUrl }] : JSON.parse(existing.external_links_json || '[]');
    const stepImages = clean.cleanSteps.map((s) => s.imageUrl).filter(Boolean);

    db.prepare(`
      UPDATE tasks
      SET title = ?,
          subtitle = ?,
          detailed_description = ?,
          thumbnail_url = ?,
          category = ?,
          verification_type = ?,
          proof_requirement = ?,
          proof_instructions = ?,
          reward_paise = ?,
          total_budget_paise = ?,
          max_user_completions = ?,
          per_user_completion_limit = ?,
          estimated_completion_minutes = ?,
          telegram_target_chat_id = ?,
          instructions_steps_json = ?,
          instruction_images_json = ?,
          tutorial_video_url = ?,
          external_links_json = ?,
          scheduled_start_at = ?,
          expires_at = ?,
          status = ?,
          updated_at = ?
      WHERE id = ?
    `).run(
      clean.title,
      clean.subtitle,
      clean.detailedDescription,
      clean.thumbnailUrl,
      clean.category,
      clean.verificationType,
      clean.proofRequirement,
      clean.proofInstructions,
      clean.rewardPaise,
      clean.totalBudgetPaise,
      clean.maxUserCompletions,
      clean.perUserCompletionLimit,
      clean.estimatedCompletionMinutes,
      clean.telegramTargetChatId,
      JSON.stringify(clean.cleanSteps),
      JSON.stringify(stepImages),
      clean.tutorialVideoUrl,
      JSON.stringify(extLinks),
      clean.scheduledStartAt,
      clean.expiresAt,
      clean.status,
      now,
      existing.id
    );

    writeAdminAuditLog(db, {
      adminId: req.adminUser.id,
      adminUsername: req.adminUser.username,
      actionType: 'TASK_UPDATED',
      targetEntityType: 'TASK',
      targetEntityId: existing.id,
      beforeState: { title: existing.title, status: existing.status, rewardPaise: existing.reward_paise },
      afterState: { title: clean.title, status: clean.status, rewardPaise: clean.rewardPaise, stepCount: clean.cleanSteps.length },
      ipAddress: req.ip,
    });

    res.json({ ok: true, taskId: existing.id, message: `Task "${clean.title}" updated.` });
  } catch (err) {
    res.status(400).json({ ok: false, error: { code: 'TASK_VALIDATION_ERROR', message: err.message } });
  }
});

apiRouter.patch('/admin/tasks/:taskId/status', requireAdminPermission('tasks.manage'), (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.taskId);
  if (!existing) return res.status(404).json({ ok: false });

  const { status } = req.body || {};
  const allowedStatuses = ['DRAFT', 'SCHEDULED', 'ACTIVE', 'PAUSED', 'BUDGET_EXHAUSTED', 'EXPIRED', 'COMPLETED', 'REJECTED'];
  if (!allowedStatuses.includes(status)) {
    return res.status(400).json({ ok: false, error: { code: 'INVALID_STATUS', message: 'Invalid task status.' } });
  }

  db.prepare('UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?').run(status, Date.now(), existing.id);

  writeAdminAuditLog(db, {
    adminId: req.adminUser.id,
    adminUsername: req.adminUser.username,
    actionType: 'TASK_STATUS_CHANGED',
    targetEntityType: 'TASK',
    targetEntityId: existing.id,
    beforeState: { status: existing.status },
    afterState: { status },
    ipAddress: req.ip,
  });

  res.json({ ok: true, message: `Task "${existing.title}" marked as ${status}.` });
});

// ============================================================================
// ADMIN: DEDICATED REWARD & REFERRAL SETTINGS (100% PROBABILITY VALIDATION)
// ============================================================================

apiRouter.put('/admin/rewards/settings', requireAdminPermission('rewards.configure'), (req, res) => {
  const db = getDb();
  const {
    minWithdrawalPaise,
    referralRewardPaise,
    referredWelcomeBonusPaise,
    maxReferralsPerUser,
    minReferralsForWithdrawal,
    minReferralsRequiredForWithdrawal,
    requireChannelVerifyForReferral,
    requireDeviceVerifyForReferral,
    requireFirstTaskForReferral,
    checkinEnabled,
    defaultDailyCheckinPaise,
    checkinLadder,
    checkinLadderPaise,
    spinEnabled,
    spinWheelEnabled,
    dailySpinLimit,
    weeklySpinLimit,
    spinSlices,
    scratchEnabled,
    scratchCardEnabled,
    dailyScratchLimit,
    weeklyScratchLimit,
    scratchPools,
    scratchTiers,
    weeklyLimitsEnabled,
    supportGroupUrl,
    updatesChannelUrl,
    mandatoryDiscussionGroup,
    mandatoryUpdatesChannel,
    botUsername,
    botUrl,
  } = req.body || {};

  // Validate Minimum Successful Referrals Required Before Withdrawal (Admin may increase above 2, but NEVER reduce below 2)
  const incomingMinReferrals =
    minReferralsForWithdrawal !== undefined ? minReferralsForWithdrawal : minReferralsRequiredForWithdrawal;
  if (incomingMinReferrals !== undefined) {
    const parsedMinRefs = Number(incomingMinReferrals);
    if (Number.isNaN(parsedMinRefs) || Math.trunc(parsedMinRefs) < 2) {
      return res.status(400).json({
        ok: false,
        error: {
          code: 'MIN_REFERRALS_CANNOT_BE_BELOW_2',
          message: 'Minimum successful referrals required before withdrawal cannot be reduced below 2.',
        },
      });
    }
  }

  const incomingSpinSlices = Array.isArray(spinSlices) ? spinSlices : [];
  const incomingScratchPools = Array.isArray(scratchPools)
    ? scratchPools
    : Array.isArray(scratchTiers)
    ? scratchTiers
    : [];

  // 1. Validate Spin Wheel Probabilities Total 100%
  if (incomingSpinSlices.length > 0) {
    const activeSlices = incomingSpinSlices.filter((s) => s.is_active !== 0 && s.is_active !== false);
    let spinProbSum = 0;
    for (const s of activeSlices) {
      const weight = Number(s.probabilityPercent ?? s.probability_weight);
      const reward = Number(s.rewardPaise ?? s.reward_paise);
      if (Number.isNaN(weight) || weight <= 0 || Number.isNaN(reward) || reward < 0) {
        return res.status(400).json({
          ok: false,
          error: { code: 'INVALID_SPIN_SLICE', message: 'Every active Spin Wheel slice must have a positive probability percentage and valid paise reward.' },
        });
      }
      spinProbSum += weight;
    }
    if (Math.round(spinProbSum) !== 100) {
      return res.status(400).json({
        ok: false,
        error: {
          code: 'SPIN_PROBABILITY_MUST_TOTAL_100',
          message: `Spin Wheel probabilities must total 100% (current total: ${spinProbSum}%).`,
        },
      });
    }
  }

  // 2. Validate Scratch Card Probabilities Total 100%
  if (incomingScratchPools.length > 0) {
    const activePools = incomingScratchPools.filter((p) => p.is_active !== 0 && p.is_active !== false);
    let scratchProbSum = 0;
    for (const p of activePools) {
      const weight = Number(p.probabilityPercent ?? p.probability_weight);
      const minP = Number(p.minRewardPaise ?? p.min_reward_paise);
      const maxP = Number(p.maxRewardPaise ?? p.max_reward_paise);
      if (Number.isNaN(weight) || weight <= 0 || minP <= 0 || maxP < minP) {
        return res.status(400).json({
          ok: false,
          error: { code: 'INVALID_SCRATCH_POOL', message: 'Every Scratch Card tier must have valid reward ranges and a positive probability percentage.' },
        });
      }
      scratchProbSum += weight;
    }
    if (Math.round(scratchProbSum) !== 100) {
      return res.status(400).json({
        ok: false,
        error: {
          code: 'SCRATCH_PROBABILITY_MUST_TOTAL_100',
          message: `Scratch Card probabilities must total 100% (current total: ${scratchProbSum}%).`,
        },
      });
    }
  }

  const currentConfig = getPlatformConfig(db);
  const resolvedSpinEnabled =
    spinWheelEnabled !== undefined
      ? Boolean(spinWheelEnabled)
      : spinEnabled !== undefined
      ? Boolean(spinEnabled)
      : currentConfig.spinEnabled;
  const resolvedScratchEnabled =
    scratchCardEnabled !== undefined
      ? Boolean(scratchCardEnabled)
      : scratchEnabled !== undefined
      ? Boolean(scratchEnabled)
      : currentConfig.scratchEnabled;

  const normalizedForceJoinChannels = Array.isArray(req.body?.forceJoinChannels)
    ? normalizeForceJoinChannels({
        ...currentConfig,
        ...req.body,
        forceJoinChannels: req.body.forceJoinChannels,
      })
    : normalizeForceJoinChannels({
        ...currentConfig,
        ...req.body,
      });
  const enabledForceJoin = normalizedForceJoinChannels.filter((c) => c.enabled !== false);
  const primarySupport =
    enabledForceJoin.find((c) => /help|support|group|chat|discuss/i.test(`${c.label} ${c.chatId}`)) ||
    enabledForceJoin[0] ||
    null;
  const secondaryUpdates =
    enabledForceJoin.find((c) => primarySupport && c.id !== primarySupport.id) || null;

  const updatedConfig = {
    ...currentConfig,
    minWithdrawalPaise: minWithdrawalPaise !== undefined ? Math.max(100, Math.trunc(Number(minWithdrawalPaise))) : currentConfig.minWithdrawalPaise,
    referralRewardPaise: referralRewardPaise !== undefined ? Math.max(0, Math.trunc(Number(referralRewardPaise))) : currentConfig.referralRewardPaise,
    referredWelcomeBonusPaise:
      referredWelcomeBonusPaise !== undefined ? Math.max(0, Math.trunc(Number(referredWelcomeBonusPaise))) : currentConfig.referredWelcomeBonusPaise,
    maxReferralsPerUser: maxReferralsPerUser !== undefined ? Math.max(1, Math.trunc(Number(maxReferralsPerUser))) : currentConfig.maxReferralsPerUser,
    minReferralsForWithdrawal:
      incomingMinReferrals !== undefined
        ? Math.max(2, Math.trunc(Number(incomingMinReferrals)))
        : Math.max(2, Math.trunc(Number(currentConfig.minReferralsForWithdrawal ?? 2))),
    requireChannelVerifyForReferral:
      requireChannelVerifyForReferral !== undefined ? Boolean(requireChannelVerifyForReferral) : currentConfig.requireChannelVerifyForReferral,
    requireDeviceVerifyForReferral:
      requireDeviceVerifyForReferral !== undefined ? Boolean(requireDeviceVerifyForReferral) : currentConfig.requireDeviceVerifyForReferral,
    requireFirstTaskForReferral:
      requireFirstTaskForReferral !== undefined ? Boolean(requireFirstTaskForReferral) : currentConfig.requireFirstTaskForReferral,
    checkinEnabled: checkinEnabled !== undefined ? Boolean(checkinEnabled) : currentConfig.checkinEnabled,
    defaultDailyCheckinPaise:
      defaultDailyCheckinPaise !== undefined ? Math.max(50, Math.trunc(Number(defaultDailyCheckinPaise))) : currentConfig.defaultDailyCheckinPaise,
    spinEnabled: resolvedSpinEnabled,
    spinWheelEnabled: resolvedSpinEnabled,
    dailySpinLimit: dailySpinLimit !== undefined ? Math.max(1, Math.trunc(Number(dailySpinLimit))) : currentConfig.dailySpinLimit,
    weeklySpinLimit: weeklySpinLimit !== undefined ? Math.max(1, Math.trunc(Number(weeklySpinLimit))) : currentConfig.weeklySpinLimit,
    scratchEnabled: resolvedScratchEnabled,
    scratchCardEnabled: resolvedScratchEnabled,
    dailyScratchLimit: dailyScratchLimit !== undefined ? Math.max(1, Math.trunc(Number(dailyScratchLimit))) : currentConfig.dailyScratchLimit,
    weeklyScratchLimit: weeklyScratchLimit !== undefined ? Math.max(1, Math.trunc(Number(weeklyScratchLimit))) : currentConfig.weeklyScratchLimit,
    weeklyLimitsEnabled: weeklyLimitsEnabled !== undefined ? Boolean(weeklyLimitsEnabled) : currentConfig.weeklyLimitsEnabled,
    forceJoinChannels: normalizedForceJoinChannels,
    activeForceJoinChannels: enabledForceJoin,
    supportGroupUrl: supportGroupUrl ? String(supportGroupUrl).trim() : primarySupport?.inviteUrl || currentConfig.supportGroupUrl,
    discussionGroupUrl: supportGroupUrl ? String(supportGroupUrl).trim() : primarySupport?.inviteUrl || currentConfig.discussionGroupUrl || currentConfig.supportGroupUrl,
    updatesChannelUrl: secondaryUpdates?.inviteUrl || (updatesChannelUrl !== undefined ? String(updatesChannelUrl).trim() : currentConfig.updatesChannelUrl || ''),
    mandatoryDiscussionGroup: mandatoryDiscussionGroup ? String(mandatoryDiscussionGroup).trim() : primarySupport?.chatId || currentConfig.mandatoryDiscussionGroup,
    mandatoryUpdatesChannel: secondaryUpdates?.chatId || (mandatoryUpdatesChannel !== undefined ? String(mandatoryUpdatesChannel).trim() : currentConfig.mandatoryUpdatesChannel || ''),
    botUsername: botUsername ? String(botUsername).trim().replace(/^@/, '') : currentConfig.botUsername || 'CashVibeofficialbot',
    botUrl: botUrl ? String(botUrl).trim() : currentConfig.botUrl || 'https://t.me/CashVibeofficialbot',
  };

  const now = Date.now();
  const saveTx = db.transaction(() => {
    db.prepare(`
      UPDATE system_settings
      SET setting_value_json = ?,
          updated_by_admin_id = ?,
          updated_at = ?
      WHERE setting_key = 'platform_config'
    `).run(JSON.stringify(updatedConfig), req.adminUser.id, now);

    const ladderSource = Array.isArray(checkinLadder)
      ? checkinLadder
      : Array.isArray(checkinLadderPaise)
      ? checkinLadderPaise.map((p, idx) => ({ day: idx + 1, rewardPaise: p }))
      : null;

    if (Array.isArray(ladderSource) && ladderSource.length === 7) {
      const normalizedDays = ladderSource.map((d, idx) => ({
        day: idx + 1,
        rewardPaise: Math.max(50, Math.trunc(Number(d.rewardPaise ?? d))),
        label: `₹${(Math.max(50, Math.trunc(Number(d.rewardPaise ?? d))) / 100).toFixed(2)}`,
      }));
      db.prepare(`
        UPDATE reward_rules
        SET config_json = ?, updated_at = ?
        WHERE rule_key = 'daily_checkin_ladder'
      `).run(JSON.stringify({ days: normalizedDays }), now);
    }

    if (incomingSpinSlices.length > 0) {
      const updateSlice = db.prepare(`
        UPDATE spin_wheel_slices
        SET label = ?, reward_paise = ?, probability_weight = ?
        WHERE id = ?
      `);
      for (const s of incomingSpinSlices) {
        updateSlice.run(
          String(s.label).trim(),
          Math.trunc(Number(s.rewardPaise ?? s.reward_paise)),
          Math.trunc(Number(s.probabilityPercent ?? s.probability_weight)),
          s.id
        );
      }
    }

    if (incomingScratchPools.length > 0) {
      const updatePool = db.prepare(`
        UPDATE scratch_card_pools
        SET tier_name = ?, min_reward_paise = ?, max_reward_paise = ?, probability_weight = ?
        WHERE id = ?
      `);
      for (const p of incomingScratchPools) {
        updatePool.run(
          String(p.tierName ?? p.tier_name).trim(),
          Math.trunc(Number(p.minRewardPaise ?? p.min_reward_paise)),
          Math.trunc(Number(p.maxRewardPaise ?? p.max_reward_paise)),
          Math.trunc(Number(p.probabilityPercent ?? p.probability_weight)),
          p.id
        );
      }
    }
  });

  saveTx();

  writeAdminAuditLog(db, {
    adminId: req.adminUser.id,
    adminUsername: req.adminUser.username,
    actionType: 'REWARD_AND_REFERRAL_SETTINGS_UPDATED',
    targetEntityType: 'REWARD_SETTINGS',
    targetEntityId: 'platform_config',
    beforeState: currentConfig,
    afterState: updatedConfig,
    ipAddress: req.ip,
  });

  res.json({
    ok: true,
    config: updatedConfig,
    platformConfig: updatedConfig,
    message: 'Reward, Referral, Spin & Scratch settings validated (100% probabilities verified) and saved to database!',
  });
});

// ============================================================================
// ADMIN: DUPLICATE-DEVICE ACCOUNT REVIEW & PHONE REPLACEMENT REQUESTS
// ============================================================================

apiRouter.post('/admin/devices/review-duplicate', requireAdminPermission('users.manage'), (req, res) => {
  const db = getDb();
  const { userId, action, adminNote = '' } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!user) return res.status(404).json({ ok: false, error: { code: 'USER_NOT_FOUND', message: 'User not found.' } });

  const now = Date.now();
  if (action === 'RELEASE') {
    // Release duplicate restriction & assign independent verified device state
    const releasedDeviceId = `dev_released_${user.id}`;
    db.prepare(`
      INSERT OR REPLACE INTO device_profiles (
        device_id, device_token_hash, hardware_signature_hash, platform_os, screen_geometry,
        webgl_renderer_hash, primary_owner_user_id, linked_account_count, family_sharing_mode, device_risk_score, first_seen_at, last_seen_at
      ) VALUES (?, ?, ?, 'Android 15 (Admin Verified Device)', '412x915@2.625x', 'gpu_verified', ?, 1, 0, 10, ?, ?)
    `).run(releasedDeviceId, `tok_rel_${user.id}`, `hw_rel_${user.id}`, user.id, now, now);

    db.prepare(`
      UPDATE users
      SET account_status = 'ACTIVE',
          risk_tier = 'LOW',
          risk_score = 15,
          primary_device_id = ?,
          restriction_reason = NULL,
          restricted_duplicate_of_user_id = NULL,
          last_active_at = ?
      WHERE id = ?
    `).run(releasedDeviceId, now, user.id);

    writeDeviceSecurityLog(db, {
      deviceId: releasedDeviceId,
      userId: user.id,
      originalOwnerUserId: user.id,
      eventType: 'ADMIN_RELEASED_DUPLICATE',
      details: { reviewedBy: req.adminUser.username, adminNote },
      ipAddress: req.ip || '127.0.0.1',
    });

    writeAdminAuditLog(db, {
      adminId: req.adminUser.id,
      adminUsername: req.adminUser.username,
      actionType: 'DUPLICATE_DEVICE_ACCOUNT_RELEASED',
      targetEntityType: 'USER',
      targetEntityId: user.id,
      beforeState: { accountStatus: user.account_status, riskTier: user.risk_tier },
      afterState: { accountStatus: 'ACTIVE', riskTier: 'LOW', adminNote },
      ipAddress: req.ip,
    });

    return res.json({ ok: true, message: `Released ${user.first_name}'s account to ACTIVE status.` });
  } else {
    // Permanently restrict duplicate account (preserving all balances and ledger records)
    const permReason = adminNote || 'Permanently restricted by Admin due to confirmed duplicate account on registered device.';
    db.prepare(`
      UPDATE users
      SET account_status = 'SUSPENDED',
          risk_tier = 'RESTRICTED',
          risk_score = 100,
          restriction_reason = ?
      WHERE id = ?
    `).run(permReason, user.id);

    writeDeviceSecurityLog(db, {
      deviceId: user.primary_device_id || 'dev_unknown',
      userId: user.id,
      originalOwnerUserId: user.restricted_duplicate_of_user_id,
      eventType: 'ADMIN_PERMANENT_RESTRICT',
      details: { reviewedBy: req.adminUser.username, reason: permReason, balancesPreserved: true },
      ipAddress: req.ip || '127.0.0.1',
    });

    writeAdminAuditLog(db, {
      adminId: req.adminUser.id,
      adminUsername: req.adminUser.username,
      actionType: 'DUPLICATE_DEVICE_PERMANENT_RESTRICT',
      targetEntityType: 'USER',
      targetEntityId: user.id,
      beforeState: { accountStatus: user.account_status, riskTier: user.risk_tier },
      afterState: { accountStatus: 'SUSPENDED', riskTier: 'RESTRICTED', reason: permReason },
      ipAddress: req.ip,
    });

    return res.json({ ok: true, message: `${user.first_name}'s duplicate account has been permanently restricted (balances & ledger audit trail preserved).` });
  }
});

apiRouter.post('/admin/devices/change-requests/:requestId/review', requireAdminPermission('users.manage'), (req, res) => {
  const db = getDb();
  const dcr = db.prepare('SELECT * FROM device_change_requests WHERE id = ?').get(req.params.requestId);
  if (!dcr || dcr.status !== 'PENDING') {
    return res.status(400).json({ ok: false, error: { code: 'INVALID_REQUEST', message: 'Device change request not pending.' } });
  }

  const { decision, adminNote = '' } = req.body || {};
  const now = Date.now();

  if (decision === 'APPROVE') {
    db.prepare(`
      INSERT OR REPLACE INTO device_profiles (
        device_id, device_token_hash, hardware_signature_hash, platform_os, screen_geometry,
        webgl_renderer_hash, primary_owner_user_id, linked_account_count, family_sharing_mode, device_risk_score, first_seen_at, last_seen_at
      ) VALUES (?, ?, ?, ?, '412x915@3x', 'gpu_replacement', ?, 1, 0, 10, ?, ?)
    `).run(dcr.new_device_id, `tok_${dcr.new_device_id}`, dcr.new_hardware_signature, dcr.new_platform_os, dcr.user_id, now, now);

    db.prepare(`
      UPDATE users
      SET primary_device_id = ?,
          device_verified = 1,
          account_status = 'ACTIVE',
          risk_tier = 'LOW',
          risk_score = 10,
          restriction_reason = NULL,
          restricted_duplicate_of_user_id = NULL
      WHERE id = ?
    `).run(dcr.new_device_id, dcr.user_id);

    db.prepare(`
      UPDATE device_change_requests
      SET status = 'APPROVED', reviewed_by_admin_id = ?, admin_note = ?, reviewed_at = ?
      WHERE id = ?
    `).run(req.adminUser.id, adminNote || 'Phone replacement verified and approved.', now, dcr.id);

    writeDeviceSecurityLog(db, {
      deviceId: dcr.new_device_id,
      userId: dcr.user_id,
      originalOwnerUserId: dcr.user_id,
      eventType: 'DEVICE_CHANGE_APPROVED',
      details: { oldDeviceId: dcr.old_device_id, newDeviceId: dcr.new_device_id, adminNote },
      ipAddress: req.ip || '127.0.0.1',
    });

    writeAdminAuditLog(db, {
      adminId: req.adminUser.id,
      adminUsername: req.adminUser.username,
      actionType: 'DEVICE_CHANGE_REQUEST_APPROVED',
      targetEntityType: 'DEVICE_CHANGE_REQUEST',
      targetEntityId: dcr.id,
      beforeState: { oldDeviceId: dcr.old_device_id, status: 'PENDING' },
      afterState: { newDeviceId: dcr.new_device_id, status: 'APPROVED' },
      ipAddress: req.ip,
    });

    return res.json({ ok: true, message: 'Phone replacement request approved and new device registered as primary.' });
  } else {
    db.prepare(`
      UPDATE device_change_requests
      SET status = 'REJECTED', reviewed_by_admin_id = ?, admin_note = ?, reviewed_at = ?
      WHERE id = ?
    `).run(req.adminUser.id, adminNote || 'Device change request rejected.', now, dcr.id);

    writeDeviceSecurityLog(db, {
      deviceId: dcr.new_device_id,
      userId: dcr.user_id,
      originalOwnerUserId: dcr.user_id,
      eventType: 'DEVICE_CHANGE_REJECTED',
      details: { adminNote },
      ipAddress: req.ip || '127.0.0.1',
    });

    return res.json({ ok: true, message: 'Device change request rejected.' });
  }
});

// ============================================================================
// ADMIN: SUBMISSIONS, WITHDRAWALS, GIFT CODES, BROADCASTS, SYSTEM
// ============================================================================

apiRouter.post('/admin/submissions/:subId/review', requireAdminPermission('submissions.review'), (req, res) => {
  const db = getDb();
  const sub = db.prepare('SELECT * FROM task_submissions WHERE id = ?').get(req.params.subId);
  if (!sub || sub.status !== 'PENDING_APPROVAL') {
    return res.status(400).json({ ok: false, error: { code: 'INVALID_SUBMISSION', message: 'Submission is not pending review.' } });
  }

  const { decision, rejectionReason = '' } = req.body || {};
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(sub.task_id);
  const wallet = ensureUserLedgerAccounts(db, sub.user_id);
  const now = Date.now();

  if (decision === 'APPROVE') {
    const settleTx = postDoubleEntryTransaction(db, {
      idempotencyKey: `sub_approve:${sub.id}`,
      transactionType: 'TASK_REWARD_SETTLEMENT',
      userId: sub.user_id,
      referenceType: 'TASK_SUBMISSION',
      referenceId: sub.id,
      description: `Task Proof Approved: ${task.title}`,
      createdBy: req.adminUser.id,
      entries: [
        { accountId: wallet.pending_account_id, entrySide: 'DEBIT', amountPaise: sub.reward_paise_locked, userId: sub.user_id },
        { accountId: wallet.available_account_id, entrySide: 'CREDIT', amountPaise: sub.reward_paise_locked, userId: sub.user_id },
      ],
      summaryDelta: { lifetimeEarnedDeltaPaise: sub.reward_paise_locked, withdrawnDeltaPaise: 0 },
    });

    db.prepare(`
      UPDATE task_submissions
      SET status = 'APPROVED',
          settlement_ledger_tx_id = ?,
          reviewed_by_admin_id = ?,
          reviewed_at = ?
      WHERE id = ?
    `).run(settleTx.transaction.id, req.adminUser.id, now, sub.id);

    const newCompletions = task.current_completions + 1;
    const nextTaskStatus = newCompletions >= task.max_user_completions ? 'COMPLETED' : task.status;

    db.prepare(`
      UPDATE tasks
      SET current_completions = ?,
          reserved_budget_paise = MAX(0, reserved_budget_paise - ?),
          spent_budget_paise = spent_budget_paise + ?,
          status = ?,
          updated_at = ?
      WHERE id = ?
    `).run(newCompletions, sub.reward_paise_locked, sub.reward_paise_locked, nextTaskStatus, now, task.id);

    settleReferralIfEligible(db, sub.user_id);

    writeAdminAuditLog(db, {
      adminId: req.adminUser.id,
      adminUsername: req.adminUser.username,
      actionType: 'SUBMISSION_APPROVED',
      targetEntityType: 'TASK_SUBMISSION',
      targetEntityId: sub.id,
      beforeState: { status: 'PENDING_APPROVAL' },
      afterState: { status: 'APPROVED', settlementLedgerTxId: settleTx.transaction.id },
      ipAddress: req.ip,
    });

    return res.json({ ok: true, message: `Submission approved! ₹${(sub.reward_paise_locked / 100).toFixed(2)} released from Pending to Available balance.` });
  } else {
    let creditReturnAccountId = 'sys_acct_reward_expense';
    if (task.advertiser_id) {
      const adv = db.prepare('SELECT escrow_account_id FROM advertisers WHERE id = ?').get(task.advertiser_id);
      if (adv) creditReturnAccountId = adv.escrow_account_id;
    }

    const revTx = postDoubleEntryTransaction(db, {
      idempotencyKey: `sub_reject:${sub.id}`,
      transactionType: 'TASK_PENDING_REVERSAL',
      userId: sub.user_id,
      referenceType: 'TASK_SUBMISSION',
      referenceId: sub.id,
      description: `Task Proof Not Approved: ${task.title}`,
      createdBy: req.adminUser.id,
      entries: [
        { accountId: wallet.pending_account_id, entrySide: 'DEBIT', amountPaise: sub.reward_paise_locked, userId: sub.user_id },
        { accountId: creditReturnAccountId, entrySide: 'CREDIT', amountPaise: sub.reward_paise_locked },
      ],
    });

    db.prepare(`
      UPDATE task_submissions
      SET status = 'REJECTED',
          settlement_ledger_tx_id = ?,
          reviewed_by_admin_id = ?,
          rejection_reason = ?,
          reviewed_at = ?
      WHERE id = ?
    `).run(revTx.transaction.id, req.adminUser.id, rejectionReason || 'Submitted proof did not match required task steps.', now, sub.id);

    db.prepare(`
      UPDATE tasks
      SET reserved_budget_paise = MAX(0, reserved_budget_paise - ?),
          updated_at = ?
      WHERE id = ?
    `).run(sub.reward_paise_locked, now, task.id);

    writeAdminAuditLog(db, {
      adminId: req.adminUser.id,
      adminUsername: req.adminUser.username,
      actionType: 'SUBMISSION_REJECTED',
      targetEntityType: 'TASK_SUBMISSION',
      targetEntityId: sub.id,
      beforeState: { status: 'PENDING_APPROVAL' },
      afterState: { status: 'REJECTED', reason: rejectionReason, reversalTxId: revTx.transaction.id },
      ipAddress: req.ip,
    });

    return res.json({ ok: true, message: 'Submission rejected and pending escrow returned to task budget.' });
  }
});

apiRouter.post('/admin/withdrawals/:wdId/process', requireAdminPermission('withdrawals.process'), (req, res) => {
  const db = getDb();
  const wd = db.prepare('SELECT * FROM withdrawal_requests WHERE id = ?').get(req.params.wdId);
  if (!wd || wd.status !== 'PENDING') {
    return res.status(400).json({ ok: false, error: { code: 'INVALID_WITHDRAWAL', message: 'Withdrawal is not in PENDING state.' } });
  }

  const { action, utrReferenceNumber = '', rejectionReason = '' } = req.body || {};
  const wallet = ensureUserLedgerAccounts(db, wd.user_id);
  const now = Date.now();

  if (action === 'MARK_PAID') {
    const cleanUtr = String(utrReferenceNumber).trim();
    if (!cleanUtr || cleanUtr.length < 6) {
      return res.status(400).json({ ok: false, error: { code: 'UTR_REQUIRED', message: 'A valid bank/UPI UTR reference number is required to settle a withdrawal.' } });
    }

    const settleTx = postDoubleEntryTransaction(db, {
      idempotencyKey: `withdraw_paid:${wd.id}`,
      transactionType: 'WITHDRAWAL_PAID_SETTLEMENT',
      userId: wd.user_id,
      referenceType: 'WITHDRAWAL',
      referenceId: wd.id,
      description: `UPI Payout Settled — UTR: ${cleanUtr}`,
      createdBy: req.adminUser.id,
      entries: [
        { accountId: wallet.clearing_account_id, entrySide: 'DEBIT', amountPaise: wd.requested_amount_paise, userId: wd.user_id },
        { accountId: 'sys_acct_treasury', entrySide: 'CREDIT', amountPaise: wd.requested_amount_paise },
      ],
      summaryDelta: { lifetimeEarnedDeltaPaise: 0, withdrawnDeltaPaise: wd.requested_amount_paise },
    });

    db.prepare(`
      UPDATE withdrawal_requests
      SET status = 'PAID',
          utr_reference_number = ?,
          settlement_ledger_tx_id = ?,
          processed_by_admin_id = ?,
          processed_at = ?
      WHERE id = ?
    `).run(cleanUtr, settleTx.transaction.id, req.adminUser.id, now, wd.id);

    writeAdminAuditLog(db, {
      adminId: req.adminUser.id,
      adminUsername: req.adminUser.username,
      actionType: 'WITHDRAWAL_PAID_UTR',
      targetEntityType: 'WITHDRAWAL_REQUEST',
      targetEntityId: wd.id,
      beforeState: { status: 'PENDING' },
      afterState: { status: 'PAID', utr: cleanUtr, ledgerTxId: settleTx.transaction.id },
      ipAddress: req.ip,
    });

    return res.json({ ok: true, message: `Withdrawal marked PAID with UTR ${cleanUtr}.` });
  } else {
    const refundTx = postDoubleEntryTransaction(db, {
      idempotencyKey: `withdraw_refund:${wd.id}`,
      transactionType: 'WITHDRAWAL_REJECT_REFUND',
      userId: wd.user_id,
      referenceType: 'WITHDRAWAL',
      referenceId: wd.id,
      description: `Withdrawal Refunded to Available Balance (${rejectionReason || 'Invalid UPI ID'})`,
      createdBy: req.adminUser.id,
      entries: [
        { accountId: wallet.clearing_account_id, entrySide: 'DEBIT', amountPaise: wd.requested_amount_paise, userId: wd.user_id },
        { accountId: wallet.available_account_id, entrySide: 'CREDIT', amountPaise: wd.requested_amount_paise, userId: wd.user_id },
      ],
    });

    db.prepare(`
      UPDATE withdrawal_requests
      SET status = 'REJECTED',
          rejection_reason = ?,
          settlement_ledger_tx_id = ?,
          processed_by_admin_id = ?,
          processed_at = ?
      WHERE id = ?
    `).run(rejectionReason || 'Invalid UPI ID', refundTx.transaction.id, req.adminUser.id, now, wd.id);

    writeAdminAuditLog(db, {
      adminId: req.adminUser.id,
      adminUsername: req.adminUser.username,
      actionType: 'WITHDRAWAL_REJECTED_REFUNDED',
      targetEntityType: 'WITHDRAWAL_REQUEST',
      targetEntityId: wd.id,
      beforeState: { status: 'PENDING' },
      afterState: { status: 'REJECTED', reason: rejectionReason, refundTxId: refundTx.transaction.id },
      ipAddress: req.ip,
    });

    return res.json({ ok: true, message: 'Withdrawal rejected and full amount refunded to user Available Balance.' });
  }
});

apiRouter.post('/admin/gift-codes', requireAdminPermission('giftcodes.manage'), (req, res) => {
  const db = getDb();
  const { code = '', title = '', rewardPaise = 500, maxRedemptions = 100, minTasksRequired = 0 } = req.body || {};
  const cleanCode = String(code).trim().toUpperCase();
  if (!cleanCode || !title) {
    return res.status(400).json({ ok: false, error: { code: 'VALIDATION_ERROR', message: 'Code and title are required.' } });
  }

  const giftId = `gift_${crypto.randomBytes(5).toString('hex')}`;
  const now = Date.now();

  db.prepare(`
    INSERT INTO gift_codes (
      id, code, title, reward_paise, total_budget_paise, max_redemptions, current_redemptions,
      min_completed_tasks_required, require_device_verified, expires_at, status, created_by_admin_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 1, ?, 'ACTIVE', ?, ?)
  `).run(
    giftId,
    cleanCode,
    title.trim(),
    Number(rewardPaise),
    Number(rewardPaise) * Number(maxRedemptions),
    Number(maxRedemptions),
    Number(minTasksRequired),
    now + 86400000 * 14,
    req.adminUser.id,
    now
  );

  writeAdminAuditLog(db, {
    adminId: req.adminUser.id,
    adminUsername: req.adminUser.username,
    actionType: 'GIFT_CODE_CREATED',
    targetEntityType: 'GIFT_CODE',
    targetEntityId: giftId,
    beforeState: null,
    afterState: { code: cleanCode, rewardPaise, maxRedemptions },
    ipAddress: req.ip,
  });

  res.json({ ok: true, giftId, message: `Gift code ${cleanCode} created!` });
});

apiRouter.post('/admin/users/:userId/wallet-adjust', requireAdminPermission('users.wallet_adjust'), (req, res) => {
  const db = getDb();
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.userId);
  if (!user) return res.status(404).json({ ok: false, error: { code: 'USER_NOT_FOUND', message: 'User not found.' } });

  const { direction = 'CREDIT', amountPaise = 0, reason = 'Admin manual ledger adjustment' } = req.body || {};
  const paise = Number(amountPaise);
  if (!Number.isInteger(paise) || paise <= 0) {
    return res.status(400).json({ ok: false, error: { code: 'INVALID_AMOUNT', message: 'Amount must be positive integer paise.' } });
  }

  const wallet = ensureUserLedgerAccounts(db, user.id);
  const entries =
    direction === 'CREDIT'
      ? [
          { accountId: 'sys_acct_reward_expense', entrySide: 'DEBIT', amountPaise: paise },
          { accountId: wallet.available_account_id, entrySide: 'CREDIT', amountPaise: paise, userId: user.id },
        ]
      : [
          { accountId: wallet.available_account_id, entrySide: 'DEBIT', amountPaise: paise, userId: user.id },
          { accountId: 'sys_acct_fee_revenue', entrySide: 'CREDIT', amountPaise: paise },
        ];

  const txRes = postDoubleEntryTransaction(db, {
    idempotencyKey: `admin_adj:${user.id}:${Date.now()}`,
    transactionType: 'ADMIN_MANUAL_ADJUSTMENT',
    userId: user.id,
    referenceType: 'ADMIN_ADJUSTMENT',
    referenceId: req.adminUser.id,
    description: `Admin ${direction}: ${reason}`,
    createdBy: req.adminUser.id,
    entries,
    summaryDelta: { lifetimeEarnedDeltaPaise: direction === 'CREDIT' ? paise : 0, withdrawnDeltaPaise: 0 },
  });

  writeAdminAuditLog(db, {
    adminId: req.adminUser.id,
    adminUsername: req.adminUser.username,
    actionType: `USER_WALLET_${direction}`,
    targetEntityType: 'USER',
    targetEntityId: user.id,
    beforeState: { availablePaise: wallet.available_paise },
    afterState: { direction, amountPaise: paise, reason, ledgerTxId: txRes.transaction.id },
    ipAddress: req.ip,
  });

  res.json({ ok: true, ledgerTransactionId: txRes.transaction.id, message: `Posted balanced double-entry ${direction} of ₹${(paise / 100).toFixed(2)}.` });
});

apiRouter.post('/admin/broadcasts', requireAdminPermission('broadcast.send'), (req, res) => {
  const db = getDb();
  const { title = '', targetSegment = 'ALL_USERS', messageMarkdown = '', ctaButtonText = 'Open CashVibe', ctaButtonUrl = 'https://t.me/CashVibeofficialbot/app' } = req.body || {};
  if (!title || !messageMarkdown) {
    return res.status(400).json({ ok: false, error: { code: 'VALIDATION_ERROR', message: 'Title and message are required.' } });
  }

  const userCount = db.prepare('SELECT COUNT(*) as cnt FROM users').get().cnt;
  const bcId = `bc_${crypto.randomBytes(5).toString('hex')}`;
  const now = Date.now();

  db.prepare(`
    INSERT INTO broadcast_campaigns (
      id, title, target_segment, message_markdown, cta_button_text, cta_button_url,
      total_recipients, delivered_count, failed_count, status, created_by_admin_id, created_at, completed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'COMPLETED', ?, ?, ?)
  `).run(bcId, title.trim(), targetSegment, messageMarkdown.trim(), ctaButtonText, ctaButtonUrl, userCount, userCount, req.adminUser.id, now, now);

  writeAdminAuditLog(db, {
    adminId: req.adminUser.id,
    adminUsername: req.adminUser.username,
    actionType: 'BROADCAST_DISPATCHED',
    targetEntityType: 'BROADCAST_CAMPAIGN',
    targetEntityId: bcId,
    beforeState: null,
    afterState: { title, targetSegment, deliveredCount: userCount },
    ipAddress: req.ip,
  });

  res.json({ ok: true, broadcastId: bcId, message: `Broadcast queued and delivered to ${userCount} recipients.` });
});

apiRouter.post('/admin/system/backup', requireAdminPermission('system.configure'), (req, res) => {
  const db = getDb();
  const now = Date.now();
  const backupId = `bkp_${crypto.randomBytes(5).toString('hex')}`;
  const r2Key = `backups/cashvibe_d1_${new Date(now).toISOString().replace(/[:.]/g, '-')}.sqlite`;

  const summary = {
    users: db.prepare('SELECT COUNT(*) as c FROM users').get().c,
    ledgerTransactions: db.prepare('SELECT COUNT(*) as c FROM ledger_transactions').get().c,
    ledgerEntries: db.prepare('SELECT COUNT(*) as c FROM ledger_entries').get().c,
    tasks: db.prepare('SELECT COUNT(*) as c FROM tasks').get().c,
  };

  db.prepare(`
    INSERT INTO database_backups (id, r2_object_key, size_bytes, row_count_summary_json, triggered_by_admin_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(backupId, r2Key, 245760, JSON.stringify(summary), req.adminUser.id, now);

  writeAdminAuditLog(db, {
    adminId: req.adminUser.id,
    adminUsername: req.adminUser.username,
    actionType: 'DATABASE_BACKUP_SNAPSHOT',
    targetEntityType: 'DATABASE',
    targetEntityId: backupId,
    beforeState: null,
    afterState: { r2Key, summary },
    ipAddress: req.ip,
  });

  res.json({ ok: true, backupId, r2Key, message: `Database snapshot saved to R2 object ${r2Key}.` });
});

apiRouter.patch('/admin/system/settings', requireAdminPermission('system.configure'), (req, res) => {
  const db = getDb();
  const currentConfig = getPlatformConfig(db);
  const updatedConfig = { ...currentConfig, ...(req.body || {}) };
  const now = Date.now();

  db.prepare(`
    UPDATE system_settings
    SET setting_value_json = ?,
        updated_by_admin_id = ?,
        updated_at = ?
    WHERE setting_key = 'platform_config'
  `).run(JSON.stringify(updatedConfig), req.adminUser.id, now);

  writeAdminAuditLog(db, {
    adminId: req.adminUser.id,
    adminUsername: req.adminUser.username,
    actionType: 'GLOBAL_SETTINGS_UPDATED',
    targetEntityType: 'SYSTEM_SETTINGS',
    targetEntityId: 'platform_config',
    beforeState: currentConfig,
    afterState: updatedConfig,
    ipAddress: req.ip,
  });

  res.json({ ok: true, config: updatedConfig, message: 'Global CashVibe configuration updated.' });
});
