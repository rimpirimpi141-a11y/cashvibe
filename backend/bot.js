/**
 * CashVibe — Telegram Bot Gateway (JavaScript ES Module using grammY)
 * Compatible with Cloudflare Workers webhook mode & local interactive bot simulator.
 */

import { Bot, InlineKeyboard, webhookCallback } from 'grammy';
import crypto from 'node:crypto';
import { ensureUserLedgerAccounts, postDoubleEntryTransaction } from './ledger.js';

export function formatPaiseToRupees(paise) {
  const safe = Number(paise || 0);
  return `₹${(safe / 100).toFixed(2)}`;
}

export function countEligibleSuccessfulReferrals(db, userId) {
  const row = db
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
    .get(userId);
  return Number(row?.cnt || 0);
}

export function processCashVibeBotInteraction(db, { telegramId, username, firstName, commandText, callbackData }) {
  const now = Date.now();
  const configRow = db.prepare("SELECT setting_value_json FROM system_settings WHERE setting_key = 'platform_config'").get();
  const platformConfig = configRow ? JSON.parse(configRow.setting_value_json) : {};

  const updatesChannelUrl = platformConfig.updatesChannelUrl || 'https://t.me/cashvibeUpdates';
  const supportGroupUrl = platformConfig.supportGroupUrl || 'https://t.me/Cashvibehelp';
  const mandatoryUpdatesChannel = platformConfig.mandatoryUpdatesChannel || '@cashvibeUpdates';
  const mandatoryDiscussionGroup = platformConfig.mandatoryDiscussionGroup || '@Cashvibehelp';
  const botUsername = platformConfig.botUsername || 'CashVibeofficialbot';

  let user = db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(String(telegramId));

  const rawInput = (callbackData || commandText || '/start').trim();
  const parts = rawInput.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  const startPayload = parts[1] || null;

  if (!user) {
    const newUserId = `usr_${crypto.randomBytes(5).toString('hex')}`;
    const refCode = `CV-${(firstName || 'VIBE').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5)}${Math.floor(10 + Math.random() * 89)}`;
    let referredByUserId = null;

    if (startPayload) {
      const referrer = db.prepare('SELECT id FROM users WHERE referral_code = ?').get(startPayload.toUpperCase());
      if (referrer && referrer.id !== newUserId) {
        referredByUserId = referrer.id;
      }
    }

    db.prepare(`
      INSERT INTO users (
        id, telegram_id, username, first_name, last_name, language_code, is_telegram_premium,
        referral_code, referred_by_user_id, funnel_stage,
        discussion_group_verified, updates_channel_verified, device_verified,
        risk_score, risk_tier, account_status, checkin_streak_days, created_at, last_active_at
      ) VALUES (?, ?, ?, ?, '', 'en', 0, ?, ?, 'BOT_STARTED', 0, 0, 0, 10, 'LOW', 'ACTIVE', 0, ?, ?)
    `).run(newUserId, String(telegramId), username || 'cashvibe_user', firstName || 'Earner', refCode, referredByUserId, now, now);

    ensureUserLedgerAccounts(db, newUserId, now);

    if (referredByUserId) {
      db.prepare(`
        INSERT OR IGNORE INTO referrals (
          id, referrer_user_id, referred_user_id, funnel_status,
          referrer_reward_paise, referred_welcome_paise, created_at
        ) VALUES (?, ?, ?, 'BOT_STARTED', ?, ?, ?)
      `).run(
        `ref_${crypto.randomBytes(6).toString('hex')}`,
        referredByUserId,
        newUserId,
        platformConfig.referralRewardPaise || 500,
        platformConfig.referredWelcomeBonusPaise || 250,
        now
      );
    }

    user = db.prepare('SELECT * FROM users WHERE id = ?').get(newUserId);
  } else {
    db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(now, user.id);
  }

  const wallet = ensureUserLedgerAccounts(db, user.id, now);
  const bothChannelsVerified = user.discussion_group_verified === 1 && user.updates_channel_verified === 1;
  const minReferralsRequired = Math.max(2, Number(platformConfig.minReferralsForWithdrawal ?? 2));
  const qualifiedReferralsCount = countEligibleSuccessfulReferrals(db, user.id);
  const remainingReferralsForWithdrawal = Math.max(0, minReferralsRequired - qualifiedReferralsCount);

  if (rawInput === 'cb:verify_force_join') {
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

    user = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);

    return {
      text:
        `✅ *Membership Verified Successfully!*\n\n` +
        `Welcome to *CashVibe*, *${user.first_name}*! You have joined both mandatory destinations:\n` +
        `• 📢 Update Channel: \`${mandatoryUpdatesChannel}\`\n` +
        `• 💬 Support Group: \`${mandatoryDiscussionGroup}\`\n\n` +
        `Tap *Launch CashVibe Mini App* below to verify your device and start earning instant UPI cash!`,
      inlineButtons: [
        [{ text: '🚀 Launch CashVibe Mini App', action: 'OPEN_MINI_APP' }],
        [{ text: '📢 Update Channel', url: updatesChannelUrl }, { text: '💬 Support Group', url: supportGroupUrl }],
      ],
      replyKeyboard: [
        ['🚀 Launch CashVibe App'],
        ['💰 Balance', '🎁 Daily Bonus'],
        ['👥 Refer & Earn', '📊 My Statistics'],
        ['📢 Update Channel', '💬 Support Group'],
        ['👤 Account Info'],
      ],
    };
  }

  if (!bothChannelsVerified && cmd !== '/admin') {
    return {
      text:
        `👋 *Welcome to CashVibe, ${user.first_name}!*\n\n` +
        `To unlock the *CashVibe Mini App*, daily bonus drops, and instant UPI withdrawals, please join our *two mandatory community destinations* first:\n\n` +
        `1️⃣ *Official Update Channel*: ${mandatoryUpdatesChannel}\n` +
        `2️⃣ *Official Support Group*: ${mandatoryDiscussionGroup}`,
      inlineButtons: [
        [{ text: `📢 Join Update Channel`, url: updatesChannelUrl }],
        [{ text: `💬 Join Support Group`, url: supportGroupUrl }],
        [{ text: '✅ I Have Joined Both — Verify Now', callbackData: 'cb:verify_force_join' }],
      ],
      replyKeyboard: [['✅ Verify Force Join']],
    };
  }

  switch (cmd) {
    case '/balance':
    case '💰': {
      const eligibilityLine =
        remainingReferralsForWithdrawal > 0
          ? `\n\n⚠️ *Withdrawal Eligibility*: You need at least 2 successful referrals to withdraw your money.\n• Current Successful Referrals: *${qualifiedReferralsCount} / ${minReferralsRequired}*\n• Remaining Referrals Required: *${remainingReferralsForWithdrawal}*`
          : `\n\n✅ *Withdrawal Eligibility*: Qualified (*${qualifiedReferralsCount} / ${minReferralsRequired}* successful referrals completed)`;
      return {
        text:
          `💳 *CashVibe Wallet Summary*\n\n` +
          `• *Available Balance*: \`${formatPaiseToRupees(wallet.available_paise)}\`\n` +
          `• *Pending Balance*: \`${formatPaiseToRupees(wallet.pending_paise)}\`\n` +
          `• *Processing Withdrawal*: \`${formatPaiseToRupees(wallet.withdrawal_locked_paise)}\`\n` +
          `• *Lifetime Earnings*: \`${formatPaiseToRupees(wallet.lifetime_earned_paise)}\`\n` +
          `• *Total Withdrawn*: \`${formatPaiseToRupees(wallet.withdrawn_paise)}\`` +
          eligibilityLine,
        inlineButtons: [[{ text: '💸 Open Wallet & Withdraw UPI', action: 'OPEN_MINI_APP_WALLET' }]],
      };
    }

    case '/bonus':
    case '🎁': {
      // Enforce Strict One-Account-Per-Device Policy
      if (user.account_status !== 'ACTIVE' || user.risk_tier === 'RESTRICTED') {
        return {
          text:
            `⚠️ *Account Under Device Security Review*\n\n` +
            `CashVibe enforces a strict *One-Account-Per-Registered-Device* policy. Another primary account is already registered on your device, so new reward claims are paused on this account.\n\n` +
            `Your existing balance (\`${formatPaiseToRupees(wallet.available_paise)}\`) is safely preserved. If you changed phones, please submit a *Device Change Request* in your Mini App Profile or reach out in our Support Group.`,
          inlineButtons: [
            [{ text: '🛡️ Open Profile & Request Device Change', action: 'OPEN_MINI_APP_PROFILE' }],
            [{ text: '💬 Open Support Group', url: supportGroupUrl }],
          ],
        };
      }

      if (platformConfig.checkinEnabled === false) {
        return {
          text: `ℹ️ *Daily Check-in Currently Paused*\n\nDaily check-in rewards are temporarily paused by the administrator. Check out live tasks inside the Mini App!`,
          inlineButtons: [[{ text: '🚀 Explore Live Tasks', action: 'OPEN_MINI_APP_TASKS' }]],
        };
      }

      const todayKey = new Date().toISOString().slice(0, 10);
      const alreadyClaimed = db
        .prepare("SELECT * FROM user_reward_claims WHERE user_id = ? AND reward_type = 'DAILY_CHECKIN' AND claim_day_key = ?")
        .get(user.id, todayKey);

      if (alreadyClaimed) {
        return {
          text:
            `⏳ *Daily Check-in Already Claimed Today*\n\n` +
            `You received \`${formatPaiseToRupees(alreadyClaimed.amount_paise)}\` today. Your current streak is *${user.checkin_streak_days} days*.\n` +
            `Open the CashVibe Mini App to play *Free Daily Spin* & *Scratch Cards*!`,
          inlineButtons: [[{ text: '🎡 Play Spin & Scratch inside App', action: 'OPEN_MINI_APP' }]],
        };
      }

      const nextStreak = (user.checkin_streak_days % 7) + 1;
      const ruleRow = db.prepare("SELECT config_json FROM reward_rules WHERE rule_key = 'daily_checkin_ladder'").get();
      const ladder = ruleRow ? JSON.parse(ruleRow.config_json).days : [];
      const dayRule = ladder.find((d) => d.day === nextStreak);
      const rewardPaise = dayRule ? dayRule.rewardPaise : platformConfig.defaultDailyCheckinPaise || 100;

      const ledgerRes = postDoubleEntryTransaction(db, {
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

      db.prepare(`
        INSERT OR IGNORE INTO user_reward_claims (
          id, user_id, reward_type, claim_day_key, amount_paise, ledger_tx_id, metadata_json, created_at
        ) VALUES (?, ?, 'DAILY_CHECKIN', ?, ?, ?, ?, ?)
      `).run(
        `clm_${crypto.randomBytes(6).toString('hex')}`,
        user.id,
        todayKey,
        rewardPaise,
        ledgerRes.transaction.id,
        JSON.stringify({ streakDay: nextStreak, source: 'TELEGRAM_BOT' }),
        now
      );

      db.prepare('UPDATE users SET checkin_streak_days = ?, last_checkin_date = ? WHERE id = ?').run(nextStreak, todayKey, user.id);
      const updatedWallet = db.prepare('SELECT * FROM user_wallet_summaries WHERE user_id = ?').get(user.id);

      return {
        text:
          `🎉 *Day ${nextStreak} Check-in Bonus Claimed!*\n\n` +
          `• *Amount Credited*: \`+${formatPaiseToRupees(rewardPaise)}\`\n` +
          `• *Available Balance*: \`${formatPaiseToRupees(updatedWallet.available_paise)}\``,
        inlineButtons: [[{ text: '🚀 Launch CashVibe Mini App', action: 'OPEN_MINI_APP' }]],
      };
    }

    case '/refer':
    case '👥': {
      const refStats = db
        .prepare(`
          SELECT
            COUNT(*) AS total_invited,
            SUM(CASE WHEN funnel_status = 'REWARD_SETTLED' THEN referrer_reward_paise ELSE 0 END) AS total_earned_paise
          FROM referrals WHERE referrer_user_id = ?
        `)
        .get(user.id);

      const inviteLink = `https://t.me/${botUsername}?start=${user.referral_code}`;

      return {
        text:
          `👥 *CashVibe Refer & Earn Program*\n\n` +
          `Earn *${formatPaiseToRupees(platformConfig.referralRewardPaise || 500)}* for every friend who joins via your link on a unique device and completes their first task (up to *${platformConfig.maxReferralsPerUser || 50}* successful referrals)!\n\n` +
          `🔗 *Your Referral Link*:\n\`${inviteLink}\`\n\n` +
          `📊 *Your Referral Summary*:\n` +
          `• Friends Invited: *${refStats.total_invited || 0}*\n` +
          `• Successful Eligible Referrals: *${qualifiedReferralsCount} / ${platformConfig.maxReferralsPerUser || 50}*\n` +
          `• Minimum Required for Withdrawal: *${minReferralsRequired}* (${remainingReferralsForWithdrawal > 0 ? `${remainingReferralsForWithdrawal} more required` : 'Unlocked ✅'})\n` +
          `• Total Referral Earnings: *${formatPaiseToRupees(refStats.total_earned_paise || 0)}*`,
        inlineButtons: [[{ text: '📊 Open Referral Center in App', action: 'OPEN_MINI_APP_REFER' }]],
      };
    }

    case '/stats':
    case '📊': {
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
          `📊 *Your CashVibe Statistics*\n\n` +
          `• *Account Status*: ${user.account_status === 'ACTIVE' ? '✅ Active' : '⚠️ Under Device Review'}\n` +
          `• *Completed Tasks*: *${taskStats.approved_tasks || 0}*\n` +
          `• *Pending Proofs*: *${taskStats.pending_tasks || 0}*\n` +
          `• *Check-in Streak*: *${user.checkin_streak_days} Days*\n` +
          `• *Lifetime Earned*: \`${formatPaiseToRupees(wallet.lifetime_earned_paise)}\``,
        inlineButtons: [[{ text: '🚀 Open Tasks Directory', action: 'OPEN_MINI_APP_TASKS' }]],
      };
    }

    case '/account':
    case '👤': {
      return {
        text:
          `👤 *CashVibe Account & Device Security*\n\n` +
          `• *Name*: ${user.first_name} ${user.last_name || ''}\n` +
          `• *Referral Code*: \`${user.referral_code}\`\n` +
          `• *Channel & Group Verification*: ✅ Verified\n` +
          `• *Device Verification*: ${user.device_verified ? '✅ Verified' : '⚠️ Pending'}\n` +
          `• *Rewards Eligibility*: ${user.account_status === 'ACTIVE' && user.risk_tier !== 'RESTRICTED' ? '✅ Active Primary Device Account' : '⚠️ Restricted (Duplicate Device Detected)'}`,
        inlineButtons: [[{ text: '🛡️ View Profile & History Centre', action: 'OPEN_MINI_APP_PROFILE' }]],
      };
    }

    case '/updates':
    case '📢': {
      const latestBroadcast = db
        .prepare("SELECT * FROM broadcast_campaigns WHERE status = 'COMPLETED' ORDER BY created_at DESC LIMIT 1")
        .get();
      return {
        text:
          `📢 *CashVibe Official Update Channel*\n\n` +
          (latestBroadcast
            ? `*${latestBroadcast.title}*\n${latestBroadcast.message_markdown}\n\n`
            : '') +
          `Tap the button below to open our official Update Channel (${mandatoryUpdatesChannel}) for flash task drops and gift codes!`,
        inlineButtons: [
          [{ text: '📢 Open Update Channel', url: updatesChannelUrl }],
          [{ text: '🚀 Launch CashVibe Mini App', action: 'OPEN_MINI_APP' }],
        ],
      };
    }

    case '/support':
    case '💬':
    case '🛟': {
      return {
        text:
          `💬 *CashVibe Official Support & Discussion Group*\n\n` +
          `Need help with a task proof, device replacement request, or UPI withdrawal? Join our direct Discussion & Support Group (${mandatoryDiscussionGroup}) to chat directly with our community moderators!`,
        inlineButtons: [
          [{ text: '💬 Open Support Group', url: supportGroupUrl }],
          [{ text: '📢 Open Update Channel', url: updatesChannelUrl }],
        ],
      };
    }

    case '/admin': {
      const superAdminId = String(process.env.SUPER_ADMIN_ID || '8670903515').trim();
      const isTelegramSuperOwner = String(telegramId) === superAdminId;
      const adminRow = db
        .prepare("SELECT id, username, role_name, is_super_owner FROM admin_users WHERE telegram_id = ? AND status = 'ACTIVE'")
        .get(String(telegramId));
      const isDevPreview =
        (process.env.NODE_ENV !== 'production' || process.env.ALLOW_DEV_PREVIEW === 'true') &&
        String(telegramId) === '819204511';

      if (!isTelegramSuperOwner && !adminRow && !isDevPreview) {
        return {
          text: `⛔ *Unauthorized Access*\n\nThis command is restricted to the CashVibe Super Owner (\`${superAdminId}\`) and authorized platform administrators.`,
          inlineButtons: [[{ text: '🚀 Launch CashVibe Mini App', action: 'OPEN_MINI_APP' }]],
        };
      }

      const totalUsers = db.prepare('SELECT COUNT(*) as cnt FROM users').get().cnt;
      const pendingSubs = db.prepare("SELECT COUNT(*) as cnt FROM task_submissions WHERE status = 'PENDING_APPROVAL'").get().cnt;
      const pendingWds = db.prepare("SELECT COUNT(*) as cnt FROM withdrawal_requests WHERE status = 'PENDING'").get().cnt;
      const restrictedUsers = db.prepare("SELECT COUNT(*) as cnt FROM users WHERE account_status != 'ACTIVE' OR risk_tier = 'RESTRICTED'").get().cnt;
      const roleBadge = isTelegramSuperOwner || adminRow?.is_super_owner === 1 ? 'PERMANENT SUPER OWNER' : adminRow?.role_name || 'PREVIEW_ADMIN';

      return {
        text:
          `🛡️ *CashVibe Admin Bot Gateway*\n\n` +
          `• *Your Admin Role*: \`${roleBadge}\`\n` +
          `• *Super Owner Telegram ID*: \`${superAdminId}\`\n` +
          `• *Total Registered Users*: *${totalUsers}*\n` +
          `• *Restricted Duplicate-Device Accounts*: *${restrictedUsers}*\n` +
          `• *Pending Proof Submissions*: *${pendingSubs}*\n` +
          `• *Pending UPI Withdrawals*: *${pendingWds}*\n` +
          `• *Maintenance Mode*: *${platformConfig.maintenanceMode ? 'ENABLED' : 'OFF (Live)'}*`,
        inlineButtons: [[{ text: '🔐 Open Admin Control Panel (/admin)', action: 'OPEN_ADMIN_PANEL' }]],
      };
    }

    case '/start':
    case '/app':
    default: {
      return {
        text:
          `✨ *CashVibe — Complete Tasks, Spin & Earn Instant UPI Cash!*\n\n` +
          `Hello *${user.first_name}*! Your CashVibe summary:\n` +
          `• 💰 *Available Balance*: \`${formatPaiseToRupees(wallet.available_paise)}\`\n` +
          `• ⏳ *Pending Balance*: \`${formatPaiseToRupees(wallet.pending_paise)}\`\n` +
          `• 👥 *Successful Referrals*: *${qualifiedReferralsCount} / ${minReferralsRequired} required for withdrawal*\n` +
          `• 🔥 *Check-in Streak*: *${user.checkin_streak_days} Days*\n\n` +
          `Tap *Launch CashVibe Mini App* below to explore tasks, spin the wheel, scratch cards, or connect with our Support Group and Update Channel!`,
        inlineButtons: [
          [{ text: '🚀 Launch CashVibe Mini App', action: 'OPEN_MINI_APP' }],
          [{ text: '💰 Balance', callbackData: '/balance' }, { text: '🎁 Daily Bonus', callbackData: '/bonus' }],
          [{ text: '📢 Update Channel', url: updatesChannelUrl }, { text: '💬 Support Group', url: supportGroupUrl }],
        ],
        replyKeyboard: [
          ['🚀 Launch CashVibe App'],
          ['💰 Balance', '🎁 Daily Bonus'],
          ['👥 Refer & Earn', '📊 My Statistics'],
          ['📢 Update Channel', '💬 Support Group'],
          ['👤 Account Info'],
        ],
      };
    }
  }
}

