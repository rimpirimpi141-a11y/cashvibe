import React, { useState } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  Target,
  FileCheck2,
  Scale,
  ArrowRight,
  XCircle,
  Loader2,
  AlertCircle,
  Check,
} from 'lucide-react';

interface TermsConditionsGateProps {
  userFirstName?: string;
  termsVersion: string;
  submitting: boolean;
  errorMessage: string | null;
  onAccept: () => Promise<void> | void;
}

const TERMS_HIGHLIGHTS = [
  {
    id: 'task-first',
    icon: CheckCircle2,
    iconBg: 'bg-emerald-500/12 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400',
    title: 'Task-First Earning Policy',
    summary:
      'Real cash rewards and payouts on CashVibe require genuine completed and approved tasks.',
  },
  {
    id: 'eighty-percent',
    icon: Target,
    iconBg: 'bg-violet-500/12 text-violet-600 dark:bg-violet-500/15 dark:text-violet-400',
    title: '80% Task Earning Rule for Withdrawals',
    summary:
      'At least 80% of your total earnings must come from approved tasks to unlock UPI withdrawals. Free bonuses, daily check-ins, spins, and referrals are promotional perks and cannot be withdrawn alone.',
    emphasis: true,
  },
  {
    id: 'anti-fraud',
    icon: ShieldCheck,
    iconBg: 'bg-sky-500/12 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400',
    title: 'Strict 1-Account-Per-Device & Anti-Fraud',
    summary:
      'Only one account is permitted per device. Fake proofs, edited screenshots, self-referrals, or multiple accounts result in immediate reward cancellation or permanent account ban.',
  },
  {
    id: 'verification',
    icon: FileCheck2,
    iconBg: 'bg-amber-500/12 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400',
    title: 'Verification & Payout Processing',
    summary:
      'All task submissions undergo manual or automated verification before credit and payout processing to keep CashVibe fair for genuine earners.',
  },
];

export const TermsConditionsGate: React.FC<TermsConditionsGateProps> = ({
  userFirstName,
  termsVersion,
  submitting,
  errorMessage,
  onAccept,
}) => {
  const [checked, setChecked] = useState(false);
  const [declinedNotice, setDeclinedNotice] = useState(false);

  const handleDecline = () => {
    const tgWebApp = (window as any)?.Telegram?.WebApp;
    if (tgWebApp && typeof tgWebApp.close === 'function') {
      try {
        tgWebApp.close();
      } catch {
        // Fallback notice below
      }
    }
    setDeclinedNotice(true);
  };

  const handleContinue = async () => {
    if (!checked || submitting) return;
    setDeclinedNotice(false);
    await onAccept();
  };

  return (
    <div className="min-h-screen w-full bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex flex-col">
      <div className="w-full max-w-md mx-auto flex-1 flex flex-col px-4 pt-6 pb-52">
        {/* Hero Header */}
        <div className="mb-6">
          <div className="flex items-center justify-between mb-4">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-lg shadow-emerald-600/20">
              <Scale className="w-6 h-6" />
            </div>
            <span className="text-[11px] font-mono tabular-nums font-medium text-slate-500 dark:text-slate-400">
              Policy {termsVersion}
            </span>
          </div>

          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
            {userFirstName ? `Welcome, ${userFirstName}` : 'Welcome to CashVibe'}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Before entering the dashboard, please review and accept our fair-earning Terms &amp;
            Conditions.
          </p>
        </div>

        {/* Key Highlight Callout Banner */}
        <div className="mb-4 rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950 dark:from-slate-900 dark:via-slate-900 dark:to-emerald-950/90 text-white p-4 shadow-sm border border-slate-800">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              Key Withdrawal Requirement
            </p>
            <span className="text-xl font-bold font-mono tabular-nums text-white">80%</span>
          </div>
          <p className="mt-1.5 text-[13px] leading-relaxed text-slate-200">
            Complete genuine tasks first. At least{' '}
            <span className="font-semibold text-white">80% of your total earnings</span> must come
            from approved tasks before UPI withdrawals unlock.
          </p>
        </div>

        {/* Structured Policy Cards */}
        <div className="space-y-3">
          {TERMS_HIGHLIGHTS.map((item) => {
            const IconComponent = item.icon;
            return (
              <div
                key={item.id}
                className={`rounded-2xl p-4 border transition-colors ${
                  item.emphasis
                    ? 'bg-violet-50/70 border-violet-200/90 dark:bg-violet-950/25 dark:border-violet-800/60'
                    : 'bg-white border-slate-200/80 dark:bg-slate-900/90 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start gap-3.5">
                  <div
                    className={`w-10 h-10 rounded-xl shrink-0 flex items-center justify-center ${item.iconBg}`}
                  >
                    <IconComponent className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[14px] font-semibold text-slate-900 dark:text-white leading-snug">
                      {item.title}
                    </h2>
                    <p className="mt-1 text-[13px] leading-relaxed text-slate-600 dark:text-slate-300">
                      {item.summary}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Additional Legal Note */}
        <p className="mt-4 px-1 text-[12px] leading-relaxed text-slate-500 dark:text-slate-400">
          By continuing, you confirm your device is your own primary account and understand that
          CashVibe may pause or reverse fraudulent submissions at any time.
        </p>
      </div>

      {/* Thumb-Zone Anchored Acceptance Dock */}
      <div className="fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-t border-slate-200/90 dark:border-slate-800/90 px-4 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="w-full max-w-md mx-auto space-y-3">
          {errorMessage && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {declinedNotice && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-300">
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                You must accept the Terms &amp; Conditions to use CashVibe. You can close this window
                or accept above to continue.
              </span>
            </div>
          )}

          <label
            htmlFor="cashvibe-accept-terms-checkbox"
            className={`flex items-start gap-3 rounded-xl border p-3 min-h-[48px] cursor-pointer select-none transition-colors ${
              checked
                ? 'bg-emerald-50/70 border-emerald-300 dark:bg-emerald-950/30 dark:border-emerald-700/80'
                : 'bg-slate-50 border-slate-200 dark:bg-slate-900 dark:border-slate-800'
            }`}
          >
            <input
              id="cashvibe-accept-terms-checkbox"
              type="checkbox"
              checked={checked}
              onChange={(e) => {
                setChecked(e.target.checked);
                if (e.target.checked) setDeclinedNotice(false);
              }}
              className="sr-only"
            />
            <span
              aria-hidden="true"
              className={`mt-0.5 w-5 h-5 rounded-md shrink-0 flex items-center justify-center border transition-colors ${
                checked
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'bg-white border-slate-300 dark:bg-slate-800 dark:border-slate-600'
              }`}
            >
              {checked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
            </span>
            <span className="text-[13px] leading-snug font-medium text-slate-800 dark:text-slate-100">
              I accept the CashVibe Terms &amp; Conditions and agree to the 80% Task Earning Rule
              and 1-Account-Per-Device Policy.
            </span>
          </label>

          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={!checked || submitting}
              onClick={handleContinue}
              className={`w-full h-12 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition-all ${
                checked && !submitting
                  ? 'bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white shadow-md shadow-emerald-600/20'
                  : 'bg-slate-200 text-slate-500 dark:bg-slate-800 dark:text-slate-500 cursor-not-allowed'
              }`}
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Saving Acceptance...
                </>
              ) : (
                <>
                  Continue to CashVibe
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDecline}
              disabled={submitting}
              className="w-full h-11 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-slate-900 transition-colors"
            >
              Decline &amp; Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
