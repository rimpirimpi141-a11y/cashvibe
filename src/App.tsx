/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Sun,
  Moon,
  Smartphone,
  Globe,
  Bot,
  Shield,
  Users,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { BrowserLandingGate } from './components/BrowserLandingGate';
import { MiniAppView, MiniAppTab } from './components/MiniAppView';
import { TelegramBotSimulator } from './components/TelegramBotSimulator';
import { AdminControlPanel } from './components/AdminControlPanel';
import { formatPaise } from './utils/format';
import {
  apiFetch,
  getTelegramInitData,
  getMiniAppSessionToken,
  setMiniAppSessionToken,
} from './utils/api';

type SurfaceMode = 'MINI_APP' | 'BROWSER_GATE' | 'BOT_SIMULATOR' | 'ADMIN_PANEL';

export default function App() {
  // Default to bright mode first with full adaptive dark mode toggle
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [surface, setSurface] = useState<SurfaceMode>(() => {
    if (window.location.pathname.startsWith('/admin')) return 'ADMIN_PANEL';
    return 'MINI_APP';
  });
  const [miniAppTab, setMiniAppTab] = useState<MiniAppTab>('home');
  const [devUserId, setDevUserId] = useState<string>('');

  const [bootstrapData, setBootstrapData] = useState<any | null>(null);
  const [appState, setAppState] = useState<any | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    try {
      const webApp = (window as any)?.Telegram?.WebApp;
      if (webApp) {
        webApp.ready?.();
        webApp.expand?.();
      }
    } catch {
      // Ignore if outside Telegram WebView
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  const showToast = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3800);
  }, []);

  const loadBootstrapAndState = useCallback(async () => {
    try {
      const telegramInitData = getTelegramInitData();
      const sessionToken = getMiniAppSessionToken();
      const headers: Record<string, string> = {};
      if (telegramInitData) {
        headers['x-telegram-init-data'] = telegramInitData;
      }
      if (sessionToken) {
        headers['x-cashvibe-session-token'] = sessionToken;
      }
      if (!telegramInitData && !sessionToken && devUserId) {
        headers['x-cashvibe-dev-user-id'] = devUserId;
      }

      const [bootRes, stateRes] = await Promise.all([
        apiFetch('/api/v1/public/bootstrap', { cache: 'no-store' }),
        apiFetch('/api/v1/app/state', { headers, cache: 'no-store' }),
      ]);
      const bootJson = await bootRes.json();
      const stateJson = await stateRes.json();

      if (stateJson.ok) {
        if (stateJson.sessionToken) {
          setMiniAppSessionToken(stateJson.sessionToken);
        }
        setAppState(stateJson);
      }

      if (bootJson.ok) {
        setBootstrapData(bootJson.platform);
        if (
          bootJson.platform?.devPreviewAllowed &&
          !telegramInitData &&
          !sessionToken &&
          !devUserId &&
          Array.isArray(bootJson.platform?.devSimulatedUsers) &&
          bootJson.platform.devSimulatedUsers.length > 0
        ) {
          setDevUserId(bootJson.platform.devSimulatedUsers[0].id);
        }
        // In production (when devPreviewAllowed is false), if opened in a regular browser outside Telegram WebApp and not on /admin, show the Telegram-only Browser Gate
        if (
          !bootJson.platform?.devPreviewAllowed &&
          !telegramInitData &&
          !sessionToken &&
          !stateJson.ok &&
          !window.location.pathname.startsWith('/admin')
        ) {
          setSurface((prev) => (prev === 'ADMIN_PANEL' ? 'ADMIN_PANEL' : 'BROWSER_GATE'));
        }
      }
    } catch (err) {
      console.error('Failed to load CashVibe state:', err);
    }
  }, [devUserId]);

  useEffect(() => {
    loadBootstrapAndState();
  }, [loadBootstrapAndState]);

  const devUsers = bootstrapData?.devSimulatedUsers || [];
  const activeDevUser = devUsers.find((u: any) => u.id === devUserId) || appState?.user;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors">
      {/* Global Toast Notification */}
      {toast && (
        <div className="fixed bottom-20 right-4 z-50 max-w-md px-4 py-3 rounded-2xl shadow-xl border flex items-center gap-2.5 text-xs font-semibold animate-in fade-in slide-in-from-bottom-3 bg-slate-900 text-white dark:bg-white dark:text-slate-900 border-slate-700">
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-400 dark:text-rose-600 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* ====================================================================
          DEVELOPMENT-ONLY PREVIEW MODE BAR & MINI APP HEADER
          (Allows inspecting all 4 surfaces, switching simulated family/referral accounts, and toggling Light/Dark mode)
         ==================================================================== */}
      {bootstrapData?.devPreviewAllowed && surface !== 'ADMIN_PANEL' && (
        <header className="sticky top-0 z-40 backdrop-blur-xl bg-white/90 dark:bg-slate-900/90 border-b border-slate-200/80 dark:border-slate-800">
          <div className="max-w-7xl mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-4">
            {/* Brand + Active Wallet Pill */}
            <div className="flex items-center gap-3">
              <span className="font-display font-extrabold text-lg tracking-tight bg-gradient-to-r from-emerald-600 via-indigo-600 to-purple-600 bg-clip-text text-transparent whitespace-nowrap shrink-0">
                CashVibe
              </span>
              {appState?.wallet && (
                <button
                  onClick={() => {
                    setSurface('MINI_APP');
                    setMiniAppTab('wallet');
                  }}
                  className="px-3 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 font-mono font-bold text-xs text-emerald-700 dark:text-emerald-300 tabular-nums cursor-pointer"
                >
                  {formatPaise(appState.wallet.available_paise)}
                </button>
              )}
            </div>

            {/* Surface Switcher Controls */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <button
                onClick={() => setSurface('MINI_APP')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  surface === 'MINI_APP'
                    ? 'bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                Telegram Mini App
              </button>

              <button
                onClick={() => setSurface('BOT_SIMULATOR')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  surface === 'BOT_SIMULATOR'
                    ? 'bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Bot className="w-3.5 h-3.5" />
                Bot Gateway (grammY)
              </button>

              <button
                onClick={() => setSurface('BROWSER_GATE')}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  surface === 'BROWSER_GATE'
                    ? 'bg-gradient-to-r from-indigo-500 to-purple-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                Browser Gate Page
              </button>

              <button
                onClick={() => setSurface('ADMIN_PANEL')}
                className="px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 hover:bg-purple-100 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5" />
                Admin Panel (/admin)
              </button>
            </div>

            {/* Dev Simulated Account Switcher + Adaptive Light/Dark Mode Button */}
            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-xl">
                <Users className="w-3.5 h-3.5 text-slate-500" />
                <select
                  value={devUserId}
                  onChange={(e) => setDevUserId(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none cursor-pointer"
                  title="Switch Simulated Telegram Account (Test Primary vs. Family-Shared vs. Referred User)"
                >
                  {devUsers.map((u: any) => (
                    <option key={u.id} value={u.id} className="bg-white dark:bg-slate-900">
                      {u.first_name} ({u.account_status === 'ACTIVE' ? 'Primary Active' : 'Duplicate Restricted'})
                    </option>
                  ))}
                </select>
              </div>

              <button
                onClick={() => setDarkMode((d) => !d)}
                className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-amber-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                title="Toggle Bright / Dark Mode"
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </header>
      )}

      {/* ====================================================================
          SURFACE ROUTER
         ==================================================================== */}
      {surface === 'BROWSER_GATE' && (
        <BrowserLandingGate
          platform={bootstrapData}
          onLaunchDevMiniApp={() => setSurface('MINI_APP')}
          onOpenBotSimulator={() => setSurface('BOT_SIMULATOR')}
          onOpenAdminPanel={() => setSurface('ADMIN_PANEL')}
        />
      )}

      {surface === 'BOT_SIMULATOR' && (
        <TelegramBotSimulator
          activeDevUser={activeDevUser}
          onLaunchMiniAppTab={(tab) => {
            if (tab) setMiniAppTab(tab);
            setSurface('MINI_APP');
          }}
          onOpenAdminPanel={() => setSurface('ADMIN_PANEL')}
          onRefreshAppState={loadBootstrapAndState}
        />
      )}

      {surface === 'MINI_APP' && (
        <MiniAppView
          appState={appState}
          activeTab={miniAppTab}
          onSelectTab={setMiniAppTab}
          devUserId={devUserId}
          onRefresh={loadBootstrapAndState}
          showToast={showToast}
        />
      )}

      {surface === 'ADMIN_PANEL' && (
        <AdminControlPanel
          onExitAdmin={() => setSurface('MINI_APP')}
          showToast={showToast}
          onRefreshGlobal={loadBootstrapAndState}
        />
      )}
    </div>
  );
}
