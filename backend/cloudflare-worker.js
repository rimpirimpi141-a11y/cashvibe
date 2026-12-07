/**
 * CashVibe — Cloudflare Workers Production Entry Point (JavaScript ES Module)
 * Binds existing Cloudflare D1 database `cashvibe-db` (0692fa7a-b07a-427f-abee-8e4425e559ed) via `env.D1_DB`,
 * handles the grammY Telegram Bot webhook (`POST /api/v1/bot/webhook`) with duplicate update protection,
 * and serves all Mini App and Admin Control Panel `/api/v1/*` routes directly against Cloudflare D1.
 */

import { Bot, InlineKeyboard } from 'grammy';
import crypto from 'node:crypto';
import { formatPaiseToRupees } from './bot.js';
import {
  SUPER_OWNER_LOGIN_ID,
  SUPER_OWNER_TELEGRAM_ID,
  REQUIRED_SCHEMA_SPEC,
  REQUIRED_INDEXES,
  REQUIRED_TRIGGERS,
  verifyPassword,
  verifyTotpCode,
  isSetupRequiredHash,
} from './db.js';
import { verifyTelegramWebAppInitData, buildTelegramPrivateMessageLink } from './api.js';

const workerProcessedUpdateIds = new Set();

function getCorsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowedAppUrl = String(env?.APP_URL || '').replace(/\/+$/, '');
  const allowOrigin = allowedAppUrl && origin === allowedAppUrl ? origin : allowedAppUrl || origin || '*';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type, Authorization, x-telegram-init-data, x-admin-session-token, x-cashvibe-dev-user-id, x-telegram-bot-api-secret-token',
    Vary: 'Origin',
  };
}

function jsonResponse(payload, status = 200, corsHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...corsHeaders,
    },
  });
}

async function getD1PlatformConfig(d1, env) {
  const row = await d1
    .prepare("SELECT setting_value_json FROM system_settings WHERE setting_key = 'platform_config'")
    .first();
  const parsed = row ? JSON.parse(row.setting_value_json) : {};
  const botUsername = parsed.botUsername || env?.TELEGRAM_BOT_USERNAME || 'CashVibeofficialbot';
  const botUrl = parsed.officialBotUrl || parsed.botUrl || `https://t.me/${botUsername}`;
  const updatesUrl = parsed.updateChannelUrl || parsed.updatesChannelUrl || 'https://t.me/cashvibeUpdates';
  const supportUrl = parsed.supportGroupUrl || parsed.discussionGroupUrl || 'https://t.me/Cashvibehelp';
  return {
    ...parsed,
    botUsername,
    botUrl,
    officialBotUrl: botUrl,
    mandatoryUpdatesChannel:
      parsed.mandatoryUpdatesChannel || env?.MANDATORY_UPDATES_CHANNEL_ID || '@cashvibeUpdates',
    updatesChannelUrl: updatesUrl,
    updateChannelUrl: updatesUrl,
    mandatoryDiscussionGroup:
      parsed.mandatoryDiscussionGroup || env?.MANDATORY_DISCUSSION_GROUP_ID || '@Cashvibehelp',
    supportGroupUrl: supportUrl,
    discussionGroupUrl: supportUrl,
    minWithdrawalPaise: Number(parsed.minWithdrawalPaise ?? 5000),
    referralRewardPaise: Number(parsed.referralRewardPaise ?? 500),
    referredWelcomeBonusPaise: Number(parsed.referredWelcomeBonusPaise ?? 250),
    maxReferralsPerUser: Number(parsed.maxReferralsPerUser ?? 50),
    minReferralsForWithdrawal: Math.max(2, Math.trunc(Number(parsed.minReferralsForWithdrawal ?? 2))),
  };
}

async function ensureD1UserLedgerAccounts(d1, userId, now = Date.now()) {
  const existingSummary = await d1
    .prepare('SELECT * FROM user_wallet_summaries WHERE user_id = ?')
    .bind(userId)
    .first();
  if (existingSummary) return existingSummary;

  const availId = `acct_usr_avail_${userId}`;
  const pendId = `acct_usr_pend_${userId}`;
  const clearId = `acct_usr_clear_${userId}`;

  await d1.batch([
    d1
      .prepare(`
        INSERT OR IGNORE INTO ledger_accounts (
          id, account_code, user_id, account_category, account_type, owner_type, owner_id,
          currency, normal_balance_side, total_debits_paise, total_credits_paise, current_balance_paise, version, status, created_at, updated_at
        ) VALUES (?, ?, ?, 'USER_AVAILABLE_LIABILITY', 'USER_AVAILABLE', 'USER', ?, 'INR', 'CREDIT', 0, 0, 0, 1, 'ACTIVE', ?, ?)
      `)
      .bind(availId, `USR:${userId}:AVAIL`, userId, userId, now, now),
    d1
      .prepare(`
        INSERT OR IGNORE INTO ledger_accounts (
          id, account_code, user_id, account_category, account_type, owner_type, owner_id,
          currency, normal_balance_side, total_debits_paise, total_credits_paise, current_balance_paise, version, status, created_at, updated_at
        ) VALUES (?, ?, ?, 'USER_PENDING_LIABILITY', 'USER_PENDING', 'USER', ?, 'INR', 'CREDIT', 0, 0, 0, 1, 'ACTIVE', ?, ?)
      `)
      .bind(pendId, `USR:${userId}:PEND`, userId, userId, now, now),
    d1
      .prepare(`
        INSERT OR IGNORE INTO ledger_accounts (
          id, account_code, user_id, account_category, account_type, owner_type, owner_id,
          currency, normal_balance_side, total_debits_paise, total_credits_paise, current_balance_paise, version, status, created_at, updated_at
        ) VALUES (?, ?, ?, 'USER_WITHDRAWAL_CLEARING', 'USER_CLEARING', 'USER', ?, 'INR', 'CREDIT', 0, 0, 0, 1, 'ACTIVE', ?, ?)
      `)
      .bind(clearId, `USR:${userId}:CLEAR`, userId, userId, now, now),
    d1
      .prepare(`
        INSERT OR IGNORE INTO user_wallet_summaries (
          user_id, available_account_id, pending_account_id, clearing_account_id,
          available_paise, pending_paise, withdrawal_locked_paise, withdrawal_hold_paise,
          lifetime_earned_paise, withdrawn_paise, lifetime_withdrawn_paise, version, updated_at
        ) VALUES (?, ?, ?, ?, 0, 0, 0, 0, 0, 0, 0, 1, ?)
      `)
      .bind(userId, availId, pendId, clearId, now),
  ]);

  return await d1.prepare('SELECT * FROM user_wallet_summaries WHERE user_id = ?').bind(userId).first();
}

