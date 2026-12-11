import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { resolveApiUrl } from './api';

export const CASHVIBE_IMAGES = {
  BROWSER_GATE_HERO: '/src/assets/images/cashvibe_browser_gate_hero_1796442004499.jpg',
  HOME_WELCOME_BANNER: '/src/assets/images/cashvibe_home_welcome_banner_1796442006212.jpg',
  SPIN_SCRATCH_BANNER: '/src/assets/images/cashvibe_spin_scratch_banner_1796442005849.jpg',
  REFER_SQUAD_BANNER: '/src/assets/images/cashvibe_refer_squad_banner_1796442007622.jpg',
  CELEBRATION_ART: '/src/assets/images/cashvibe_empty_celebration_art_1796442008819.jpg',
};

/**
 * Pure integer paise formatter (100 paise = ₹1.00). Never uses floating-point currency math.
 */
export function formatPaise(paise: number | undefined | null): string {
  const safe = Math.trunc(Number(paise || 0));
  const isNeg = safe < 0;
  const abs = Math.abs(safe);
  const rupees = Math.floor(abs / 100);
  const remPaise = abs % 100;
  const formattedRupees = rupees.toLocaleString('en-IN');
  return `${isNeg ? '-' : ''}₹${formattedRupees}.${remPaise.toString().padStart(2, '0')}`;
}

export function formatShortDate(timestamp: number | undefined | null): string {
  if (!timestamp) return '—';
  return new Date(timestamp).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatHumanDate(timestamp: number | undefined | null): string {
  if (!timestamp) return '—';
  const d = new Date(timestamp);
  const day = d.getDate();
  const month = d.toLocaleString('en-IN', { month: 'long' });
  const time = d.toLocaleString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${day} ${month}, ${time}`;
}


export const TASK_CATEGORY_META: Record<
  string,
  {
    label: string;
    gradient: string;
    cardTint: string;
    accentText: string;
    iconBg: string;
  }
> = {
  TELEGRAM_JOIN: {
    label: 'Telegram Join',
    gradient: 'from-sky-500 to-blue-600',
    cardTint: 'bg-gradient-to-br from-sky-50 via-white to-blue-50/70 dark:from-sky-950/40 dark:via-slate-900 dark:to-blue-950/30 border-sky-200/80 dark:border-sky-800/50',
    accentText: 'text-sky-700 dark:text-sky-300',
    iconBg: 'bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-md shadow-sky-500/20',
  },
  UPI_APPLICATION: {
    label: 'UPI Application',
    gradient: 'from-emerald-500 to-teal-600',
    cardTint: 'bg-gradient-to-br from-emerald-50 via-white to-teal-50/70 dark:from-emerald-950/40 dark:via-slate-900 dark:to-teal-950/30 border-emerald-200/80 dark:border-emerald-800/50',
    accentText: 'text-emerald-700 dark:text-emerald-300',
    iconBg: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md shadow-emerald-500/20',
  },
  APP_DOWNLOAD: {
    label: 'App Download',
    gradient: 'from-indigo-500 to-violet-600',
    cardTint: 'bg-gradient-to-br from-indigo-50 via-white to-violet-50/70 dark:from-indigo-950/40 dark:via-slate-900 dark:to-violet-950/30 border-indigo-200/80 dark:border-indigo-800/50',
    accentText: 'text-indigo-700 dark:text-indigo-300',
    iconBg: 'bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-500/20',
  },
  GAME_APPLICATION: {
    label: 'Game Application',
    gradient: 'from-purple-500 to-pink-600',
    cardTint: 'bg-gradient-to-br from-purple-50 via-white to-pink-50/70 dark:from-purple-950/40 dark:via-slate-900 dark:to-pink-950/30 border-purple-200/80 dark:border-purple-800/50',
    accentText: 'text-purple-700 dark:text-purple-300',
    iconBg: 'bg-gradient-to-br from-purple-500 to-pink-600 text-white shadow-md shadow-purple-500/20',
  },
  VIDEO_WATCHING: {
    label: 'Video Watching',
    gradient: 'from-rose-500 to-orange-500',
    cardTint: 'bg-gradient-to-br from-rose-50 via-white to-orange-50/70 dark:from-rose-950/40 dark:via-slate-900 dark:to-orange-950/30 border-rose-200/80 dark:border-rose-800/50',
    accentText: 'text-rose-700 dark:text-rose-300',
    iconBg: 'bg-gradient-to-br from-rose-500 to-orange-500 text-white shadow-md shadow-rose-500/20',
  },
  WEBSITE_OFFER: {
    label: 'Website Offer',
    gradient: 'from-amber-500 to-orange-600',
    cardTint: 'bg-gradient-to-br from-amber-50 via-white to-orange-50/70 dark:from-amber-950/40 dark:via-slate-900 dark:to-orange-950/30 border-amber-200/80 dark:border-amber-800/50',
    accentText: 'text-amber-700 dark:text-amber-300',
    iconBg: 'bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-md shadow-amber-500/20',
  },
  REGISTRATION: {
    label: 'Registration',
    gradient: 'from-cyan-500 to-blue-600',
    cardTint: 'bg-gradient-to-br from-cyan-50 via-white to-blue-50/70 dark:from-cyan-950/40 dark:via-slate-900 dark:to-blue-950/30 border-cyan-200/80 dark:border-cyan-800/50',
    accentText: 'text-cyan-700 dark:text-cyan-300',
    iconBg: 'bg-gradient-to-br from-cyan-500 to-blue-600 text-white shadow-md shadow-cyan-500/20',
  },
  CUSTOM_TASK: {
    label: 'Custom Community Task',
    gradient: 'from-fuchsia-500 to-purple-600',
    cardTint: 'bg-gradient-to-br from-fuchsia-50 via-white to-purple-50/70 dark:from-fuchsia-950/40 dark:via-slate-900 dark:to-purple-950/30 border-fuchsia-200/80 dark:border-fuchsia-800/50',
    accentText: 'text-fuchsia-700 dark:text-fuchsia-300',
    iconBg: 'bg-gradient-to-br from-fuchsia-500 to-purple-600 text-white shadow-md shadow-fuchsia-500/20',
  },
};

export function SafeIllustratedImage({
  src,
  alt,
  className = '',
  fallbackTitle = 'CashVibe Rewards',
}: {
  src: string;
  alt: string;
  className?: string;
  fallbackTitle?: string;
}) {
  const [failed, setFailed] = useState(false);

  const resolvedSrc = src && src.startsWith('/api/') ? resolveApiUrl(src) : src;

  if (failed || !resolvedSrc) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-emerald-500 via-indigo-600 to-purple-700 text-white p-6 text-center ${className}`}
      >
        <Sparkles className="w-8 h-8 mb-2 text-amber-300" />
        <span className="font-display font-bold text-sm tracking-tight">{fallbackTitle}</span>
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
