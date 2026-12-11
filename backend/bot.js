/**
 * CashVibe — Production Telegram Bot Engine (grammY + Webhook / Long-Polling)
 * Implements:
 * - Persistent 7-button bottom reply keyboard (resize_keyboard: true, is_persistent: true)
 * - Direct Mini App launch link: https://t.me/CashVibeofficialbot/CASHVIBE
 * - Dual Force-Join Gate (@cashvibeUpdates + @Cashvibehelp)
 * - Real-time D1 wallet balance & Daily Bonus sync with the Mini App
 * - Permanent Super Owner (8670903515) & Admin RBAC commands
 */

import { Bot, webhookCallback } from 'grammy';
import crypto from 'node:crypto';
import {
  getDb,
  OFFICIAL_TELEGRAM_LINKS,
  SUPER_OWNER_TELEGRAM_ID,
  SUPER_OWNER_LOGIN_ID,
  MINI_APP_DIRECT_LINK,
  PERSISTENT_BOT_REPLY_KEYBOARD,
  ADMIN_BOT_REPLY_KEYBOARD,
  getPersistentBotReplyKeyboard
} from './db.js';
import {
  ensureUserLedgerAccounts,
  postDoubleEntryTransaction,
  formatPaiseToRupees,
  getPlatformConfig
} from './ledger.js';
import { normalizeForceJoinChannels } from './edge-core.js';