async function postD1DoubleEntryTransaction(
  d1,
  {
    idempotencyKey,
    transactionType,
    userId = null,
    referenceType,
    referenceId,
    description,
    createdBy,
    entries,
    summaryDelta = { lifetimeEarnedDeltaPaise: 0, withdrawnDeltaPaise: 0 },
  }
) {
  const existingTx = await d1
    .prepare('SELECT * FROM ledger_transactions WHERE idempotency_key = ?')
    .bind(idempotencyKey)
    .first();
  if (existingTx) {
    return { transaction: existingTx, idempotentReplay: true };
  }

  let totalDebits = 0;
  let totalCredits = 0;
  for (const e of entries) {
    const amt = Math.trunc(Number(e.amountPaise));
    if (amt <= 0) throw new Error('Ledger entry amount must be a positive integer paise value.');
    if (e.entrySide === 'DEBIT') totalDebits += amt;
    else if (e.entrySide === 'CREDIT') totalCredits += amt;
    else throw new Error(`Invalid entrySide: ${e.entrySide}`);
  }
  if (totalDebits <= 0 || totalDebits !== totalCredits) {
    throw new Error(`Unbalanced double-entry transaction: debits=${totalDebits} credits=${totalCredits}`);
  }

  const now = Date.now();
  const txId = `ltx_${crypto.randomBytes(8).toString('hex')}`;
  const statements = [
    d1
      .prepare(`
        INSERT INTO ledger_transactions (
          id, idempotency_key, transaction_type, tx_type, user_id, reference_type, reference_id,
          total_amount_paise, currency, description, metadata_json, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'INR', ?, '{}', ?, ?)
      `)
      .bind(txId, idempotencyKey, transactionType, transactionType, userId, referenceType, referenceId, totalDebits, description, createdBy, now),
  ];

  const touchedUserIds = new Set();
  if (userId) touchedUserIds.add(userId);

  for (const e of entries) {
    const acct = await d1.prepare('SELECT * FROM ledger_accounts WHERE id = ?').bind(e.accountId).first();
    if (!acct) throw new Error(`Ledger account not found: ${e.accountId}`);
    const amt = Math.trunc(Number(e.amountPaise));
    const isDebit = e.entrySide === 'DEBIT';
    const newDebits = Number(acct.total_debits_paise) + (isDebit ? amt : 0);
    const newCredits = Number(acct.total_credits_paise) + (!isDebit ? amt : 0);
    const newBalance =
      acct.normal_balance_side === 'DEBIT' ? newDebits - newCredits : newCredits - newDebits;
    if (newBalance < 0) {
      throw new Error(`Insufficient balance in ledger account ${acct.account_code}`);
    }

    statements.push(
      d1
        .prepare(`
          UPDATE ledger_accounts
          SET total_debits_paise = ?, total_credits_paise = ?, current_balance_paise = ?, version = version + 1, updated_at = ?
          WHERE id = ?
        `)
        .bind(newDebits, newCredits, newBalance, now, acct.id)
    );

    const entryId = `len_${crypto.randomBytes(8).toString('hex')}`;
    statements.push(
      d1
        .prepare(`
          INSERT INTO ledger_entries (
            id, transaction_id, account_id, user_id, entry_side, debit_paise, credit_paise, running_account_balance_paise, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .bind(
          entryId,
          txId,
          acct.id,
          e.userId || acct.user_id || userId || null,
          e.entrySide,
          isDebit ? amt : 0,
          !isDebit ? amt : 0,
          newBalance,
          now
        )
    );
    if (acct.user_id) touchedUserIds.add(acct.user_id);
  }

  await d1.batch(statements);

  for (const uid of touchedUserIds) {
    const summary = await d1.prepare('SELECT * FROM user_wallet_summaries WHERE user_id = ?').bind(uid).first();
    if (!summary) continue;
    const availAcct = await d1.prepare('SELECT current_balance_paise FROM ledger_accounts WHERE id = ?').bind(summary.available_account_id).first();
    const pendAcct = await d1.prepare('SELECT current_balance_paise FROM ledger_accounts WHERE id = ?').bind(summary.pending_account_id).first();
    const clearAcct = await d1.prepare('SELECT current_balance_paise FROM ledger_accounts WHERE id = ?').bind(summary.clearing_account_id).first();

    const earnedDelta = uid === userId ? Number(summaryDelta.lifetimeEarnedDeltaPaise || 0) : 0;
    const withdrawnDelta = uid === userId ? Number(summaryDelta.withdrawnDeltaPaise || 0) : 0;

    await d1
      .prepare(`
        UPDATE user_wallet_summaries
        SET available_paise = ?,
            pending_paise = ?,
            withdrawal_locked_paise = ?,
            withdrawal_hold_paise = ?,
            lifetime_earned_paise = lifetime_earned_paise + ?,
            withdrawn_paise = withdrawn_paise + ?,
            lifetime_withdrawn_paise = lifetime_withdrawn_paise + ?,
            version = version + 1,
            updated_at = ?
        WHERE user_id = ?
      `)
      .bind(
        Number(availAcct?.current_balance_paise || 0),
        Number(pendAcct?.current_balance_paise || 0),
        Number(clearAcct?.current_balance_paise || 0),
        Number(clearAcct?.current_balance_paise || 0),
        earnedDelta,
        withdrawnDelta,
        withdrawnDelta,
        now,
        uid
      )
      .run();
  }

  const createdTx = await d1.prepare('SELECT * FROM ledger_transactions WHERE id = ?').bind(txId).first();
  return { transaction: createdTx, idempotentReplay: false };
}

async function countD1EligibleReferrals(d1, userId) {
  const row = await d1
    .prepare(`
      SELECT COUNT(*) AS cnt
      FROM referrals r
      JOIN users u ON u.id = r.referred_user_id
      WHERE r.referrer_user_id = ?
        AND r.funnel_status = 'REWARD_SETTLED'
        AND r.referrer_user_id != r.referred_user_id
        AND u.account_status = 'ACTIVE'
        AND u.risk_tier != 'RESTRICTED'
    `)
    .bind(userId)
    .first();
  return Number(row?.cnt || 0);
}

async function checkWorkerTelegramMembership(botToken, chatIdentifier, telegramUserId) {
  const url = `https://api.telegram.org/bot${botToken}/getChatMember?chat_id=${encodeURIComponent(
    chatIdentifier
  )}&user_id=${encodeURIComponent(telegramUserId)}`;
  const response = await fetch(url);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.ok || !data?.result) {
    return { isMember: false, status: 'unknown', error: data?.description || `HTTP ${response.status}` };
  }
  const status = String(data.result.status || '');
  const isMember =
    status === 'creator' ||
    status === 'administrator' ||
    status === 'member' ||
    (status === 'restricted' && Boolean(data.result.is_member));
  return { isMember, status, error: null };
}

async function ensureOrGetD1TelegramUser(d1, env, { telegramId, username, firstName, lastName = '', startPayload = null }) {
  const now = Date.now();
  let user = await d1.prepare('SELECT * FROM users WHERE telegram_id = ?').bind(String(telegramId)).first();
  if (!user) {
    const config = await getD1PlatformConfig(d1, env);
    const newUserId = `usr_${crypto.randomBytes(5).toString('hex')}`;
    const refCode = `CV-${(firstName || 'VIBE').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5)}${Math.floor(10 + Math.random() * 89)}`;
    let referredByUserId = null;

    if (startPayload) {
      const referrer = await d1
        .prepare('SELECT id, telegram_id FROM users WHERE referral_code = ?')
        .bind(String(startPayload).trim().toUpperCase())
        .first();
      if (referrer && referrer.id !== newUserId && String(referrer.telegram_id) !== String(telegramId)) {
        referredByUserId = referrer.id;
      }
    }

    await d1
      .prepare(`
        INSERT INTO users (
          id, telegram_id, username, first_name, last_name, language_code, is_telegram_premium,
          referral_code, referred_by_user_id, funnel_stage,
          discussion_group_verified, updates_channel_verified, device_verified,
          risk_score, risk_tier, account_status, checkin_streak_days, created_at, last_active_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'en', 0, ?, ?, 'BOT_STARTED', 0, 0, 0, 10, 'LOW', 'ACTIVE', 0, ?, ?, ?)
      `)
      .bind(
        newUserId,
        String(telegramId),
        username || 'cashvibe_user',
        firstName || 'Earner',
        lastName || '',
        refCode,
        referredByUserId,
        now,
        now,
        now
      )
      .run();

    await ensureD1UserLedgerAccounts(d1, newUserId, now);

    if (referredByUserId) {
      await d1
        .prepare(`
          INSERT OR IGNORE INTO referrals (
            id, referrer_user_id, referred_user_id, funnel_status,
            referrer_reward_paise, referred_welcome_paise, created_at
          ) VALUES (?, ?, ?, 'BOT_STARTED', ?, ?, ?)
        `)
        .bind(
          `ref_${crypto.randomBytes(6).toString('hex')}`,
          referredByUserId,
          newUserId,
          config.referralRewardPaise || 500,
          config.referredWelcomeBonusPaise || 250,
          now
        )
        .run();
    }

    user = await d1.prepare('SELECT * FROM users WHERE id = ?').bind(newUserId).first();
  } else {
    await d1.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').bind(now, user.id).run();
    await ensureD1UserLedgerAccounts(d1, user.id, now);
  }
  return user;
}

async function resolveD1MiniAppUser(request, d1, env) {
  const initDataRaw = request.headers.get('x-telegram-init-data') || '';
  const botToken = String(env?.TELEGRAM_BOT_TOKEN || '').trim();
  const allowDevPreview = String(env?.ALLOW_DEV_PREVIEW || 'false') === 'true';

  if (initDataRaw) {
    let tgUser = null;
    if (botToken) {
      tgUser = verifyTelegramWebAppInitData(initDataRaw, botToken);
    } else if (allowDevPreview) {
      try {
        const params = new URLSearchParams(initDataRaw);
        const userJson = params.get('user');
        if (userJson) tgUser = JSON.parse(userJson);
      } catch {
        tgUser = null;
      }
    }

    if (tgUser && tgUser.id) {
      return await ensureOrGetD1TelegramUser(d1, env, {
        telegramId: String(tgUser.id),
        username: tgUser.username || 'telegram_user',
        firstName: tgUser.first_name || 'Earner',
        lastName: tgUser.last_name || '',
      });
    }
  }

  if (allowDevPreview) {
    const devUserId = request.headers.get('x-cashvibe-dev-user-id') || '';
    if (devUserId) {
      const u = await d1
        .prepare('SELECT * FROM users WHERE id = ? OR telegram_id = ?')
        .bind(devUserId, devUserId)
        .first();
      if (u) {
        await ensureD1UserLedgerAccounts(d1, u.id);
        return u;
      }
    }
  }

  return null;
}

async function handleCloudflareD1BotCommand(d1, env, { telegramId, username, firstName, commandText, callbackData }) {
  const now = Date.now();
  const superAdminId = String(env.SUPER_ADMIN_ID || SUPER_OWNER_TELEGRAM_ID).trim();
  const config = await getD1PlatformConfig(d1, env);

  const botUsername = config.botUsername;
  const updatesUrl = config.updateChannelUrl;
  const supportUrl = config.supportGroupUrl;
  const mandatoryUpdatesChannel = config.mandatoryUpdatesChannel;
  const mandatoryDiscussionGroup = config.mandatoryDiscussionGroup;
  const minReferralsRequired = config.minReferralsForWithdrawal;
  const miniAppLaunchUrl = env.APP_URL || `https://t.me/${botUsername}/app`;

  const rawInput = String(callbackData || commandText || '/start').trim();
  const parts = rawInput.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  const startPayload = parts[1] || null;

  let user = await ensureOrGetD1TelegramUser(d1, env, {
    telegramId,
    username,
    firstName,
    startPayload,
  });

  const wallet = await ensureD1UserLedgerAccounts(d1, user.id, now);
  const qualifiedReferrals = await countD1EligibleReferrals(d1, user.id);
  const remainingReferrals = Math.max(0, minReferralsRequired - qualifiedReferrals);

  if (rawInput === 'cb:verify_force_join') {
    const botToken = String(env.TELEGRAM_BOT_TOKEN || '').trim();
    if (botToken) {
      const [chCheck, grpCheck] = await Promise.all([
        checkWorkerTelegramMembership(botToken, mandatoryUpdatesChannel, telegramId),
        checkWorkerTelegramMembership(botToken, mandatoryDiscussionGroup, telegramId),
      ]);
      if (!chCheck.isMember || !grpCheck.isMember) {
        return {
          text:
            `⚠️ *Membership Not Detected Yet*\n\n` +
            `Please join both official community destinations before tapping Verify:\n` +
            `• 📢 Update Channel (${mandatoryUpdatesChannel}): ${chCheck.isMember ? '✅ Joined' : '❌ Not Joined'}\n` +
            `• 💬 Support Group (${mandatoryDiscussionGroup}): ${grpCheck.isMember ? '✅ Joined' : '❌ Not Joined'}`,
          buttons: [
            [{ text: '📢 Join Update Channel', url: updatesUrl }],
            [{ text: '💬 Join Support Group', url: supportUrl }],
            [{ text: '✅ I Have Joined Both — Verify Now', callbackData: 'cb:verify_force_join' }],
          ],
        };
      }
    }

    await d1
      .prepare(`
        UPDATE users
        SET discussion_group_verified = 1,
            updates_channel_verified = 1,
            funnel_stage = CASE WHEN funnel_stage = 'BOT_STARTED' THEN 'CHANNEL_VERIFIED' ELSE funnel_stage END,
            last_active_at = ?
        WHERE id = ?
      `)
      .bind(now, user.id)
      .run();

    await d1
      .prepare(`
        UPDATE referrals
        SET funnel_status = CASE WHEN funnel_status = 'BOT_STARTED' THEN 'CHANNELS_JOINED' ELSE funnel_status END
        WHERE referred_user_id = ?
      `)
      .bind(user.id)
      .run();

    return {
      text:
        `✅ *Membership Verified Successfully!*\n\n` +
        `Welcome to *CashVibe*, *${user.first_name}*! You have joined both mandatory destinations:\n` +
        `• 📢 Update Channel: \`${mandatoryUpdatesChannel}\`\n` +
        `• 💬 Support Group: \`${mandatoryDiscussionGroup}\`\n\n` +
        `Tap *Launch CashVibe Mini App* below to verify your device and start earning instant UPI cash!`,
      buttons: [
        [{ text: '🚀 Launch CashVibe Mini App', webAppUrl: miniAppLaunchUrl }],
        [{ text: '📢 Update Channel', url: updatesUrl }, { text: '💬 Support Group', url: supportUrl }],
      ],
    };
  }

  const bothChannelsVerified = user.discussion_group_verified === 1 && user.updates_channel_verified === 1;
  if (!bothChannelsVerified && cmd !== '/admin') {
    return {
      text:
        `👋 *Welcome to CashVibe, ${user.first_name}!*\n\n` +
        `To unlock the *CashVibe Mini App*, daily bonus drops, and instant UPI withdrawals, please join our *two mandatory community destinations* first:\n\n` +
        `1️⃣ *Official Update Channel*: ${mandatoryUpdatesChannel}\n` +
        `2️⃣ *Official Support Group*: ${mandatoryDiscussionGroup}`,
      buttons: [
        [{ text: '📢 Join Update Channel', url: updatesUrl }],
        [{ text: '💬 Join Support Group', url: supportUrl }],
        [{ text: '✅ I Have Joined Both — Verify Now', callbackData: 'cb:verify_force_join' }],
      ],
    };
  }

  if (cmd === '/admin') {
    const adminRow = await d1
      .prepare("SELECT id, username, role_name, is_super_owner FROM admin_users WHERE telegram_id = ? AND status = 'ACTIVE'")
      .bind(String(telegramId))
      .first();
    const isSuperOwner = String(telegramId) === superAdminId || adminRow?.is_super_owner === 1;

    if (!isSuperOwner && !adminRow) {
      return {
        text: `⛔ *Unauthorized Access*\n\nThis command is restricted to the permanent CashVibe Super Owner (\`${superAdminId}\`) and authorized administrators.`,
        buttons: [[{ text: '🚀 Launch CashVibe Mini App', webAppUrl: miniAppLaunchUrl }]],
      };
    }
    const totalUsersRow = await d1.prepare('SELECT COUNT(*) AS cnt FROM users').first();
    const pendingSubsRow = await d1.prepare("SELECT COUNT(*) AS cnt FROM task_submissions WHERE status = 'PENDING_APPROVAL'").first();
    const pendingWdsRow = await d1.prepare("SELECT COUNT(*) AS cnt FROM withdrawal_requests WHERE status = 'PENDING'").first();
    return {
      text:
        `🛡️ *CashVibe Admin Bot Gateway (Cloudflare D1)*\n\n` +
        `• *Admin Role*: \`${isSuperOwner ? 'PERMANENT SUPER OWNER' : adminRow.role_name}\`\n` +
        `• *Super Owner Telegram ID*: \`${superAdminId}\`\n` +
        `• *Admin Login Identifier*: \`${env.ADMIN_LOGIN_ID || SUPER_OWNER_LOGIN_ID}\`\n` +
        `• *Total Registered Users*: *${totalUsersRow?.cnt || 0}*\n` +
        `• *Pending Proof Submissions*: *${pendingSubsRow?.cnt || 0}*\n` +
        `• *Pending UPI Withdrawals*: *${pendingWdsRow?.cnt || 0}*`,
      buttons: [[{ text: '🔐 Open Admin Control Panel (/admin)', url: `${(env.APP_URL || '').replace(/\/+$/, '')}/admin` }]],
    };
  }

  if (cmd === '/balance') {
    const eligibilityLine =
      remainingReferrals > 0
        ? `\n\n⚠️ *Withdrawal Eligibility*: You need at least 2 successful referrals to withdraw your money.\n• Current Successful Referrals: *${qualifiedReferrals} / ${minReferralsRequired}*\n• Remaining Referrals Required: *${remainingReferrals}*`
        : `\n\n✅ *Withdrawal Eligibility*: Qualified (*${qualifiedReferrals} / ${minReferralsRequired}* successful referrals completed)`;
    return {
      text:
        `💳 *CashVibe Wallet Summary*\n\n` +
        `• *Available Balance*: \`${formatPaiseToRupees(wallet.available_paise)}\`\n` +
        `• *Pending Balance*: \`${formatPaiseToRupees(wallet.pending_paise)}\`\n` +
        `• *Processing Withdrawal*: \`${formatPaiseToRupees(wallet.withdrawal_locked_paise)}\`\n` +
        `• *Lifetime Earnings*: \`${formatPaiseToRupees(wallet.lifetime_earned_paise)}\`\n` +
        `• *Total Withdrawn*: \`${formatPaiseToRupees(wallet.withdrawn_paise)}\`` +
        eligibilityLine,
      buttons: [[{ text: '💸 Open Wallet & Withdraw UPI', webAppUrl: miniAppLaunchUrl }]],
    };
  }

  if (cmd === '/bonus') {
    if (user.account_status !== 'ACTIVE' || user.risk_tier === 'RESTRICTED') {
      return {
        text:
          `⚠️ *Account Under Device Security Review*\n\n` +
          `CashVibe enforces a strict *One-Account-Per-Registered-Device* policy. Another primary account is already registered on your device, so new reward claims are paused on this account.`,
        buttons: [[{ text: '💬 Open Support Group', url: supportUrl }]],
      };
    }
    const todayKey = new Date().toISOString().slice(0, 10);
    const alreadyClaimed = await d1
      .prepare("SELECT * FROM user_reward_claims WHERE user_id = ? AND reward_type = 'DAILY_CHECKIN' AND claim_day_key = ?")
      .bind(user.id, todayKey)
      .first();
    if (alreadyClaimed) {
      return {
        text:
          `⏳ *Daily Check-in Already Claimed Today*\n\n` +
          `You received \`${formatPaiseToRupees(alreadyClaimed.amount_paise)}\` today. Your current streak is *${user.checkin_streak_days} days*.`,
        buttons: [[{ text: '🚀 Launch CashVibe Mini App', webAppUrl: miniAppLaunchUrl }]],
      };
    }
    const nextStreak = (Number(user.checkin_streak_days || 0) % 7) + 1;
    const ruleRow = await d1.prepare("SELECT config_json FROM reward_rules WHERE rule_key = 'daily_checkin_ladder'").first();
    const ladder = ruleRow ? JSON.parse(ruleRow.config_json).days : [];
    const dayRule = ladder.find((d) => d.day === nextStreak);
    const rewardPaise = dayRule ? Number(dayRule.rewardPaise) : Number(config.defaultDailyCheckinPaise || 100);

    const ledgerRes = await postD1DoubleEntryTransaction(d1, {
      idempotencyKey: `bot_checkin:${user.id}:${todayKey}`,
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

    await d1.batch([
      d1
        .prepare(`
          INSERT OR IGNORE INTO user_reward_claims (
            id, user_id, reward_type, claim_day_key, amount_paise, ledger_tx_id, metadata_json, created_at
          ) VALUES (?, ?, 'DAILY_CHECKIN', ?, ?, ?, ?, ?)
        `)
        .bind(
          `clm_${crypto.randomBytes(6).toString('hex')}`,
          user.id,
          todayKey,
          rewardPaise,
          ledgerRes.transaction.id,
          JSON.stringify({ streakDay: nextStreak, source: 'TELEGRAM_BOT_WEBHOOK' }),
          now
        ),
      d1
        .prepare('UPDATE users SET checkin_streak_days = ?, last_checkin_date = ? WHERE id = ?')
        .bind(nextStreak, todayKey, user.id),
    ]);

    const updatedWallet = await d1.prepare('SELECT * FROM user_wallet_summaries WHERE user_id = ?').bind(user.id).first();
    return {
      text:
        `🎉 *Day ${nextStreak} Check-in Bonus Claimed!*\n\n` +
        `• *Amount Credited*: \`+${formatPaiseToRupees(rewardPaise)}\`\n` +
        `• *Available Balance*: \`${formatPaiseToRupees(updatedWallet?.available_paise || 0)}\``,
      buttons: [[{ text: '🚀 Launch CashVibe Mini App', webAppUrl: miniAppLaunchUrl }]],
    };
  }

  return {
    text:
      `✨ *CashVibe — Complete Tasks, Spin & Earn Instant UPI Cash!*\n\n` +
      `Hello *${user.first_name}*!\n` +
      `• 💰 *Available Balance*: \`${formatPaiseToRupees(wallet.available_paise)}\`\n` +
      `• ⏳ *Pending Balance*: \`${formatPaiseToRupees(wallet.pending_paise)}\`\n` +
      `• 👥 *Successful Referrals*: *${qualifiedReferrals} / ${minReferralsRequired} required for withdrawal*\n` +
      `• 🔗 *Referral Link*: \`https://t.me/${botUsername}?start=${user.referral_code}\``,
    buttons: [
      [{ text: '🚀 Launch CashVibe Mini App', webAppUrl: miniAppLaunchUrl }],
      [{ text: '💰 Balance', callbackData: '/balance' }, { text: '🎁 Daily Bonus', callbackData: '/bonus' }],
      [{ text: '📢 Update Channel', url: updatesUrl }, { text: '💬 Support Group', url: supportUrl }],
    ],
  };
}

async function getD1DatabaseHealth(d1) {
  const requiredTables = Object.keys(REQUIRED_SCHEMA_SPEC);
  const tablesRes = await d1
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'")
    .all();
  const tableSet = new Set((tablesRes?.results || []).map((r) => r.name));
  const missingTables = requiredTables.filter((t) => !tableSet.has(t));

  const idxRes = await d1.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all();
  const idxSet = new Set((idxRes?.results || []).map((r) => r.name));
  const missingIndexes = REQUIRED_INDEXES.filter((i) => !idxSet.has(i));

  const trgRes = await d1.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger'").all();
  const trgSet = new Set((trgRes?.results || []).map((r) => r.name));
  const missingTriggers = REQUIRED_TRIGGERS.filter((t) => !trgSet.has(t));

  let superOwnerConfigured = false;
  let superOwnerCredentialsPreserved = false;
  let ledgerBalancedPerTransaction = false;
  let spinProbabilityTotal = 0;
  let scratchProbabilityTotal = 0;

  if (missingTables.length === 0) {
    const so = await d1
      .prepare(
        "SELECT id, email, telegram_id, role_name, is_super_owner, status, password_hash, totp_secret, totp_enabled FROM admin_users WHERE is_super_owner = 1 AND status = 'ACTIVE'"
      )
      .first();
    superOwnerConfigured = Boolean(
      so &&
        so.email === SUPER_OWNER_LOGIN_ID &&
        so.telegram_id === SUPER_OWNER_TELEGRAM_ID &&
        so.role_name === 'SUPER_OWNER'
    );
    superOwnerCredentialsPreserved = Boolean(
      so &&
        !isSetupRequiredHash(so.password_hash) &&
        so.totp_secret &&
        so.totp_secret !== 'SETUP_REQUIRED' &&
        Number(so.totp_enabled) === 1
    );

    const unbalRow = await d1
      .prepare(`
        SELECT COUNT(*) AS unbalanced_count
        FROM ledger_transactions lt
        LEFT JOIN (
          SELECT transaction_id, COALESCE(SUM(debit_paise), 0) AS tx_debits, COALESCE(SUM(credit_paise), 0) AS tx_credits
          FROM ledger_entries
          GROUP BY transaction_id
        ) le ON le.transaction_id = lt.id
        WHERE COALESCE(le.tx_debits, 0) != COALESCE(le.tx_credits, 0)
           OR COALESCE(le.tx_debits, 0) != lt.total_amount_paise
      `)
      .first();
    ledgerBalancedPerTransaction = Number(unbalRow?.unbalanced_count || 0) === 0;

    const spinRow = await d1
      .prepare('SELECT COALESCE(SUM(probability_weight), 0) AS total FROM spin_wheel_slices WHERE is_active = 1')
      .first();
    const scratchRow = await d1
      .prepare('SELECT COALESCE(SUM(probability_weight), 0) AS total FROM scratch_card_pools WHERE is_active = 1')
      .first();
    spinProbabilityTotal = Number(spinRow?.total || 0);
    scratchProbabilityTotal = Number(scratchRow?.total || 0);
  }

  const healthy =
    missingTables.length === 0 &&
    missingIndexes.length === 0 &&
    missingTriggers.length === 0 &&
    superOwnerConfigured &&
    ledgerBalancedPerTransaction &&
    spinProbabilityTotal === 100 &&
    scratchProbabilityTotal === 100;

  return {
    healthy,
    verifiedTableCount: requiredTables.length - missingTables.length,
    totalRequiredTables: requiredTables.length,
    missingTables,
    verifiedIndexCount: REQUIRED_INDEXES.length - missingIndexes.length,
    totalRequiredIndexes: REQUIRED_INDEXES.length,
    missingIndexes,
    verifiedTriggerCount: REQUIRED_TRIGGERS.length - missingTriggers.length,
    totalRequiredTriggers: REQUIRED_TRIGGERS.length,
    missingTriggers,
    superOwnerConfigured,
    superOwnerCredentialsPreserved,
    ledgerBalancedPerTransaction,
    spinProbabilityTotal,
    scratchProbabilityTotal,
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsHeaders = getCorsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const d1 = env?.D1_DB;

    // ========================================================================
    // 1. TELEGRAM BOT WEBHOOK HANDLER (POST /api/v1/bot/webhook)
    // ========================================================================
    if (url.pathname === '/api/v1/bot/webhook' && request.method === 'POST') {
      const secretHeader = request.headers.get('X-Telegram-Bot-Api-Secret-Token');
      if (env.TELEGRAM_WEBHOOK_SECRET && secretHeader !== env.TELEGRAM_WEBHOOK_SECRET) {
        return jsonResponse({ ok: false, error: 'Invalid webhook secret' }, 403, corsHeaders);
      }

      const update = await request.json().catch(() => ({}));

      if (update.update_id !== undefined && update.update_id !== null) {
        const updateKey = String(update.update_id);
        if (workerProcessedUpdateIds.has(updateKey)) {
          return jsonResponse({ ok: true, handled: false, status: 'DUPLICATE_UPDATE_IGNORED', updateId: update.update_id }, 200, corsHeaders);
        }
        workerProcessedUpdateIds.add(updateKey);
        if (workerProcessedUpdateIds.size > 1000) {
          const oldest = workerProcessedUpdateIds.values().next().value;
          workerProcessedUpdateIds.delete(oldest);
        }
      }

      const channelChat =
        update.channel_post?.chat ||
        (update.my_chat_member?.chat?.type === 'channel' ? update.my_chat_member.chat : null);
      if (channelChat && String(channelChat.id).startsWith('-100') && d1) {
        const currentCfg = await getD1PlatformConfig(d1, env);
        const nextCfg = {
          ...currentCfg,
          discoveredProofChannelId: String(channelChat.id),
          discoveredProofChannelTitle: channelChat.title || 'Private Proof Storage Channel',
          telegramProofChannelId: currentCfg.telegramProofChannelId || String(channelChat.id),
        };
        await d1
          .prepare("UPDATE system_settings SET setting_value_json = ?, updated_at = ? WHERE setting_key = 'platform_config'")
          .bind(JSON.stringify(nextCfg), Date.now())
          .run();

        return jsonResponse(
          { ok: true, channelDiscovered: true, telegramProofChannelId: String(channelChat.id) },
          200,
          corsHeaders
        );
      }

      const from = update.message?.from || update.callback_query?.from;
      const chatId = update.message?.chat?.id || update.callback_query?.message?.chat?.id;
      const commandText = update.message?.text;
      const callbackData = update.callback_query?.data;

      if (from && chatId && d1) {
        const replyPayload = await handleCloudflareD1BotCommand(d1, env, {
          telegramId: from.id,
          username: from.username,
          firstName: from.first_name,
          commandText,
          callbackData,
        });

        if (env.TELEGRAM_BOT_TOKEN) {
          const bot = new Bot(String(env.TELEGRAM_BOT_TOKEN).trim());
          if (update.callback_query?.id) {
            await bot.api.answerCallbackQuery(update.callback_query.id).catch(() => {});
          }
          const kb = new InlineKeyboard();
          for (const row of replyPayload.buttons || []) {
            for (const btn of row) {
              if (btn.webAppUrl && btn.webAppUrl.startsWith('https://') && !btn.webAppUrl.includes('t.me/')) {
                kb.webApp(btn.text, btn.webAppUrl);
              } else if (btn.url || btn.webAppUrl) {
                kb.url(btn.text, btn.url || btn.webAppUrl);
              } else if (btn.callbackData) {
                kb.text(btn.text, btn.callbackData);
              }
            }
            kb.row();
          }
          await bot.api.sendMessage(chatId, replyPayload.text, {
            parse_mode: 'Markdown',
            reply_markup: kb,
          });
        }

        return jsonResponse({ ok: true, handledBy: 'CashVibe_Cloudflare_Worker_D1' }, 200, corsHeaders);
      }

      return jsonResponse({ ok: true }, 200, corsHeaders);
    }

    // ========================================================================
    // 2. PUBLIC BOOTSTRAP ENDPOINT (GET /api/v1/public/bootstrap)
    // ========================================================================
    if (url.pathname === '/api/v1/public/bootstrap' && request.method === 'GET' && d1) {
      const config = await getD1PlatformConfig(d1, env);
      const devPreviewAllowed = String(env?.ALLOW_DEV_PREVIEW || 'false') === 'true';
      const stats = await d1
        .prepare(`
          SELECT
            (SELECT COUNT(*) FROM users) AS total_users,
            (SELECT COUNT(*) FROM task_submissions WHERE status = 'APPROVED') AS total_tasks_completed,
            (SELECT COALESCE(SUM(lifetime_earned_paise), 0) FROM user_wallet_summaries) AS total_earned_paise,
            (SELECT COALESCE(SUM(withdrawn_paise), 0) FROM user_wallet_summaries) AS total_withdrawn_paise
        `)
        .first();
      return jsonResponse(
        {
          ok: true,
          platform: {
            ...config,
            devPreviewAllowed,
            publicStats: stats || {
              total_users: 0,
              total_tasks_completed: 0,
              total_earned_paise: 0,
              total_withdrawn_paise: 0,
            },
            devSimulatedUsers: [],
          },
        },
        200,
        corsHeaders
      );
    }

    // ========================================================================
    // 3. MINI APP STATE ENDPOINT (GET /api/v1/app/state)
    // ========================================================================
    if (url.pathname === '/api/v1/app/state' && request.method === 'GET' && d1) {
      const user = await resolveD1MiniAppUser(request, d1, env);
      if (!user) {
        return jsonResponse(
          {
            ok: false,
            error: {
              code: 'TELEGRAM_AUTH_REQUIRED',
              message: 'Please launch CashVibe from inside Telegram.',
            },
          },
          401,
          corsHeaders
        );
      }

      const config = await getD1PlatformConfig(d1, env);
      const wallet = await ensureD1UserLedgerAccounts(d1, user.id);
      const qualifiedReferralsCount = await countD1EligibleReferrals(d1, user.id);
      const minReferralsRequired = config.minReferralsForWithdrawal;
      const remainingReferralsRequired = Math.max(0, minReferralsRequired - qualifiedReferralsCount);

      const rawTasksRes = await d1
        .prepare("SELECT * FROM tasks WHERE status = 'ACTIVE' ORDER BY is_featured DESC, sort_priority ASC, created_at DESC")
        .all();
      const subsRes = await d1
        .prepare('SELECT * FROM task_submissions WHERE user_id = ? ORDER BY submitted_at DESC')
        .bind(user.id)
        .all();
      const submissions = subsRes?.results || [];
      const subByTask = new Map(submissions.map((s) => [s.task_id, s]));

      const tasks = (rawTasksRes?.results || []).map((t) => {
        const mySub = subByTask.get(t.id) || null;
        let steps = [];
        try {
          steps = JSON.parse(t.instructions_steps_json || '[]');
        } catch {
          steps = [];
        }
        return {
          ...t,
          instructions_steps: steps,
          custom_steps: steps,
          remaining_slots: Math.max(0, Number(t.max_user_completions) - Number(t.current_completions)),
          remaining_budget_paise: Math.max(
            0,
            Number(t.total_budget_paise) - Number(t.spent_budget_paise) - Number(t.reserved_budget_paise)
          ),
          my_submission: mySub,
        };
      });

      const referralsRes = await d1
        .prepare(`
          SELECT r.*, u.first_name, u.last_name, u.username, u.funnel_stage, u.device_verified, u.account_status
          FROM referrals r
          JOIN users u ON u.id = r.referred_user_id
          WHERE r.referrer_user_id = ?
          ORDER BY r.created_at DESC
        `)
        .bind(user.id)
        .all();
      const withdrawalsRes = await d1
        .prepare('SELECT * FROM withdrawal_requests WHERE user_id = ? ORDER BY requested_at DESC')
        .bind(user.id)
        .all();
      const spinSlicesRes = await d1
        .prepare('SELECT * FROM spin_wheel_slices WHERE is_active = 1 ORDER BY sort_order ASC')
        .all();
      const scratchPoolsRes = await d1
        .prepare('SELECT * FROM scratch_card_pools WHERE is_active = 1')
        .all();
      const checkinRuleRow = await d1
        .prepare("SELECT config_json FROM reward_rules WHERE rule_key = 'daily_checkin_ladder'")
        .first();
      const checkinLadder = checkinRuleRow ? JSON.parse(checkinRuleRow.config_json).days : [];
      const todayKey = new Date().toISOString().slice(0, 10);
      const todayClaimsRes = await d1
        .prepare(
          'SELECT reward_type, COUNT(*) as count, SUM(amount_paise) as total_paise FROM user_reward_claims WHERE user_id = ? AND claim_day_key LIKE ? GROUP BY reward_type'
        )
        .bind(user.id, `${todayKey}%`)
        .all();
      const leaderboardRes = await d1
        .prepare(`
          SELECT u.id, u.first_name, u.last_name, u.username, u.checkin_streak_days, w.lifetime_earned_paise,
                 (SELECT COUNT(*) FROM referrals r WHERE r.referrer_user_id = u.id AND r.funnel_status = 'REWARD_SETTLED') AS qualified_referrals
          FROM users u
          JOIN user_wallet_summaries w ON w.user_id = u.id
          WHERE u.account_status = 'ACTIVE'
          ORDER BY w.lifetime_earned_paise DESC
          LIMIT 10
        `)
        .all();

      return jsonResponse(
        {
          ok: true,
          user,
          wallet,
          config,
          withdrawalEligibility: {
            minReferralsRequired,
            qualifiedReferralsCount,
            remainingReferralsRequired,
            isEligibleByReferrals: qualifiedReferralsCount >= minReferralsRequired,
            requiredMessage: 'You need at least 2 successful referrals to withdraw your money.',
          },
          tasks,
          withdrawals: withdrawalsRes?.results || [],
          referrals: referralsRes?.results || [],
          rewards: {
            todayKey,
            todayClaims: todayClaimsRes?.results || [],
            weeklySpinCount: 0,
            weeklyScratchCount: 0,
            spinSlices: spinSlicesRes?.results || [],
            scratchPools: scratchPoolsRes?.results || [],
            checkinLadder,
            achievements: [],
          },
          leaderboard: leaderboardRes?.results || [],
          deviceSecurity: {
            deviceProfile: null,
            isPrimaryOwner: true,
            isRestrictedDuplicate: user.account_status !== 'ACTIVE' || user.risk_tier === 'RESTRICTED',
            householdAccountsOnDevice: [],
            deviceChangeRequests: [],
            changeRequests: [],
          },
          historyCentre: {
            taskHistory: [],
            referralHistory: [],
            transactionHistory: [],
            checkinHistory: [],
            spinScratchHistory: [],
            withdrawalHistory: [],
          },
        },
        200,
        corsHeaders
      );
    }

    // ========================================================================
    // 4. MINI APP FORCE-JOIN VERIFICATION (POST /api/v1/auth/verify-force-join)
    // ========================================================================
    if (url.pathname === '/api/v1/auth/verify-force-join' && request.method === 'POST' && d1) {
      const user = await resolveD1MiniAppUser(request, d1, env);
      if (!user) {
        return jsonResponse({ ok: false, error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } }, 401, corsHeaders);
      }
      const config = await getD1PlatformConfig(d1, env);
      const botToken = String(env?.TELEGRAM_BOT_TOKEN || '').trim();
      if (!botToken) {
        return jsonResponse(
          {
            ok: false,
            error: {
              code: 'TELEGRAM_BOT_TOKEN_MISSING',
              message: 'TELEGRAM_BOT_TOKEN is required to verify channel membership.',
            },
          },
          503,
          corsHeaders
        );
      }

      const [chCheck, grpCheck] = await Promise.all([
        checkWorkerTelegramMembership(botToken, config.mandatoryUpdatesChannel, user.telegram_id),
        checkWorkerTelegramMembership(botToken, config.mandatoryDiscussionGroup, user.telegram_id),
      ]);
      if (!chCheck.isMember || !grpCheck.isMember) {
        return jsonResponse(
          {
            ok: false,
            error: {
              code: 'FORCE_JOIN_INCOMPLETE',
              message: `Please join both ${config.mandatoryUpdatesChannel} and ${config.mandatoryDiscussionGroup} in Telegram before verifying.`,
            },
          },
          400,
          corsHeaders
        );
      }

      const now = Date.now();
      await d1.batch([
        d1
          .prepare(`
            UPDATE users
            SET discussion_group_verified = 1,
                updates_channel_verified = 1,
                funnel_stage = CASE WHEN funnel_stage = 'BOT_STARTED' THEN 'CHANNEL_VERIFIED' ELSE funnel_stage END,
                last_active_at = ?
            WHERE id = ?
          `)
          .bind(now, user.id),
        d1
          .prepare(`
            UPDATE referrals
            SET funnel_status = CASE WHEN funnel_status = 'BOT_STARTED' THEN 'CHANNELS_JOINED' ELSE funnel_status END
            WHERE referred_user_id = ?
          `)
          .bind(user.id),
      ]);

      return jsonResponse(
        {
          ok: true,
          message: `Verified live membership in ${config.mandatoryUpdatesChannel} and ${config.mandatoryDiscussionGroup}!`,
        },
        200,
        corsHeaders
      );
    }

    // ========================================================================
    // 5. ADMIN LOGIN (POST /api/v1/admin/auth/login) — STRICTLY PRESERVES SUPER OWNER
    // ========================================================================
    if (url.pathname === '/api/v1/admin/auth/login' && request.method === 'POST' && d1) {
      const body = await request.json().catch(() => ({}));
      const identifier = String(body.emailOrUsername || '').trim();
      const password = String(body.password || '');
      const totpCode = String(body.totpCode || '').trim();

      const admin = await d1
        .prepare("SELECT * FROM admin_users WHERE (email = ? OR username = ?) AND status = 'ACTIVE'")
        .bind(identifier, identifier)
        .first();
      if (!admin) {
        return jsonResponse({ ok: false, error: { code: 'INVALID_CREDENTIALS', message: 'Invalid login credentials.' } }, 401, corsHeaders);
      }

      if (!verifyPassword(password, admin.password_hash)) {
        return jsonResponse({ ok: false, error: { code: 'INVALID_CREDENTIALS', message: 'Invalid login credentials.' } }, 401, corsHeaders);
      }

      if (!verifyTotpCode(admin.totp_secret, totpCode)) {
        return jsonResponse({ ok: false, error: { code: 'INVALID_TOTP_CODE', message: 'Invalid 6-digit Authenticator TOTP code.' } }, 401, corsHeaders);
      }

      const rawSessionToken = `adm_sess_${crypto.randomBytes(24).toString('hex')}`;
      const tokenHash = crypto.createHash('sha256').update(rawSessionToken).digest('hex');
      const now = Date.now();
      const expiresAt = now + 8 * 3600 * 1000;
      const clientIp = request.headers.get('CF-Connecting-IP') || '127.0.0.1';

      await d1.batch([
        d1
          .prepare(`
            INSERT INTO admin_sessions (
              session_id, admin_id, token_hash, totp_verified, ip_address, user_agent, expires_at, created_at
            ) VALUES (?, ?, ?, 1, ?, ?, ?, ?)
          `)
          .bind(
            `asess_${crypto.randomBytes(8).toString('hex')}`,
            admin.id,
            tokenHash,
            clientIp,
            request.headers.get('User-Agent') || 'CloudflareWorker',
            expiresAt,
            now
          ),
        d1
          .prepare('UPDATE admin_users SET last_login_at = ?, last_login_ip = ? WHERE id = ?')
          .bind(now, clientIp, admin.id),
      ]);

      return jsonResponse(
        {
          ok: true,
          sessionToken: rawSessionToken,
          admin: {
            id: admin.id,
            email: admin.email,
            username: admin.username,
            telegram_id: admin.telegram_id,
            role_name: admin.role_name,
            is_super_owner: admin.is_super_owner,
            permissions: JSON.parse(admin.permissions_json || '{}'),
          },
        },
        200,
        corsHeaders
      );
    }

    // ========================================================================
    // 6. WORKER & D1 HEALTH DIAGNOSTICS (GET /api/v1/health or root)
    // ========================================================================
    const healthReport = d1
      ? await getD1DatabaseHealth(d1)
      : {
          healthy: false,
          verifiedTableCount: 0,
          totalRequiredTables: Object.keys(REQUIRED_SCHEMA_SPEC).length,
          missingTables: Object.keys(REQUIRED_SCHEMA_SPEC),
        };

    const proofChannelId = env?.PROOF_STORAGE_CHANNEL_ID || env?.TELEGRAM_PROOF_CHANNEL_ID || '';

    return jsonResponse(
      {
        ok: Boolean(d1) && healthReport.healthy,
        service: 'CashVibe Shared Backend Worker (JavaScript + grammY + Cloudflare D1)',
        superOwner: {
          telegramId: String(env?.SUPER_ADMIN_ID || SUPER_OWNER_TELEGRAM_ID),
          adminLoginIdentifier: String(env?.ADMIN_LOGIN_ID || SUPER_OWNER_LOGIN_ID),
          credentialsPreserved: Boolean(healthReport.superOwnerCredentialsPreserved),
        },
        database: {
          bindingName: 'D1_DB',
          databaseName: 'cashvibe-db',
          databaseId: '0692fa7a-b07a-427f-abee-8e4425e559ed',
          connected: Boolean(d1),
          ...healthReport,
        },
        proofStorageArchitecture: {
          provider: 'TELEGRAM_PRIVATE_CHANNEL',
          channelConfigured: Boolean(proofChannelId),
          botTokenConfigured: Boolean(env?.TELEGRAM_BOT_TOKEN),
          buildSamplePrivateLink: buildTelegramPrivateMessageLink('-1002481920311', 42),
        },
        officialLinks: {
          botUsername: env?.TELEGRAM_BOT_USERNAME || 'CashVibeofficialbot',
          officialBotUrl: 'https://t.me/CashVibeofficialbot',
          supportGroupUrl: 'https://t.me/Cashvibehelp',
          updateChannelUrl: 'https://t.me/cashvibeUpdates',
        },
        bindingsConfigured: {
          d1Database: Boolean(d1),
          telegramProofChannel: Boolean(proofChannelId),
          telegramWebhookSecret: Boolean(env?.TELEGRAM_WEBHOOK_SECRET),
          deviceFingerprintSecret: Boolean(env?.DEVICE_FINGERPRINT_SECRET),
          queues: Boolean(env?.BROADCAST_QUEUE),
        },
      },
      Boolean(d1) && healthReport.healthy ? 200 : 503,
      corsHeaders
    );
  },

  async queue(batch) {
    for (const message of batch.messages) {
      message.ack();
    }
  },
};
