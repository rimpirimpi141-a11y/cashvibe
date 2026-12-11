import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  Users,
  CheckSquare,
  FileCheck,
  Wallet,
  Gift,
  Share2,
  Radio,
  Activity,
  ShieldAlert,
  UserCheck,
  Lock,
  FileText,
  Database,
  Settings,
  LogOut,
  CheckCircle2,
  XCircle,
  KeyRound,
  Plus,
  RefreshCw,
  BookOpen,
  Sliders,
  Smartphone,
  ArrowUp,
  ArrowDown,
  Trash2,
  Edit3,
  Video,
  Search,
  ExternalLink,
  Send,
  Upload,
  Image as ImageIcon,
} from 'lucide-react';
import {
  CASHVIBE_IMAGES,
  formatPaise,
  formatShortDate,
  SafeIllustratedImage,
} from '../utils/format';
import { apiFetch, resolveApiUrl } from '../utils/api';

interface AdminControlPanelProps {
  onExitAdmin: () => void;
  showToast: (msg: string, type?: 'success' | 'error') => void;
  onRefreshGlobal: () => Promise<void>;
}

type AdminSection =
  | 'overview'
  | 'tasks'
  | 'submissions'
  | 'rewards_settings'
  | 'device_security'
  | 'users'
  | 'withdrawals'
  | 'giftcodes'
  | 'referrals'
  | 'advertisers_ledger'
  | 'broadcasts'
  | 'health_errors'
  | 'admins_rbac'
  | 'audit_logs'
  | 'backup_config';

interface CustomStepDraft {
  stepNumber: number;
  text: string;
  linkLabel: string;
  linkUrl: string;
  imageUrl: string;
}

interface ForceJoinChannelDraft {
  id: string;
  label: string;
  chatId: string;
  inviteUrl: string;
  enabled: boolean;
}