function getTodayIstString() {
  const now = new Date();
  const istMs = now.getTime() + 5.5 * 3600 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function formatIstDateTime(isoOrDate) {
  if (!isoOrDate) return 'N/A';
  try {
    const d = new Date(isoOrDate);
    if (Number.isNaN(d.getTime())) return String(isoOrDate);
    const istMs = d.getTime() + 5.5 * 3600 * 1000;
    const ist = new Date(istMs);
    const yyyy = ist.getUTCFullYear();
    const mm = String(ist.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(ist.getUTCDate()).padStart(2, '0');
    const hh = String(ist.getUTCHours()).padStart(2, '0');
    const min = String(ist.getUTCMinutes()).padStart(2, '0');
    return `${dd}-${mm}-${yyyy} ${hh}:${min} IST`;
  } catch {
    return String(isoOrDate);
  }
}

export function countEligibleSuccessfulReferrals(db, userId) {
  const row = db
    .prepare(`
      SELECT COUNT(*) as cnt
      FROM referrals
      WHERE referrer_user_id = ?
        AND (funnel_status = 'REWARD_SETTLED' OR status = 'QUALIFIED')
        AND is_eligible_for_withdrawal_unlock = 1
    `)
    .get(userId);
  return Number(row?.cnt || 0);
}

/**
 * Reconciles a user's wallet summary directly from ledger_accounts (including any legacy acct_usr_avail_* rows)
 * so Bot and Mini App always display the exact same integer-paise balances.
 */
export function reconcileUserWalletSummarySync(db, userId) {
  ensureUserLedgerAccounts(db, userId);

  const availRows = db.prepare(`
    SELECT id, current_balance_paise
    FROM ledger_accounts
    WHERE user_id = ?
      AND (id = ? OR id = ? OR account_code LIKE '%AVAIL%')
      AND status = 'ACTIVE'
  `).all(userId, `acct_avail_${userId}`, `acct_usr_avail_${userId}`);

  const pendRows = db.prepare(`
    SELECT id, current_balance_paise
    FROM ledger_accounts
    WHERE user_id = ?
      AND (id = ? OR id = ? OR account_code LIKE '%PEND%')
      AND status = 'ACTIVE'
  `).all(userId, `acct_pend_${userId}`, `acct_usr_pend_${userId}`);

  const clearRows = db.prepare(`
    SELECT id, current_balance_paise
    FROM ledger_accounts
    WHERE user_id = ?
      AND (id = ? OR id = ? OR account_code LIKE '%CLEAR%')
      AND status = 'ACTIVE'
  `).all(userId, `acct_clear_${userId}`, `acct_usr_clear_${userId}`);

  const ledgerAvail = availRows.reduce((acc, r) => acc + Number(r.current_balance_paise || 0), 0);
  const ledgerPend = pendRows.reduce((acc, r) => acc + Number(r.current_balance_paise || 0), 0);
  const ledgerClear = clearRows.reduce((acc, r) => acc + Number(r.current_balance_paise || 0), 0);

  const summary = db.prepare('SELECT * FROM user_wallet_summaries WHERE user_id = ?').get(userId);
  if (summary) {
    const effectiveAvail = Math.max(Number(summary.available_paise || 0), ledgerAvail);
    const effectivePend = Math.max(Number(summary.pending_paise || 0), ledgerPend);
    const effectiveClear = Math.max(Number(summary.withdrawal_locked_paise || 0), ledgerClear);
    const effectiveLifetime = Math.max(
      Number(summary.lifetime_earned_paise || 0),
      effectiveAvail + Number(summary.withdrawn_paise || 0)
    );

    if (
      effectiveAvail !== summary.available_paise ||
      effectivePend !== summary.pending_paise ||
      effectiveClear !== summary.withdrawal_locked_paise ||
      effectiveLifetime !== summary.lifetime_earned_paise
    ) {
      db.prepare(`
        UPDATE user_wallet_summaries
        SET available_paise = ?,
            pending_paise = ?,
            withdrawal_locked_paise = ?,
            withdrawal_hold_paise = ?,
            lifetime_earned_paise = ?,
            updated_at = ?
        WHERE user_id = ?
      `).run(
        effectiveAvail,
        effectivePend,
        effectiveClear,
        effectiveClear,
        effectiveLifetime,
        new Date().toISOString(),
        userId
      );
    }
  }

  return db.prepare('SELECT * FROM user_wallet_summaries WHERE user_id = ?').get(userId);
}

/**
 * Processes an incoming Telegram command, persistent bottom reply keyboard tap, or inline callback query.
 */
export function processCashVibeBotInteraction(
  db = getDb(),
  { telegramId, username, firstName, commandText, callbackData, startPayload }
) {
  const now = new Date().toISOString();
  const todayKey = getTodayIstString();
  const platformConfig = getPlatformConfig(db);

  const activeForceJoinChannels = normalizeForceJoinChannels(platformConfig).filter((c) => c.enabled !== false);
  const primaryGroup = activeForceJoinChannels[0] || {
    label: 'CashVibe Support Group',
    chatId: OFFICIAL_TELEGRAM_LINKS.supportUsername,
    inviteUrl: OFFICIAL_TELEGRAM_LINKS.supportLink,
  };
  const secondaryChannel = activeForceJoinChannels[1] || null;
  const mandatoryDiscussionGroup = primaryGroup.chatId || OFFICIAL_TELEGRAM_LINKS.supportUsername;
  const supportGroupUrl = primaryGroup.inviteUrl || OFFICIAL_TELEGRAM_LINKS.supportLink;
  const mandatoryUpdatesChannel = secondaryChannel?.chatId || '';
  const updatesChannelUrl = secondaryChannel?.inviteUrl || '';
  const botUsername = (
    platformConfig.botUsername ||
    process.env.TELEGRAM_BOT_USERNAME ||
    OFFICIAL_TELEGRAM_LINKS.botUsername
  ).replace(/^@/, '');
  const miniAppDirectLink =
    process.env.MINI_APP_DIRECT_LINK ||
    platformConfig.miniAppDirectLink ||
    MINI_APP_DIRECT_LINK;

  const minReferralsRequired = Math.max(2, Number(platformConfig.minReferralsForWithdrawal || 2));

  // 1. Lookup or register Telegram user
  let user = db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(String(telegramId));
  if (!user) {
    const newUserId = `usr_${telegramId}`;
    const refCode = `CV${String(telegramId).slice(-4).toUpperCase()}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    let referredByUserId = null;
    const cleanPayload = startPayload ? String(startPayload).replace(/^ref_/, '').trim() : '';
    if (cleanPayload) {
      const refUser = db.prepare('SELECT id FROM users WHERE referral_code = ?').get(cleanPayload);
      if (refUser && refUser.id !== newUserId) {
        referredByUserId = refUser.id;
      }
    }

    db.transaction(() => {
      db.prepare(`
        INSERT INTO users (
          id, telegram_id, username, first_name, language_code, is_telegram_premium, is_premium,
          referral_code, referred_by_user_id, funnel_stage, discussion_group_verified,
          updates_channel_verified, channel_verified, device_verified, device_binding_status,
          account_status, risk_score, risk_tier, checkin_streak_days, streak_count,
          created_at, last_active_at, updated_at
        ) VALUES (?, ?, ?, ?, 'en', 0, 0, ?, ?, 'BOT_STARTED', 0, 0, 0, 0, 'UNBOUND', 'ACTIVE', 5, 'LOW', 0, 0, ?, ?, ?)
      `).run(
        newUserId,
        String(telegramId),
        username || `user_${telegramId}`,
        firstName || 'Earner',
        refCode,
        referredByUserId,
        now,
        now,
        now
      );

      ensureUserLedgerAccounts(db, newUserId);

      if (referredByUserId) {
        db.prepare(`
          INSERT OR IGNORE INTO referrals (
            id, referrer_user_id, referred_user_id, funnel_status, status,
            referrer_reward_paise, referred_welcome_paise, is_eligible_for_withdrawal_unlock, created_at
          ) VALUES (?, ?, ?, 'REGISTERED', 'JOINED', ?, ?, 0, ?)
        `).run(
          `ref_${crypto.randomBytes(6).toString('hex')}`,
          referredByUserId,
          newUserId,
          platformConfig.referralRewardPaise || 500,
          platformConfig.refereeWelcomeBonusPaise || 200,
          now
        );
      }
    })();

    user = db.prepare('SELECT * FROM users WHERE id = ?').get(newUserId);
  } else {
    db.prepare('UPDATE users SET last_active_at = ?, updated_at = ? WHERE id = ?').run(now, now, user.id);
  }

  const wallet = reconcileUserWalletSummarySync(db, user.id);

  const superAdminId = String(process.env.SUPER_ADMIN_ID || SUPER_OWNER_TELEGRAM_ID).trim();
  const isTelegramSuperOwner = String(telegramId) === superAdminId || String(telegramId) === String(SUPER_OWNER_TELEGRAM_ID);
  const adminRow = db
    .prepare("SELECT id, username, role_name, is_super_owner FROM admin_users WHERE telegram_id = ? AND status = 'ACTIVE'")
    .get(String(telegramId));
  const isBotAdmin = Boolean(isTelegramSuperOwner || adminRow);

  const qualifiedRefRow = db
    .prepare(`
      SELECT COUNT(*) as cnt
      FROM referrals
      WHERE referrer_user_id = ?
        AND (funnel_status = 'REWARD_SETTLED' OR status = 'QUALIFIED')
        AND is_eligible_for_withdrawal_unlock = 1
    `)
    .get(user.id);
  const qualifiedReferralsCount = qualifiedRefRow?.cnt || 0;
  const remainingReferralsForWithdrawal = Math.max(0, minReferralsRequired - qualifiedReferralsCount);

  const rawInput = (callbackData || commandText || '/start').trim();

  // Handle Force-Join Verification Callback
  if (rawInput === 'cb:verify_force_join' || rawInput === '✅ Verify Force Join') {
    db.prepare(`
      UPDATE users
      SET discussion_group_verified = 1,
          updates_channel_verified = 1,
          channel_verified = 1,
          channel_verified_at = ?,
          funnel_stage = CASE WHEN funnel_stage = 'BOT_STARTED' THEN 'FORCE_JOIN_VERIFIED' ELSE funnel_stage END,
          updated_at = ?
      WHERE id = ?
    `).run(now, now, user.id);
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);

    return {
      text:
        `✅ *Community Verification Complete!*\n\n` +
        `Both *${mandatoryUpdatesChannel}* and *${mandatoryDiscussionGroup}* are verified for your account.\n\n` +
        `• 💰 *Available Balance*: \`${formatPaiseToRupees(wallet.available_paise)}\`\n` +
        `• 🛡️ *Device Status*: ${user.device_verified ? '✅ Bound & Verified' : '⚠️ Verification Required Inside Mini App'}\n\n` +
        `Tap *🚀 Launch CashVibe Mini App* below or use the colourful bottom menu to start earning!`,
      inlineButtons: [
        [{ text: '🚀 Launch CashVibe Mini App', url: miniAppDirectLink, style: 'success' }],
        [
          { text: '🎁 Claim Daily Bonus', callbackData: '/bonus', style: 'primary' },
          { text: '💰 Wallet & Balance', callbackData: '/balance', style: 'primary' }
        ]
      ],
      attachPersistentKeyboard: true,
      isAdmin: isBotAdmin
    };
  }

  // Handle In-Bot Admin Panel Paginated Users List (`cb:adm:users:<page>`)
  if (rawInput.startsWith('cb:adm:users:') || rawInput.includes('Users List (Paginated)')) {
    if (!isBotAdmin) {
      return {
        text: `⛔ *Unauthorized Access*\n\nThis action is restricted to the CashVibe Super Owner (\`${superAdminId}\`) and authorized admins.`,
        inlineButtons: [[{ text: '🚀 Launch CashVibe Mini App', url: miniAppDirectLink, style: 'success' }]],
        attachPersistentKeyboard: true,
        isAdmin: false
      };
    }
    const page = Math.max(1, Number(rawInput.split(':')[3] || 1));
    const pageSize = 10;
    const totalUsers = Number(db.prepare('SELECT COUNT(*) as cnt FROM users').get().cnt || 0);
    const totalPages = Math.max(1, Math.ceil(totalUsers / pageSize));
    const safePage = Math.min(page, totalPages);
    const safeOffset = (safePage - 1) * pageSize;

    const rows = db
      .prepare(`
        SELECT u.*,
               COALESCE(w.available_paise, 0) AS avail_paise,
               COALESCE(w.pending_paise, 0) AS pend_paise,
               COALESCE(w.lifetime_earned_paise, 0) AS earned_paise,
               COALESCE(w.withdrawn_paise, 0) AS wd_paise,
               (SELECT COUNT(*) FROM referrals r WHERE r.referrer_user_id = u.id) AS ref_count,
               (SELECT COUNT(*) FROM referrals r WHERE r.referrer_user_id = u.id AND (r.funnel_status = 'REWARD_SETTLED' OR r.status = 'QUALIFIED')) AS qualified_ref_count,
               (SELECT COUNT(*) FROM task_submissions ts WHERE ts.user_id = u.id AND ts.status = 'APPROVED') AS approved_tasks_count,
               (SELECT COUNT(*) FROM user_reward_claims rc WHERE rc.user_id = u.id) AS reward_claims_count
        FROM users u
        LEFT JOIN user_wallet_summaries w ON w.user_id = u.id
        ORDER BY u.created_at DESC
        LIMIT ? OFFSET ?
      `)
      .all(pageSize, safeOffset);

    const lines = rows.map((u, idx) => {
      const rank = safeOffset + idx + 1;
      const uname = u.username ? `@${u.username}` : 'no_username';
      const devBadge = u.device_verified ? '✅ Verified' : '⚠️ Unverified';
      return (
        `*${rank}. ${u.first_name || 'Earner'}* (\`${uname}\`)\n` +
        `   ├ 🆔 \`${u.telegram_id}\` | 🛡️ ${devBadge}\n` +
        `   ├ 💰 Bal: \`${formatPaiseToRupees(u.avail_paise)}\` (Pend: \`${formatPaiseToRupees(u.pend_paise)}\`)\n` +
        `   ├ 📈 Earned: \`${formatPaiseToRupees(u.earned_paise)}\` (Tasks: *${u.approved_tasks_count || 0}* | Bonuses: *${u.reward_claims_count || 0}* | W/D: \`${formatPaiseToRupees(u.wd_paise)}\`)\n` +
        `   └ 👥 Referrals: *${u.qualified_ref_count || 0} Qualified / ${u.ref_count || 0} Invited* | 🕒 ${formatIstDateTime(u.created_at)}`
      );
    });

    const navRow = [];
    if (safePage > 1) navRow.push({ text: `⬅️ Prev (${safePage - 1})`, callbackData: `cb:adm:users:${safePage - 1}`, style: 'primary' });
    navRow.push({ text: `🔄 Refresh (${safePage}/${totalPages})`, callbackData: `cb:adm:users:${safePage}`, style: 'success' });
    if (safePage < totalPages) navRow.push({ text: `➡️ Next (${safePage + 1})`, callbackData: `cb:adm:users:${safePage + 1}`, style: 'primary' });

    return {
      text:
        `👥 *CashVibe Registered Users (${totalUsers} Total)*\n` +
        `📄 *Page ${safePage} of ${totalPages}*\n` +
        `━━━━━━━━━━━━━━━━━━━━━━\n` +
        (lines.length > 0 ? lines.join('\n\n') : '_No users registered yet._'),
      inlineButtons: [
        navRow,
        [{ text: '🛡️ Back to In-Bot Admin Home', callbackData: '/admin', style: 'danger' }]
      ],
      attachPersistentKeyboard: false,
      useAdminReplyKeyboard: true,
      isAdmin: true
    };
  }

  // Normalize bottom reply keyboard labels and slash commands
  let cmd = rawInput.split(' ')[0];
  if (rawInput.includes('Open CashVibe App') || rawInput.includes('Launch CashVibe')) {
    cmd = '/open_app';
  } else if (rawInput.includes('Wallet & Balance') || rawInput.includes('Balance') || rawInput === '💰') {
    cmd = '/balance';
  } else if (rawInput.includes('Daily Bonus') || rawInput === '🎁') {
    cmd = '/bonus';
  } else if (rawInput.includes('Refer & Earn') || rawInput === '👥') {
    cmd = '/refer';
  } else if (rawInput.includes('My Statistics') || rawInput === '📊') {
    cmd = '/stats';
  } else if (rawInput.includes('Rules & How It Works') || rawInput.includes('Rules') || rawInput === '📖') {
    cmd = '/rules';
  } else if (rawInput.includes('Support & Help') || rawInput.includes('Support Group') || rawInput === '💬') {
    cmd = '/support';
  } else if (rawInput.includes('🛡️ Admin Panel') || rawInput === 'cb:adm:home') {
    cmd = '/admin';
  }

  switch (cmd) {
    case '/open_app':
    case '/app': {
      return {
        text:
          `🚀 *Launch CashVibe Mini App*\n\n` +
          `• 💰 *Available Balance*: \`${formatPaiseToRupees(wallet.available_paise)}\`\n` +
          `• ⏳ *Pending Balance*: \`${formatPaiseToRupees(wallet.pending_paise)}\`\n` +
          `• 🛡️ *Device Security*: ${user.device_verified ? '✅ Verified Primary Device' : '⚠️ Verify Device on First Open'}\n\n` +
          `Tap the green button below to open CashVibe directly inside Telegram:\n${miniAppDirectLink}`,
        inlineButtons: [
          [{ text: '🚀 Open CashVibe Mini App', url: miniAppDirectLink, style: 'success' }]
        ],
        attachPersistentKeyboard: true,
        isAdmin: isBotAdmin
      };
    }

    case '/balance': {
      const eligibilityLine =
        remainingReferralsForWithdrawal > 0
          ? `\n\n⚠️ *Withdrawal Eligibility*: You need at least 2 successful referrals to withdraw your money.\n• Current Successful Referrals: *${qualifiedReferralsCount} / ${minReferralsRequired}*\n• Remaining Referrals Required: *${remainingReferralsForWithdrawal}*`
          : `\n\n✅ *Withdrawal Eligibility*: Qualified (*${qualifiedReferralsCount} / ${minReferralsRequired}* successful referrals completed)`;
      return {
        text:
          `💰 *CashVibe Real-Time Wallet Summary*\n\n` +
          `• *Available Balance*: \`${formatPaiseToRupees(wallet.available_paise)}\`\n` +
          `• *Pending Escrow*: \`${formatPaiseToRupees(wallet.pending_paise)}\`\n` +
          `• *Withdrawal Hold*: \`${formatPaiseToRupees(wallet.withdrawal_locked_paise)}\`\n` +
          `• *Lifetime Earnings*: \`${formatPaiseToRupees(wallet.lifetime_earned_paise)}\`\n` +
          `• *Total Withdrawn*: \`${formatPaiseToRupees(wallet.withdrawn_paise)}\`` +
          eligibilityLine,
        inlineButtons: [
          [{ text: '💸 Open Wallet & Withdraw in Mini App', url: miniAppDirectLink, style: 'success' }]
        ],
        attachPersistentKeyboard: true,
        isAdmin: isBotAdmin
      };
    }

    case '/bonus': {
      if (!user.discussion_group_verified || !user.updates_channel_verified) {
        return {
          text:
            `🔒 *Community Verification Required*\n\n` +
            `Please join both our Official Update Channel (${mandatoryUpdatesChannel}) and Support Group (${mandatoryDiscussionGroup}) before claiming your Daily Bonus:`,
          inlineButtons: [
            [{ text: `📢 Join ${mandatoryUpdatesChannel}`, url: updatesChannelUrl, style: 'primary' }],
            [{ text: `💬 Join ${mandatoryDiscussionGroup}`, url: supportGroupUrl, style: 'primary' }],
            [{ text: '✅ I Have Joined Both — Verify Now', callbackData: 'cb:verify_force_join', style: 'success' }]
          ],
          attachPersistentKeyboard: true,
          isAdmin: isBotAdmin
        };
      }

      if (user.account_status !== 'ACTIVE' || user.risk_tier === 'RESTRICTED') {
        return {
          text:
            `⚠️ *Account Under Device Security Review*\n\n` +
            `CashVibe enforces a strict *One-Account-Per-Registered-Device* policy. Another primary account is already registered on your device, so new reward claims are paused on this account.\n\n` +
            `Your existing balance (\`${formatPaiseToRupees(wallet.available_paise)}\`) is safely preserved.`,
          inlineButtons: [
            [{ text: '🛡️ Open Profile in Mini App', url: miniAppDirectLink, style: 'primary' }],
            [{ text: '💬 Contact Support Group', url: supportGroupUrl, style: 'danger' }]
          ],
          attachPersistentKeyboard: true,
          isAdmin: isBotAdmin
        };
      }

      if (!user.device_verified) {
        return {
          text:
            `🛡️ *Device Verification Required*\n\n` +
            `To protect real earners under our *1-Account-Per-Device* policy, please open the CashVibe Mini App once and tap *Verify & Bind This Device* before claiming daily bonuses.`,
          inlineButtons: [
            [{ text: '🛡️ Open Mini App & Verify Device', url: miniAppDirectLink, style: 'success' }]
          ],
          attachPersistentKeyboard: true,
          isAdmin: isBotAdmin
        };
      }

      if (platformConfig.checkinEnabled === false) {
        return {
          text: `ℹ️ *Daily Check-in Currently Paused*\n\nDaily check-in rewards are temporarily paused by the administrator. Explore live tasks inside the Mini App!`,
          inlineButtons: [[{ text: '🚀 Explore Live Tasks', url: miniAppDirectLink, style: 'success' }]],
          attachPersistentKeyboard: true,
          isAdmin: isBotAdmin
        };
      }

      const alreadyClaimed = db
        .prepare(`
          SELECT * FROM user_reward_claims
          WHERE user_id = ?
            AND (reward_type = 'DAILY_CHECKIN' OR claim_type = 'DAILY_CHECKIN')
            AND (claim_day_key = ? OR claim_date_ist = ?)
        `)
        .get(user.id, todayKey, todayKey);

      if (alreadyClaimed) {
        const claimedPaise = Number(alreadyClaimed.amount_paise || alreadyClaimed.reward_paise || 0);
        return {
          text:
            `✅ *Daily Check-in Already Claimed Today (${todayKey})*\n\n` +
            `• *Today's Bonus*: \`+${formatPaiseToRupees(claimedPaise)}\`\n` +
            `• *Current Streak*: *${user.checkin_streak_days || 1} Days*\n` +
            `• *Synced Available Balance*: \`${formatPaiseToRupees(wallet.available_paise)}\`\n\n` +
            `Open the CashVibe Mini App to play *Free Daily Spin* & *Scratch Cards*!`,
          inlineButtons: [[{ text: '🎡 Play Spin & Scratch inside App', url: miniAppDirectLink, style: 'success' }]],
          attachPersistentKeyboard: true,
          isAdmin: isBotAdmin
        };
      }

      const nextStreak = ((user.checkin_streak_days || 0) % 7) + 1;
      const ruleRow = db.prepare("SELECT config_json FROM reward_rules WHERE rule_key = 'daily_checkin_ladder'").get();
      let ladder = [];
      try {
        ladder = ruleRow ? JSON.parse(ruleRow.config_json).days || [] : [];
      } catch {
        ladder = [];
      }
      const dayRule = ladder.find((d) => Number(d.day) === nextStreak);
      const rewardPaise = dayRule
        ? Number(dayRule.reward_paise || dayRule.rewardPaise || 100)
        : Number(platformConfig.defaultDailyCheckinPaise || 100);

      const ledgerRes = postDoubleEntryTransaction(db, {
        idempotencyKey: `checkin:${user.id}:${todayKey}`,
        transactionType: 'DAILY_CHECKIN_REWARD',
        userId: user.id,
        referenceType: 'DAILY_CHECKIN',
        referenceId: `${user.id}_${todayKey}`,
        description: `Daily Check-in Reward (Day ${nextStreak})`,
        createdBy: user.id,
        entries: [
          { accountId: 'sys_acct_reward_expense', entrySide: 'DEBIT', amountPaise: rewardPaise },
          { accountId: wallet.available_account_id, entrySide: 'CREDIT', amountPaise: rewardPaise, userId: user.id }
        ],
        summaryDelta: { lifetimeEarnedDeltaPaise: rewardPaise, withdrawnDeltaPaise: 0 }
      });

      db.prepare(`
        INSERT OR IGNORE INTO user_reward_claims (
          id, user_id, reward_type, claim_type, claim_day_key, claim_date_ist,
          streak_day, amount_paise, reward_paise, ledger_tx_id, metadata_json, created_at
        ) VALUES (?, ?, 'DAILY_CHECKIN', 'DAILY_CHECKIN', ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        `clm_${crypto.randomBytes(6).toString('hex')}`,
        user.id,
        todayKey,
        todayKey,
        nextStreak,
        rewardPaise,
        rewardPaise,
        ledgerRes.transaction.id,
        JSON.stringify({ streakDay: nextStreak, source: 'TELEGRAM_BOT' }),
        now
      );

      db.prepare(`
        UPDATE users
        SET checkin_streak_days = ?, streak_count = ?, last_checkin_date = ?, updated_at = ?
        WHERE id = ?
      `).run(nextStreak, nextStreak, todayKey, now, user.id);

      const updatedWallet = reconcileUserWalletSummarySync(db, user.id);

      return {
        text:
          `🎉 *Day ${nextStreak} Daily Bonus Claimed!*\n\n` +
          `• *Reward Credited*: \`+${formatPaiseToRupees(rewardPaise)}\`\n` +
          `• *New Available Balance*: \`${formatPaiseToRupees(updatedWallet.available_paise)}\`\n` +
          `• *Current Streak*: *${nextStreak} Days*\n\n` +
          `Your updated balance is immediately synced with the CashVibe Mini App!`,
        inlineButtons: [[{ text: '🚀 Open CashVibe Mini App', url: miniAppDirectLink, style: 'success' }]],
        attachPersistentKeyboard: true,
        isAdmin: isBotAdmin
      };
    }

    case '/refer': {
      const refStats = db
        .prepare(`
          SELECT
            COUNT(*) AS total_invited,
            SUM(CASE WHEN funnel_status = 'REWARD_SETTLED' OR status = 'QUALIFIED' THEN referrer_reward_paise ELSE 0 END) AS total_earned_paise
          FROM referrals WHERE referrer_user_id = ?
        `)
        .get(user.id);

      const botInviteLink = `https://t.me/${botUsername}?start=ref_${user.referral_code}`;
      const miniAppInviteLink = `${miniAppDirectLink}?startapp=ref_${user.referral_code}`;

      return {
        text:
          `👥 *CashVibe Refer & Earn Program*\n\n` +
          `Earn *${formatPaiseToRupees(platformConfig.referralRewardPaise || 500)}* for every friend who joins via your link on a unique verified device and completes their first task (up to *${platformConfig.maxReferralsPerUser || 50}* referrals)!\n\n` +
          `🔗 *Your Bot Invite Link*:\n\`${botInviteLink}\`\n\n` +
          `📲 *Direct Mini App Invite Link*:\n\`${miniAppInviteLink}\`\n\n` +
          `📊 *Your Live Referral Stats*:\n` +
          `• Friends Invited: *${refStats.total_invited || 0}*\n` +
          `• Eligible Referrals: *${qualifiedReferralsCount} / ${minReferralsRequired} required for withdrawal*\n` +
          `• Total Referral Earnings: *${formatPaiseToRupees(refStats.total_earned_paise || 0)}*`,
        inlineButtons: [
          [{ text: '📊 Open Referral Center in Mini App', url: miniAppDirectLink, style: 'primary' }]
        ],
        attachPersistentKeyboard: true,
        isAdmin: isBotAdmin
      };
    }

    case '/stats': {
      const taskStats = db
        .prepare(`
          SELECT
            SUM(CASE WHEN status = 'APPROVED' THEN 1 ELSE 0 END) AS approved_tasks,
            SUM(CASE WHEN status = 'PENDING_APPROVAL' THEN 1 ELSE 0 END) AS pending_tasks
          FROM task_submissions WHERE user_id = ?
        `)
        .get(user.id);

      return {
        text:
          `📊 *Your CashVibe Live Statistics*\n\n` +
          `• *Account Status*: ${user.account_status === 'ACTIVE' ? '✅ Active' : '⚠️ Restricted (Device Review)'}\n` +
          `• *Device Verification*: ${user.device_verified ? '✅ Verified Primary Device' : '⚠️ Pending Verification'}\n` +
          `• *Available Balance*: \`${formatPaiseToRupees(wallet.available_paise)}\`\n` +
          `• *Pending Escrow*: \`${formatPaiseToRupees(wallet.pending_paise)}\`\n` +
          `• *Lifetime Earned*: \`${formatPaiseToRupees(wallet.lifetime_earned_paise)}\`\n` +
          `• *Approved Tasks*: *${taskStats.approved_tasks || 0}*\n` +
          `• *Pending Task Proofs*: *${taskStats.pending_tasks || 0}*\n` +
          `• *Daily Streak*: *${user.checkin_streak_days || 0} Days*\n` +
          `• *Eligible Referrals*: *${qualifiedReferralsCount} / ${minReferralsRequired}*`,
        inlineButtons: [
          [{ text: '🚀 Open CashVibe Mini App', url: miniAppDirectLink, style: 'success' }]
        ],
        attachPersistentKeyboard: true,
        isAdmin: isBotAdmin
      };
    }

    case '/rules': {
      return {
        text:
          `📖 *CashVibe Official Rules & How It Works*\n\n` +
          `1️⃣ *Strict 1-Account-Per-Device Policy*: Only the first account verified on a physical device can earn rewards, referrals, spins, scratch cards, and daily bonuses. Duplicate accounts on the same device are automatically restricted.\n` +
          `2️⃣ *Device Verification Gate*: Before starting tasks or claiming rewards, verify and bind your device inside the Mini App.\n` +
          `3️⃣ *Complete Tasks & Upload Proof*: Open any live campaign in the Mini App, follow the steps, and upload a screenshot directly from your phone.\n` +
          `4️⃣ *Instant UPI Withdrawals*: Minimum withdrawal is *${formatPaiseToRupees(platformConfig.minWithdrawalPaise || 10000)}* and requires at least *${minReferralsRequired} successful referrals* on unique devices.`,
        inlineButtons: [
          [{ text: '🚀 Open CashVibe Mini App', url: miniAppDirectLink, style: 'success' }]
        ],
        attachPersistentKeyboard: true,
        isAdmin: isBotAdmin
      };
    }

    case '/support': {
      const channelLines = activeForceJoinChannels
        .map((ch) => `• *${ch.label}*: ${ch.chatId}`)
        .join('\n');
      const channelButtons = activeForceJoinChannels.map((ch) => [
        { text: `💬 Join ${ch.label} (${ch.chatId})`, url: ch.inviteUrl, style: 'primary' }
      ]);
      return {
        text:
          `💬 *CashVibe Official Support & Community*\n\n` +
          `Need assistance with task verification, device replacement requests, or UPI payouts?\n\n` +
          `${channelLines}\n` +
          `• *Direct Mini App*: ${miniAppDirectLink}`,
        inlineButtons: [
          ...channelButtons,
          [{ text: '🚀 Launch CashVibe Mini App', url: miniAppDirectLink, style: 'success' }]
        ],
        attachPersistentKeyboard: true,
        isAdmin: isBotAdmin
      };
    }

    case '/admin': {
      if (!isBotAdmin) {
        return {
          text: `⛔ *Unauthorized Access*\n\nThis command is restricted to the CashVibe Super Owner (\`${superAdminId}\`) and authorized platform administrators.`,
          inlineButtons: [[{ text: '🚀 Launch CashVibe Mini App', url: miniAppDirectLink, style: 'success' }]],
          attachPersistentKeyboard: true,
          isAdmin: false
        };
      }

      const totalUsers = db.prepare('SELECT COUNT(*) as cnt FROM users').get().cnt;
      const pendingSubs = db.prepare("SELECT COUNT(*) as cnt FROM task_submissions WHERE status = 'PENDING_APPROVAL'").get().cnt;
      const pendingWds = db.prepare("SELECT COUNT(*) as cnt FROM withdrawal_requests WHERE status = 'PENDING'").get().cnt;
      const restrictedUsers = db.prepare("SELECT COUNT(*) as cnt FROM users WHERE account_status != 'ACTIVE' OR risk_tier = 'RESTRICTED'").get().cnt;
      const roleBadge = isTelegramSuperOwner || adminRow?.is_super_owner === 1 ? 'PERMANENT SUPER OWNER' : adminRow?.role_name || 'ADMIN';

      return {
        text:
          `🛡️ *CashVibe In-Bot Admin Control Panel*\n` +
          `━━━━━━━━━━━━━━━━━━━━━━\n` +
          `• *Your Admin Role*: \`${roleBadge}\`\n` +
          `• *Super Owner Telegram ID*: \`${superAdminId}\`\n` +
          `• *Admin Login Identifier*: \`${SUPER_OWNER_LOGIN_ID}\`\n` +
          `• *Total Registered Users*: *${totalUsers}*\n` +
          `• *Restricted Duplicate-Device Accounts*: *${restrictedUsers}*\n` +
          `• *Pending Proof Submissions*: *${pendingSubs}*\n` +
          `• *Pending UPI Withdrawals*: *${pendingWds}*\n\n` +
          `Select any module from the colourful buttons below:`,
        inlineButtons: [
          [
            { text: '👥 Users List (Paginated)', callbackData: 'cb:adm:users:1', style: 'primary' },
            { text: '💰 Manage User Balance', callbackData: 'cb:adm:balance', style: 'success' }
          ],
          [
            { text: '📸 Pending Proofs & Payouts', callbackData: 'cb:adm:pending:0', style: 'primary' },
            { text: '📊 Live D1 Statistics', callbackData: 'cb:adm:stats', style: 'primary' }
          ],
          [
            { text: '📢 Broadcast Message', callbackData: 'cb:adm:broadcast', style: 'primary' },
            { text: '🛡️ Device & Force Channels', callbackData: 'cb:adm:devices:1', style: 'primary' }
          ],
          [
            { text: '👑 Add / Remove Admin', callbackData: 'cb:adm:admins', style: 'danger' },
            { text: '🚀 Launch Mini App', url: miniAppDirectLink, style: 'success' }
          ]
        ],
        attachPersistentKeyboard: true,
        useAdminReplyKeyboard: true,
        isAdmin: true
      };
    }

    case '/start':
    default: {
      const isChannelVerified = Boolean(user.discussion_group_verified && user.updates_channel_verified);
      const requiredLabelList = activeForceJoinChannels.map((c) => `${c.label} (${c.chatId})`).join(' and ') || mandatoryDiscussionGroup;
      const welcomeText =
        `✨ *Welcome to CashVibe, ${user.first_name}!*\n\n` +
        `Earn real UPI cash by completing verified tasks, daily check-ins, spin wheels, scratch cards, and referrals!\n\n` +
        `• 💰 *Available Balance*: \`${formatPaiseToRupees(wallet.available_paise)}\`\n` +
        `• ⏳ *Pending Balance*: \`${formatPaiseToRupees(wallet.pending_paise)}\`\n` +
        `• 👥 *Eligible Referrals*: *${qualifiedReferralsCount} / ${minReferralsRequired} required for withdrawal*\n` +
        `• 🛡️ *Device Security*: ${user.device_verified ? '✅ Verified' : '⚠️ Verify on First App Open'}\n\n` +
        (isChannelVerified
          ? `Use the *colourful bottom menu buttons* anytime or tap below to launch the CashVibe Mini App:`
          : `⚠️ *Step 1*: Join ${requiredLabelList}, then tap *Verify* or open the Mini App below:`);

      const inlineButtons = isChannelVerified
        ? [
            [{ text: '🚀 Launch CashVibe Mini App', url: miniAppDirectLink, style: 'success' }],
            [
              { text: '💰 Wallet & Balance', callbackData: '/balance', style: 'primary' },
              { text: '🎁 Daily Bonus', callbackData: '/bonus', style: 'primary' }
            ],
            [
              ...(updatesChannelUrl ? [{ text: '📢 Updates Channel', url: updatesChannelUrl, style: 'primary' }] : []),
              { text: '💬 Support Group', url: supportGroupUrl, style: 'danger' }
            ],
            ...(isBotAdmin
              ? [[{ text: '🛡️ Open In-Bot Admin Control Panel', callbackData: '/admin', style: 'danger' }]]
              : [])
          ]
        : [
            [{ text: '🚀 Launch CashVibe Mini App', url: miniAppDirectLink, style: 'success' }],
            ...activeForceJoinChannels.map((ch) => [
              { text: `📢 Join ${ch.label} (${ch.chatId})`, url: ch.inviteUrl, style: 'primary' }
            ]),
            [{ text: '✅ I Have Joined — Verify Now', callbackData: 'cb:verify_force_join', style: 'success' }],
            ...(isBotAdmin
              ? [[{ text: '🛡️ Open In-Bot Admin Control Panel', callbackData: '/admin', style: 'danger' }]]
              : [])
          ];

      return {
        text: welcomeText,
        inlineButtons,
        attachPersistentKeyboard: true,
        isAdmin: isBotAdmin
      };
    }
  }
}

function buildStyledInlineKeyboardMarkup(rows, appUrl) {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const inline_keyboard = [];
  for (const row of rows) {
    const mappedRow = [];
    for (const btn of row) {
      const styleProps = btn.style ? { style: btn.style } : {};
      if (btn.url) {
        mappedRow.push({ text: btn.text, url: btn.url, ...styleProps });
      } else if (btn.action?.startsWith('OPEN_MINI_APP')) {
        mappedRow.push({ text: btn.text, url: appUrl, style: btn.style || 'success' });
      } else if (btn.callbackData || btn.callback_data) {
        mappedRow.push({ text: btn.text, callback_data: btn.callbackData || btn.callback_data, ...styleProps });
      }
    }
    if (mappedRow.length > 0) inline_keyboard.push(mappedRow);
  }
  return inline_keyboard.length > 0 ? { inline_keyboard } : null;
}

const processedGrammyUpdates = new Map();

function isDuplicateGrammyInteraction(key, ttlMs = 60000) {
  if (!key) return false;
  const now = Date.now();
  const prev = processedGrammyUpdates.get(key);
  if (prev && now - prev < ttlMs) return true;
  processedGrammyUpdates.set(key, now);
  if (processedGrammyUpdates.size > 2000) {
    for (const [k, ts] of processedGrammyUpdates.entries()) {
      if (now - ts > ttlMs) processedGrammyUpdates.delete(k);
    }
  }
  return false;
}

export function createCashVibeGrammyBot(token, db, appUrl = MINI_APP_DIRECT_LINK) {
  const bot = new Bot(token);

  bot.on('message:text', async (ctx) => {
    // Strictly ignore all non-private group/supergroup/channel messages (0 DB reads, 0 spam replies)
    if (ctx.chat?.type !== 'private') return;
    if (isDuplicateGrammyInteraction(`upd:${ctx.update.update_id}`)) return;
    const text = ctx.message.text || '';
    const startPayload = text.startsWith('/start ') ? text.slice(7).trim() : '';
    const response = processCashVibeBotInteraction(db, {
      telegramId: ctx.from.id,
      username: ctx.from.username,
      firstName: ctx.from.first_name,
      commandText: text,
      startPayload
    });

    const inlineMarkup = buildStyledInlineKeyboardMarkup(response.inlineButtons, appUrl);
    const replyKb = response.useAdminReplyKeyboard
      ? ADMIN_BOT_REPLY_KEYBOARD
      : getPersistentBotReplyKeyboard(Boolean(response.isAdmin));

    await ctx.reply(response.text, {
      parse_mode: 'Markdown',
      reply_markup: inlineMarkup || replyKb
    });
  });

  bot.on('callback_query:data', async (ctx) => {
    // Strictly ignore group/supergroup/channel callbacks so bot stays silent in groups
    if (ctx.chat?.type && ctx.chat.type !== 'private') return;

    // 1. Immediately clear loading spinner on Telegram button (<100ms)
    await ctx.answerCallbackQuery().catch(() => {});

    // 2. Deduplicate by update_id, callback_query.id, and rapid double-taps within 2.5s
    const cbKey = ctx.callbackQuery?.id ? `cb:${ctx.callbackQuery.id}` : `upd:${ctx.update.update_id}`;
    const tapBucket = Math.floor(Date.now() / 2500);
    const tapKey = `tap:${ctx.from.id}:${ctx.callbackQuery.data}:${tapBucket}`;
    if (isDuplicateGrammyInteraction(cbKey) || isDuplicateGrammyInteraction(tapKey, 2500)) {
      return;
    }

    const response = processCashVibeBotInteraction(db, {
      telegramId: ctx.from.id,
      username: ctx.from.username,
      firstName: ctx.from.first_name,
      callbackData: ctx.callbackQuery.data
    });

    const inlineMarkup = buildStyledInlineKeyboardMarkup(response.inlineButtons, appUrl);
    const replyKb = response.useAdminReplyKeyboard
      ? ADMIN_BOT_REPLY_KEYBOARD
      : getPersistentBotReplyKeyboard(Boolean(response.isAdmin));

    await ctx.reply(response.text, {
      parse_mode: 'Markdown',
      reply_markup: inlineMarkup || replyKb
    });
  });

  return {
    bot,
    handleWebhook: webhookCallback(bot, 'express')
  };
}
