import React from 'react';
import {
  Send,
  ShieldCheck,
  Gift,
  Wallet,
  Sparkles,
  Lock,
  ArrowUpRight,
  Smartphone,
  CheckCircle2,
  Bot,
} from 'lucide-react';
import { CASHVIBE_IMAGES, formatPaise, SafeIllustratedImage } from '../utils/format';

interface BrowserLandingGateProps {
  platform: any;
  onLaunchDevMiniApp: () => void;
  onOpenBotSimulator: () => void;
  onOpenAdminPanel: () => void;
}

export const BrowserLandingGate: React.FC<BrowserLandingGateProps> = ({
  platform,
  onLaunchDevMiniApp,
  onOpenBotSimulator,
  onOpenAdminPanel,
}) => {
  const botUsername = platform?.botUsername || 'CashVibeofficialbot';
  const officialBotUrl = platform?.officialBotUrl || `https://t.me/${botUsername}`;
  const activeChannels: Array<{ id?: string; label?: string; chatId?: string; inviteUrl?: string }> = Array.isArray(
    platform?.activeForceJoinChannels
  )
    ? platform.activeForceJoinChannels
    : [];
  const supportGroupUrl =
    platform?.supportGroupUrl ||
    activeChannels[0]?.inviteUrl ||
    'https://t.me/Cashvibehelp';
  const rawUpdateChannelUrl =
    platform?.updatesChannelUrl || platform?.updateChannelUrl || '';
  const updateChannelUrl =
    rawUpdateChannelUrl && !/cashvibeupdates/i.test(rawUpdateChannelUrl)
      ? rawUpdateChannelUrl
      : '';
  const activeCommunityNames =
    activeChannels.length > 0
      ? activeChannels.map((c) => c.chatId || c.label).filter(Boolean).join(' & ')
      : platform?.mandatoryDiscussionGroup || '@Cashvibehelp';
  const publicStats = platform?.publicStats || {
    total_users: 0,
    total_tasks_completed: 0,
    total_earned_paise: 0,
    total_withdrawn_paise: 0,
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-emerald-50/70 via-white to-violet-50/60 dark:from-slate-950 dark:via-slate-900 dark:to-indigo-950/60 text-slate-900 dark:text-slate-100">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 backdrop-blur-xl bg-white/80 dark:bg-slate-900/80 border-b border-slate-200/80 dark:border-slate-800">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-8 px-6 py-4">
          <a
            href="#top"
            className="font-display text-xl font-extrabold tracking-tight bg-gradient-to-r from-emerald-600 via-indigo-600 to-purple-600 bg-clip-text text-transparent whitespace-nowrap shrink-0"
          >
            CashVibe
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#telegram-only" className="hover:text-emerald-600 transition-colors whitespace-nowrap shrink-0">
              Telegram Mini App
            </a>
            {updateChannelUrl && (
              <a href={updateChannelUrl} target="_blank" rel="noreferrer" className="hover:text-emerald-600 transition-colors whitespace-nowrap shrink-0">
                Updates Channel
              </a>
            )}
            <a href={supportGroupUrl} target="_blank" rel="noreferrer" className="hover:text-emerald-600 transition-colors whitespace-nowrap shrink-0">
              Support Group
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <a
              href={officialBotUrl}
              target="_blank"
              rel="noreferrer"
              className="px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-emerald-500 via-teal-500 to-blue-600 rounded-xl shadow-md shadow-emerald-500/20 hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              Open in Telegram
            </a>
          </div>
        </div>
      </header>

      {/* Main 2-Column Hero Split */}
      <main className="max-w-7xl mx-auto px-6 py-12 lg:py-16">
        <div id="telegram-only" className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          {/* Left Column: Telegram-Only Gate Notice & Actions */}
          <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
            <div className="text-xs font-semibold tracking-wide text-emerald-700 dark:text-emerald-400">
              Official Telegram Mini App Ecosystem · Verified UPI Rewards
            </div>

            <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-[1.12]">
              CashVibe Runs Exclusively Inside{' '}
              <span className="bg-gradient-to-r from-emerald-500 via-blue-600 to-purple-600 bg-clip-text text-transparent">
                Telegram Mini Apps
              </span>
            </h1>

            <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
              You have opened CashVibe in a standard web browser. To protect your rewards with cryptographic Telegram authentication, device verification, and our double-entry paise wallet ledger, the earning experience is accessible exclusively through our official Telegram Bot and Mini App.
            </p>

            {/* Primary Launch & Dev Preview Controls */}
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <a
                href={officialBotUrl}
                target="_blank"
                rel="noreferrer"
                className="px-6 py-3.5 rounded-2xl bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white font-semibold text-sm shadow-lg shadow-blue-600/25 hover:opacity-95 active:scale-[0.98] transition-all flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Send className="w-4 h-4" />
                Launch @{botUsername} on Telegram
                <ArrowUpRight className="w-4 h-4" />
              </a>

              {updateChannelUrl && (
                <a
                  href={updateChannelUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-3.5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-semibold text-sm hover:border-blue-400 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  📢 Official Updates
                </a>
              )}

              <a
                href={supportGroupUrl}
                target="_blank"
                rel="noreferrer"
                className="px-4 py-3.5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-semibold text-sm hover:border-emerald-400 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                💬 Support Group ({platform?.mandatoryDiscussionGroup || '@Cashvibehelp'})
              </a>

              {platform?.devPreviewAllowed && (
                <button
                  onClick={onLaunchDevMiniApp}
                  className="px-5 py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-semibold text-sm shadow-lg shadow-emerald-600/20 hover:opacity-95 active:scale-[0.98] transition-all flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Smartphone className="w-4 h-4" />
                  Enter AI Studio Dev Preview (Mini App)
                </button>
              )}

              {platform?.devPreviewAllowed && (
                <button
                  onClick={onOpenBotSimulator}
                  className="px-4 py-3.5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-semibold text-sm hover:border-purple-400 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Bot className="w-4 h-4 text-purple-600" />
                  Test Bot Gateway
                </button>
              )}
            </div>

            {/* Unboxed Metadata Highlights */}
            <div className="pt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>8 Colourful Task Categories</span>
              <span aria-hidden="true">·</span>
              <span>Daily Spin & Golden Scratch Cards</span>
              <span aria-hidden="true">·</span>
              <span>Integer-Paise Double-Entry Ledger</span>
              <span aria-hidden="true">·</span>
              <span>One-Account-Per-Device Protection</span>
            </div>
          </div>

          {/* Right Column: Vibrant Custom Illustration & QR Gateway Card */}
          <div className="lg:col-span-5 flex flex-col justify-between rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 shadow-xl shadow-indigo-950/5 overflow-hidden">
            <div className="relative h-64 sm:h-72 w-full overflow-hidden">
              <SafeIllustratedImage
                src={CASHVIBE_IMAGES.BROWSER_GATE_HERO}
                alt="CashVibe Telegram Rewards Illustration"
                className="w-full h-full object-cover"
                fallbackTitle="CashVibe Telegram Rewards"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent flex items-end p-6">
                <div className="text-white">
                  <div className="text-xs font-medium text-emerald-300">Instant Telegram Verification</div>
                  <div className="font-display text-lg font-bold">Scan or Tap to Open Inside Telegram</div>
                </div>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="font-display font-bold text-base text-slate-900 dark:text-white">
                    Official Telegram Bot Gateway
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Join {activeCommunityNames} via the bot to unlock your wallet.
                  </p>
                </div>
                <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500 via-teal-500 to-blue-600 p-0.5 shrink-0 flex items-center justify-center shadow-md">
                  <div className="w-full h-full bg-white dark:bg-slate-900 rounded-[14px] flex flex-col items-center justify-center text-[10px] font-mono font-bold text-slate-800 dark:text-slate-200">
                    <Send className="w-5 h-5 text-blue-600 mb-0.5" />
                    @{botUsername.slice(0, 8)}
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Protected by cryptographic Telegram authentication & device verification</span>
              </div>
            </div>
          </div>
        </div>

        {/* Full-Width 4-Column Live Platform Proof Strip Below Hero */}
        <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">Verified Telegram Earners</div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {Number(publicStats.total_users || 0).toLocaleString('en-IN')}
            </div>
            <div className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">Active across Bot & Mini App</div>
          </div>

          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">Total Lifetime Rewards Credited</div>
            <div className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {formatPaise(publicStats.total_earned_paise)}
            </div>
            <div className="mt-1 text-xs text-slate-500">100% Double-Entry Audited</div>
          </div>

          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">Approved Task Completions</div>
            <div className="mt-1 font-mono text-2xl font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
              {Number(publicStats.total_tasks_completed || 0).toLocaleString('en-IN')}
            </div>
            <div className="mt-1 text-xs text-slate-500">Auto-Join & Screenshot Verified</div>
          </div>

          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            <div className="text-xs text-slate-500 dark:text-slate-400">Minimum UPI Withdrawal</div>
            <div className="mt-1 font-mono text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
              {formatPaise(platform?.minWithdrawalPaise || 5000)}
            </div>
            <div className="mt-1 text-xs text-slate-500">Requires {platform?.minReferralsForWithdrawal || 2}+ successful referrals</div>
          </div>
        </div>

        {/* 3-Step Mechanism-to-Outcome Walkthrough */}
        <section id="how-it-works" className="mt-16">
          <div className="max-w-2xl">
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              How the CashVibe Ecosystem Works
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Every reward is backed by advertiser escrow or platform reward pools in our integer-paise double-entry database.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-3">
              <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center shadow-md">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                01. Verify via @CashVibeofficialbot
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Start the Telegram bot, join our official community ({activeCommunityNames}), and complete 1-tap device verification inside the Mini App.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-3">
              <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-purple-500 to-pink-600 text-white flex items-center justify-center shadow-md">
                <Gift className="w-5 h-5" />
              </div>
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                02. Complete Tasks, Spin & Scratch
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Earn from 8 colourful task categories (Telegram Join, UPI Apps, Games, Videos), claim 7-day check-in streaks, spin the wheel, and redeem gift codes.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-3">
              <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-md">
                <Wallet className="w-5 h-5" />
              </div>
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                03. Withdraw to UPI or Bank IMPS
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Your Available, Pending, and Clearing balances are tracked to the exact paise. Request a payout anytime and track your bank UTR number directly in your wallet.
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