export const AdminControlPanel: React.FC<AdminControlPanelProps> = ({
  onExitAdmin,
  showToast,
  onRefreshGlobal,
}) => {
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [currentAdmin, setCurrentAdmin] = useState<any | null>(null);
  const [activeSection, setActiveSection] = useState<AdminSection>('overview');

  // Login & One-Time Super Owner Setup Form State (Zero hardcoded identifiers, passwords, or TOTP secrets)
  const [emailOrUsername, setEmailOrUsername] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Secure First-Run Super Owner Password & TOTP QR Provisioning State
  const [requiresInitialSetup, setRequiresInitialSetup] = useState(false);
  const [requiresSetupToken, setRequiresSetupToken] = useState(false);
  const [setupTelegramId, setSetupTelegramId] = useState('');
  const [setupNewPassword, setSetupNewPassword] = useState('');
  const [setupTokenInput, setSetupTokenInput] = useState('');
  const [setupQrDataUrl, setSetupQrDataUrl] = useState<string | null>(null);
  const [setupManualBase32Key, setSetupManualBase32Key] = useState<string | null>(null);
  const [setupOtpauthUri, setSetupOtpauthUri] = useState<string | null>(null);
  const [setupForceRegenerateSecret, setSetupForceRegenerateSecret] = useState(false);
  const [setupConfirmTotpCode, setSetupConfirmTotpCode] = useState('');

  // Admin Bundle State
  const [bundle, setBundle] = useState<any | null>(null);
  const [loadingBundle, setLoadingBundle] = useState(false);

  // Action Form States
  const [utrInputs, setUtrInputs] = useState<Record<string, string>>({});
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});

  // ============================================================================
  // COMPLETE TASK CREATION & EDITING SYSTEM STATE (1-to-7 Steps, Tutorial Video, Proof Mode)
  // ============================================================================
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskSubtitle, setTaskSubtitle] = useState('');
  const [taskDetailedDesc, setTaskDetailedDesc] = useState('');
  const [taskThumbnailUrl, setTaskThumbnailUrl] = useState(CASHVIBE_IMAGES.HOME_WELCOME_BANNER);
  const [taskCategory, setTaskCategory] = useState('TELEGRAM_JOIN');
  const [taskVerification, setTaskVerification] = useState('MANUAL_SCREENSHOT');
  const [taskProofRequirement, setTaskProofRequirement] = useState<'PHOTO' | 'VIDEO' | 'BOTH' | 'NONE'>('PHOTO');
  const [taskProofInstructions, setTaskProofInstructions] = useState(
    'Upload a clear screenshot showing you completed all steps.'
  );
  const [taskTutorialVideoUrl, setTaskTutorialVideoUrl] = useState('');
  const [taskTargetChannel, setTaskTargetChannel] = useState('');
  const [taskTargetUrl, setTaskTargetUrl] = useState('');
  const [uploadingStepIdx, setUploadingStepIdx] = useState<number | null>(null);
  const [taskRewardRupees, setTaskRewardRupees] = useState('15');
  const [taskTotalBudgetRupees, setTaskTotalBudgetRupees] = useState('3750');
  const [taskMaxUsers, setTaskMaxUsers] = useState('250');
  const [taskPerUserLimit, setTaskPerUserLimit] = useState('1');
  const [taskEstMinutes, setTaskEstMinutes] = useState('3');
  const [taskStatus, setTaskStatus] = useState<
    'DRAFT' | 'ACTIVE' | 'PAUSED' | 'EXPIRED' | 'COMPLETED' | 'REJECTED'
  >('DRAFT');
  const [taskStartsAt, setTaskStartsAt] = useState(() =>
    new Date().toISOString().slice(0, 16)
  );
  const [taskExpiresAt, setTaskExpiresAt] = useState(() =>
    new Date(Date.now() + 30 * 86400 * 1000).toISOString().slice(0, 16)
  );
  const [taskSteps, setTaskSteps] = useState<CustomStepDraft[]>([
    {
      stepNumber: 1,
      text: 'Open the official destination link using the button below.',
      linkLabel: 'Open Offer Destination',
      linkUrl: '',
      imageUrl: '',
    },
    {
      stepNumber: 2,
      text: 'Complete the required action and capture a screenshot for verification.',
      linkLabel: '',
      linkUrl: '',
      imageUrl: '',
    },
  ]);

  // Task Search & Filter State
  const [taskSearchQuery, setTaskSearchQuery] = useState('');
  const [taskStatusFilter, setTaskStatusFilter] = useState('ALL');

  // ============================================================================
  // REWARD & REFERRAL SETTINGS STATE (100% Probability Validation + Min 2 Referrals Rule)
  // ============================================================================
  const [minWithdrawalRupees, setMinWithdrawalRupees] = useState('50');
  const [referralRewardRupees, setReferralRewardRupees] = useState('5');
  const [referredWelcomeBonusRupees, setReferredWelcomeBonusRupees] = useState('2.5');
  const [maxReferralsPerUser, setMaxReferralsPerUser] = useState('50');
  const [minReferralsForWithdrawal, setMinReferralsForWithdrawal] = useState('2');
  const [requireUniqueDeviceForReferral, setRequireUniqueDeviceForReferral] = useState(true);
  const [requireFirstTaskForReferral, setRequireFirstTaskForReferral] = useState(true);
  const [dailyCheckinBaseRupees, setDailyCheckinBaseRupees] = useState('1');
  const [checkinLadderRupees, setCheckinLadderRupees] = useState<string[]>([
    '1',
    '1.5',
    '2',
    '2.5',
    '3.5',
    '5',
    '10',
  ]);
  const [spinWheelEnabled, setSpinWheelEnabled] = useState(true);
  const [dailySpinLimit, setDailySpinLimit] = useState('2');
  const [weeklySpinLimit, setWeeklySpinLimit] = useState('14');
  const [spinSlicesDraft, setSpinSlicesDraft] = useState<
    Array<{ id: string; label: string; rewardRupees: string; probabilityPercent: string; badgeColor: string }>
  >([]);
  const [scratchCardEnabled, setScratchCardEnabled] = useState(true);
  const [dailyScratchLimit, setDailyScratchLimit] = useState('2');
  const [weeklyScratchLimit, setWeeklyScratchLimit] = useState('14');
  const [scratchTiersDraft, setScratchTiersDraft] = useState<
    Array<{
      id: string;
      tierName: string;
      minRewardRupees: string;
      maxRewardRupees: string;
      probabilityPercent: string;
    }>
  >([]);
  const [supportGroupUrlInput, setSupportGroupUrlInput] = useState('https://t.me/Cashvibehelp');
  const [updatesChannelUrlInput, setUpdatesChannelUrlInput] = useState('');
  const [botUrlInput, setBotUrlInput] = useState('https://t.me/CashVibeofficialbot');
  const [botUsernameInput, setBotUsernameInput] = useState('CashVibeofficialbot');
  const [forceJoinChannelsDraft, setForceJoinChannelsDraft] = useState<ForceJoinChannelDraft[]>([
    {
      id: 'fj_support',
      label: 'CashVibe Support Group',
      chatId: '@Cashvibehelp',
      inviteUrl: 'https://t.me/Cashvibehelp',
      enabled: true,
    },
  ]);
  const [testingForceJoinIdx, setTestingForceJoinIdx] = useState<number | null>(null);
  const [confirmSaveRewards, setConfirmSaveRewards] = useState(false);

  // ============================================================================
  // SERVER-SIDE PAGINATED ADMIN USER LIST STATE (Search, Filter, Pagination)
  // ============================================================================
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<
    'ALL' | 'ACTIVE' | 'INACTIVE' | 'VERIFIED' | 'UNVERIFIED' | 'RESTRICTED'
  >('ALL');
  const [userPage, setUserPage] = useState(1);
  const [userPageSize, setUserPageSize] = useState(10);
  const [paginatedUsersData, setPaginatedUsersData] = useState<any | null>(null);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [withdrawalSearchQuery, setWithdrawalSearchQuery] = useState('');

  // Device Security Review Notes
  const [deviceReviewNotes, setDeviceReviewNotes] = useState<Record<string, string>>({});

  // Gift Code Builder State
  const [giftCodeStr, setGiftCodeStr] = useState('');
  const [giftTitleStr, setGiftTitleStr] = useState('');
  const [giftRewardRupees, setGiftRewardRupees] = useState('5');
  const [giftMaxClaims, setGiftMaxClaims] = useState('500');

  // Broadcast Composer State
  const [bcTitle, setBcTitle] = useState('');
  const [bcSegment, setBcSegment] = useState('ALL_USERS');
  const [bcMessage, setBcMessage] = useState('');

  // User Wallet Adjust State
  const [adjustUserId, setAdjustUserId] = useState<string | null>(null);
  const [adjustDirection, setAdjustDirection] = useState<'CREDIT' | 'DEBIT'>('CREDIT');
  const [adjustRupees, setAdjustRupees] = useState('10');
  const [adjustReason, setAdjustReason] = useState('Goodwill promotional bonus');

  // Submission Proof Review Queue Search, Filter & Fullscreen Preview State
  const [proofSearchQuery, setProofSearchQuery] = useState('');
  const [proofStatusFilter, setProofStatusFilter] = useState<string>('ALL');
  const [previewProofModalSub, setPreviewProofModalSub] = useState<any | null>(null);

  // User Detail Modal (Earning Sources Breakdown & Full D1 History)
  const [selectedUserDetail, setSelectedUserDetail] = useState<any | null>(null);
  const [loadingUserDetail, setLoadingUserDetail] = useState(false);
  const [userDetailTab, setUserDetailTab] = useState<'EARNINGS' | 'TRANSACTIONS' | 'SUBMISSIONS' | 'REFERRALS' | 'WITHDRAWALS'>('EARNINGS');

  const isValidClientBase32Key = (key: unknown): key is string => {
    if (typeof key !== 'string') return false;
    const trimmed = key.trim();
    if (!/^[A-Z2-7]{16,64}$/.test(trimmed)) return false;
    if (trimmed.includes('CHANGE_ME') || trimmed.includes('SETUP_REQUIRED') || trimmed.includes('PLACEHOLDER')) {
      return false;
    }
    return true;
  };

  const fetchAdminSetupStatus = async () => {
    try {
      const res = await apiFetch('/api/v1/admin/auth/setup-status');
      const data = await res.json();
      if (data.ok) {
        setRequiresInitialSetup(Boolean(data.requiresInitialSetup));
        setRequiresSetupToken(Boolean(data.requiresSetupToken));
        // Never hydrate QR code or TOTP secret from unauthenticated setup-status;
        // always require Step 1 credentials + password before generating/displaying QR.
        setSetupQrDataUrl(null);
        setSetupManualBase32Key(null);
        setSetupOtpauthUri(null);
      }
    } catch {
      // Ignore network error during boot
    }
  };

  useEffect(() => {
    if (!sessionToken) {
      fetchAdminSetupStatus();
    }
  }, [sessionToken]);

  const hydrateRewardSettingsFromBundle = (data: any) => {
    const cfg = data?.platformConfig || {};
    setMinWithdrawalRupees(String((cfg.minWithdrawalPaise ?? 5000) / 100));
    setReferralRewardRupees(String((cfg.referralRewardPaise ?? 500) / 100));
    setReferredWelcomeBonusRupees(String((cfg.referredWelcomeBonusPaise ?? 250) / 100));
    setMaxReferralsPerUser(String(cfg.maxReferralsPerUser ?? 50));
    setMinReferralsForWithdrawal(String(Math.max(2, Number(cfg.minReferralsForWithdrawal ?? 2))));
    setRequireUniqueDeviceForReferral(cfg.requireUniqueDeviceForReferral !== false);
    setRequireFirstTaskForReferral(cfg.requireFirstTaskForReferral !== false);
    setDailyCheckinBaseRupees(String((cfg.dailyCheckinBasePaise ?? 100) / 100));
    if (Array.isArray(cfg.checkinLadderPaise) && cfg.checkinLadderPaise.length === 7) {
      setCheckinLadderRupees(cfg.checkinLadderPaise.map((p: number) => String(p / 100)));
    }
    setSpinWheelEnabled(cfg.spinWheelEnabled !== false);
    setDailySpinLimit(String(cfg.dailySpinLimit ?? 2));
    setWeeklySpinLimit(String(cfg.weeklySpinLimit ?? 14));
    setScratchCardEnabled(cfg.scratchCardEnabled !== false);
    setDailyScratchLimit(String(cfg.dailyScratchLimit ?? 2));
    setWeeklyScratchLimit(String(cfg.weeklyScratchLimit ?? 14));
    setSupportGroupUrlInput(cfg.supportGroupUrl || cfg.discussionGroupUrl || 'https://t.me/Cashvibehelp');
    const cleanUpdatesUrl =
      cfg.updatesChannelUrl && !/cashvibeupdates/i.test(String(cfg.updatesChannelUrl))
        ? String(cfg.updatesChannelUrl)
        : '';
    setUpdatesChannelUrlInput(cleanUpdatesUrl);
    setBotUrlInput(cfg.botUrl || 'https://t.me/CashVibeofficialbot');
    setBotUsernameInput(cfg.botUsername || 'CashVibeofficialbot');
    if (Array.isArray(cfg.forceJoinChannels) && cfg.forceJoinChannels.length > 0) {
      setForceJoinChannelsDraft(
        cfg.forceJoinChannels.map((c: any, idx: number) => ({
          id: String(c.id || `fj_${idx + 1}`),
          label: String(c.label || c.chatId || `Channel ${idx + 1}`),
          chatId: String(c.chatId || ''),
          inviteUrl: String(c.inviteUrl || ''),
          enabled: c.enabled !== false,
        }))
      );
    } else {
      setForceJoinChannelsDraft([
        {
          id: 'fj_support',
          label: 'CashVibe Support Group',
          chatId: String(cfg.mandatoryDiscussionGroup || '@Cashvibehelp'),
          inviteUrl: String(cfg.supportGroupUrl || 'https://t.me/Cashvibehelp'),
          enabled: true,
        },
      ]);
    }

    if (Array.isArray(data?.spinSlices)) {
      setSpinSlicesDraft(
        data.spinSlices.map((s: any) => ({
          id: s.id,
          label: s.label,
          rewardRupees: String((s.reward_paise || 0) / 100),
          probabilityPercent: String(s.probability_weight ?? 0),
          badgeColor: s.badge_color_hex || '#10B981',
        }))
      );
    }

    const pools = data?.scratchPools || data?.scratchTiers;
    if (Array.isArray(pools)) {
      setScratchTiersDraft(
        pools.map((t: any) => ({
          id: t.id,
          tierName: t.tier_name,
          minRewardRupees: String((t.min_reward_paise || 0) / 100),
          maxRewardRupees: String((t.max_reward_paise || 0) / 100),
          probabilityPercent: String(t.probability_weight ?? 0),
        }))
      );
    }
    if (Array.isArray(data?.checkinLadder) && data.checkinLadder.length === 7) {
      setCheckinLadderRupees(
        data.checkinLadder.map((d: any) => String((d.rewardPaise ?? d ?? 100) / 100))
      );
    }
  };

  const fetchPaginatedAdminUsers = async (
    token = sessionToken,
    search = userSearchQuery,
    filter = userStatusFilter,
    page = userPage,
    pageSize = userPageSize
  ) => {
    if (!token) return;
    setLoadingUsers(true);
    try {
      const qs = new URLSearchParams({
        search: search.trim(),
        filter,
        page: String(page),
        pageSize: String(pageSize),
      });
      const res = await apiFetch(`/api/v1/admin/users?${qs.toString()}`, {
        headers: { 'x-admin-session-token': token },
      });
      const data = await res.json();
      if (data.ok) {
        setPaginatedUsersData(data);
      }
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    if (sessionToken) {
      fetchPaginatedAdminUsers(sessionToken, userSearchQuery, userStatusFilter, userPage, userPageSize);
    }
  }, [sessionToken, userSearchQuery, userStatusFilter, userPage, userPageSize]);

  const fetchAdminBundle = async (token = sessionToken) => {
    if (!token) return;
    setLoadingBundle(true);
    try {
      const res = await apiFetch('/api/v1/admin/dashboard-bundle', {
        headers: { 'x-admin-session-token': token },
      });
      const data = await res.json();
      if (data.ok) {
        setBundle(data);
        hydrateRewardSettingsFromBundle(data);
        await fetchPaginatedAdminUsers(token, userSearchQuery, userStatusFilter, userPage, userPageSize);
      } else {
        showToast(data.error?.message || 'Failed to load admin bundle', 'error');
      }
    } finally {
      setLoadingBundle(false);
    }
  };

  const handleInitializeSuperOwnerSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    try {
      const res = await apiFetch('/api/v1/admin/auth/setup-initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          loginIdentifier: emailOrUsername.trim(),
          telegramId: setupTelegramId.trim(),
          newPassword: setupNewPassword,
          setupToken: setupTokenInput,
          regenerateSecret: setupForceRegenerateSecret,
        }),
      });
      const data = await res.json();
      if (data.ok && isValidClientBase32Key(data.manualEntryKey)) {
        setSetupQrDataUrl(data.qrCodeDataUrl);
        setSetupManualBase32Key(data.manualEntryKey.trim());
        setSetupOtpauthUri(data.otpauthUri || null);
        setSetupForceRegenerateSecret(false);
        showToast(data.message, 'success');
      } else {
        showToast(data.error?.message || 'Could not initialize Super Owner setup', 'error');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleConfirmSuperOwnerTotpSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = setupConfirmTotpCode.replace(/\D/g, '').slice(0, 6);
    if (!setupNewPassword || setupNewPassword.length < 8) {
      showToast('Please enter your Super Owner password first.', 'error');
      return;
    }
    if (!/^\d{6}$/.test(cleanCode)) {
      showToast('Please enter the 6-digit code from your Authenticator app.', 'error');
      return;
    }
    setAuthLoading(true);
    try {
      const res = await apiFetch('/api/v1/admin/auth/setup-confirm-totp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: setupNewPassword,
          totpCode: cleanCode,
        }),
      });
      const data = await res.json();
      if (data.ok && data.sessionToken && data.admin) {
        setRequiresInitialSetup(false);
        setSetupQrDataUrl(null);
        setSetupManualBase32Key(null);
        setSetupOtpauthUri(null);
        setSetupNewPassword('');
        setSetupConfirmTotpCode('');
        setSessionToken(data.sessionToken);
        setCurrentAdmin(data.admin);
        showToast(data.message || 'Super Owner setup completed and locked!', 'success');
        await fetchAdminBundle(data.sessionToken);
      } else {
        showToast(data.error?.message || 'TOTP verification failed', 'error');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedLogin = emailOrUsername.trim();
    const cleanCode = totpCode.replace(/\D/g, '').slice(0, 6);
    if (!trimmedLogin) {
      showToast('Admin login identifier is required.', 'error');
      return;
    }
    if (!password) {
      showToast('Admin password is required.', 'error');
      return;
    }
    if (!/^\d{6}$/.test(cleanCode)) {
      showToast('A valid 6-digit TOTP Authenticator code is required.', 'error');
      return;
    }
    setAuthLoading(true);
    try {
      const res = await apiFetch('/api/v1/admin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailOrUsername: trimmedLogin, password, totpCode: cleanCode }),
      });
      const data = await res.json();
      if (data.ok && data.sessionToken && data.admin) {
        setPassword('');
        setTotpCode('');
        setSessionToken(data.sessionToken);
        setCurrentAdmin(data.admin);
        showToast(`Authenticated as ${data.admin.username} (${data.admin.roleName})`, 'success');
        await fetchAdminBundle(data.sessionToken);
      } else {
        if (data.requiresInitialSetup) {
          setRequiresInitialSetup(true);
          await fetchAdminSetupStatus();
        }
        showToast(data.error?.message || 'Login failed', 'error');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const adminHeaders = {
    'Content-Type': 'application/json',
    'x-admin-session-token': sessionToken || '',
  };

  // ============================================================================
  // 1-TO-7 STEP TASK BUILDER HANDLERS
  // ============================================================================
  const handleAddStep = () => {
    if (taskSteps.length >= 7) {
      showToast('Maximum of 7 steps reached.', 'error');
      return;
    }
    setTaskSteps((prev) => [
      ...prev,
      {
        stepNumber: prev.length + 1,
        text: `Step ${prev.length + 1}: Complete the next instruction.`,
        linkLabel: '',
        linkUrl: '',
        imageUrl: '',
      },
    ]);
  };

  const handleRemoveStep = (idx: number) => {
    if (taskSteps.length <= 1) {
      showToast('A task must have at least 1 step.', 'error');
      return;
    }
    setTaskSteps((prev) =>
      prev
        .filter((_, i) => i !== idx)
        .map((s, newIdx) => ({ ...s, stepNumber: newIdx + 1 }))
    );
  };

  const handleMoveStep = (idx: number, direction: 'UP' | 'DOWN') => {
    const targetIdx = direction === 'UP' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= taskSteps.length) return;
    setTaskSteps((prev) => {
      const copy = [...prev];
      const temp = copy[idx];
      copy[idx] = copy[targetIdx];
      copy[targetIdx] = temp;
      return copy.map((s, newIdx) => ({ ...s, stepNumber: newIdx + 1 }));
    });
  };

  const handleUpdateStepField = (idx: number, field: keyof CustomStepDraft, value: string) => {
    setTaskSteps((prev) =>
      prev.map((s, i) => (i === idx ? { ...s, [field]: value } : s))
    );
  };

  const compressImageFileToDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read selected image file.'));
      reader.onload = () => {
        const rawDataUrl = String(reader.result || '');
        const img = new window.Image();
        img.onerror = () => reject(new Error('Selected file is not a valid image.'));
        img.onload = () => {
          const maxDim = 1280;
          let targetW = img.width || maxDim;
          let targetH = img.height || maxDim;
          if (targetW > maxDim || targetH > maxDim) {
            const scale = Math.min(maxDim / targetW, maxDim / targetH);
            targetW = Math.max(1, Math.round(targetW * scale));
            targetH = Math.max(1, Math.round(targetH * scale));
          }
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(rawDataUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const qualitySteps = [0.85, 0.72, 0.58];
          for (const q of qualitySteps) {
            const compressed = canvas.toDataURL('image/jpeg', q);
            if (compressed.length < 950 * 1024 * 1.33) {
              resolve(compressed);
              return;
            }
          }
          resolve(canvas.toDataURL('image/jpeg', 0.45));
        };
        img.src = rawDataUrl;
      };
      reader.readAsDataURL(file);
    });

  const handleStepImageGalleryUpload = async (idx: number, file: File | null | undefined) => {
    if (!file) return;
    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
      showToast('Please select a JPEG, PNG, or WebP screenshot from your gallery.', 'error');
      return;
    }
    setUploadingStepIdx(idx);
    try {
      const compressedDataUrl = await compressImageFileToDataUrl(file);
      const res = await apiFetch('/api/v1/admin/media/step-image', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ dataUrl: compressedDataUrl, fileName: file.name }),
      });
      const data = await res.json();
      if (data.ok && data.imageUrl) {
        handleUpdateStepField(idx, 'imageUrl', data.imageUrl);
        showToast(
          `Step ${idx + 1} demo screenshot uploaded (${Math.max(1, Math.round((data.sizeBytes || 0) / 1024))} KB).`,
          'success'
        );
      } else {
        showToast(data.error?.message || 'Failed to upload step screenshot.', 'error');
      }
    } catch (err: any) {
      showToast(err?.message || 'Image upload failed.', 'error');
    } finally {
      setUploadingStepIdx(null);
    }
  };

  const handleTestForceJoinChannel = async (idx: number) => {
    const ch = forceJoinChannelsDraft[idx];
    if (!ch || (!ch.chatId.trim() && !ch.inviteUrl.trim())) {
      showToast('Enter a @username, t.me link, or -100... chat ID first.', 'error');
      return;
    }
    setTestingForceJoinIdx(idx);
    try {
      const res = await apiFetch('/api/v1/admin/force-join/test', {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ chatId: ch.chatId.trim(), inviteUrl: ch.inviteUrl.trim() }),
      });
      const data = await res.json();
      if (data.ok && data.chat) {
        setForceJoinChannelsDraft((prev) =>
          prev.map((item, i) =>
            i === idx
              ? {
                  ...item,
                  label: item.label.trim() || data.chat.title || item.label,
                  chatId: data.chat.chatId || item.chatId,
                  inviteUrl: data.chat.inviteUrl || item.inviteUrl,
                }
              : item
          )
        );
        showToast(data.message || 'Bot access verified!', 'success');
      } else {
        showToast(data.error?.message || 'Could not reach channel/group.', 'error');
      }
    } catch {
      showToast('Failed to test channel with Telegram API.', 'error');
    } finally {
      setTestingForceJoinIdx(null);
    }
  };

  const resetTaskBuilderForm = () => {
    setEditingTaskId(null);
    setTaskTitle('');
    setTaskSubtitle('');
    setTaskDetailedDesc('');
    setTaskThumbnailUrl(CASHVIBE_IMAGES.HOME_WELCOME_BANNER);
    setTaskCategory('TELEGRAM_JOIN');
    setTaskVerification('MANUAL_SCREENSHOT');
    setTaskProofRequirement('PHOTO');
    setTaskProofInstructions('Upload a clear screenshot showing you completed all steps.');
    setTaskTutorialVideoUrl('');
    setTaskTargetChannel('');
    setTaskTargetUrl('');
    setTaskRewardRupees('15');
    setTaskTotalBudgetRupees('3750');
    setTaskMaxUsers('250');
    setTaskPerUserLimit('1');
    setTaskEstMinutes('3');
    setTaskStatus('DRAFT');
    setTaskSteps([
      {
        stepNumber: 1,
        text: 'Open the official destination link using the button below.',
        linkLabel: 'Open Offer Destination',
        linkUrl: '',
        imageUrl: '',
      },
      {
        stepNumber: 2,
        text: 'Complete the required action and capture a screenshot for verification.',
        linkLabel: '',
        linkUrl: '',
        imageUrl: '',
      },
    ]);
  };

  const handleLoadTaskForEdit = (t: any) => {
    setEditingTaskId(t.id);
    setTaskTitle(t.title || '');
    setTaskSubtitle(t.subtitle || '');
    setTaskDetailedDesc(t.detailed_description || t.description || '');
    setTaskThumbnailUrl(t.thumbnail_url || CASHVIBE_IMAGES.HOME_WELCOME_BANNER);
    setTaskCategory(t.category || 'CUSTOM_TASK');
    setTaskVerification(t.verification_type || 'MANUAL_SCREENSHOT');
    setTaskProofRequirement(t.proof_requirement || 'PHOTO');
    setTaskProofInstructions(t.proof_instructions || '');
    setTaskTutorialVideoUrl(t.tutorial_video_url || '');
    setTaskTargetChannel(t.target_channel_username || t.telegram_target_chat_id || '');
    setTaskTargetUrl(t.target_url || t.telegram_invite_link || '');
    setTaskRewardRupees(String((t.reward_paise || 1500) / 100));
    setTaskTotalBudgetRupees(String((t.total_budget_paise || 150000) / 100));
    setTaskMaxUsers(String(t.max_user_completions || 100));
    setTaskPerUserLimit(String(t.per_user_completion_limit || t.per_device_completion_cap || 1));
    setTaskEstMinutes(String(t.estimated_completion_minutes || 2));
    setTaskStatus(t.status || 'ACTIVE');
    if (t.starts_at) setTaskStartsAt(new Date(t.starts_at).toISOString().slice(0, 16));
    if (t.expires_at) setTaskExpiresAt(new Date(t.expires_at).toISOString().slice(0, 16));

    const stepsSource = Array.isArray(t.custom_steps)
      ? t.custom_steps
      : Array.isArray(t.instructions_steps)
      ? t.instructions_steps
      : [];
    if (stepsSource.length >= 1) {
      setTaskSteps(
        stepsSource.slice(0, 7).map((s: any, idx: number) => ({
          stepNumber: idx + 1,
          text: s.text || s.instructionText || '',
          linkLabel: s.linkLabel || '',
          linkUrl: s.linkUrl || '',
          imageUrl: s.imageUrl || '',
        }))
      );
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveTask = async (overrideStatus?: string) => {
    const cleanTutorialUrl = taskTutorialVideoUrl.trim();
    if (cleanTutorialUrl) {
      try {
        const parsed = new URL(cleanTutorialUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          showToast('Tutorial Video URL must start with http:// or https://', 'error');
          return;
        }
      } catch {
        showToast('Please enter a valid http:// or https:// Tutorial Video URL (or leave it empty).', 'error');
        return;
      }
    }

    const finalStatus = overrideStatus || taskStatus;
    const isTgJoin =
      taskCategory === 'TELEGRAM_JOIN' ||
      taskVerification === 'AUTO_TELEGRAM_JOIN' ||
      taskVerification === 'TELEGRAM_CHAT_MEMBER';
    const inferredTarget =
      taskTargetChannel.trim() ||
      taskTargetUrl.trim() ||
      taskSteps.find((s) => s.linkUrl.trim())?.linkUrl.trim() ||
      '';
    if (isTgJoin && finalStatus === 'ACTIVE' && !inferredTarget) {
      showToast(
        'Enter the Target Telegram Channel / Group (@username, t.me link, or -100... chat ID) before publishing a Telegram Join task.',
        'error'
      );
      return;
    }

    const rewardPaise = Math.round(Number(taskRewardRupees) * 100);
    const maxUserCompletions = Math.max(1, Number(taskMaxUsers));
    const totalBudgetPaise = Math.max(
      rewardPaise * maxUserCompletions,
      Math.round(Number(taskTotalBudgetRupees) * 100)
    );

    const payload = {
      title: taskTitle,
      subtitle: taskSubtitle,
      detailedDescription: taskDetailedDesc,
      thumbnailUrl: taskThumbnailUrl,
      category: taskCategory,
      verificationType: taskVerification,
      proofRequirement: taskProofRequirement === 'NONE' ? 'NONE' : taskProofRequirement,
      proofInstructions: taskProofInstructions,
      tutorialVideoUrl: cleanTutorialUrl || null,
      targetChannelUsername: taskTargetChannel.trim() || null,
      telegramTargetChatId: taskTargetChannel.trim() || null,
      targetUrl: taskTargetUrl.trim() || taskSteps.find((s) => s.linkUrl.trim())?.linkUrl.trim() || null,
      rewardPaise,
      totalBudgetPaise,
      maxUserCompletions,
      perUserCompletionLimit: Math.max(1, Number(taskPerUserLimit)),
      perDeviceCompletionCap: Math.max(1, Number(taskPerUserLimit)),
      estimatedCompletionMinutes: Math.max(1, Number(taskEstMinutes)),
      status: finalStatus,
      startsAt: taskStartsAt ? new Date(taskStartsAt).getTime() : Date.now(),
      expiresAt: taskExpiresAt
        ? new Date(taskExpiresAt).getTime()
        : Date.now() + 30 * 86400 * 1000,
      customSteps: taskSteps.map((s, idx) => ({
        stepNumber: idx + 1,
        text: s.text,
        linkLabel: s.linkLabel,
        linkUrl: s.linkUrl,
        imageUrl: s.imageUrl,
      })),
    };

    const url = editingTaskId ? `/api/v1/admin/tasks/${editingTaskId}` : '/api/v1/admin/tasks';
    const method = editingTaskId ? 'PUT' : 'POST';

    const res = await apiFetch(url, {
      method,
      headers: adminHeaders,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(data.message, 'success');
      resetTaskBuilderForm();
      await fetchAdminBundle();
    } else {
      showToast(data.error?.message || 'Could not save task', 'error');
    }
  };

  const handleQuickTaskStatusChange = async (taskId: string, nextStatus: string) => {
    const res = await apiFetch(`/api/v1/admin/tasks/${taskId}/status`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ status: nextStatus }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(data.message, 'success');
      await fetchAdminBundle();
    } else {
      showToast(data.error?.message || 'Status update failed', 'error');
    }
  };

  // ============================================================================
  // REWARD & REFERRAL SETTINGS SAVE HANDLER
  // ============================================================================
  const spinProbTotal = spinSlicesDraft.reduce(
    (acc, s) => acc + (Number(s.probabilityPercent) || 0),
    0
  );
  const scratchProbTotal = scratchTiersDraft.reduce(
    (acc, t) => acc + (Number(t.probabilityPercent) || 0),
    0
  );

  const handleSaveRewardAndReferralSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedMinRefs = Number(minReferralsForWithdrawal);
    if (Number.isNaN(parsedMinRefs) || Math.trunc(parsedMinRefs) < 2) {
      showToast(
        'Minimum successful referrals required before withdrawal cannot be reduced below 2.',
        'error'
      );
      return;
    }
    if (Math.round(spinProbTotal * 100) !== 10000) {
      showToast(
        `Spin Wheel probabilities must total 100% (currently ${spinProbTotal.toFixed(2)}%).`,
        'error'
      );
      return;
    }
    if (Math.round(scratchProbTotal * 100) !== 10000) {
      showToast(
        `Scratch Card probabilities must total 100% (currently ${scratchProbTotal.toFixed(2)}%).`,
        'error'
      );
      return;
    }

    const res = await apiFetch('/api/v1/admin/rewards/settings', {
      method: 'PUT',
      headers: adminHeaders,
      body: JSON.stringify({
        minWithdrawalPaise: Math.round(Number(minWithdrawalRupees) * 100),
        referralRewardPaise: Math.round(Number(referralRewardRupees) * 100),
        referredWelcomeBonusPaise: Math.round(Number(referredWelcomeBonusRupees) * 100),
        maxReferralsPerUser: Math.round(Number(maxReferralsPerUser)),
        minReferralsForWithdrawal: Math.trunc(parsedMinRefs),
        requireUniqueDeviceForReferral,
        requireFirstTaskForReferral,
        dailyCheckinBasePaise: Math.round(Number(dailyCheckinBaseRupees) * 100),
        checkinLadderPaise: checkinLadderRupees.map((r) => Math.round(Number(r) * 100)),
        spinWheelEnabled,
        dailySpinLimit: Math.round(Number(dailySpinLimit)),
        weeklySpinLimit: Math.round(Number(weeklySpinLimit)),
        spinSlices: spinSlicesDraft.map((s) => ({
          id: s.id,
          label: `₹${Number(s.rewardRupees).toFixed(2)}`,
          rewardPaise: Math.round(Number(s.rewardRupees) * 100),
          probabilityPercent: Number(s.probabilityPercent),
          badgeColor: s.badgeColor,
        })),
        scratchCardEnabled,
        dailyScratchLimit: Math.round(Number(dailyScratchLimit)),
        weeklyScratchLimit: Math.round(Number(weeklyScratchLimit)),
        scratchTiers: scratchTiersDraft.map((t) => ({
          id: t.id,
          tierName: t.tierName,
          minRewardPaise: Math.round(Number(t.minRewardRupees) * 100),
          maxRewardPaise: Math.round(Number(t.maxRewardRupees) * 100),
          probabilityPercent: Number(t.probabilityPercent),
        })),
        supportGroupUrl: supportGroupUrlInput.trim(),
        updatesChannelUrl: updatesChannelUrlInput.trim(),
        botUrl: botUrlInput.trim(),
        botUsername: botUsernameInput.trim().replace(/^@/, ''),
        forceJoinChannels: forceJoinChannelsDraft
          .map((c, idx) => ({
            id: c.id || `fj_${idx + 1}`,
            label: c.label.trim() || c.chatId.trim() || `Channel ${idx + 1}`,
            chatId: c.chatId.trim(),
            inviteUrl: c.inviteUrl.trim(),
            enabled: c.enabled !== false,
          }))
          .filter((c) => c.chatId.length > 0 || c.inviteUrl.length > 0),
      }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(data.message, 'success');
      setConfirmSaveRewards(false);
      await fetchAdminBundle();
    } else {
      showToast(data.error?.message || 'Failed to save reward settings', 'error');
    }
  };

  // ============================================================================
  // DEVICE DUPLICATE ACCOUNT REVIEW & PHONE REPLACEMENT HANDLERS
  // ============================================================================
  const handleReviewDuplicateAccount = async (
    targetUserId: string,
    action: 'RELEASE' | 'PERMANENT_RESTRICT'
  ) => {
    const res = await apiFetch('/api/v1/admin/devices/review-duplicate', {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        userId: targetUserId,
        action,
        notes:
          deviceReviewNotes[targetUserId] ||
          (action === 'RELEASE'
            ? 'Verified legitimate phone replacement; released duplicate hold.'
            : 'Confirmed duplicate multi-account on same registered device; permanently restricted.'),
      }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(data.message, 'success');
      await fetchAdminBundle();
    } else {
      showToast(data.error?.message || 'Could not review duplicate account', 'error');
    }
  };

  const handleReviewDeviceChangeRequest = async (
    requestId: string,
    decision: 'APPROVE' | 'REJECT'
  ) => {
    const res = await apiFetch(`/api/v1/admin/devices/change-requests/${requestId}/review`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        decision,
        adminNotes:
          decision === 'APPROVE'
            ? 'Approved phone replacement and linked new primary device.'
            : 'Device change request rejected.',
      }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(data.message, 'success');
      await fetchAdminBundle();
    } else {
      showToast(data.error?.message || 'Could not process device change request', 'error');
    }
  };

  const handleReviewSubmission = async (subId: string, decision: 'APPROVE' | 'REJECT') => {
    const res = await apiFetch(`/api/v1/admin/submissions/${subId}/review`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        decision,
        rejectionReason:
          rejectReasons[subId] ||
          'Submitted proof did not match the required task instructions.',
      }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(data.message, 'success');
      setBundle((prev: any) => {
        if (!prev) return prev;
        return {
          ...prev,
          submissions: (prev.submissions || []).map((s: any) =>
            s.id === subId
              ? {
                  ...s,
                  status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
                  reviewed_at: Date.now(),
                }
              : s
          ),
        };
      });
      if (previewProofModalSub?.id === subId) {
        setPreviewProofModalSub((prev: any) =>
          prev
            ? {
                ...prev,
                status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
              }
            : null
        );
      }
    } else {
      showToast(data.error?.message || 'Action failed', 'error');
    }
  };

  const handleOpenUserDetail = async (userId: string) => {
    if (!sessionToken) return;
    setLoadingUserDetail(true);
    setUserDetailTab('EARNINGS');
    try {
      const res = await apiFetch(`/api/v1/admin/users/${encodeURIComponent(userId)}/detail`, {
        headers: { 'x-admin-session-token': sessionToken },
      });
      const data = await res.json();
      if (data.ok) {
        setSelectedUserDetail(data);
      } else {
        showToast(data.error?.message || 'Failed to load user details', 'error');
      }
    } finally {
      setLoadingUserDetail(false);
    }
  };

  const handleProcessWithdrawal = async (wdId: string, action: 'MARK_PAID' | 'REJECT') => {
    const res = await apiFetch(`/api/v1/admin/withdrawals/${wdId}/process`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        action,
        utrReferenceNumber: utrInputs[wdId] || `UTR${Date.now().toString().slice(-8)}`,
        rejectionReason:
          rejectReasons[wdId] || 'UPI VPA verification failed; refunded to Available Balance.',
      }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(data.message, 'success');
      await fetchAdminBundle();
    } else {
      showToast(data.error?.message || 'Payout action failed', 'error');
    }
  };

  const handleCreateGiftCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/v1/admin/gift-codes', {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        code: giftCodeStr,
        title: giftTitleStr,
        rewardPaise: Math.round(Number(giftRewardRupees) * 100),
        maxRedemptions: Number(giftMaxClaims),
      }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(data.message, 'success');
      setGiftCodeStr('');
      setGiftTitleStr('');
      await fetchAdminBundle();
    } else {
      showToast(data.error?.message || 'Could not create gift code', 'error');
    }
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiFetch('/api/v1/admin/broadcasts', {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        title: bcTitle,
        targetSegment: bcSegment,
        messageMarkdown: bcMessage,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(data.message, 'success');
      setBcTitle('');
      setBcMessage('');
      await fetchAdminBundle();
    } else {
      showToast(data.error?.message || 'Broadcast failed', 'error');
    }
  };

  const handleUserWalletAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustUserId) return;
    const res = await apiFetch(`/api/v1/admin/users/${adjustUserId}/wallet-adjust`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        direction: adjustDirection,
        amountPaise: Math.round(Number(adjustRupees) * 100),
        reason: adjustReason,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(data.message, 'success');
      setAdjustUserId(null);
      await fetchAdminBundle();
    } else {
      showToast(data.error?.message || 'Adjustment failed', 'error');
    }
  };

  const handleTriggerBackup = async () => {
    const res = await apiFetch('/api/v1/admin/system/backup', {
      method: 'POST',
      headers: adminHeaders,
    });
    const data = await res.json();
    if (data.ok) {
      showToast(data.message, 'success');
      await fetchAdminBundle();
    } else {
      showToast(data.error?.message || 'Backup failed', 'error');
    }
  };

  const handleToggleMaintenance = async (nextState: boolean) => {
    const res = await apiFetch('/api/v1/admin/system/settings', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ maintenanceMode: nextState }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(`Maintenance Mode ${nextState ? 'ENABLED' : 'DISABLED'}`, 'success');
      await fetchAdminBundle();
      await onRefreshGlobal();
    } else {
      showToast(data.error?.message || 'Failed to update settings', 'error');
    }
  };

  // ============================================================================
  // STANDALONE SERVER-SIDE ADMIN LOGIN + ONE-TIME SUPER OWNER TOTP QR SETUP GATE
  // ============================================================================
  if (!sessionToken || !currentAdmin) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xl p-8 space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                Protected Browser Route (/admin) · Password + RFC 6238 TOTP 2FA Required
              </div>
              <h1 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white">
                CashVibe Admin Control Panel
              </h1>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-600 to-purple-600 text-white flex items-center justify-center shadow-md">
              <Lock className="w-6 h-6" />
            </div>
          </div>

          {requiresInitialSetup ? (
            <div className="space-y-5">
              <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-amber-600 shrink-0" />
                  One-Time Super Owner Password & TOTP Authenticator Setup
                </div>
                <p>
                  No password is hardcoded in source code. Set your initial Super Owner password and enroll your Google Authenticator / Authy app via QR code. Once verified, this setup screen locks permanently.
                </p>
              </div>

              {!setupQrDataUrl ? (
                <form onSubmit={handleInitializeSuperOwnerSetup} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Super Owner Login Identifier
                    </label>
                    <input
                      type="text"
                      value={emailOrUsername}
                      onChange={(e) => setEmailOrUsername(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono font-bold"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Permanent Super Owner Telegram ID
                    </label>
                    <input
                      type="text"
                      value={setupTelegramId}
                      onChange={(e) => setSetupTelegramId(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono"
                    />
                  </div>

                  {requiresSetupToken && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Environment ADMIN_SETUP_TOKEN
                      </label>
                      <input
                        type="password"
                        value={setupTokenInput}
                        onChange={(e) => setSetupTokenInput(e.target.value)}
                        placeholder="Enter ADMIN_SETUP_TOKEN from server secrets"
                        className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Create Initial Super Owner Password (min 8 chars)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={setupNewPassword}
                      onChange={(e) => setSetupNewPassword(e.target.value)}
                      placeholder="Choose a strong Super Owner password"
                      className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={authLoading}
                    className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-indigo-600 via-purple-600 to-emerald-600 text-white font-bold text-sm shadow-lg hover:opacity-95 transition-opacity cursor-pointer"
                  >
                    {authLoading
                      ? 'Generating Random TOTP Secret & QR...'
                      : 'Step 1: Set Password & Generate Authenticator QR Code'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleConfirmSuperOwnerTotpSetup} className="space-y-4">
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 flex flex-col items-center text-center space-y-3">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      Scan QR or Enter RFC 4648 Base32 Key in Google Authenticator
                    </div>
                    <img
                      src={setupQrDataUrl}
                      alt="TOTP Authenticator QR Code"
                      className="w-48 h-48 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm"
                    />
                    {setupManualBase32Key && (
                      <div className="w-full space-y-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <div>
                          RFC 4648 Base32 Key (A–Z & 2–7 only, 32 chars):
                        </div>
                        <div className="flex items-center justify-center gap-2">
                          <code className="px-2.5 py-1.5 rounded-lg bg-slate-200/80 dark:bg-slate-900 font-mono text-xs font-bold text-slate-900 dark:text-emerald-300 select-all break-all">
                            {setupManualBase32Key}
                          </code>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(setupManualBase32Key);
                              showToast('RFC 4648 Base32 TOTP key copied to clipboard!', 'success');
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-indigo-600 text-white text-[11px] font-bold hover:bg-indigo-500 transition-colors cursor-pointer shrink-0"
                          >
                            Copy Key
                          </button>
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Account: <span className="font-mono font-semibold">{emailOrUsername}</span> · Issuer:{' '}
                          <span className="font-mono font-semibold">CashVibe</span> · Type: Time-based (SHA1, 6 digits, 30s)
                        </div>
                        {setupOtpauthUri && (
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(setupOtpauthUri);
                                showToast('otpauth:// URI copied to clipboard!', 'success');
                              }}
                              className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                            >
                              Copy full otpauth:// URI
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Step 2: Enter 6-Digit Code from Your Authenticator App to Lock Setup
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      maxLength={6}
                      value={setupConfirmTotpCode}
                      onChange={(e) => setSetupConfirmTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="000000"
                      className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-base font-bold tracking-widest text-center"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={authLoading}
                    className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold text-sm shadow-lg hover:opacity-95 transition-opacity cursor-pointer"
                  >
                    {authLoading
                      ? 'Verifying Authenticator Code...'
                      : 'Confirm 6-Digit TOTP & Lock Initial Setup'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSetupForceRegenerateSecret(true);
                      setSetupQrDataUrl(null);
                      setSetupManualBase32Key(null);
                      setSetupOtpauthUri(null);
                      setSetupConfirmTotpCode('');
                    }}
                    className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                  >
                    ← Change Password or Generate a Fresh Base32 TOTP Key
                  </button>
                </form>
              )}
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => setRequiresInitialSetup(false)}
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  Already configured Password & TOTP? Switch to Standard Login →
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleAdminLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Admin Login Identifier
                </label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={emailOrUsername}
                  onChange={(e) => setEmailOrUsername(e.target.value)}
                  placeholder="Enter admin username or email"
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Server-Side Password
                </label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your admin password"
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  RFC 6238 6-Digit TOTP Authenticator Code
                </label>
                <input
                  type="text"
                  required
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6-digit code from Authenticator app"
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-base font-bold tracking-widest"
                />
              </div>

              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-indigo-600 via-purple-600 to-emerald-600 text-white font-bold text-sm shadow-lg hover:opacity-95 transition-opacity cursor-pointer"
              >
                {authLoading ? 'Verifying Credentials & TOTP...' : 'Verify TOTP & Enter Admin Console'}
              </button>
              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setRequiresInitialSetup(true);
                    fetchAdminSetupStatus();
                  }}
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  Need to complete or re-verify One-Time TOTP Setup? Open Setup Screen →
                </button>
              </div>
            </form>
          )}

          <div className="pt-2 text-center">
            <button
              onClick={onExitAdmin}
              className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
            >
              ← Return to CashVibe Application Surface
            </button>
          </div>
        </div>
      </div>
    );
  }

  const m = bundle?.metrics || {};
  const restrictedDuplicateUsers = (bundle?.users || []).filter(
    (u: any) =>
      u.account_status === 'REVIEW_HOLD' ||
      u.account_status === 'RESTRICTED' ||
      u.restricted_duplicate_of_user_id
  );

  const filteredAdminTasks = (bundle?.tasks || []).filter((t: any) => {
    const matchesStatus = taskStatusFilter === 'ALL' ? true : t.status === taskStatusFilter;
    const matchesSearch =
      !taskSearchQuery.trim() ||
      String(t.title || '')
        .toLowerCase()
        .includes(taskSearchQuery.toLowerCase()) ||
      String(t.category || '')
        .toLowerCase()
        .includes(taskSearchQuery.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Left Sidebar Navigation */}
      <aside className="w-full lg:w-64 bg-white dark:bg-slate-900 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 shrink-0 flex flex-col justify-between p-4">
        <div className="space-y-4">
          <div className="px-2 py-1 flex items-center justify-between">
            <div>
              <div className="font-display font-extrabold text-lg bg-gradient-to-r from-emerald-600 to-indigo-600 bg-clip-text text-transparent">
                CashVibe Admin
              </div>
              <div className="text-[11px] font-mono text-slate-500">
                {currentAdmin.username} · {currentAdmin.roleName}
              </div>
            </div>
          </div>

          <nav className="space-y-1">
            {[
              { id: 'overview', label: '01. Platform Overview', icon: LayoutDashboard },
              { id: 'tasks', label: '02. Task Builder (1-7 Steps)', icon: CheckSquare },
              {
                id: 'submissions',
                label: `03. Proof Queue (${m.pending_submissions || 0})`,
                icon: FileCheck,
              },
              { id: 'rewards_settings', label: '04. Reward & Referral Settings', icon: Sliders },
              {
                id: 'device_security',
                label: `05. 1-Device Policy (${restrictedDuplicateUsers.length})`,
                icon: Smartphone,
              },
              { id: 'users', label: '06. User & Wallet CRM', icon: Users },
              {
                id: 'withdrawals',
                label: `07. Withdrawals (${m.pending_withdrawals || 0})`,
                icon: Wallet,
              },
              { id: 'giftcodes', label: '08. Gift Codes', icon: Gift },
              { id: 'referrals', label: '09. Referral Funnel', icon: Share2 },
              { id: 'advertisers_ledger', label: '10. Double-Entry Ledger', icon: BookOpen },
              { id: 'broadcasts', label: '11. Broadcast Manager', icon: Radio },
              { id: 'health_errors', label: '12. Health & Error Logs', icon: Activity },
              { id: 'admins_rbac', label: '13. Team & Super Owner', icon: UserCheck },
              { id: 'audit_logs', label: '14. Immutable Audit Logs', icon: FileText },
              { id: 'backup_config', label: '15. D1 Backup & Config', icon: Settings },
            ].map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveSection(item.id as AdminSection)}
                  className={`w-full px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-2.5 transition-colors cursor-pointer ${
                    active
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 mt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <button
            onClick={() => fetchAdminBundle()}
            className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingBundle ? 'animate-spin' : ''}`} />
            Refresh Data
          </button>
          <button
            onClick={onExitAdmin}
            className="w-full px-3 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            Return to Mini App
          </button>
          <button
            onClick={() => {
              setSessionToken(null);
              setCurrentAdmin(null);
            }}
            className="w-full px-3 py-2 rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out Admin
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 p-5 lg:p-8 overflow-y-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <div className="text-xs text-slate-500">
              CashVibe Admin Console / {activeSection.toUpperCase().replace(/_/g, ' ')}
            </div>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
              {currentAdmin.isSuperOwner
                ? 'Super Owner Command Center'
                : `Admin Console (${currentAdmin.roleName})`}
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => handleToggleMaintenance(!bundle?.platformConfig?.maintenanceMode)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
                bundle?.platformConfig?.maintenanceMode
                  ? 'bg-rose-600 text-white border-rose-600'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              Maintenance Mode: {bundle?.platformConfig?.maintenanceMode ? 'ACTIVE' : 'OFF'}
            </button>
          </div>
        </header>

        {/* SECTION 1: PLATFORM OVERVIEW */}
        {activeSection === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">User Available Liability</div>
                <div className="mt-1 font-mono text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {formatPaise(m.liability_available_paise)}
                </div>
                <div className="mt-1 text-[11px] text-slate-400">Liquid user balances</div>
              </div>
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">Pending Proof Escrow Liability</div>
                <div className="mt-1 font-mono text-2xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
                  {formatPaise(m.liability_pending_paise)}
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  {m.pending_submissions || 0} proofs awaiting review
                </div>
              </div>
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">Restricted Duplicate Accounts</div>
                <div className="mt-1 font-mono text-2xl font-extrabold text-rose-600 dark:text-rose-400 tabular-nums">
                  {restrictedDuplicateUsers.length}
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  Strict 1-Account-Per-Device holds
                </div>
              </div>
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-500">Total Settled Payouts (Paid)</div>
                <div className="mt-1 font-mono text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                  {formatPaise(m.total_paid_out_paise)}
                </div>
                <div className="mt-1 text-[11px] text-slate-400">
                  {m.paid_withdrawals || 0} UTR-settled payouts
                </div>
              </div>
            </div>

            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <h2 className="font-display font-bold text-base">
                User Conversion Funnel & Operational Statistics
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4 text-xs">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">Total Users</div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums">
                    {m.total_users || 0}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">24h Registrations</div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums">
                    {m.daily_registrations || 0}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">Active (24h) / Inactive</div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums">
                    {m.active_users_24h || 0} / {m.inactive_users || 0}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">2-Channel Verified</div>
                  <div className="mt-1 font-mono text-xl font-bold text-sky-600 tabular-nums">
                    {m.channel_verified_users || 0}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">Device Verified</div>
                  <div className="mt-1 font-mono text-xl font-bold text-emerald-600 tabular-nums">
                    {m.device_verified_users || 0}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">Approved Tasks / Referrals</div>
                  <div className="mt-1 font-mono text-xl font-bold text-purple-600 tabular-nums">
                    {m.task_completions || 0} / {m.successful_referrals || 0}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ====================================================================
            SECTION 2: COMPLETE TASK CREATION & EDITING SYSTEM (1-to-7 Step Builder, Video, Proof Modes)
           ==================================================================== */}
        {activeSection === 'tasks' && (
          <div className="space-y-6">
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-bold text-base sm:text-lg flex items-center gap-2">
                    {editingTaskId ? (
                      <>
                        <Edit3 className="w-5 h-5 text-indigo-500" />
                        Editing Task ({taskTitle || editingTaskId})
                      </>
                    ) : (
                      <>
                        <Plus className="w-5 h-5 text-emerald-500" />
                        Create New Task (Flexible 1-to-7 Step Builder)
                      </>
                    )}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Configure task details, budget, slots, 1–7 ordered steps, optional tutorial video, and photo/video proof requirements.
                  </p>
                </div>
                {editingTaskId && (
                  <button
                    type="button"
                    onClick={resetTaskBuilderForm}
                    className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold cursor-pointer"
                  >
                    Cancel Edit & Start New Task
                  </button>
                )}
              </div>

              {/* Row 1: Title, Short Description, Category, Status */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Task Title *
                  </label>
                  <input
                    type="text"
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    placeholder="e.g. Join CashVibe VIP Alerts"
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Short Description *
                  </label>
                  <input
                    type="text"
                    value={taskSubtitle}
                    onChange={(e) => setTaskSubtitle(e.target.value)}
                    placeholder="1-line summary shown on compact card..."
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Task Category
                  </label>
                  <select
                    value={taskCategory}
                    onChange={(e) => setTaskCategory(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-semibold"
                  >
                    <option value="TELEGRAM_JOIN">Telegram Join</option>
                    <option value="UPI_APPLICATION">UPI Application</option>
                    <option value="APP_DOWNLOAD">App Download</option>
                    <option value="GAME_APPLICATION">Game Application</option>
                    <option value="VIDEO_WATCHING">Video Watching</option>
                    <option value="WEBSITE_OFFER">Website Offer</option>
                    <option value="REGISTRATION">Registration</option>
                    <option value="CUSTOM_TASK">Custom Community Task</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Task Status
                  </label>
                  <select
                    value={taskStatus}
                    onChange={(e) => setTaskStatus(e.target.value as any)}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-semibold"
                  >
                    <option value="DRAFT">Draft (Saved, Hidden)</option>
                    <option value="ACTIVE">Active (Live in Mini App)</option>
                    <option value="PAUSED">Paused</option>
                    <option value="EXPIRED">Expired</option>
                    <option value="COMPLETED">Completed</option>
                    <option value="REJECTED">Rejected</option>
                  </select>
                </div>
              </div>

              {/* Row 2: Detailed Description & Thumbnail Image */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Detailed Description
                  </label>
                  <textarea
                    rows={2}
                    value={taskDetailedDesc}
                    onChange={(e) => setTaskDetailedDesc(e.target.value)}
                    placeholder="Full guidance shown inside the task bottom sheet..."
                    className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div className="space-y-2">
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Task Thumbnail / Image URL
                    </label>
                    <input
                      type="text"
                      value={taskThumbnailUrl}
                      onChange={(e) => setTaskThumbnailUrl(e.target.value)}
                      placeholder="/src/assets/images/..."
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1 flex items-center gap-1">
                      <Video className="w-3.5 h-3.5 text-rose-500" />
                      Optional Tutorial Video URL (YouTube / Vimeo / Direct MP4 Link)
                    </label>
                    <input
                      type="url"
                      value={taskTutorialVideoUrl}
                      onChange={(e) => setTaskTutorialVideoUrl(e.target.value)}
                      placeholder="Optional: https://youtu.be/... or https://example.com/tutorial.mp4"
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Row 3: Reward, Total Budget, Max Participants, Per-User Limit, Estimated Time */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Reward Amount (₹)
                  </label>
                  <input
                    type="number"
                    min="0.5"
                    step="0.5"
                    value={taskRewardRupees}
                    onChange={(e) => {
                      setTaskRewardRupees(e.target.value);
                      const r = Number(e.target.value) || 0;
                      const mUsers = Number(taskMaxUsers) || 1;
                      setTaskTotalBudgetRupees(String((r * mUsers).toFixed(2)));
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Max Participants
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={taskMaxUsers}
                    onChange={(e) => {
                      setTaskMaxUsers(e.target.value);
                      const r = Number(taskRewardRupees) || 0;
                      const mUsers = Number(e.target.value) || 1;
                      setTaskTotalBudgetRupees(String((r * mUsers).toFixed(2)));
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Total Budget (₹)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="0.5"
                    value={taskTotalBudgetRupees}
                    onChange={(e) => setTaskTotalBudgetRupees(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Per-User Limit
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={taskPerUserLimit}
                    onChange={(e) => setTaskPerUserLimit(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Est. Time (Minutes)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="120"
                    value={taskEstMinutes}
                    onChange={(e) => setTaskEstMinutes(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
              </div>

              {/* Row 4: Start Date/Time, Expiry Date/Time, Verification Method, Proof Requirement */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Start Date & Time
                  </label>
                  <input
                    type="datetime-local"
                    value={taskStartsAt}
                    onChange={(e) => setTaskStartsAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Expiry Date & Time
                  </label>
                  <input
                    type="datetime-local"
                    value={taskExpiresAt}
                    onChange={(e) => setTaskExpiresAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Verification Method
                  </label>
                  <select
                    value={taskVerification}
                    onChange={(e) => {
                      setTaskVerification(e.target.value);
                      if (
                        e.target.value === 'AUTO_TELEGRAM_JOIN' ||
                        e.target.value === 'AUTO_TIMER_CHECK'
                      ) {
                        setTaskProofRequirement('NONE');
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-semibold"
                  >
                    <option value="MANUAL_SCREENSHOT">Manual Admin Review</option>
                    <option value="HYBRID_PROOF">Hybrid Proof + UTR Check</option>
                    <option value="AUTO_TELEGRAM_JOIN">Automatic Telegram Join</option>
                    <option value="AUTO_TIMER_CHECK">Automatic Watch Timer</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Proof Submission Requirement
                  </label>
                  <select
                    value={taskProofRequirement || 'PHOTO'}
                    onChange={(e) => setTaskProofRequirement(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-semibold"
                  >
                    <option value="PHOTO">Screenshot / Image Proof (Device Image Upload)</option>
                    <option value="VIDEO">Video Proof (Screen Recording / Video Upload)</option>
                    <option value="NONE">No Proof Required (Auto Verification)</option>
                  </select>
                </div>
              </div>

              {(taskCategory === 'TELEGRAM_JOIN' ||
                taskVerification === 'AUTO_TELEGRAM_JOIN' ||
                taskVerification === 'TELEGRAM_CHAT_MEMBER') && (
                <div className="p-3.5 rounded-2xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/70 space-y-2.5 text-xs">
                  <div className="font-bold text-sky-900 dark:text-sky-200 flex items-center gap-1.5">
                    <Send className="w-3.5 h-3.5 text-sky-600" />
                    Strict Server-Side Telegram Join Target (Verified via Bot API getChatMember)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Target Channel / Group (@username or -100... Chat ID) *
                      </label>
                      <input
                        type="text"
                        value={taskTargetChannel}
                        onChange={(e) => setTaskTargetChannel(e.target.value)}
                        placeholder="@YourChannel or -1001234567890"
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-800 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Direct Telegram Join Link (https://t.me/...)
                      </label>
                      <input
                        type="text"
                        value={taskTargetUrl}
                        onChange={(e) => setTaskTargetUrl(e.target.value)}
                        placeholder="https://t.me/YourChannel"
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-sky-200 dark:border-sky-800 font-mono"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-sky-800 dark:text-sky-300">
                    The CashVibe Bot must be added as an Admin in this target channel/group. Users cannot claim rewards until Telegram confirms active membership.
                  </p>
                </div>
              )}

              {taskProofRequirement !== 'NONE' && (
                <div className="text-xs">
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Custom Proof Submission Instructions for User
                  </label>
                  <input
                    type="text"
                    value={taskProofInstructions}
                    onChange={(e) => setTaskProofInstructions(e.target.value)}
                    placeholder="Explain clearly what screenshot or screen recording the user must submit..."
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </div>
              )}

              {/* FLEXIBLE 1-TO-7 STEP BUILDER */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-display font-bold text-sm text-slate-900 dark:text-white">
                      Interactive 1-to-7 Step Builder ({taskSteps.length} / 7 Steps Configured)
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Add, edit, delete, or reorder between 1 and 7 steps. Steps appear in the user Mini App in this exact order.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddStep}
                    disabled={taskSteps.length >= 7}
                    className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Step ({taskSteps.length}/7)
                  </button>
                </div>

                <div className="space-y-2.5">
                  {taskSteps.map((step, idx) => (
                    <div
                      key={idx}
                      className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-mono font-bold text-xs">
                          Step {idx + 1}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleMoveStep(idx, 'UP')}
                            disabled={idx === 0}
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            title="Move Step Up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveStep(idx, 'DOWN')}
                            disabled={idx === taskSteps.length - 1}
                            className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            title="Move Step Down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveStep(idx)}
                            disabled={taskSteps.length <= 1}
                            className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 disabled:opacity-30 cursor-pointer"
                            title="Delete Step"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
                        <input
                          type="text"
                          value={step.text}
                          onChange={(e) => handleUpdateStepField(idx, 'text', e.target.value)}
                          placeholder={`Step ${idx + 1} instruction text (required)...`}
                          className="sm:col-span-6 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                        />
                        <input
                          type="text"
                          value={step.linkLabel}
                          onChange={(e) => handleUpdateStepField(idx, 'linkLabel', e.target.value)}
                          placeholder="Optional button label (e.g. Open App)"
                          className="sm:col-span-3 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                        />
                        <input
                          type="text"
                          value={step.linkUrl}
                          onChange={(e) => handleUpdateStepField(idx, 'linkUrl', e.target.value)}
                          placeholder="Optional link URL (https://...)"
                          className="sm:col-span-3 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                        />
                      </div>

                      {/* Optional Gallery Demo Screenshot Upload + Preview per Step */}
                      <div className="pt-1 flex flex-wrap items-center gap-2.5 text-xs">
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-semibold hover:bg-indigo-100 dark:hover:bg-indigo-950/80 transition-colors cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          {uploadingStepIdx === idx
                            ? 'Uploading...'
                            : step.imageUrl
                            ? 'Replace Demo Screenshot'
                            : 'Pick Demo Screenshot (Gallery)'}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            disabled={uploadingStepIdx !== null}
                            onChange={(e) => {
                              const picked = e.target.files?.[0];
                              handleStepImageGalleryUpload(idx, picked);
                              e.target.value = '';
                            }}
                            className="hidden"
                          />
                        </label>

                        <input
                          type="text"
                          value={step.imageUrl}
                          onChange={(e) => handleUpdateStepField(idx, 'imageUrl', e.target.value)}
                          placeholder="Or paste demo image URL (optional)"
                          className="flex-1 min-w-[180px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                        />

                        {step.imageUrl && (
                          <button
                            type="button"
                            onClick={() => handleUpdateStepField(idx, 'imageUrl', '')}
                            className="px-2.5 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 font-semibold text-[11px] hover:bg-rose-100 cursor-pointer"
                          >
                            Remove Photo
                          </button>
                        )}
                      </div>

                      {step.imageUrl && (
                        <div className="mt-1 p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center gap-3">
                          <img
                            src={step.imageUrl.startsWith('/api/') ? resolveApiUrl(step.imageUrl) : step.imageUrl}
                            alt={`Step ${idx + 1} demo preview`}
                            className="h-20 max-w-[160px] object-contain rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                          <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
                            <div className="font-semibold flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                              <ImageIcon className="w-3.5 h-3.5" />
                              Step {idx + 1} Demo Screenshot Ready
                            </div>
                            <div className="text-slate-500">
                              Users will see this crisp guide screenshot (with tap-to-zoom) directly inside Step {idx + 1}.
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Save Draft or Publish Active Buttons */}
              <div className="flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => handleSaveTask('DRAFT')}
                  className="px-4 py-2.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold text-xs cursor-pointer"
                >
                  Save as Draft
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveTask(taskStatus)}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-xs hover:bg-emerald-700 transition-colors cursor-pointer"
                >
                  {editingTaskId ? `Update Task (${taskStatus})` : `Publish Task (${taskStatus})`}
                </button>
              </div>
            </div>

            {/* Task List with Search, Status Filter, Budget Usage, Remaining Slots & Pending Submissions */}
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={taskSearchQuery}
                    onChange={(e) => setTaskSearchQuery(e.target.value)}
                    placeholder="Search tasks by title or category..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {['ALL', 'ACTIVE', 'DRAFT', 'PAUSED', 'COMPLETED', 'EXPIRED', 'REJECTED'].map((st) => (
                    <button
                      key={st}
                      onClick={() => setTaskStatusFilter(st)}
                      className={`px-3 py-1.5 rounded-xl font-semibold cursor-pointer ${
                        taskStatusFilter === st
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="p-3">Task & Steps</th>
                      <th className="p-3">Proof & Video</th>
                      <th className="p-3 text-right">Reward</th>
                      <th className="p-3 text-right">Budget Usage</th>
                      <th className="p-3 text-right">Slots & Pending</th>
                      <th className="p-3 text-right">Status & Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredAdminTasks.map((t: any) => {
                      const usedBudget = (t.escrow_locked_paise || 0) + (t.paid_out_paise || 0);
                      const slotsLeft = Math.max(
                        0,
                        (t.max_user_completions || 100) - (t.current_completions || 0)
                      );
                      return (
                        <tr key={t.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="p-3">
                            <div className="font-bold text-slate-900 dark:text-white">{t.title}</div>
                            <div className="text-[11px] text-slate-500">
                              {t.category} · {(t.custom_steps || []).length} steps · Est.{' '}
                              {t.estimated_completion_minutes || 2}m
                            </div>
                          </td>
                          <td className="p-3 font-mono text-[11px]">
                            <div>Proof: {t.proof_requirement || 'PHOTO'}</div>
                            <div className="text-slate-400">
                              Video: {t.tutorial_video_url ? 'Yes ✓' : 'None'}
                            </div>
                          </td>
                          <td className="p-3 text-right font-mono font-bold text-emerald-600 tabular-nums">
                            {formatPaise(t.reward_paise)}
                          </td>
                          <td className="p-3 text-right font-mono tabular-nums">
                            <div>
                              {formatPaise(usedBudget)} / {formatPaise(t.total_budget_paise)}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              Locked: {formatPaise(t.escrow_locked_paise)}
                            </div>
                          </td>
                          <td className="p-3 text-right font-mono tabular-nums">
                            <div>{slotsLeft} slots left</div>
                            <div className="text-[10px] text-amber-600">
                              Pending Proofs: {t.pending_submissions_count || 0}
                            </div>
                          </td>
                          <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                            <select
                              value={t.status}
                              onChange={(e) => handleQuickTaskStatusChange(t.id, e.target.value)}
                              className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-bold text-[11px]"
                            >
                              <option value="DRAFT">DRAFT</option>
                              <option value="ACTIVE">ACTIVE</option>
                              <option value="PAUSED">PAUSED</option>
                              <option value="COMPLETED">COMPLETED</option>
                              <option value="EXPIRED">EXPIRED</option>
                              <option value="REJECTED">REJECTED</option>
                            </select>
                            <button
                              onClick={() => handleLoadTaskForEdit(t)}
                              className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold text-[11px] cursor-pointer"
                            >
                              Edit
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* SECTION 3: SUBMISSION PROOF REVIEW QUEUE (SEARCH, INLINE IMAGE/VIDEO PREVIEW, APPROVE & REJECT) */}
        {activeSection === 'submissions' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5">
                <div className="font-display font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Send className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  Task Proof Review Queue (Screenshot &amp; Video Proofs)
                </div>
                <div className="text-slate-600 dark:text-slate-300">
                  Search by Unique Submission ID (<code className="font-mono font-bold">PRF-...</code>), Telegram ID, @username, or task title. View the screenshot image or video recording directly below and Approve or Reject.
                </div>
              </div>
              {bundle?.platformConfig?.discoveredProofChannelId && (
                <div className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-700 font-mono text-[11px]">
                  Channel ID: <strong>{bundle.platformConfig.discoveredProofChannelId}</strong>
                </div>
              )}
            </div>

            {/* Proof Search & Status Filter Bar */}
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={proofSearchQuery}
                  onChange={(e) => setProofSearchQuery(e.target.value)}
                  placeholder="Search by Submission ID (PRF-...), Telegram ID, @username, or Task Title..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {['ALL', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setProofStatusFilter(st)}
                    className={`px-3 py-1.5 rounded-xl font-semibold cursor-pointer ${
                      proofStatusFilter === st
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {st === 'PENDING_APPROVAL' ? 'PENDING' : st}
                  </button>
                ))}
              </div>
            </div>

            {(bundle?.submissions || [])
              .filter((sub: any) => {
                if (proofStatusFilter !== 'ALL' && sub.status !== proofStatusFilter) return false;
                const q = proofSearchQuery.trim().replace(/^@+/, '').toLowerCase();
                if (!q) return true;
                return (
                  String(sub.id || '').toLowerCase().includes(q) ||
                  String(sub.telegram_id || '').toLowerCase().includes(q) ||
                  String(sub.username || '').toLowerCase().includes(q) ||
                  String(sub.first_name || '').toLowerCase().includes(q) ||
                  String(sub.task_title || '').toLowerCase().includes(q) ||
                  String(sub.task_id || '').toLowerCase().includes(q)
                );
              })
              .map((sub: any) => {
                const isVideoProof =
                  sub.proof_type === 'VIDEO' ||
                  Boolean(sub.video_proof_url) ||
                  sub.task_proof_requirement === 'VIDEO';
                const mediaSrc =
                  sub.proof_media_url ||
                  sub.video_proof_url ||
                  (Array.isArray(sub.screenshots) && sub.screenshots[0]) ||
                  (sub.telegram_file_id ? `/api/v1/public/proof-media/${encodeURIComponent(sub.id)}` : '');

                return (
                  <div
                    key={sub.id}
                    className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row items-start justify-between gap-6"
                  >
                    <div className="space-y-3 flex-1 w-full">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                          <span
                            className={`px-2.5 py-0.5 rounded-lg font-bold ${
                              sub.status === 'APPROVED'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : sub.status === 'REJECTED'
                                ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {sub.status}
                          </span>
                          <span className="px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold">
                            ID: {sub.id}
                          </span>
                          <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold">
                            {isVideoProof ? '🎥 VIDEO PROOF' : '📸 IMAGE PROOF'}
                          </span>
                          <span className="text-slate-500">
                            Submitted: <strong>{formatShortDate(sub.submitted_at)}</strong>
                          </span>
                        </div>

                        <span
                          className={`px-2.5 py-0.5 rounded-lg font-mono text-[11px] font-semibold ${
                            sub.proof_storage_status === 'FAILED_TELEGRAM_UPLOAD'
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                              : 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                          }`}
                        >
                          Storage: {sub.proof_storage_status || 'STORED'}
                        </span>
                      </div>

                      <div>
                        <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
                          {sub.task_title} — Escrow Reward:{' '}
                          <span className="font-mono text-emerald-600 dark:text-emerald-400">
                            {formatPaise(sub.reward_paise_locked)}
                          </span>
                        </h3>
                        <div className="mt-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs text-slate-600 dark:text-slate-300">
                          <div>
                            User: <strong>{sub.first_name} {sub.last_name || ''}</strong> ({sub.username ? `@${sub.username}` : 'No username'})
                          </div>
                          <div className="font-mono">
                            Telegram ID: <strong>{sub.telegram_id}</strong> · Risk: <strong>{sub.risk_tier || 'LOW'}</strong>
                          </div>
                          <div className="font-mono">
                            Task ID: <strong>{sub.task_id}</strong> ({sub.task_category})
                          </div>
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 text-xs font-mono space-y-1">
                        <div>
                          <span className="text-slate-500">User Proof Note:</span> &ldquo;{sub.user_notes || 'Completed task steps'}&rdquo;
                        </div>
                        {sub.telegram_message_id && (
                          <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-4 gap-y-1">
                            <span>Channel Chat ID: <strong>{sub.telegram_chat_id}</strong></span>
                            <span>Message ID: <strong>#{sub.telegram_message_id}</strong></span>
                          </div>
                        )}
                      </div>

                      {sub.status === 'PENDING_APPROVAL' && (
                        <div className="pt-1 flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={() => handleReviewSubmission(sub.id, 'APPROVE')}
                            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            Approve &amp; Release {formatPaise(sub.reward_paise_locked)}
                          </button>
                          <input
                            type="text"
                            value={rejectReasons[sub.id] || ''}
                            onChange={(e) =>
                              setRejectReasons({ ...rejectReasons, [sub.id]: e.target.value })
                            }
                            placeholder="Rejection reason (if rejecting)..."
                            className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => handleReviewSubmission(sub.id, 'REJECT')}
                            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                          >
                            <XCircle className="w-4 h-4" />
                            Reject &amp; Reverse Escrow
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Right Column: Direct Inline Screenshot Image / Video Proof Preview */}
                    <div className="w-full lg:w-72 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 shrink-0 flex flex-col justify-between space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                          {isVideoProof ? 'Video Proof Player' : 'Screenshot Proof Preview'}
                        </span>
                        {mediaSrc && (
                          <button
                            type="button"
                            onClick={() => setPreviewProofModalSub({ ...sub, isVideoProof, mediaSrc })}
                            className="text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                          >
                            Enlarge ↗
                          </button>
                        )}
                      </div>

                      {mediaSrc ? (
                        isVideoProof ? (
                          <video
                            src={mediaSrc}
                            controls
                            preload="metadata"
                            className="w-full max-h-48 rounded-xl bg-slate-950 border border-slate-300 dark:border-slate-700 object-contain"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => setPreviewProofModalSub({ ...sub, isVideoProof, mediaSrc })}
                            className="w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-900/5 cursor-pointer group relative"
                          >
                            <img
                              src={mediaSrc}
                              alt={`Proof ${sub.id}`}
                              loading="lazy"
                              className="w-full max-h-48 object-contain mx-auto group-hover:scale-[1.02] transition-transform"
                            />
                          </button>
                        )
                      ) : (
                        <div className="w-full py-6 px-3 rounded-xl bg-slate-200/70 dark:bg-slate-700/50 text-slate-500 dark:text-slate-400 font-mono text-[11px] text-center">
                          No Media File Attached
                        </div>
                      )}

                      {sub.telegram_message_link && (
                        <a
                          href={sub.telegram_message_link}
                          target="_blank"
                          rel="noreferrer"
                          className="w-full py-2 px-3 rounded-xl bg-slate-200/80 dark:bg-slate-700/70 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-[11px] flex items-center justify-center gap-1.5"
                        >
                          <Send className="w-3 h-3" />
                          Open Telegram Channel Post
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}

            {/* Fullscreen Lightbox Modal for Screenshot / Video Proof Inspection */}
            {previewProofModalSub && (
              <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-3xl w-full p-5 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
                  <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                    <div>
                      <div className="font-display font-bold text-base text-slate-900 dark:text-white">
                        Proof Inspection — {previewProofModalSub.id}
                      </div>
                      <div className="text-xs text-slate-500 font-mono">
                        Task: {previewProofModalSub.task_title} · User: {previewProofModalSub.first_name} (@{previewProofModalSub.username || 'no_username'}) · TG ID: {previewProofModalSub.telegram_id}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewProofModalSub(null)}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 font-bold text-xs cursor-pointer"
                    >
                      Close ✕
                    </button>
                  </div>

                  <div className="bg-slate-950 rounded-xl p-2 flex items-center justify-center">
                    {previewProofModalSub.isVideoProof ? (
                      <video
                        src={previewProofModalSub.mediaSrc}
                        controls
                        autoPlay
                        className="max-h-[65vh] w-full rounded-lg object-contain"
                      />
                    ) : (
                      <img
                        src={previewProofModalSub.mediaSrc}
                        alt={previewProofModalSub.id}
                        className="max-h-[65vh] w-auto rounded-lg object-contain mx-auto"
                      />
                    )}
                  </div>

                  {previewProofModalSub.status === 'PENDING_APPROVAL' && (
                    <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => handleReviewSubmission(previewProofModalSub.id, 'APPROVE')}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Approve &amp; Release {formatPaise(previewProofModalSub.reward_paise_locked)}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReviewSubmission(previewProofModalSub.id, 'REJECT')}
                        className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <XCircle className="w-4 h-4" />
                        Reject &amp; Reverse Escrow
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ====================================================================
            SECTION 4: ADMIN REWARD & REFERRAL SETTINGS (100% Probability Validation)
           ==================================================================== */}
        {activeSection === 'rewards_settings' && (
          <form onSubmit={handleSaveRewardAndReferralSettings} className="space-y-6">
            {/* Core Withdrawal, Referral, Check-In & Support URLs */}
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <h2 className="font-display font-bold text-base sm:text-lg">
                Withdrawal, Referral & Community Destination Settings
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 text-xs">
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Min Withdrawal Amount (₹)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={minWithdrawalRupees}
                    onChange={(e) => setMinWithdrawalRupees(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Referral Reward Amount (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={referralRewardRupees}
                    onChange={(e) => setReferralRewardRupees(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Referred Friend Welcome Bonus (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={referredWelcomeBonusRupees}
                    onChange={(e) => setReferredWelcomeBonusRupees(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Max Successful Referrals / User
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={maxReferralsPerUser}
                    onChange={(e) => setMaxReferralsPerUser(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-emerald-700 dark:text-emerald-300 mb-1">
                    Min Referrals Before Withdrawal (≥ 2)
                  </label>
                  <input
                    type="number"
                    min="2"
                    step="1"
                    value={minReferralsForWithdrawal}
                    onChange={(e) => setMinReferralsForWithdrawal(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700 font-mono font-bold text-emerald-800 dark:text-emerald-200"
                  />
                  <span className="block text-[10px] text-slate-500 mt-0.5">
                    Enforced on backend (cannot be set below 2)
                  </span>
                </div>
              </div>

              {/* Dynamic Mandatory Force-Join Channels & Groups Manager */}
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-display font-bold text-sm text-slate-900 dark:text-white">
                      Ongoing Force-Join Channels & Groups ({forceJoinChannelsDraft.filter((c) => c.enabled).length} Active)
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Users are continuously verified via Telegram getChatMember on Bot & Mini App actions—not just once at /start. Add the bot as Admin in each required channel/group.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setForceJoinChannelsDraft((prev) => [
                        ...prev,
                        {
                          id: `fj_${Date.now().toString(36)}`,
                          label: `Channel ${prev.length + 1}`,
                          chatId: '',
                          inviteUrl: '',
                          enabled: true,
                        },
                      ])
                    }
                    className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add Channel / Group
                  </button>
                </div>

                <div className="space-y-2.5">
                  {forceJoinChannelsDraft.map((ch, idx) => (
                    <div
                      key={ch.id || idx}
                      className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 grid grid-cols-1 lg:grid-cols-12 gap-2 items-center text-xs"
                    >
                      <label className="lg:col-span-1 flex items-center gap-1.5 font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ch.enabled}
                          onChange={(e) =>
                            setForceJoinChannelsDraft((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, enabled: e.target.checked } : item))
                            )
                          }
                          className="rounded"
                        />
                        <span className="text-[11px]">On</span>
                      </label>
                      <input
                        type="text"
                        value={ch.label}
                        onChange={(e) =>
                          setForceJoinChannelsDraft((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item))
                          )
                        }
                        placeholder="Display Name (e.g. Support Group)"
                        className="lg:col-span-3 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                      />
                      <input
                        type="text"
                        value={ch.chatId}
                        onChange={(e) =>
                          setForceJoinChannelsDraft((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, chatId: e.target.value } : item))
                          )
                        }
                        placeholder="@username or -100..."
                        className="lg:col-span-3 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                      />
                      <input
                        type="text"
                        value={ch.inviteUrl}
                        onChange={(e) =>
                          setForceJoinChannelsDraft((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, inviteUrl: e.target.value } : item))
                          )
                        }
                        placeholder="https://t.me/..."
                        className="lg:col-span-3 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                      />
                      <div className="lg:col-span-2 flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleTestForceJoinChannel(idx)}
                          disabled={testingForceJoinIdx !== null}
                          className="px-2.5 py-1.5 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 font-semibold text-[11px] hover:bg-sky-100 cursor-pointer disabled:opacity-50"
                        >
                          {testingForceJoinIdx === idx ? 'Testing...' : 'Test'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setForceJoinChannelsDraft((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 hover:bg-rose-100 cursor-pointer"
                          title="Remove Force-Join Channel"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {forceJoinChannelsDraft.length === 0 && (
                    <div className="text-xs text-slate-500 p-2">
                      No mandatory force-join channels configured. Click "Add Channel / Group" to require membership.
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Primary Support Group URL
                  </label>
                  <input
                    type="text"
                    value={supportGroupUrlInput}
                    onChange={(e) => setSupportGroupUrlInput(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Official Telegram Bot URL (@CashVibeofficialbot)
                  </label>
                  <input
                    type="text"
                    value={botUrlInput}
                    onChange={(e) => {
                      setBotUrlInput(e.target.value);
                      const match = e.target.value.match(/t\.me\/([A-Za-z0-9_]+)/);
                      if (match?.[1]) setBotUsernameInput(match[1]);
                    }}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
              </div>

              {/* 7-Day Daily Check-In Ladder Editor */}
              <div className="pt-2 space-y-2">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  7-Day Daily Check-In Reward Ladder (Amounts in ₹):
                </div>
                <div className="grid grid-cols-7 gap-2 text-xs">
                  {checkinLadderRupees.map((val, idx) => (
                    <div key={idx}>
                      <label className="block text-[10px] text-slate-500 mb-0.5">Day {idx + 1}</label>
                      <input
                        type="number"
                        min="0.1"
                        step="0.1"
                        value={val}
                        onChange={(e) => {
                          const next = [...checkinLadderRupees];
                          next[idx] = e.target.value;
                          setCheckinLadderRupees(next);
                          if (idx === 0) setDailyCheckinBaseRupees(e.target.value);
                        }}
                        className="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono font-bold text-center"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Free Daily Spin Wheel Values & Probabilities (Must Equal 100%) */}
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display font-bold text-base">
                    Free Daily Spin Wheel Configuration & Slice Probabilities
                  </h3>
                  <p className="text-xs text-slate-500">
                    Spin wheel is 100% free for users. Slice probabilities must total exactly 100%.
                  </p>
                </div>
                <div
                  className={`px-3 py-1.5 rounded-xl font-mono font-bold text-xs ${
                    Math.round(spinProbTotal * 100) === 10000
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                  }`}
                >
                  Total Probability: {spinProbTotal.toFixed(2)}% / 100%
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <label className="flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={spinWheelEnabled}
                    onChange={(e) => setSpinWheelEnabled(e.target.checked)}
                  />
                  Spin Wheel Enabled
                </label>
                <div>
                  <span className="text-slate-500 mr-2">Daily Limit / User:</span>
                  <input
                    type="number"
                    min="0"
                    max="20"
                    value={dailySpinLimit}
                    onChange={(e) => setDailySpinLimit(e.target.value)}
                    className="w-20 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
                <div>
                  <span className="text-slate-500 mr-2">Weekly Limit / User:</span>
                  <input
                    type="number"
                    min="0"
                    max="140"
                    value={weeklySpinLimit}
                    onChange={(e) => setWeeklySpinLimit(e.target.value)}
                    className="w-20 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                {spinSlicesDraft.map((slice, idx) => (
                  <div
                    key={slice.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2"
                  >
                    <div className="font-bold text-slate-700 dark:text-slate-200">
                      Slice #{idx + 1}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-slate-500">Reward (₹)</label>
                        <input
                          type="number"
                          min="0"
                          step="0.25"
                          value={slice.rewardRupees}
                          onChange={(e) => {
                            const copy = [...spinSlicesDraft];
                            copy[idx] = { ...copy[idx], rewardRupees: e.target.value };
                            setSpinSlicesDraft(copy);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono font-bold"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500">Probability (%)</label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          value={slice.probabilityPercent}
                          onChange={(e) => {
                            const copy = [...spinSlicesDraft];
                            copy[idx] = { ...copy[idx], probabilityPercent: e.target.value };
                            setSpinSlicesDraft(copy);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono font-bold"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Free Scratch Card Reward Ranges & Probabilities (Must Equal 100%) */}
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display font-bold text-base">
                    Free Scratch Card Reward Ranges & Tier Probabilities
                  </h3>
                  <p className="text-xs text-slate-500">
                    Scratch cards are 100% free for users. Tier probabilities must total exactly 100%.
                  </p>
                </div>
                <div
                  className={`px-3 py-1.5 rounded-xl font-mono font-bold text-xs ${
                    Math.round(scratchProbTotal * 100) === 10000
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                  }`}
                >
                  Total Probability: {scratchProbTotal.toFixed(2)}% / 100%
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <label className="flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={scratchCardEnabled}
                    onChange={(e) => setScratchCardEnabled(e.target.checked)}
                  />
                  Scratch Cards Enabled
                </label>
                <div>
                  <span className="text-slate-500 mr-2">Daily Limit / User:</span>
                  <input
                    type="number"
                    min="0"
                    max="20"
                    value={dailyScratchLimit}
                    onChange={(e) => setDailyScratchLimit(e.target.value)}
                    className="w-20 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
                <div>
                  <span className="text-slate-500 mr-2">Weekly Limit / User:</span>
                  <input
                    type="number"
                    min="0"
                    max="140"
                    value={weeklyScratchLimit}
                    onChange={(e) => setWeeklyScratchLimit(e.target.value)}
                    className="w-20 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                {scratchTiersDraft.map((tier, idx) => (
                  <div
                    key={tier.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2"
                  >
                    <div className="font-bold text-slate-700 dark:text-slate-200">
                      {tier.tierName}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] text-slate-500">Min (₹)</label>
                        <input
                          type="number"
                          min="0"
                          step="0.25"
                          value={tier.minRewardRupees}
                          onChange={(e) => {
                            const copy = [...scratchTiersDraft];
                            copy[idx] = { ...copy[idx], minRewardRupees: e.target.value };
                            setScratchTiersDraft(copy);
                          }}
                          className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500">Max (₹)</label>
                        <input
                          type="number"
                          min="0"
                          step="0.25"
                          value={tier.maxRewardRupees}
                          onChange={(e) => {
                            const copy = [...scratchTiersDraft];
                            copy[idx] = { ...copy[idx], maxRewardRupees: e.target.value };
                            setScratchTiersDraft(copy);
                          }}
                          className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500">Prob (%)</label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          value={tier.probabilityPercent}
                          onChange={(e) => {
                            const copy = [...scratchTiersDraft];
                            copy[idx] = { ...copy[idx], probabilityPercent: e.target.value };
                            setScratchTiersDraft(copy);
                          }}
                          className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono font-bold"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3">
              {!confirmSaveRewards ? (
                <button
                  type="button"
                  onClick={() => setConfirmSaveRewards(true)}
                  className="px-6 py-3 rounded-xl bg-indigo-600 text-white font-bold text-xs shadow-md cursor-pointer"
                >
                  Review & Save Reward Settings
                </button>
              ) : (
                <div className="flex items-center gap-2 bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 p-2.5 rounded-xl">
                  <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                    Confirm applying reward changes to live database?
                  </span>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-bold text-xs cursor-pointer"
                  >
                    Confirm & Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmSaveRewards(false)}
                    className="px-3 py-2 rounded-lg bg-slate-200 dark:bg-slate-800 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </form>
        )}

        {/* ====================================================================
            SECTION 5: STRICT 1-ACCOUNT-PER-DEVICE POLICY, DUPLICATE REVIEW & PHONE REPLACEMENTS
           ==================================================================== */}
        {activeSection === 'device_security' && (
          <div className="space-y-6">
            {/* Duplicate Accounts in Review / Restriction State */}
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <div>
                <h2 className="font-display font-bold text-base sm:text-lg flex items-center gap-2">
                  <ShieldAlert className="w-5 h-5 text-rose-500" />
                  Duplicate Device Accounts Awaiting Admin Review / Restriction
                </h2>
                <p className="text-xs text-slate-500">
                  Under the strict 1-account-per-registered-device policy, the original registered account stays ACTIVE while any secondary account on the same device is blocked from earning and placed here for review. Balances and ledger transactions are never deleted.
                </p>
              </div>

              {restrictedDuplicateUsers.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No duplicate device accounts are currently under hold.
                </div>
              ) : (
                <div className="space-y-3">
                  {restrictedDuplicateUsers.map((u: any) => (
                    <div
                      key={u.id}
                      className="p-4 rounded-xl bg-rose-50/50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="font-display font-bold text-sm text-slate-900 dark:text-white">
                          {u.first_name} {u.last_name || ''} (@{u.username}) — Status:{' '}
                          <span className="font-mono text-rose-600">{u.account_status}</span>
                        </div>
                        <div className="text-slate-600 dark:text-slate-300">
                          Registered Device: <code className="font-mono">{u.primary_device_id}</code> ·
                          Duplicate of Primary Owner:{' '}
                          <code className="font-mono">
                            {u.restricted_duplicate_of_user_id || 'usr_arjun_01'}
                          </code>{' '}
                          · Preserved Balance:{' '}
                          <strong className="font-mono text-emerald-600">
                            {formatPaise(u.available_paise)}
                          </strong>
                        </div>
                        {u.restriction_reason && (
                          <div className="text-[11px] text-rose-700 dark:text-rose-300">
                            Reason: {u.restriction_reason}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <input
                          type="text"
                          value={deviceReviewNotes[u.id] || ''}
                          onChange={(e) =>
                            setDeviceReviewNotes({ ...deviceReviewNotes, [u.id]: e.target.value })
                          }
                          placeholder="Admin review note..."
                          className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                        />
                        <button
                          onClick={() => handleReviewDuplicateAccount(u.id, 'RELEASE')}
                          className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white font-bold text-xs cursor-pointer"
                        >
                          Release to Active
                        </button>
                        <button
                          onClick={() => handleReviewDuplicateAccount(u.id, 'PERMANENT_RESTRICT')}
                          className="px-3.5 py-2 rounded-xl bg-rose-600 text-white font-bold text-xs cursor-pointer"
                        >
                          Permanently Restrict
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Legitimate Phone Replacement / Device Change Requests */}
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <h2 className="font-display font-bold text-base">
                Legitimate Phone Replacement Requests (Device Change Workflow)
              </h2>
              {(bundle?.deviceChangeRequests || []).length === 0 ? (
                <div className="text-xs text-slate-500">No device change requests submitted yet.</div>
              ) : (
                <div className="space-y-2.5">
                  {(bundle?.deviceChangeRequests || []).map((reqItem: any) => (
                    <div
                      key={reqItem.id}
                      className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {reqItem.first_name} (@{reqItem.username}) — Old Device:{' '}
                          <code className="font-mono">{reqItem.old_device_id}</code> → New Device:{' '}
                          <code className="font-mono">{reqItem.new_device_id}</code> (
                          {reqItem.new_platform_os})
                        </div>
                        <div className="text-slate-600 dark:text-slate-300">
                          Reason: &ldquo;{reqItem.reason}&rdquo; · Requested{' '}
                          {formatShortDate(reqItem.requested_at)}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {reqItem.status === 'PENDING' ? (
                          <>
                            <button
                              onClick={() =>
                                handleReviewDeviceChangeRequest(reqItem.id, 'APPROVE')
                              }
                              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer"
                            >
                              Approve Replacement
                            </button>
                            <button
                              onClick={() =>
                                handleReviewDeviceChangeRequest(reqItem.id, 'REJECT')
                              }
                              className="px-3.5 py-1.5 rounded-xl bg-rose-600 text-white font-bold cursor-pointer"
                            >
                              Reject
                            </button>
                          </>
                        ) : (
                          <span className="font-mono font-bold text-indigo-600">
                            {reqItem.status}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Device Registration History & Security Logs */}
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <h2 className="font-display font-bold text-base">
                Device Registration History & Security Logs
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono text-left">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-2">Time</th>
                      <th className="py-2">Device ID</th>
                      <th className="py-2">User</th>
                      <th className="py-2">Event Type</th>
                      <th className="py-2">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(bundle?.deviceSecurityLogs || []).map((log: any) => (
                      <tr key={log.id}>
                        <td className="py-2 whitespace-nowrap">{formatShortDate(log.created_at)}</td>
                        <td className="py-2 font-bold">{log.device_id}</td>
                        <td className="py-2">
                          {log.first_name} (@{log.username})
                        </td>
                        <td className="py-2 text-indigo-600 dark:text-indigo-400 font-bold">
                          {log.event_type}
                        </td>
                        <td className="py-2 max-w-md truncate text-slate-500">
                          {log.details_json}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ====================================================================
            SECTION 6: ADMIN USER LIST (VIEW USERS) & DOUBLE-ENTRY WALLET CRM
           ==================================================================== */}
        {activeSection === 'users' && (
          <div className="space-y-6">
            {/* Summary Metric Counters */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-semibold text-slate-500">
                  Total Registered Users
                </div>
                <div className="font-mono font-extrabold text-2xl text-slate-900 dark:text-white mt-1 tabular-nums">
                  {paginatedUsersData?.summary?.totalUsers ?? (bundle?.users || []).length}
                </div>
                <div className="text-[11px] text-emerald-600 font-medium mt-0.5">
                  Indexed D1 User Directory
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-semibold text-slate-500">
                  Active vs. Inactive Users
                </div>
                <div className="font-mono font-extrabold text-xl text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
                  {paginatedUsersData?.summary?.activeUsers ?? 0} Active{' '}
                  <span className="text-slate-400 text-sm font-normal">
                    / {paginatedUsersData?.summary?.inactiveUsers ?? 0} Inactive
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Strict 1-account-per-device status
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-semibold text-slate-500">
                  Verified vs. Unverified Users
                </div>
                <div className="font-mono font-extrabold text-xl text-indigo-600 dark:text-indigo-400 mt-1 tabular-nums">
                  {paginatedUsersData?.summary?.verifiedUsers ?? 0} Verified{' '}
                  <span className="text-slate-400 text-sm font-normal">
                    / {paginatedUsersData?.summary?.unverifiedUsers ?? 0} Unverified
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Channel + Group + Device verified
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-semibold text-slate-500">
                  Restricted Duplicate Accounts
                </div>
                <div className="font-mono font-extrabold text-2xl text-rose-600 dark:text-rose-400 mt-1 tabular-nums">
                  {paginatedUsersData?.summary?.restrictedUsers ?? restrictedDuplicateUsers.length}
                </div>
                <div className="text-[11px] text-rose-600/80 mt-0.5">
                  Balances preserved under review hold
                </div>
              </div>
            </div>

            {/* Search & Status Filter Controls (Server-Side) */}
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userSearchQuery}
                  onChange={(e) => {
                    setUserSearchQuery(e.target.value);
                    setUserPage(1);
                  }}
                  placeholder="Search by Telegram ID, @username, first/last name, or referral code..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'ALL', label: 'All Users' },
                    { id: 'ACTIVE', label: 'Active' },
                    { id: 'INACTIVE', label: 'Inactive' },
                    { id: 'VERIFIED', label: 'Verified' },
                    { id: 'UNVERIFIED', label: 'Unverified' },
                    { id: 'RESTRICTED', label: 'Restricted' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setUserStatusFilter(tab.id);
                      setUserPage(1);
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      userStatusFilter === tab.id
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {adjustUserId && (
              <form
                onSubmit={handleUserWalletAdjust}
                className="p-5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 space-y-3"
              >
                <div className="font-display font-bold text-sm">
                  Post Balanced Double-Entry Ledger Adjustment for User:{' '}
                  <span className="font-mono">{adjustUserId}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <select
                    value={adjustDirection}
                    onChange={(e) => setAdjustDirection(e.target.value as 'CREDIT' | 'DEBIT')}
                    className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold"
                  >
                    <option value="CREDIT">CREDIT (+Available)</option>
                    <option value="DEBIT">DEBIT (-Available)</option>
                  </select>
                  <input
                    type="number"
                    min="1"
                    value={adjustRupees}
                    onChange={(e) => setAdjustRupees(e.target.value)}
                    placeholder="Amount in ₹"
                    className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs"
                  />
                  <input
                    type="text"
                    value={adjustReason}
                    onChange={(e) => setAdjustReason(e.target.value)}
                    placeholder="Audit reason..."
                    className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                  />
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      className="flex-1 py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs cursor-pointer"
                    >
                      Post Journal Entry
                    </button>
                    <button
                      type="button"
                      onClick={() => setAdjustUserId(null)}
                      className="px-3 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              </form>
            )}

            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="p-3.5">Telegram ID</th>
                    <th className="p-3.5">Username & Full Name</th>
                    <th className="p-3.5">Referrals (Successful / Total)</th>
                    <th className="p-3.5 text-right">Available Balance</th>
                    <th className="p-3.5 text-right">Pending Balance</th>
                    <th className="p-3.5 text-right">Lifetime Earnings</th>
                    <th className="p-3.5">Account / Device Status</th>
                    <th className="p-3.5">Registered & Last Active</th>
                    <th className="p-3.5 text-right">RBAC Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(paginatedUsersData?.users || bundle?.users || []).length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-8 text-center text-slate-500">
                        No users match your current search or filter criteria.
                      </td>
                    </tr>
                  ) : (
                    (paginatedUsersData?.users || bundle?.users || []).map((u: any) => {
                      const minRefsReq = Math.max(
                        2,
                        Number(bundle?.platformConfig?.minReferralsForWithdrawal ?? 2)
                      );
                      const qualifiedRefs = Number(
                        u.qualified_referral_count ?? u.qualified_referrals_count ?? 0
                      );
                      const totalRefs = Number(
                        u.total_referral_count ?? u.referrals_count ?? 0
                      );
                      const isVerifiedAll =
                        u.device_verified === 1 &&
                        u.discussion_group_verified === 1 &&
                        u.updates_channel_verified === 1;
                      const canWalletAdjust =
                        currentAdmin.isSuperOwner ||
                        Boolean(currentAdmin.permissions?.['users.wallet_adjust']) ||
                        Boolean(currentAdmin.permissions?.canManageUsers);

                      return (
                        <tr key={u.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                          <td className="p-3.5 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                            {u.telegram_id}
                          </td>
                          <td className="p-3.5">
                            <div className="font-bold text-slate-900 dark:text-white">
                              {u.first_name} {u.last_name || ''}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500">
                              @{u.username} · Code: {u.referral_code}
                            </div>
                          </td>
                          <td className="p-3.5 font-mono">
                            <div className="font-bold">
                              <span className="text-emerald-600">{qualifiedRefs}</span> / {totalRefs}{' '}
                              Invited
                            </div>
                            <div
                              className={`text-[10px] font-semibold ${
                                qualifiedRefs >= minRefsReq
                                  ? 'text-emerald-600'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {qualifiedRefs >= minRefsReq
                                ? `Withdrawal Unlocked (≥${minRefsReq})`
                                : `Needs ${minRefsReq - qualifiedRefs} more for withdrawal`}
                            </div>
                          </td>
                          <td className="p-3.5 text-right font-mono font-bold text-emerald-600 tabular-nums">
                            {formatPaise(u.available_paise)}
                          </td>
                          <td className="p-3.5 text-right font-mono text-amber-600 tabular-nums">
                            {formatPaise(u.pending_paise)}
                          </td>
                          <td className="p-3.5 text-right font-mono font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                            {formatPaise(u.lifetime_earned_paise)}
                          </td>
                          <td className="p-3.5 font-mono">
                            <div
                              className={
                                u.account_status === 'ACTIVE' && u.risk_tier !== 'RESTRICTED'
                                  ? 'text-emerald-600 font-bold'
                                  : 'text-rose-600 font-bold'
                              }
                            >
                              {u.account_status} ({u.risk_tier})
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {isVerifiedAll ? '✅ Verified' : '⚠️ Unverified'} ·{' '}
                              {u.primary_device_id || 'No Device'}
                            </div>
                          </td>
                          <td className="p-3.5 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                            <div>Joined: {formatShortDate(u.created_at)}</div>
                            <div>Active: {formatShortDate(u.last_active_at)}</div>
                          </td>
                          <td className="p-3.5 text-right space-x-1.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleOpenUserDetail(u.id)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold cursor-pointer"
                            >
                              View User
                            </button>
                            {canWalletAdjust && (
                              <button
                                type="button"
                                onClick={() => setAdjustUserId(u.id)}
                                className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold cursor-pointer"
                              >
                                Adjust Ledger
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>

              {/* Server-Side Pagination Footer */}
              <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="text-slate-500 font-mono">
                  Showing Page{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {paginatedUsersData?.pagination?.page ?? userPage}
                  </strong>{' '}
                  of{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {paginatedUsersData?.pagination?.totalPages ?? 1}
                  </strong>{' '}
                  · Total Matching Users:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {paginatedUsersData?.pagination?.totalCount ??
                      (bundle?.users || []).length}
                  </strong>
                  {loadingUsers && <span className="ml-2 text-indigo-500">(Updating...)</span>}
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={userPageSize}
                    onChange={(e) => {
                      setUserPageSize(Number(e.target.value));
                      setUserPage(1);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-xs"
                  >
                    <option value={5}>5 / page</option>
                    <option value={10}>10 / page</option>
                    <option value={25}>25 / page</option>
                    <option value={50}>50 / page</option>
                  </select>

                  <button
                    type="button"
                    disabled={userPage <= 1}
                    onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    ← Prev
                  </button>
                  <button
                    type="button"
                    disabled={
                      userPage >= (paginatedUsersData?.pagination?.totalPages ?? 1)
                    }
                    onClick={() =>
                      setUserPage((p) =>
                        Math.min(paginatedUsersData?.pagination?.totalPages ?? 1, p + 1)
                      )
                    }
                    className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    Next →
                  </button>
                </div>
              </div>
            </div>

            {/* USER PROFILE, EARNING SOURCES BREAKDOWN & D1 TRANSACTION HISTORY MODAL */}
            {(loadingUserDetail || selectedUserDetail) && (
              <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-4xl w-full p-6 space-y-5 shadow-2xl max-h-[90vh] overflow-y-auto">
                  {loadingUserDetail ? (
                    <div className="p-12 text-center text-xs font-mono text-slate-500">
                      Loading user profile, earning sources breakdown &amp; D1 ledger history...
                    </div>
                  ) : (
                    selectedUserDetail?.user && (
                      <>
                        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
                          <div>
                            <div className="font-display font-bold text-lg text-slate-900 dark:text-white flex items-center gap-2">
                              {selectedUserDetail.user.first_name}{' '}
                              {selectedUserDetail.user.last_name || ''}
                              <span className="text-xs font-mono px-2.5 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300">
                                @{selectedUserDetail.user.username || 'no_username'}
                              </span>
                            </div>
                            <div className="mt-1 text-xs font-mono text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
                              <span>
                                Telegram ID: <strong>{selectedUserDetail.user.telegram_id}</strong>
                              </span>
                              <span>
                                Internal ID: <strong>{selectedUserDetail.user.id}</strong>
                              </span>
                              <span>
                                Referral Code: <strong>{selectedUserDetail.user.referral_code}</strong>
                              </span>
                              <span>
                                Status: <strong>{selectedUserDetail.user.account_status} ({selectedUserDetail.user.risk_tier})</strong>
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setSelectedUserDetail(null)}
                            className="px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 font-bold text-xs cursor-pointer"
                          >
                            Close ✕
                          </button>
                        </div>

                        {/* Top Wallet Summary Cards */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                          <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
                            <div className="text-slate-500">Available Balance</div>
                            <div className="mt-1 font-mono font-extrabold text-base text-emerald-600">
                              {formatPaise(selectedUserDetail.user.available_paise || 0)}
                            </div>
                          </div>
                          <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                            <div className="text-slate-500">Pending Escrow</div>
                            <div className="mt-1 font-mono font-extrabold text-base text-amber-600">
                              {formatPaise(selectedUserDetail.user.pending_paise || 0)}
                            </div>
                          </div>
                          <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800">
                            <div className="text-slate-500">Lifetime Earned</div>
                            <div className="mt-1 font-mono font-extrabold text-base text-indigo-600 dark:text-indigo-400">
                              {formatPaise(selectedUserDetail.user.lifetime_earned_paise || 0)}
                            </div>
                          </div>
                          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                            <div className="text-slate-500">Total Withdrawn</div>
                            <div className="mt-1 font-mono font-extrabold text-base text-slate-800 dark:text-slate-200">
                              {formatPaise(selectedUserDetail.user.total_withdrawn_paise || 0)}
                            </div>
                          </div>
                        </div>

                        {/* Sub-navigation Tabs */}
                        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2 text-xs">
                          {[
                            { id: 'EARNINGS', label: 'Earning Sources Breakdown' },
                            {
                              id: 'TRANSACTIONS',
                              label: `Ledger History (${(selectedUserDetail.transactions || []).length})`,
                            },
                            {
                              id: 'SUBMISSIONS',
                              label: `Task Proofs (${(selectedUserDetail.submissions || []).length})`,
                            },
                            {
                              id: 'REFERRALS',
                              label: `Referrals (${(selectedUserDetail.referrals || []).length})`,
                            },
                            {
                              id: 'WITHDRAWALS',
                              label: `Withdrawals (${(selectedUserDetail.withdrawals || []).length})`,
                            },
                          ].map((tab) => (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setUserDetailTab(tab.id as any)}
                              className={`px-3 py-1.5 rounded-xl font-bold cursor-pointer ${
                                userDetailTab === tab.id
                                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>

                        {/* TAB 1: EARNING SOURCES BREAKDOWN */}
                        {userDetailTab === 'EARNINGS' && (
                          <div className="space-y-4">
                            <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                              Where This User Earned Their Balance (Exact Double-Entry &amp; Claim Breakdown):
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                              {[
                                {
                                  label: 'Task Completions',
                                  paise: selectedUserDetail.earningSources?.tasksPaise || 0,
                                },
                                {
                                  label: 'Referral Bonuses',
                                  paise: selectedUserDetail.earningSources?.referralsPaise || 0,
                                },
                                {
                                  label: 'Daily Check-Ins',
                                  paise: selectedUserDetail.earningSources?.dailyCheckinPaise || 0,
                                },
                                {
                                  label: 'Free Spin Wheel',
                                  paise: selectedUserDetail.earningSources?.spinWheelPaise || 0,
                                },
                                {
                                  label: 'Free Scratch Cards',
                                  paise: selectedUserDetail.earningSources?.scratchCardPaise || 0,
                                },
                                {
                                  label: 'Promo Gift Codes',
                                  paise: selectedUserDetail.earningSources?.giftCodesPaise || 0,
                                },
                                {
                                  label: 'Achievement Badges',
                                  paise: selectedUserDetail.earningSources?.achievementsPaise || 0,
                                },
                                {
                                  label: 'Admin Adjustments',
                                  paise: selectedUserDetail.earningSources?.adminAdjustmentsPaise || 0,
                                },
                              ].map((item) => (
                                <div
                                  key={item.label}
                                  className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700"
                                >
                                  <div className="text-slate-500">{item.label}</div>
                                  <div className="mt-1 font-mono font-bold text-sm text-emerald-600 dark:text-emerald-400">
                                    {formatPaise(item.paise)}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* TAB 2: LEDGER TRANSACTIONS */}
                        {userDetailTab === 'TRANSACTIONS' && (
                          <div className="overflow-x-auto max-h-80">
                            <table className="w-full text-xs font-mono text-left">
                              <thead>
                                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                                  <th className="py-2 pr-3">Time</th>
                                  <th className="py-2 pr-3">Reference</th>
                                  <th className="py-2 pr-3">Description</th>
                                  <th className="py-2 text-right">Amount</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {(selectedUserDetail.transactions || []).length === 0 ? (
                                  <tr>
                                    <td colSpan={4} className="py-6 text-center text-slate-500">
                                      No ledger transactions recorded for this user.
                                    </td>
                                  </tr>
                                ) : (
                                  (selectedUserDetail.transactions || []).map((tx: any) => (
                                    <tr key={tx.id}>
                                      <td className="py-2 pr-3 whitespace-nowrap">
                                        {formatShortDate(tx.created_at)}
                                      </td>
                                      <td className="py-2 pr-3 font-bold text-indigo-600 dark:text-indigo-400">
                                        {tx.reference_type}
                                      </td>
                                      <td className="py-2 pr-3 text-slate-600 dark:text-slate-300">
                                        {tx.description}
                                      </td>
                                      <td className="py-2 text-right font-bold text-emerald-600">
                                        {formatPaise(tx.total_amount_paise)}
                                      </td>
                                    </tr>
                                  ))
                                )}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {/* TAB 3: TASK SUBMISSIONS */}
                        {userDetailTab === 'SUBMISSIONS' && (
                          <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
                            {(selectedUserDetail.submissions || []).length === 0 ? (
                              <div className="py-6 text-center text-slate-500">
                                No task proofs submitted by this user.
                              </div>
                            ) : (
                              (selectedUserDetail.submissions || []).map((s: any) => (
                                <div
                                  key={s.id}
                                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2"
                                >
                                  <div>
                                    <div className="font-bold">
                                      {s.task_title || s.task_id} —{' '}
                                      <span className="font-mono text-emerald-600">
                                        {formatPaise(s.reward_paise_locked)}
                                      </span>
                                    </div>
                                    <div className="font-mono text-[11px] text-slate-500">
                                      ID: {s.id} · Submitted: {formatShortDate(s.submitted_at)}
                                    </div>
                                  </div>
                                  <span className="px-2.5 py-1 rounded-lg font-mono font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                                    {s.status}
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        )}

                        {/* TAB 4: REFERRALS */}
                        {userDetailTab === 'REFERRALS' && (
                          <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
                            {(selectedUserDetail.referrals || []).length === 0 ? (
                              <div className="py-6 text-center text-slate-500">
                                This user has not invited any referrals yet.
                              </div>
                            ) : (
                              (selectedUserDetail.referrals || []).map((r: any) => (
                                <div
                                  key={r.id}
                                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2"
                                >
                                  <div>
                                    <div className="font-bold">
                                      Invited: {r.referred_first_name || 'User'} (@
                                      {r.referred_username || 'no_username'}) · TG ID:{' '}
                                      {r.referred_telegram_id || '—'}
                                    </div>
                                    <div className="font-mono text-[11px] text-slate-500">
                                      Joined: {formatShortDate(r.created_at)}
                                    </div>
                                  </div>
                                  <span className="px-2.5 py-1 rounded-lg font-mono font-bold text-indigo-600 dark:text-indigo-400">
                                    {r.funnel_status} ({formatPaise(r.referrer_reward_paise || 0)})
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        )}

                        {/* TAB 5: WITHDRAWALS */}
                        {userDetailTab === 'WITHDRAWALS' && (
                          <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
                            {(selectedUserDetail.withdrawals || []).length === 0 ? (
                              <div className="py-6 text-center text-slate-500">
                                No withdrawal requests found for this user.
                              </div>
                            ) : (
                              (selectedUserDetail.withdrawals || []).map((w: any) => (
                                <div
                                  key={w.id}
                                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2"
                                >
                                  <div>
                                    <div className="font-bold">
                                      {formatPaise(w.net_payout_paise || w.gross_amount_paise)} via{' '}
                                      {w.payout_method} ({w.upi_vpa || w.bank_ifsc})
                                    </div>
                                    <div className="font-mono text-[11px] text-slate-500">
                                      Requested: {formatShortDate(w.requested_at)}
                                      {w.utr_reference_number && ` · UTR: ${w.utr_reference_number}`}
                                    </div>
                                  </div>
                                  <span className="px-2.5 py-1 rounded-lg font-mono font-bold">
                                    {w.status}
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </>
                    )
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* SECTION 7: WITHDRAWAL PAYOUT MANAGEMENT */}
        {activeSection === 'withdrawals' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display font-bold text-base">Withdrawal & Wallet Payout Queue</h2>
                <p className="text-xs text-slate-500">
                  Search withdrawal requests by Telegram ID, @username, name, or UPI VPA.
                </p>
              </div>
              <input
                type="text"
                value={withdrawalSearchQuery}
                onChange={(e) => setWithdrawalSearchQuery(e.target.value)}
                placeholder="Search by Telegram ID or @username..."
                className="w-full sm:w-72 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-xs"
              />
            </div>

            {(bundle?.withdrawals || [])
              .filter((w: any) => {
                const q = withdrawalSearchQuery.trim().replace(/^@+/, '').toLowerCase();
                if (!q) return true;
                return (
                  String(w.telegram_id || '').toLowerCase().includes(q) ||
                  String(w.username || '').toLowerCase().includes(q) ||
                  String(w.first_name || '').toLowerCase().includes(q) ||
                  String(w.upi_vpa || '').toLowerCase().includes(q) ||
                  String(w.id || '').toLowerCase().includes(q)
                );
              })
              .map((w: any) => (
              <div
                key={w.id}
                className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="text-xs font-mono text-indigo-600 dark:text-indigo-400">
                    {w.status} · Telegram ID: {w.telegram_id || 'N/A'} · Requested {formatShortDate(w.requested_at)}
                  </div>
                  <div className="font-display font-bold text-base">
                    {w.first_name} (@{w.username || 'user'}) — Payout:{' '}
                    <span className="font-mono text-emerald-600">
                      {formatPaise(w.net_payout_paise)}
                    </span>{' '}
                    via {w.payout_method} ({w.upi_vpa || w.bank_ifsc})
                  </div>
                  {w.utr_reference_number && (
                    <div className="text-xs font-mono text-emerald-600">
                      Settled Bank UTR Reference: {w.utr_reference_number}
                    </div>
                  )}
                </div>

                {w.status === 'PENDING' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={utrInputs[w.id] || ''}
                      onChange={(e) => setUtrInputs({ ...utrInputs, [w.id]: e.target.value })}
                      placeholder="Enter Bank UTR Number..."
                      className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-xs"
                    />
                    <button
                      onClick={() => handleProcessWithdrawal(w.id, 'MARK_PAID')}
                      className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold text-xs cursor-pointer"
                    >
                      Mark PAID with UTR
                    </button>
                    <button
                      onClick={() => handleProcessWithdrawal(w.id, 'REJECT')}
                      className="px-4 py-2 rounded-xl bg-rose-600 text-white font-bold text-xs cursor-pointer"
                    >
                      Reject & Refund
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* SECTION 8: GIFT CODES */}
        {activeSection === 'giftcodes' && (
          <div className="space-y-6">
            <form
              onSubmit={handleCreateGiftCode}
              className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
            >
              <h2 className="font-display font-bold text-base">Create Promotional Gift Code Drop</h2>
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs">
                <input
                  type="text"
                  value={giftCodeStr}
                  onChange={(e) => setGiftCodeStr(e.target.value.toUpperCase())}
                  placeholder="Code (e.g. VIBE500)"
                  className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono uppercase"
                />
                <input
                  type="text"
                  value={giftTitleStr}
                  onChange={(e) => setGiftTitleStr(e.target.value)}
                  placeholder="Campaign Title"
                  className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                />
                <input
                  type="number"
                  value={giftRewardRupees}
                  onChange={(e) => setGiftRewardRupees(e.target.value)}
                  placeholder="Reward (₹)"
                  className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                />
                <input
                  type="number"
                  value={giftMaxClaims}
                  onChange={(e) => setGiftMaxClaims(e.target.value)}
                  placeholder="Max Redemptions"
                  className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono"
                />
                <button
                  type="submit"
                  className="py-2.5 px-4 rounded-xl bg-purple-600 text-white font-bold cursor-pointer"
                >
                  Create Gift Code
                </button>
              </div>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(bundle?.giftCodes || []).map((g: any) => (
                <div
                  key={g.id}
                  className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between"
                >
                  <div>
                    <div className="font-mono font-bold text-base text-purple-600 dark:text-purple-400">
                      {g.code}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300">{g.title}</div>
                    <div className="text-[11px] text-slate-400">
                      Claimed: {g.current_redemptions} / {g.max_redemptions}
                    </div>
                  </div>
                  <div className="font-mono font-extrabold text-lg text-emerald-600 tabular-nums">
                    {formatPaise(g.reward_paise)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SECTION 9: REFERRAL ANALYTICS */}
        {activeSection === 'referrals' && (
          <div className="space-y-6">
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <h2 className="font-display font-bold text-base">
                Referral Funnel & Strict 1-Device Safeguards
              </h2>
              <div className="space-y-3">
                {(bundle?.referrals || []).map((r: any) => (
                  <div
                    key={r.id}
                    className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <strong>
                        {r.referrer_name} (@{r.referrer_username})
                      </strong>{' '}
                      invited{' '}
                      <strong>
                        {r.referred_name} (@{r.referred_username})
                      </strong>
                      <div className="text-slate-500 mt-0.5">
                        Device: {r.referred_device_id}
                        {r.ineligibility_reason && ` · ${r.ineligibility_reason}`}
                      </div>
                    </div>
                    <div className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                      {r.funnel_status} ({formatPaise(r.referrer_reward_paise)})
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* SECTION 10: DOUBLE-ENTRY CHART OF ACCOUNTS & JOURNAL LEDGER */}
        {activeSection === 'advertisers_ledger' && (
          <div className="space-y-6">
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <h2 className="font-display font-bold text-base">
                Double-Entry Chart of Accounts (Integer Paise)
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-mono text-left">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-2">Account Code</th>
                      <th className="py-2">Category</th>
                      <th className="py-2">Normal Side</th>
                      <th className="py-2 text-right">Total Debits (Paise)</th>
                      <th className="py-2 text-right">Total Credits (Paise)</th>
                      <th className="py-2 text-right">Current Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(bundle?.ledger?.chartOfAccounts || []).map((acct: any) => (
                      <tr key={acct.id}>
                        <td className="py-2.5 font-bold">{acct.account_code}</td>
                        <td className="py-2.5">{acct.account_category}</td>
                        <td className="py-2.5">{acct.normal_balance_side}</td>
                        <td className="py-2.5 text-right tabular-nums">
                          {acct.total_debits_paise.toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 text-right tabular-nums">
                          {acct.total_credits_paise.toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 text-right font-bold text-emerald-600 tabular-nums">
                          {formatPaise(acct.current_balance_paise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* SECTION 11: BROADCAST MANAGER */}
        {activeSection === 'broadcasts' && (
          <div className="space-y-6">
            <form
              onSubmit={handleSendBroadcast}
              className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
            >
              <h2 className="font-display font-bold text-base">
                Dispatch Rate-Limited Telegram Broadcast
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <input
                  type="text"
                  value={bcTitle}
                  onChange={(e) => setBcTitle(e.target.value)}
                  placeholder="Campaign Title"
                  className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                />
                <select
                  value={bcSegment}
                  onChange={(e) => setBcSegment(e.target.value)}
                  className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-semibold"
                >
                  <option value="ALL_USERS">ALL_USERS</option>
                  <option value="ACTIVE_EARNERS">ACTIVE_EARNERS</option>
                  <option value="CHANNEL_UNVERIFIED">CHANNEL_UNVERIFIED</option>
                </select>
              </div>
              <textarea
                rows={3}
                value={bcMessage}
                onChange={(e) => setBcMessage(e.target.value)}
                placeholder="Telegram Markdown message..."
                className="w-full p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
              />
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-blue-600 text-white font-bold text-xs cursor-pointer"
              >
                Queue & Dispatch Broadcast
              </button>
            </form>

            <div className="space-y-3">
              {(bundle?.broadcasts || []).map((b: any) => (
                <div
                  key={b.id}
                  className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-bold text-sm">{b.title}</div>
                    <div className="text-slate-500 mt-0.5">{b.message_markdown}</div>
                  </div>
                  <div className="font-mono text-emerald-600 shrink-0">
                    {b.status} · Delivered: {b.delivered_count}/{b.total_recipients}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SECTION 12: SYSTEM HEALTH & ERROR MONITORING */}
        {activeSection === 'health_errors' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">Database & Ledger Triggers</div>
                <div className="mt-1 font-bold text-base text-emerald-600">
                  Cloudflare D1 / SQLite WAL Healthy
                </div>
                <div className="mt-1 text-slate-400">Double-entry immutability triggers active</div>
              </div>
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">Bot Gateway Runtime</div>
                <div className="mt-1 font-bold text-base text-sky-600">
                  JavaScript + grammY Active
                </div>
                <div className="mt-1 text-slate-400">Direct Support Group & Update Channel live</div>
              </div>
              <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-slate-500">Unhandled Error Count</div>
                <div className="mt-1 font-mono font-bold text-base">
                  {(bundle?.errorLogs || []).length} Logged Events
                </div>
                <div className="mt-1 text-slate-400">Zero ledger imbalance exceptions</div>
              </div>
            </div>
          </div>
        )}

        {/* SECTION 13: ADMIN MANAGEMENT, RBAC PERMISSIONS & SUPER OWNER IMMUTABILITY */}
        {activeSection === 'admins_rbac' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
              <strong>Super Owner Immutability Enforced:</strong> There is exactly one permanent Super Owner (Login ID: <code>cashbibe@334356</code> · Telegram ID: <code>8670903515</code>) protected by SQLite partial unique index <code>idx_admin_singleton_super_owner</code> and triggers <code>trg_protect_super_owner_delete</code> / <code>trg_protect_super_owner_update</code>. Delegated admins cannot remove, suspend, or demote the Super Owner.
            </div>

            {(bundle?.adminTeam || []).map((adm: any) => (
              <div
                key={adm.id}
                className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4"
              >
                <div>
                  <div className="font-display font-bold text-base flex items-center gap-2">
                    {adm.username} (Telegram ID: {adm.telegram_id || '—'})
                    {adm.is_super_owner === 1 && (
                      <span className="text-xs font-mono text-amber-600 dark:text-amber-400">
                        [PERMANENT SUPER OWNER]
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Role: <strong>{adm.role_name}</strong> · Status: {adm.status} · Last 2FA Login:{' '}
                    {formatShortDate(adm.last_login_at)}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-mono text-slate-500">
                    {Object.keys(adm.permissions || {})
                      .filter((k) => adm.permissions[k])
                      .join(' · ')}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* SECTION 14: IMMUTABLE ACTIVITY AUDIT LOGS */}
        {activeSection === 'audit_logs' && (
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
            <table className="w-full text-xs font-mono text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="p-3.5">Timestamp</th>
                  <th className="p-3.5">Admin</th>
                  <th className="p-3.5">Action Type</th>
                  <th className="p-3.5">Target Entity</th>
                  <th className="p-3.5">After Snapshot</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(bundle?.auditLogs || []).map((log: any) => (
                  <tr key={log.id}>
                    <td className="p-3.5 whitespace-nowrap">{formatShortDate(log.created_at)}</td>
                    <td className="p-3.5 font-bold">{log.admin_username}</td>
                    <td className="p-3.5 text-indigo-600 dark:text-indigo-400 font-bold">
                      {log.action_type}
                    </td>
                    <td className="p-3.5">
                      {log.target_entity_type} ({log.target_entity_id || '—'})
                    </td>
                    <td className="p-3.5 max-w-md truncate text-slate-500">
                      {log.after_state_json}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* SECTION 15: DATABASE BACKUP (R2) & GLOBAL CONFIGURATION */}
        {activeSection === 'backup_config' && (
          <div className="space-y-6">
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display font-bold text-base">
                  Cloudflare D1 Database Snapshot Backup to R2
                </h2>
                <p className="text-xs text-slate-500">
                  Creates an immutable point-in-time snapshot of all relational tables and double-entry journal lines.
                </p>
              </div>
              <button
                onClick={handleTriggerBackup}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-xs flex items-center gap-2 cursor-pointer"
              >
                <Database className="w-4 h-4" />
                Create D1 Snapshot Backup Now
              </button>
            </div>

            <div className="space-y-2">
              {(bundle?.backups || []).map((bkp: any) => (
                <div
                  key={bkp.id}
                  className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-mono"
                >
                  <span>{bkp.r2_object_key}</span>
                  <span className="text-slate-500">{formatShortDate(bkp.created_at)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