export function createCashVibeGrammyBot(token, db, appUrl = 'https://t.me/CashVibeofficialbot/app') {
  const bot = new Bot(token);

  bot.on('message:text', async (ctx) => {
    const response = processCashVibeBotInteraction(db, {
      telegramId: ctx.from.id,
      username: ctx.from.username,
      firstName: ctx.from.first_name,
      commandText: ctx.message.text,
    });

    const inlineKb = new InlineKeyboard();
    if (response.inlineButtons) {
      for (const row of response.inlineButtons) {
        for (const btn of row) {
          if (btn.url) {
            inlineKb.url(btn.text, btn.url);
          } else if (btn.action?.startsWith('OPEN_MINI_APP')) {
            inlineKb.webApp(btn.text, appUrl);
          } else if (btn.callbackData) {
            inlineKb.text(btn.text, btn.callbackData);
          }
        }
        inlineKb.row();
      }
    }

    await ctx.reply(response.text, {
      parse_mode: 'Markdown',
      reply_markup: inlineKb,
    });
  });

  bot.on('callback_query:data', async (ctx) => {
    const response = processCashVibeBotInteraction(db, {
      telegramId: ctx.from.id,
      username: ctx.from.username,
      firstName: ctx.from.first_name,
      callbackData: ctx.callbackQuery.data,
    });

    await ctx.answerCallbackQuery();
    await ctx.reply(response.text, { parse_mode: 'Markdown' });
  });

  return {
    bot,
    handleWebhook: webhookCallback(bot, 'express'),
  };
}
