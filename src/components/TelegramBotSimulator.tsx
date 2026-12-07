import React, { useState, useEffect } from 'react';
import { Bot, Send, Sparkles, ExternalLink, Shield, CheckCircle2, RefreshCw } from 'lucide-react';
import { apiFetch } from '../utils/api';

interface TelegramBotSimulatorProps {
  activeDevUser: any;
  onLaunchMiniAppTab: (tab?: 'home' | 'tasks' | 'refer' | 'wallet' | 'profile') => void;
  onOpenAdminPanel: () => void;
  onRefreshAppState: () => void;
}

interface ChatMessage {
  id: string;
  sender: 'USER' | 'BOT';
  text: string;
  inlineButtons?: Array<Array<{ text: string; url?: string; callbackData?: string; action?: string }>>;
  timestamp: string;
}

export const TelegramBotSimulator: React.FC<TelegramBotSimulatorProps> = ({
  activeDevUser,
  onLaunchMiniAppTab,
  onOpenAdminPanel,
  onRefreshAppState,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [replyKeyboard, setReplyKeyboard] = useState<string[][]>([
    ['🚀 Launch CashVibe App'],
    ['💰 Balance', '🎁 Daily Bonus'],
    ['👥 Refer & Earn', '📊 My Statistics'],
    ['📢 Update Channel', '💬 Support Group'],
    ['👤 Account Info'],
  ]);
  const [inputCmd, setInputCmd] = useState('');
  const [loading, setLoading] = useState(false);

  const sendBotCommand = async (commandText?: string, callbackData?: string, userDisplayText?: string) => {
    const outgoingLabel = userDisplayText || commandText || callbackData || '/start';
    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      sender: 'USER',
      text: outgoingLabel,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);

    try {
      const res = await apiFetch('/api/v1/bot/interact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telegramId: activeDevUser?.telegram_id || '8670903515',
          username: activeDevUser?.username || 'cashvibe_owner',
          firstName: activeDevUser?.first_name || 'CashVibe Owner',
          commandText,
          callbackData,
        }),
      });
      const data = await res.json();
      if (data.ok && data.botResponse) {
        const botMsg: ChatMessage = {
          id: `b_${Date.now()}`,
          sender: 'BOT',
          text: data.botResponse.text,
          inlineButtons: data.botResponse.inlineButtons,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };
        setMessages((prev) => [...prev, botMsg]);
        if (data.botResponse.replyKeyboard) {
          setReplyKeyboard(data.botResponse.replyKeyboard);
        }
        onRefreshAppState();
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setMessages([]);
    sendBotCommand('/start', undefined, '/start');
  }, [activeDevUser?.id]);

  const handleReplyButtonTap = (label: string) => {
    if (label.includes('Launch CashVibe')) {
      onLaunchMiniAppTab('home');
      return;
    }
    if (label.includes('Verify Force Join')) {
      sendBotCommand(undefined, 'cb:verify_force_join', '✅ Verify Force Join');
      return;
    }
    if (label.includes('Balance')) return sendBotCommand('/balance', undefined, label);
    if (label.includes('Daily Bonus')) return sendBotCommand('/bonus', undefined, label);
    if (label.includes('Refer')) return sendBotCommand('/refer', undefined, label);
    if (label.includes('Statistics')) return sendBotCommand('/stats', undefined, label);
    if (label.includes('Update')) return sendBotCommand('/updates', undefined, label);
    if (label.includes('Account')) return sendBotCommand('/account', undefined, label);
    if (label.includes('Support')) return sendBotCommand('/support', undefined, label);
    sendBotCommand(label, undefined, label);
  };

  const handleInlineAction = (btn: { text: string; url?: string; callbackData?: string; action?: string }) => {
    if (btn.action === 'OPEN_MINI_APP') return onLaunchMiniAppTab('home');
    if (btn.action === 'OPEN_MINI_APP_WALLET') return onLaunchMiniAppTab('wallet');
    if (btn.action === 'OPEN_MINI_APP_REFER') return onLaunchMiniAppTab('refer');
    if (btn.action === 'OPEN_MINI_APP_TASKS') return onLaunchMiniAppTab('tasks');
    if (btn.action === 'OPEN_MINI_APP_PROFILE') return onLaunchMiniAppTab('profile');
    if (btn.action === 'OPEN_ADMIN_PANEL') return onOpenAdminPanel();
    if (btn.callbackData) return sendBotCommand(undefined, btn.callbackData, btn.text);
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-8">
      <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
        {/* Bot Chat Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center">
              <Bot className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="font-display font-bold text-base flex items-center gap-1.5">
                CashVibe Official Bot (@CashVibeofficialbot)
                <CheckCircle2 className="w-4 h-4 text-emerald-300" />
              </div>
              <div className="text-xs text-sky-100">
                JavaScript + grammY Bot Engine · Connected to Shared SQLite/D1 Ledger
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => sendBotCommand('/admin', undefined, '/admin')}
              className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold transition-colors flex items-center gap-1 cursor-pointer"
            >
              <Shield className="w-3.5 h-3.5" />
              Test /admin Command
            </button>
          </div>
        </div>

        {/* Quick Slash Command Bar */}
        <div className="px-6 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 overflow-x-auto no-scrollbar text-xs">
          <span className="text-slate-500 dark:text-slate-400 font-medium shrink-0">Slash Commands:</span>
          {['/start', '/balance', '/bonus', '/refer', '/stats', '/updates', '/account', '/support', '/admin'].map((cmd) => (
            <button
              key={cmd}
              onClick={() => sendBotCommand(cmd, undefined, cmd)}
              className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-blue-600 dark:text-sky-400 hover:border-blue-400 transition-colors shrink-0 cursor-pointer"
            >
              {cmd}
            </button>
          ))}
        </div>

        {/* Message Feed */}
        <div className="p-6 h-[420px] overflow-y-auto space-y-4 bg-gradient-to-b from-sky-50/40 via-white to-indigo-50/30 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950">
          {messages.map((m) => (
            <div key={m.id} className={`flex ${m.sender === 'USER' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-lg rounded-2xl p-4 ${
                  m.sender === 'USER'
                    ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-br-none'
                    : 'bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 text-slate-800 dark:text-slate-100 rounded-bl-none shadow-sm'
                }`}
              >
                <div className="text-sm whitespace-pre-line leading-relaxed">{m.text.replace(/\*/g, '')}</div>

                {m.inlineButtons && m.inlineButtons.length > 0 && (
                  <div className="mt-3 space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-700">
                    {m.inlineButtons.map((row, rIdx) => (
                      <div key={rIdx} className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {row.map((btn, bIdx) =>
                          btn.url ? (
                            <a
                              key={bIdx}
                              href={btn.url}
                              target="_blank"
                              rel="noreferrer"
                              className="px-3 py-2 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 font-semibold text-xs text-center hover:bg-sky-100 transition-colors flex items-center justify-center gap-1"
                            >
                              {btn.text}
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            <button
                              key={bIdx}
                              onClick={() => handleInlineAction(btn)}
                              className="px-3 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-semibold text-xs text-center hover:opacity-95 transition-opacity cursor-pointer"
                            >
                              {btn.text}
                            </button>
                          )
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div
                  className={`mt-1.5 text-[10px] text-right ${
                    m.sender === 'USER' ? 'text-blue-100' : 'text-slate-400'
                  }`}
                >
                  {m.timestamp}
                </div>
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-600" />
              @CashVibeofficialbot is processing...
            </div>
          )}
        </div>

        {/* Input Box + Persistent Reply Keyboard */}
        <div className="p-4 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!inputCmd.trim()) return;
              sendBotCommand(inputCmd.trim(), undefined, inputCmd.trim());
              setInputCmd('');
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={inputCmd}
              onChange={(e) => setInputCmd(e.target.value)}
              placeholder="Type a command (e.g. /start CV-ARJUN99, /balance, /bonus)..."
              className="flex-1 px-4 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-blue-600 text-white font-semibold text-sm hover:bg-blue-700 transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              Send
            </button>
          </form>

          {/* Persistent Reply Keyboard Grid */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-slate-400">Telegram Persistent Reply Keyboard:</div>
            {replyKeyboard.map((row, idx) => (
              <div key={idx} className={`grid gap-1.5 ${row.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
                {row.map((label) => (
                  <button
                    key={label}
                    onClick={() => handleReplyButtonTap(label)}
                    className={`py-2.5 px-3 rounded-xl font-semibold text-xs transition-all active:scale-[0.99] cursor-pointer ${
                      label.includes('Launch CashVibe')
                        ? 'bg-gradient-to-r from-emerald-500 via-teal-500 to-blue-600 text-white shadow-sm'
                        : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-blue-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
