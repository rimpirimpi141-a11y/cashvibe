import React, { useState } from 'react';
import {
  Home,
  CheckSquare,
  Users,
  Wallet,
  User,
  Sparkles,
  Award,
  CheckCircle2,
  Clock,
  ArrowUpRight,
  Copy,
  Check,
  ShieldCheck,
  ShieldAlert,
  Upload,
  ExternalLink,
  X,
  MessageCircle,
  Megaphone,
  ChevronRight,
  Play,
  Trophy,
  Flame,
  Send,
  History,
  Smartphone,
  Video,
  Image as ImageIcon,
  ChevronLeft,
  Target,
} from 'lucide-react';
import {
  CASHVIBE_IMAGES,
  formatPaise,
  formatHumanDate,
  TASK_CATEGORY_META,
  SafeIllustratedImage,
} from '../utils/format';
import {
  apiFetch,
  resolveApiUrl,
  getTelegramInitData,
  getMiniAppSessionToken,
  getClientDeviceFingerprintPayload,
} from '../utils/api';
import { TermsConditionsGate } from './TermsConditionsGate';

export type MiniAppTab = 'home' | 'tasks' | 'refer' | 'wallet' | 'profile';
export type HistoryTabKey =
  | 'TASKS'
  | 'REFERRALS'
  | 'TRANSACTIONS'
  | 'CHECKINS'
  | 'SPIN_SCRATCH'
  | 'WITHDRAWALS';

interface MiniAppViewProps {
  appState: any;
  activeTab: MiniAppTab;
  onSelectTab: (tab: MiniAppTab) => void;
  devUserId: string;
  onRefresh: () => Promise<void>;
  showToast: (msg: string, type?: 'success' | 'error') => void;
}

export const MiniAppView: React.FC<MiniAppViewProps> = ({
  appState,
  activeTab,
  onSelectTab,
  devUserId,
  onRefresh,
  showToast,
}) => {
  const {
    user,
    wallet,
    config,
    tasks = [],
    referrals = [],
    rewards = {},
    leaderboard = [],
    deviceSecurity = {},
    historyCentre = {},
  } = appState || {};

  // Task Modal & Device Image Proof State (Never asks user for image URLs or Telegram links)
  const [selectedTask, setSelectedTask] = useState<any | null>(null);
  const [previewStepImageUrl, setPreviewStepImageUrl] = useState<string | null>(null);
  const [showTutorialPlayer, setShowTutorialPlayer] = useState(false);
  const [taskCategoryFilter, setTaskCategoryFilter] = useState<string>('ALL');
  const [watchCountdown, setWatchCountdown] = useState<number | null>(null);
  const [proofNotes, setProofNotes] = useState('');
  const [proofImageDataUrl, setProofImageDataUrl] = useState<string | null>(null);
  const [proofImageName, setProofImageName] = useState<string>('');
  const [proofImageMime, setProofImageMime] = useState<string>('');
  const [proofImageSize, setProofImageSize] = useState<number>(0);
  const [submittingTask, setSubmittingTask] = useState(false);
  const [verifyingDeviceLoading, setVerifyingDeviceLoading] = useState(false);
  const [verifyingChannelsLoading, setVerifyingChannelsLoading] = useState(false);
  const [acceptingTerms, setAcceptingTerms] = useState(false);
  const [termsError, setTermsError] = useState<string | null>(null);
  const [localAcceptedTermsVersion, setLocalAcceptedTermsVersion] = useState<string | null>(null);

  // Spin Wheel State
  const [spinModalOpen, setSpinModalOpen] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [wheelRotation, setWheelRotation] = useState(0);
  const [lastSpinWin, setLastSpinWin] = useState<any | null>(null);

  // Scratch Card State
  const [scratchModalOpen, setScratchModalOpen] = useState(false);
  const [scratchRevealed, setScratchRevealed] = useState(false);
  const [scratchLoading, setScratchLoading] = useState(false);
  const [lastScratchWin, setLastScratchWin] = useState<any | null>(null);

  // Gift Code State
  const [giftCodeInput, setGiftCodeInput] = useState('');
  const [redeemingGift, setRedeemingGift] = useState(false);

  // Wallet Withdrawal Drawer State
  const [withdrawModalOpen, setWithdrawModalOpen] = useState(false);
  const [withdrawRupeesInput, setWithdrawRupeesInput] = useState(
    String(Math.max(10, Math.round((config?.minWithdrawalPaise || 5000) / 100)))
  );
  const [payoutMethod, setPayoutMethod] = useState<'UPI_ID' | 'BANK_IMPS'>('UPI_ID');
  const [upiVpa, setUpiVpa] = useState('');
  const [bankHolder, setBankHolder] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');

  // 6-Tab User History Centre State
  const [activeHistoryTab, setActiveHistoryTab] = useState<HistoryTabKey>('TRANSACTIONS');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<string>('ALL');
  const [historyPage, setHistoryPage] = useState<number>(1);
  const HISTORY_PAGE_SIZE = 5;

  // Device Change Request Form State (Legitimate Phone Replacement)
  const [newDeviceIdInput, setNewDeviceIdInput] = useState('dev_replacement_pixel9');
  const [newDeviceModelInput, setNewDeviceModelInput] = useState('Android 15 · Pixel 9 Pro');
  const [deviceChangeReason, setDeviceChangeReason] = useState(
    'Upgraded my old phone to a new phone and transferred my Telegram account.'
  );
  const [submittingDeviceChange, setSubmittingDeviceChange] = useState(false);

  const [copiedRef, setCopiedRef] = useState(false);

  const telegramInitData = getTelegramInitData();
  const sessionToken = getMiniAppSessionToken();
  const clientDeviceProfile = getClientDeviceFingerprintPayload();
  const apiHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(telegramInitData ? { 'x-telegram-init-data': telegramInitData } : {}),
    ...(sessionToken ? { 'x-cashvibe-session-token': sessionToken } : {}),
    ...(!telegramInitData && !sessionToken && devUserId
      ? { 'x-cashvibe-dev-user-id': devUserId }
      : {}),
  };

  const isRestrictedDuplicate =
    Boolean(deviceSecurity?.isRestrictedDuplicate) ||
    user?.account_status === 'REVIEW_HOLD' ||
    user?.account_status === 'RESTRICTED' ||
    user?.risk_tier === 'RESTRICTED';

  const liveForceJoinChannels: Array<{
    id?: string;
    label: string;
    chatId: string;
    inviteUrl: string;
    isMember?: boolean;
  }> = Array.isArray(appState?.forceJoinStatus?.channels) && appState.forceJoinStatus.channels.length > 0
    ? appState.forceJoinStatus.channels
    : Array.isArray(config?.activeForceJoinChannels) && config.activeForceJoinChannels.length > 0
    ? config.activeForceJoinChannels
    : [
        {
          id: 'fj_support',
          label: 'CashVibe Support Group',
          chatId: config?.mandatoryDiscussionGroup || '@Cashvibehelp',
          inviteUrl: config?.supportGroupUrl || config?.discussionGroupUrl || 'https://t.me/Cashvibehelp',
        },
      ];

  const supportGroupUrl =
    config?.supportGroupUrl ||
    config?.discussionGroupUrl ||
    liveForceJoinChannels[0]?.inviteUrl ||
    'https://t.me/Cashvibehelp';
  const rawUpdatesUrl = config?.updatesChannelUrl || config?.updateChannelUrl || '';
  const updatesChannelUrl =
    rawUpdatesUrl && !/cashvibeupdates/i.test(String(rawUpdatesUrl)) ? String(rawUpdatesUrl) : '';

  const we = appState?.withdrawalEligibility || {};
  const minReferralsRequiredForWithdrawal = Math.max(
    2,
    Number(we.minReferralsRequired ?? config?.minReferralsForWithdrawal ?? 2)
  );
  const qualifiedReferralsCount = Number(
    we.qualifiedReferralsCount ??
      (referrals || []).filter((r: any) => r.funnel_status === 'REWARD_SETTLED').length
  );
  const remainingReferralsForWithdrawal = Math.max(
    0,
    minReferralsRequiredForWithdrawal - qualifiedReferralsCount
  );
  const isWithdrawalReferralEligible = qualifiedReferralsCount >= minReferralsRequiredForWithdrawal;

  const minTaskPercentRequired = Math.max(80, Number(we.minTaskPercentRequired ?? 80));
  const approvedTaskCount = Number(we.approvedTaskCount ?? 0);
  const taskEarnedPaise = Number(we.taskEarnedPaise ?? 0);
  const totalEarnedPaise = Math.max(
    taskEarnedPaise,
    Number(we.totalEarnedPaise ?? wallet?.lifetime_earned_paise ?? 0)
  );
  const nonTaskEarnedPaise = Math.max(
    0,
    Number(we.nonTaskEarnedPaise ?? totalEarnedPaise - taskEarnedPaise)
  );
  const taskEarningPercent = Number(
    we.taskEarningPercent ??
      (totalEarnedPaise > 0 ? Number(((taskEarnedPaise * 100) / totalEarnedPaise).toFixed(1)) : 0)
  );
  const bonusEarningPercent = Number(
    we.bonusEarningPercent ??
      (totalEarnedPaise > 0 ? Math.max(0, Number((100 - taskEarningPercent).toFixed(1))) : 0)
  );
  const additionalTaskPaiseNeeded = Number(
    we.additionalTaskPaiseNeeded ?? Math.max(0, 4 * nonTaskEarnedPaise - taskEarnedPaise)
  );
  const isWithdrawalTaskRatioEligible = Boolean(
    we.isEligibleByTaskRatio ??
      (approvedTaskCount >= 1 &&
        totalEarnedPaise > 0 &&
        taskEarnedPaise * 100 >= totalEarnedPaise * minTaskPercentRequired)
  );
  const taskRuleMessage = String(
    we.taskRuleMessage ||
      (isWithdrawalTaskRatioEligible
        ? `${minTaskPercentRequired}% Task-Earning Rule met.`
        : `At least ${minTaskPercentRequired}% of your total earnings must come from approved tasks to unlock withdrawals.`)
  );
  const canSubmitWithdrawal = isWithdrawalTaskRatioEligible && isWithdrawalReferralEligible;

  const requiredTermsVersion = String(appState?.termsStatus?.version || '2026-04-v1');
  const isTermsAccepted =
    Boolean(appState?.termsStatus?.accepted) ||
    (Number(user?.terms_accepted || 0) === 1 &&
      String(user?.terms_version || '') === requiredTermsVersion) ||
    localAcceptedTermsVersion === requiredTermsVersion;

  const handleAcceptTerms = async () => {
    setAcceptingTerms(true);
    setTermsError(null);
    try {
      const res = await apiFetch('/api/v1/auth/accept-terms', {
        method: 'POST',
        headers: apiHeaders,
        body: JSON.stringify({
          accepted: true,
          version: requiredTermsVersion,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setLocalAcceptedTermsVersion(requiredTermsVersion);
        showToast(data.message || 'Terms & Conditions accepted!', 'success');
        await onRefresh();
      } else {
        setTermsError(data.error?.message || 'Could not save Terms & Conditions acceptance.');
      }
    } catch {
      setTermsError('Network error while saving acceptance. Please try again.');
    } finally {
      setAcceptingTerms(false);
    }
  };

  const handleActionApiError = async (data: any, fallbackMessage: string) => {
    showToast(data?.error?.message || fallbackMessage, 'error');
    if (
      data?.error?.code === 'FORCE_JOIN_REQUIRED' ||
      data?.error?.code === 'TERMS_ACCEPTANCE_REQUIRED'
    ) {
      if (data?.error?.code === 'TERMS_ACCEPTANCE_REQUIRED') {
        setLocalAcceptedTermsVersion(null);
      }
      setSelectedTask(null);
      setSpinModalOpen(false);
      setScratchModalOpen(false);
      setWithdrawModalOpen(false);
      await onRefresh();
    }
  };

  // Handlers
  const handleVerifyChannels = async () => {
    setVerifyingChannelsLoading(true);
    try {
      const res = await apiFetch('/api/v1/auth/verify-force-join', { method: 'POST', headers: apiHeaders });
      const data = await res.json();
      if (data.ok) {
        showToast(data.message, 'success');
        await onRefresh();
      } else {
        showToast(data.error?.message || 'Channel membership verification failed', 'error');
        await onRefresh();
      }
    } finally {
      setVerifyingChannelsLoading(false);
    }
  };

  const handleVerifyDevice = async () => {
    setVerifyingDeviceLoading(true);
    try {
      const fp = getClientDeviceFingerprintPayload();
      const res = await apiFetch('/api/v1/device/verify', {
        method: 'POST',
        headers: apiHeaders,
        body: JSON.stringify({
          deviceId: user?.primary_device_id || `dev_${fp.deviceToken.replace(/^dtok_/, '')}`,
          deviceToken: fp.deviceToken,
          hardwareSignature: fp.hardwareSignature,
          platformOs: fp.platformOs,
          screenGeometry: fp.screenGeometry,
          webglRenderer: fp.webglRenderer,
          timezone: fp.timezone,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        showToast(
          data.deviceVerification.message,
          data.deviceVerification.status === 'RESTRICTED_DUPLICATE' ? 'error' : 'success'
        );
        await onRefresh();
      } else {
        showToast(data.error?.message || 'Device verification failed', 'error');
      }
    } finally {
      setVerifyingDeviceLoading(false);
    }
  };

  const handleOpenAndStartTask = async (task: any) => {
    setSelectedTask(task);
    setShowTutorialPlayer(false);
    setWatchCountdown(null);
    if (!task?.my_submission) {
      try {
        const res = await apiFetch(`/api/v1/tasks/${task.id}/start`, {
          method: 'POST',
          headers: apiHeaders,
        });
        const data = await res.json();
        if (!data.ok && data.error?.message) {
          await handleActionApiError(data, 'Unable to start task');
        }
      } catch {
        // Non-blocking background start tracking
      }
    }
  };

  const handleSubmitDeviceChangeRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDeviceIdInput.trim() || !deviceChangeReason.trim()) return;
    setSubmittingDeviceChange(true);
    try {
      const res = await apiFetch('/api/v1/device/change-request', {
        method: 'POST',
        headers: apiHeaders,
        body: JSON.stringify({
          newDeviceId: newDeviceIdInput.trim(),
          newDeviceToken: `tok_${newDeviceIdInput.trim()}`,
          newHardwareSignature: `hw_${newDeviceIdInput.trim()}`,
          newPlatformOs: newDeviceModelInput.trim(),
          reason: deviceChangeReason.trim(),
        }),
      });
      const data = await res.json();
      if (data.ok) {
        showToast(data.message, 'success');
        await onRefresh();
      } else {
        showToast(data.error?.message || 'Could not submit device change request', 'error');
      }
    } finally {
      setSubmittingDeviceChange(false);
    }
  };

  const handleClaimCheckin = async () => {
    const res = await apiFetch('/api/v1/rewards/checkin', { method: 'POST', headers: apiHeaders });
    const data = await res.json();
    if (data.ok) {
      showToast(data.message, 'success');
      await onRefresh();
    } else {
      await handleActionApiError(data, 'Unable to claim daily check-in');
    }
  };

  const handleSpinWheel = async () => {
    if (spinning) return;
    setSpinning(true);
    setLastSpinWin(null);

    try {
      const res = await apiFetch('/api/v1/rewards/spin', { method: 'POST', headers: apiHeaders });
      const data = await res.json();
      if (!data.ok) {
        await handleActionApiError(data, 'Unable to spin right now');
        setSpinning(false);
        return;
      }

      const slicesCount = (rewards.spinSlices || []).length || 6;
      const sliceAngle = 360 / slicesCount;
      const targetAngle = 360 * 5 + (360 - data.winningIndex * sliceAngle - sliceAngle / 2);
      setWheelRotation((prev) => prev + targetAngle);

      setTimeout(async () => {
        setLastSpinWin(data.winningSlice);
        setSpinning(false);
        showToast(
          `Congratulations! You won ${data.winningSlice.label} (+${formatPaise(data.rewardPaise)})`,
          'success'
        );
        await onRefresh();
      }, 2400);
    } catch {
      setSpinning(false);
    }
  };

  const handleScratchCard = async () => {
    if (scratchLoading) return;
    setScratchLoading(true);
    try {
      const res = await apiFetch('/api/v1/rewards/scratch', { method: 'POST', headers: apiHeaders });
      const data = await res.json();
      if (!data.ok) {
        await handleActionApiError(data, 'Unable to scratch card right now');
        setScratchLoading(false);
        return;
      }
      setLastScratchWin(data);
      setScratchRevealed(true);
      showToast(
        `${data.tierName} Revealed! +${formatPaise(data.rewardPaise)} added to your balance`,
        'success'
      );
      await onRefresh();
    } finally {
      setScratchLoading(false);
    }
  };

  const handleRedeemGiftCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!giftCodeInput.trim()) return;
    setRedeemingGift(true);
    try {
      const res = await apiFetch('/api/v1/rewards/gift-code', {
        method: 'POST',
        headers: apiHeaders,
        body: JSON.stringify({ code: giftCodeInput.trim() }),
      });
      const data = await res.json();
      if (data.ok) {
        showToast(data.message, 'success');
        setGiftCodeInput('');
        await onRefresh();
      } else {
        await handleActionApiError(data, 'Gift code invalid');
      }
    } finally {
      setRedeemingGift(false);
    }
  };

  const handleAutoVerifyTask = async (task: any) => {
    setSubmittingTask(true);
    try {
      const res = await apiFetch(`/api/v1/tasks/${task.id}/verify-auto`, {
        method: 'POST',
        headers: apiHeaders,
      });
      const data = await res.json();
      if (data.ok) {
        showToast(data.message, 'success');
        setSelectedTask(null);
        await onRefresh();
      } else {
        await handleActionApiError(data, 'Verification failed');
      }
    } finally {
      setSubmittingTask(false);
    }
  };

  const handleStartWatchTimer = (seconds: number) => {
    setWatchCountdown(seconds);
    const interval = setInterval(() => {
      setWatchCountdown((prev) => {
        if (prev === null || prev <= 1) {
          clearInterval(interval);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const handleProofFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reqMode = String(selectedTask?.proof_requirement || 'PHOTO').toUpperCase();
    const mime = file.type.toLowerCase();
    const isVideoFile = mime.startsWith('video/');
    const isImageFile = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(mime);

    if (reqMode === 'VIDEO' && !isVideoFile) {
      showToast('This task requires a video proof (MP4, WebM, or MOV).', 'error');
      e.target.value = '';
      return;
    }
    if (reqMode === 'PHOTO' && !isImageFile) {
      showToast('This task requires a screenshot image (JPEG, PNG, or WebP).', 'error');
      e.target.value = '';
      return;
    }
    if (!isImageFile && !isVideoFile) {
      showToast('Unsupported format. Please select an image (JPEG/PNG/WebP) or video (MP4/WebM/MOV).', 'error');
      e.target.value = '';
      return;
    }

    const maxBytes = isVideoFile ? 15 * 1024 * 1024 : 5 * 1024 * 1024;
    if (file.size > maxBytes) {
      showToast(
        `${isVideoFile ? 'Video' : 'Image'} is too large (${(file.size / (1024 * 1024)).toFixed(2)} MB). Maximum allowed size is ${
          isVideoFile ? '15.00' : '5.00'
        } MB.`,
        'error'
      );
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setProofImageDataUrl(reader.result);
        setProofImageName(file.name);
        setProofImageMime(file.type || (isVideoFile ? 'video/mp4' : 'image/jpeg'));
        setProofImageSize(file.size);
      }
    };
    reader.onerror = () => {
      showToast('Could not read the selected proof file from your device.', 'error');
    };
    reader.readAsDataURL(file);
  };

  const getTutorialVideoEmbedInfo = (rawUrl: string) => {
    const clean = String(rawUrl || '').trim();
    if (!clean) return { mode: 'NONE' as const, embedUrl: '', directUrl: '' };

    try {
      const parsed = new URL(clean);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { mode: 'EXTERNAL_ONLY' as const, embedUrl: '', directUrl: clean };
      }

      const host = parsed.hostname.toLowerCase();
      // YouTube watch / short / youtu.be support
      if (host.includes('youtube.com')) {
        if (parsed.pathname.startsWith('/embed/')) {
          return { mode: 'IFRAME' as const, embedUrl: clean, directUrl: clean };
        }
        const vId = parsed.searchParams.get('v') || parsed.pathname.split('/shorts/')[1]?.split('/')[0];
        if (vId && /^[a-zA-Z0-9_-]{6,20}$/.test(vId)) {
          return {
            mode: 'IFRAME' as const,
            embedUrl: `https://www.youtube.com/embed/${vId}`,
            directUrl: clean,
          };
        }
      }
      if (host === 'youtu.be') {
        const vId = parsed.pathname.replace(/^\/+/, '').split('/')[0];
        if (vId && /^[a-zA-Z0-9_-]{6,20}$/.test(vId)) {
          return {
            mode: 'IFRAME' as const,
            embedUrl: `https://www.youtube.com/embed/${vId}`,
            directUrl: clean,
          };
        }
      }
      // Vimeo support
      if (host.includes('vimeo.com')) {
        const vimeoMatch = parsed.pathname.match(/\/(\d+)/);
        if (vimeoMatch?.[1]) {
          return {
            mode: 'IFRAME' as const,
            embedUrl: `https://player.vimeo.com/video/${vimeoMatch[1]}`,
            directUrl: clean,
          };
        }
      }
      // Direct HTML5 video file (.mp4, .webm, .ogg)
      if (/\.(mp4|webm|ogg)(\?.*)?$/i.test(parsed.pathname)) {
        return { mode: 'VIDEO_TAG' as const, embedUrl: clean, directUrl: clean };
      }
    } catch {
      // Fallback to external button
    }

    return { mode: 'EXTERNAL_ONLY' as const, embedUrl: '', directUrl: clean };
  };

  const handleSubmitManualProof = async (task: any) => {
    const reqMode = String(task?.proof_requirement || 'PHOTO').toUpperCase();
    if (!proofImageDataUrl) {
      showToast(
        reqMode === 'VIDEO'
          ? 'Please select a proof video from your device to submit.'
          : 'Please select a screenshot image from your device to submit proof.',
        'error'
      );
      return;
    }

    const isVideoProof =
      String(proofImageMime || '').toLowerCase().startsWith('video/') || reqMode === 'VIDEO';

    setSubmittingTask(true);
    try {
      const res = await apiFetch(`/api/v1/tasks/${task.id}/submit-proof`, {
        method: 'POST',
        headers: apiHeaders,
        body: JSON.stringify({
          userNotes: proofNotes || `Completed all steps for ${task.title}.`,
          proofType: isVideoProof ? 'VIDEO' : 'PHOTO',
          mediaDataUrl: proofImageDataUrl,
          mediaMimeType: proofImageMime || (isVideoProof ? 'video/mp4' : 'image/jpeg'),
          mediaFileName: proofImageName || (isVideoProof ? 'proof.mp4' : 'proof.jpg'),
          imageDataUrl: isVideoProof ? undefined : proofImageDataUrl,
          videoDataUrl: isVideoProof ? proofImageDataUrl : undefined,
          imageMimeType: isVideoProof ? undefined : proofImageMime || 'image/jpeg',
          videoMimeType: isVideoProof ? proofImageMime || 'video/mp4' : undefined,
          imageFileName: isVideoProof ? undefined : proofImageName || 'proof.jpg',
          videoFileName: isVideoProof ? proofImageName || 'proof.mp4' : undefined,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        showToast(data.message, 'success');
        setSelectedTask(null);
        setProofNotes('');
        setProofImageDataUrl(null);
        setProofImageName('');
        setProofImageMime('');
        setProofImageSize(0);
        await onRefresh();
      } else {
        await handleActionApiError(data, 'Failed to submit proof');
      }
    } finally {
      setSubmittingTask(false);
    }
  };

  const handleRequestWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isWithdrawalTaskRatioEligible) {
      showToast(taskRuleMessage, 'error');
      return;
    }
    if (!isWithdrawalReferralEligible) {
      showToast('You need at least 2 successful referrals to withdraw your money.', 'error');
      return;
    }
    const amountPaise = Math.round(Number(withdrawRupeesInput) * 100);
    const res = await apiFetch('/api/v1/wallet/withdraw', {
      method: 'POST',
      headers: apiHeaders,
      body: JSON.stringify({
        amountPaise,
        payoutMethod,
        upiVpa,
        bankAccountHolder: bankHolder,
        bankAccountNumber: bankAccount,
        bankIfsc,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      showToast(data.message, 'success');
      setWithdrawModalOpen(false);
      await onRefresh();
    } else {
      await handleActionApiError(data, 'Withdrawal request failed');
    }
  };

  const handleClaimAchievement = async (achId: string) => {
    const res = await apiFetch(`/api/v1/rewards/achievements/${achId}/claim`, {
      method: 'POST',
      headers: apiHeaders,
    });
    const data = await res.json();
    if (data.ok) {
      showToast(data.message, 'success');
      await onRefresh();
    } else {
      await handleActionApiError(data, 'Could not claim achievement');
    }
  };

  const openHistoryCentreTab = (tabKey: HistoryTabKey) => {
    setActiveHistoryTab(tabKey);
    setHistoryStatusFilter('ALL');
    setHistoryPage(1);
    onSelectTab('wallet');
  };

  const filteredTasks = tasks.filter((t: any) =>
    taskCategoryFilter === 'ALL' ? true : t.category === taskCategoryFilter
  );

  const botUsername = config?.botUsername || 'CashVibeofficialbot';
  const referralUrl = `https://t.me/${botUsername}?start=${user?.referral_code || 'CV-ARJUN99'}`;

  // Select active history array for the 6-Tab User History Centre
  const getActiveHistoryItems = (): any[] => {
    switch (activeHistoryTab) {
      case 'TASKS':
        return historyCentre.taskHistory || [];
      case 'REFERRALS':
        return historyCentre.referralHistory || [];
      case 'TRANSACTIONS':
        return historyCentre.transactionHistory || [];
      case 'CHECKINS':
        return historyCentre.checkinHistory || [];
      case 'SPIN_SCRATCH':
        return historyCentre.spinScratchHistory || [];
      case 'WITHDRAWALS':
        return historyCentre.withdrawalHistory || [];
      default:
        return [];
    }
  };

  const allHistoryItems = getActiveHistoryItems();
  const filteredHistoryItems = allHistoryItems.filter((item: any) => {
    if (historyStatusFilter === 'ALL') return true;
    const st = String(item.status || '').toUpperCase();
    if (historyStatusFilter === 'SUCCESSFUL') {
      return st.includes('SUCCESS');
    }
    if (historyStatusFilter === 'PENDING') {
      return st.includes('PENDING') || st.includes('PROGRESS');
    }
    if (historyStatusFilter === 'REJECTED') {
      return st.includes('REJECT') || st.includes('NOT ELIGIBLE');
    }
    return true;
  });

  const totalHistoryPages = Math.max(1, Math.ceil(filteredHistoryItems.length / HISTORY_PAGE_SIZE));
  const safeHistoryPage = Math.min(historyPage, totalHistoryPages);
  const paginatedHistoryItems = filteredHistoryItems.slice(
    (safeHistoryPage - 1) * HISTORY_PAGE_SIZE,
    safeHistoryPage * HISTORY_PAGE_SIZE
  );

  // Compact Task Card Component (optimized so 3-4 cards fit comfortably on small Android viewports)
  const renderCompactTaskCard = (task: any) => {
    const meta = TASK_CATEGORY_META[task.category] || TASK_CATEGORY_META.CUSTOM_TASK;
    const stepsCount = Array.isArray(task.custom_steps) ? task.custom_steps.length : 1;
    const slotsLeft = Math.max(0, (task.max_user_completions || 100) - (task.current_completions || 0));
    const estMinutes = task.estimated_completion_minutes || 2;
    const hasVideo = Boolean(task.tutorial_video_url && String(task.tutorial_video_url).trim());

    return (
      <div
        key={task.id}
        onClick={() => handleOpenAndStartTask(task)}
        className={`p-3 rounded-2xl border transition-all hover:shadow-sm active:scale-[0.99] flex items-center justify-between gap-3 cursor-pointer ${meta.cardTint}`}
      >
        {/* Left: Compact 40x40px Thumbnail / Category Icon */}
        <div className="w-10 h-10 rounded-xl overflow-hidden shrink-0 border border-white/40 dark:border-slate-700 shadow-xs flex items-center justify-center bg-white dark:bg-slate-800">
          {task.thumbnail_url ? (
            <SafeIllustratedImage
              src={task.thumbnail_url}
              alt={task.title}
              className="w-full h-full object-cover"
              fallbackTitle={meta.label}
            />
          ) : (
            <div className={`w-full h-full flex items-center justify-center font-bold text-xs ${meta.iconBg}`}>
              {meta.label.slice(0, 2).toUpperCase()}
            </div>
          )}
        </div>

        {/* Center: Title + 1-Line Subtitle + 1-Line Compact Metadata */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className={`text-[10px] font-bold uppercase tracking-wider truncate ${meta.accentText}`}>
              {meta.label}
            </span>
            {hasVideo && (
              <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-0.5 shrink-0">
                · <Play className="w-2.5 h-2.5 fill-current" /> Video
              </span>
            )}
          </div>
          <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white truncate">
            {task.title}
          </h3>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {estMinutes} min · {stepsCount} {stepsCount === 1 ? 'step' : 'steps'} · {slotsLeft} slots left
          </div>
        </div>

        {/* Right: Compact Reward Badge + Action Indicator */}
        <div className="shrink-0 flex flex-col items-end gap-1">
          <div
            className={`px-2.5 py-1 rounded-xl font-mono font-extrabold text-xs tabular-nums ${meta.iconBg}`}
          >
            +{formatPaise(task.reward_paise)}
          </div>
          {task.my_submission ? (
            <span
              className={`text-[10px] font-bold ${
                task.my_submission.status === 'APPROVED'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : task.my_submission.status === 'REJECTED'
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {task.my_submission.status === 'APPROVED'
                ? 'Completed ✓'
                : task.my_submission.status === 'REJECTED'
                ? 'Rejected'
                : 'In Review'}
            </span>
          ) : (
            <span className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 flex items-center">
              Start <ChevronRight className="w-3 h-3" />
            </span>
          )}
        </div>
      </div>
    );
  };

  // If appState has not loaded yet, render a clean synchronization card
  if (!user) {
    return (
      <div className="min-h-[80vh] max-w-lg mx-auto px-4 py-10 flex flex-col items-center justify-center text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-lg">
          <Smartphone className="w-7 h-7 animate-pulse" />
        </div>
        <div className="space-y-1">
          <h2 className="font-display font-extrabold text-lg text-slate-900 dark:text-white">
            Connecting to CashVibe Edge Session...
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
            Verifying your Telegram Mini App session and synchronizing your real-time D1 wallet ledger.
          </p>
        </div>
        <button
          onClick={() => onRefresh()}
          className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-xs shadow-sm cursor-pointer"
        >
          Refresh Session
        </button>
      </div>
    );
  }

  const fjStatus = appState?.forceJoinStatus;
  const isCommunityVerified =
    fjStatus !== undefined && fjStatus !== null
      ? Boolean(
          fjStatus.allJoined ??
            fjStatus.verified ??
            fjStatus.ok ??
            (Array.isArray(fjStatus.channels) &&
              fjStatus.channels.length > 0 &&
              fjStatus.channels.every((c: any) => Boolean(c.isMember)))
        )
      : Boolean(user.discussion_group_verified && user.updates_channel_verified);
  const isDeviceBoundAndVerified = Boolean(user.device_verified) && !isRestrictedDuplicate;

  // ============================================================================
  // STRICT MANDATORY DEVICE VERIFICATION & COMMUNITY SECURITY GATE (HARD BLOCK)
  // Users cannot access earning tabs, tasks, spin, scratch, or withdrawals until verified
  // ============================================================================
  if (!isCommunityVerified || !isDeviceBoundAndVerified) {
    return (
      <div className="min-h-[88vh] max-w-xl mx-auto px-3.5 sm:px-5 py-5 flex flex-col justify-center space-y-4">
        {/* Top User & Synced Wallet Header */}
        <div className="p-4 rounded-2xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white shadow-lg flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold text-emerald-300 uppercase tracking-wider">
              CashVibe Security Gate · {user.first_name}
            </div>
            <div className="font-display font-extrabold text-base sm:text-lg">
              {isRestrictedDuplicate
                ? 'Device Security Restriction Active'
                : 'Device & Community Verification Required'}
            </div>
          </div>
          <div className="text-right shrink-0 bg-white/10 px-3 py-1.5 rounded-xl border border-white/15">
            <div className="text-[10px] text-slate-300">Synced Wallet Balance</div>
            <div className="font-mono font-extrabold text-sm sm:text-base text-emerald-400 tabular-nums">
              {formatPaise(wallet?.available_paise)}
            </div>
          </div>
        </div>

        {/* CASE A: RESTRICTED DUPLICATE ACCOUNT ON AN ALREADY-REGISTERED DEVICE */}
        {isRestrictedDuplicate ? (
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border-2 border-rose-500/70 shadow-lg space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <span className="inline-block px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 font-mono font-bold text-[10px] uppercase">
                  1-Account-Per-Device Policy Hold
                </span>
                <h2 className="font-display font-extrabold text-base sm:text-lg text-slate-900 dark:text-white">
                  Duplicate Account Detected on This Registered Device
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {user.restriction_reason ||
                    'This physical device is already bound to another primary CashVibe account. Under our strict One-Account-Per-Registered-Device policy, secondary accounts on the same device are blocked from tasks, daily bonuses, spins, scratch cards, and referrals.'}
                </p>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
              <div className="font-bold text-slate-800 dark:text-slate-200">
                Your Existing Balance ({formatPaise(wallet?.available_paise)}) Is Preserved
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                If you legitimately upgraded or replaced your phone, submit a Device Replacement Request below for Admin review.
              </p>
            </div>

            <form onSubmit={handleSubmitDeviceChangeRequest} className="space-y-2.5 pt-1">
              <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Submit Legitimate Phone Replacement Request
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={newDeviceIdInput}
                  onChange={(e) => setNewDeviceIdInput(e.target.value)}
                  placeholder="New Device Identifier"
                  className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono"
                />
                <input
                  type="text"
                  value={newDeviceModelInput}
                  onChange={(e) => setNewDeviceModelInput(e.target.value)}
                  placeholder="Phone Model (e.g. Android 15)"
                  className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                />
              </div>
              <textarea
                rows={2}
                value={deviceChangeReason}
                onChange={(e) => setDeviceChangeReason(e.target.value)}
                placeholder="Explain why you are transferring your account to this device..."
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={submittingDeviceChange}
                  className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {submittingDeviceChange ? 'Submitting Request...' : 'Submit Device Transfer Request'}
                </button>
                <a
                  href={supportGroupUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold text-xs flex items-center gap-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Contact Support (@Cashvibehelp)
                </a>
              </div>
            </form>
          </div>
        ) : (
          /* CASE B: MANDATORY 2-STEP VERIFICATION GATE (COMMUNITY + STRICT DEVICE BINDING) */
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg space-y-5">
            {/* Step 1: Mandatory Community Channels */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-6 h-6 rounded-lg font-mono font-bold text-xs flex items-center justify-center ${
                      isCommunityVerified
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                    }`}
                  >
                    1
                  </span>
                  <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                    Mandatory CashVibe Community Membership
                  </h3>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-md font-mono font-bold text-[10px] ${
                    isCommunityVerified
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                      : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                  }`}
                >
                  {isCommunityVerified ? 'VERIFIED ✓' : 'REQUIRED'}
                </span>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-400">
                Stay joined in our required Telegram destination{liveForceJoinChannels.length > 1 ? 's' : ''} below to unlock and keep access to tasks, bonuses, and payouts:
              </p>

              <div className={`grid grid-cols-1 ${liveForceJoinChannels.length > 1 ? 'sm:grid-cols-2' : ''} gap-2.5`}>
                {liveForceJoinChannels.map((ch, idx) => {
                  const joined = ch.isMember === true;
                  return (
                    <a
                      key={ch.id || ch.chatId || idx}
                      href={ch.inviteUrl || supportGroupUrl}
                      target="_blank"
                      rel="noreferrer"
                      className={`p-3 rounded-xl border flex items-center justify-between transition-colors ${
                        joined
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
                          : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <MessageCircle
                          className={`w-4 h-4 shrink-0 ${
                            joined
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-indigo-600 dark:text-indigo-400'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="font-bold text-xs text-slate-900 dark:text-white truncate">
                            {ch.chatId || ch.label}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {ch.label} {joined ? '· Joined ✓' : '· Tap to Join'}
                          </div>
                        </div>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </a>
                  );
                })}
              </div>

              {!isCommunityVerified && (
                <button
                  onClick={handleVerifyChannels}
                  disabled={verifyingChannelsLoading}
                  className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-sm cursor-pointer disabled:opacity-50"
                >
                  {verifyingChannelsLoading
                    ? 'Checking Live Telegram Membership...'
                    : '✅ I Have Joined — Verify Membership Now'}
                </button>
              )}
            </div>

            <div className="border-t border-slate-200 dark:border-slate-800" />

            {/* Step 2: Strict One-Account-Per-Device Hardware Binding */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-6 h-6 rounded-lg font-mono font-bold text-xs flex items-center justify-center ${
                      user.device_verified
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-emerald-600 text-white'
                    }`}
                  >
                    2
                  </span>
                  <h3 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                    Strict 1-Account-Per-Device Hardware Verification
                  </h3>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-md font-mono font-bold text-[10px] ${
                    user.device_verified
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                      : 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                  }`}
                >
                  {user.device_verified ? 'BOUND & VERIFIED ✓' : 'UNVERIFIED'}
                </span>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                CashVibe enforces a strict <strong>One-Account-Per-Registered-Device</strong> policy. You must bind and verify your physical device before accessing tasks, daily bonuses, spin wheel, scratch cards, or UPI withdrawals.
              </p>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 grid grid-cols-2 gap-2 text-[11px]">
                <div>
                  <span className="text-slate-400 block text-[10px]">Detected Platform</span>
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 truncate block">
                    {clientDeviceProfile.platformOs}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Display & Hardware Profile</span>
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 truncate block">
                    {clientDeviceProfile.screenGeometry}
                  </span>
                </div>
              </div>

              {!user.device_verified && (
                <button
                  onClick={handleVerifyDevice}
                  disabled={verifyingDeviceLoading}
                  className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-display font-bold text-xs sm:text-sm shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {verifyingDeviceLoading
                    ? 'Verifying & Binding Physical Device...'
                    : '🛡️ Verify & Bind This Primary Device Now'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // STRICT MANDATORY TERMS & CONDITIONS GATE (AFTER SESSION & DEVICE VERIFICATION)
  // ============================================================================
  if (!isTermsAccepted) {
    return (
      <TermsConditionsGate
        userFirstName={user?.first_name}
        termsVersion={requiredTermsVersion}
        submitting={acceptingTerms}
        errorMessage={termsError}
        onAccept={handleAcceptTerms}
      />
    );
  }

  return (
    <div className="pb-20 max-w-4xl mx-auto px-3 sm:px-4 pt-3">

      {/* ====================================================================
          TAB 1: HOME (Compact Mobile-First Hero, Check-In, Free Spin/Scratch, Compact Tasks)
         ==================================================================== */}
      {activeTab === 'home' && (
        <div className="space-y-4">
          {/* Compact Top Wallet & Welcome Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-stretch">
            {/* Compact Wallet Balance Card */}
            <div className="sm:col-span-6 rounded-2xl p-4 bg-gradient-to-br from-emerald-600 via-teal-600 to-indigo-700 text-white shadow-md flex flex-col justify-between">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] font-medium text-emerald-100">
                    Available Balance · {user?.first_name}
                  </div>
                  <div className="font-mono text-2xl sm:text-3xl font-extrabold tracking-tight tabular-nums">
                    {formatPaise(wallet?.available_paise)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => openHistoryCentreTab('TRANSACTIONS')}
                    className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer"
                    title="Open User History Centre"
                  >
                    <History className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => onSelectTab('wallet')}
                    className="px-3 py-1.5 rounded-xl bg-white text-emerald-950 font-bold text-xs shadow-xs flex items-center gap-1 cursor-pointer"
                  >
                    Withdraw
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-white/15 grid grid-cols-3 gap-2 text-left">
                <div>
                  <div className="text-[10px] text-emerald-100">In Review</div>
                  <div className="font-mono font-bold text-xs tabular-nums text-amber-300">
                    {formatPaise(wallet?.pending_paise)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-emerald-100">Total Earned</div>
                  <div className="font-mono font-bold text-xs tabular-nums">
                    {formatPaise(wallet?.lifetime_earned_paise)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-emerald-100">Withdrawn</div>
                  <div className="font-mono font-bold text-xs tabular-nums">
                    {formatPaise(wallet?.withdrawn_paise)}
                  </div>
                </div>
              </div>
            </div>

            {/* Compact Illustrated Banner + Direct Support Group & Update Channel Links */}
            <div className="sm:col-span-6 relative rounded-2xl overflow-hidden border border-slate-200/80 dark:border-slate-800 shadow-sm min-h-[148px] flex flex-col justify-end">
              <SafeIllustratedImage
                src={CASHVIBE_IMAGES.HOME_WELCOME_BANNER}
                alt="CashVibe Rewards Banner"
                className="absolute inset-0 w-full h-full object-cover"
                fallbackTitle="CashVibe Daily Rewards"
              />
              <div className="relative z-10 bg-gradient-to-t from-slate-950/90 via-slate-950/55 to-transparent p-3.5 text-white space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-emerald-300">
                    {isRestrictedDuplicate ? 'Device Hold Active' : '1-Device Verified Account'}
                  </span>
                  <span className="text-[11px] font-mono text-amber-300">
                    Streak: {user?.checkin_streak_days || 0}d
                  </span>
                </div>
                <div className="text-sm font-display font-extrabold leading-snug">
                  Complete Compact Tasks & Claim Instant UPI Rewards
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <a
                    href={supportGroupUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2.5 py-1 rounded-lg bg-white/20 backdrop-blur-md text-white font-semibold text-[11px] flex items-center gap-1 hover:bg-white/30"
                  >
                    <MessageCircle className="w-3 h-3 text-emerald-300" />
                    Support Group
                  </a>
                  {updatesChannelUrl && (
                    <a
                      href={updatesChannelUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="px-2.5 py-1 rounded-lg bg-white/20 backdrop-blur-md text-white font-semibold text-[11px] flex items-center gap-1 hover:bg-white/30"
                    >
                      <Megaphone className="w-3 h-3 text-amber-300" />
                      Update Channel
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Featured Compact Tasks List (3-4 cards visible immediately on mobile screens) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between px-0.5">
              <h2 className="font-display font-bold text-sm sm:text-base text-slate-900 dark:text-white">
                Top Available Tasks ({tasks.length})
              </h2>
              <button
                onClick={() => onSelectTab('tasks')}
                className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 flex items-center gap-0.5 cursor-pointer"
              >
                See All
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {tasks.slice(0, 4).map((task: any) => renderCompactTaskCard(task))}
            </div>
          </div>

          {/* Compact 7-Day Daily Check-In Streak Bar */}
          <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Flame className="w-4 h-4 text-amber-500 shrink-0" />
                <h2 className="font-display font-bold text-sm text-slate-900 dark:text-white">
                  7-Day Check-In Ladder
                </h2>
              </div>
              <button
                onClick={handleClaimCheckin}
                disabled={isRestrictedDuplicate}
                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 text-white font-bold text-[11px] shadow-xs disabled:opacity-50 cursor-pointer"
              >
                Claim Today
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {(rewards.checkinLadder || []).map((dayItem: any) => {
                const isDone = (user?.checkin_streak_days || 0) >= dayItem.day;
                const isNext = (user?.checkin_streak_days || 0) + 1 === dayItem.day;
                return (
                  <button
                    key={dayItem.day}
                    onClick={handleClaimCheckin}
                    disabled={isRestrictedDuplicate}
                    className={`p-1.5 rounded-xl border text-center transition-all cursor-pointer ${
                      isDone
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                        : isNext
                        ? 'bg-amber-50 dark:bg-amber-950/60 border-amber-400 ring-1 ring-amber-400 text-amber-900 dark:text-amber-200'
                        : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    <div className="text-[9px] font-semibold">D{dayItem.day}</div>
                    <div className="font-mono font-bold text-[11px] tabular-nums">
                      {formatPaise(dayItem.rewardPaise)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Free Daily Spin, Free Scratch Card & Gift Code Row */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {/* Free Lucky Spin Wheel */}
            <div className="rounded-2xl p-3.5 bg-gradient-to-br from-purple-600 via-indigo-600 to-violet-700 text-white shadow-sm flex flex-col justify-between space-y-2.5">
              <div>
                <div className="text-[10px] font-semibold text-purple-200">
                  100% Free · {config?.spinWheelEnabled === false ? 'Paused' : `${config?.dailySpinLimit || 2}/day`}
                </div>
                <h3 className="font-display font-bold text-sm">Lucky Spin Wheel</h3>
              </div>
              <button
                onClick={() => setSpinModalOpen(true)}
                disabled={config?.spinWheelEnabled === false || isRestrictedDuplicate}
                className="w-full py-2 rounded-xl bg-white text-purple-950 font-bold text-xs shadow-xs disabled:opacity-50 cursor-pointer"
              >
                Spin Free
              </button>
            </div>

            {/* Free Golden Scratch Card */}
            <div className="rounded-2xl p-3.5 bg-gradient-to-br from-amber-500 via-orange-500 to-rose-600 text-white shadow-sm flex flex-col justify-between space-y-2.5">
              <div>
                <div className="text-[10px] font-semibold text-amber-100">
                  100% Free · {config?.scratchCardEnabled === false ? 'Paused' : `${config?.dailyScratchLimit || 2}/day`}
                </div>
                <h3 className="font-display font-bold text-sm">Golden Scratch</h3>
              </div>
              <button
                onClick={() => {
                  setScratchRevealed(false);
                  setLastScratchWin(null);
                  setScratchModalOpen(true);
                }}
                disabled={config?.scratchCardEnabled === false || isRestrictedDuplicate}
                className="w-full py-2 rounded-xl bg-slate-950 text-amber-300 font-bold text-xs shadow-xs disabled:opacity-50 cursor-pointer"
              >
                Scratch Free
              </button>
            </div>

            {/* Gift Code Redemption */}
            <div className="col-span-2 sm:col-span-1 rounded-2xl p-3.5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-display font-bold text-xs text-slate-900 dark:text-white">
                  Redeem Gift Code
                </span>
                <span className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400">
                  Try: CASHVIBE2026
                </span>
              </div>
              <form onSubmit={handleRedeemGiftCode} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={giftCodeInput}
                  onChange={(e) => setGiftCodeInput(e.target.value.toUpperCase())}
                  placeholder="Enter code..."
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-xs uppercase"
                />
                <button
                  type="submit"
                  disabled={redeemingGift || isRestrictedDuplicate}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold text-xs shrink-0 disabled:opacity-50 cursor-pointer"
                >
                  {redeemingGift ? '...' : 'Claim'}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          TAB 2: TASKS (Compact Mobile-First Cards, 3-4 Per Screen, Category Filter)
         ==================================================================== */}
      {activeTab === 'tasks' && (
        <div className="space-y-3.5">
          {/* Compact Task Marketplace Header */}
          <div className="p-3.5 rounded-2xl bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 text-white shadow-sm flex items-center justify-between gap-3">
            <div>
              <h1 className="font-display text-base sm:text-lg font-extrabold">
                Task Marketplace ({filteredTasks.length})
              </h1>
              <p className="text-[11px] text-indigo-100">
                Tap any task to view ordered steps, tutorial video, and submit proof.
              </p>
            </div>
            <button
              onClick={() => openHistoryCentreTab('TASKS')}
              className="px-3 py-1.5 rounded-xl bg-white/15 backdrop-blur-md border border-white/25 text-white font-semibold text-xs shrink-0 flex items-center gap-1 cursor-pointer"
            >
              <History className="w-3.5 h-3.5" />
              Task History
            </button>
          </div>

          {/* Horizontal Category Filter Bar */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {[
              { id: 'ALL', label: 'All' },
              { id: 'TELEGRAM_JOIN', label: 'Telegram' },
              { id: 'UPI_APPLICATION', label: 'UPI Apps' },
              { id: 'APP_DOWNLOAD', label: 'Apps' },
              { id: 'GAME_APPLICATION', label: 'Games' },
              { id: 'VIDEO_WATCHING', label: 'Videos' },
              { id: 'WEBSITE_OFFER', label: 'Web Offers' },
              { id: 'REGISTRATION', label: 'Signups' },
              { id: 'CUSTOM_TASK', label: 'Community' },
            ].map((cat) => (
              <button
                key={cat.id}
                onClick={() => setTaskCategoryFilter(cat.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  taskCategoryFilter === cat.id
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Compact Task Cards List (3-4 cards fit in viewport on small Android screens) */}
          {filteredTasks.length === 0 ? (
            <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
              <div className="font-display font-bold text-sm text-slate-800 dark:text-slate-200">
                No tasks in this category right now
              </div>
              <p className="text-xs text-slate-500">
                Switch to another category or check our Update Channel for new task drops.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filteredTasks.map((task: any) => renderCompactTaskCard(task))}
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
          TAB 3: REFER (Invite Link, Referral Cap Progress, Human-Readable Referral Status)
         ==================================================================== */}
      {activeTab === 'refer' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-stretch">
            <div className="sm:col-span-7 relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 min-h-[165px] flex flex-col justify-end shadow-sm">
              <SafeIllustratedImage
                src={CASHVIBE_IMAGES.REFER_SQUAD_BANNER}
                alt="CashVibe Refer & Earn Squad"
                className="absolute inset-0 w-full h-full object-cover"
                fallbackTitle="Refer Friends & Earn Cash"
              />
              <div className="relative z-10 bg-gradient-to-t from-slate-950/90 via-slate-950/50 to-transparent p-4 text-white space-y-1">
                <div className="text-[11px] font-semibold text-amber-300">
                  Limit: Up to {config?.maxReferralsPerUser || 500} Successful Referrals
                </div>
                <h1 className="font-display text-lg sm:text-xl font-extrabold">
                  Earn {formatPaise(config?.referralRewardPaise || 500)} Per Verified Referral
                </h1>
                <p className="text-[11px] text-slate-200">
                  Invited friends also receive a {formatPaise(config?.referredWelcomeBonusPaise || 250)} welcome bonus after completing their first task on their own unique device.
                </p>
              </div>
            </div>

            <div className="sm:col-span-5 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col justify-between space-y-3">
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 flex items-center justify-between">
                  <span>Your Invite Link</span>
                  <span className="font-mono">{user?.referral_code}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[11px] break-all text-slate-700 dark:text-slate-200">
                  {referralUrl}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(referralUrl);
                    setCopiedRef(true);
                    showToast('Referral link copied!', 'success');
                    setTimeout(() => setCopiedRef(false), 2000);
                  }}
                  className="py-2.5 px-3 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copiedRef ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedRef ? 'Copied!' : 'Copy Link'}
                </button>
                <a
                  href={`https://t.me/share/url?url=${encodeURIComponent(referralUrl)}&text=${encodeURIComponent('Join me on CashVibe to earn instant UPI cash from tasks and daily free spins!')}`}
                  target="_blank"
                  rel="noreferrer"
                  className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  Share
                </a>
              </div>
            </div>
          </div>

          {/* Minimum 2 Successful Referrals Withdrawal Requirement Tracker */}
          <div
            className={`p-4 rounded-2xl border space-y-2 ${
              isWithdrawalReferralEligible
                ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
                : 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-display font-bold text-xs sm:text-sm text-slate-900 dark:text-white">
                {isWithdrawalReferralEligible
                  ? '✅ Withdrawal Referral Requirement Unlocked'
                  : 'You need at least 2 successful referrals to withdraw your money.'}
              </div>
              <span className="px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono font-bold text-xs">
                {qualifiedReferralsCount} / {minReferralsRequiredForWithdrawal} Successful
              </span>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
              <span>
                Current Successful Referrals: <strong>{qualifiedReferralsCount}</strong> · Remaining Referrals Required:{' '}
                <strong>{remainingReferralsForWithdrawal}</strong>
              </span>
              <span className="text-[11px] text-slate-500">
                Only active, unique-device referrals who complete their 1st task count.
              </span>
            </div>
          </div>

          {/* Human-Readable Referral List */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-sm sm:text-base text-slate-900 dark:text-white">
                Your Referrals ({referrals.length})
              </h2>
              <button
                onClick={() => openHistoryCentreTab('REFERRALS')}
                className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                View Full Referral History
              </button>
            </div>

            <div className="space-y-2">
              {(historyCentre.referralHistory || []).map((refItem: any, idx: number) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="font-display font-bold text-xs sm:text-sm text-slate-900 dark:text-white">
                      {refItem.title} — {refItem.friendName}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300">
                      {refItem.summary}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {formatHumanDate(refItem.timestamp)} · Status: <strong>{refItem.status}</strong>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`font-mono font-bold text-xs sm:text-sm tabular-nums ${
                        refItem.status === 'Successful'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : refItem.status === 'Not Eligible'
                          ? 'text-rose-500'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {refItem.amountPaise > 0 ? `+${formatPaise(refItem.amountPaise)}` : '₹0.00'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Top Earners Leaderboard */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h2 className="font-display font-bold text-sm sm:text-base text-slate-900 dark:text-white flex items-center gap-1.5">
              <Trophy className="w-4 h-4 text-amber-500" />
              Top Earners Leaderboard
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {leaderboard.map((row: any, idx: number) => (
                <div key={idx} className="py-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-6 h-6 rounded-lg font-mono font-bold text-xs flex items-center justify-center ${
                        idx === 0
                          ? 'bg-amber-400 text-slate-950'
                          : idx === 1
                          ? 'bg-slate-300 text-slate-900'
                          : idx === 2
                          ? 'bg-amber-700 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      #{idx + 1}
                    </div>
                    <div>
                      <div className="font-semibold text-xs sm:text-sm text-slate-900 dark:text-white">
                        {row.first_name} {row.last_name || ''} {row.id === user?.id && '(You)'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {row.qualified_referrals} referrals · {row.checkin_streak_days}d streak
                      </div>
                    </div>
                  </div>
                  <div className="font-mono font-bold text-xs sm:text-sm text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {formatPaise(row.lifetime_earned_paise)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          TAB 4: WALLET & 6-TAB USER HISTORY CENTRE (100% Human-Readable Language)
         ==================================================================== */}
      {activeTab === 'wallet' && (
        <div className="space-y-4">
          {/* Compact Premium Wallet Card */}
          <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-700 text-white shadow-lg space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-emerald-100">
                  Available Cash Balance (Min Withdrawal: {formatPaise(config?.minWithdrawalPaise || 5000)})
                </div>
                <div className="mt-0.5 font-mono text-3xl font-extrabold tabular-nums">
                  {formatPaise(wallet?.available_paise)}
                </div>
              </div>
              <button
                onClick={() => setWithdrawModalOpen(true)}
                className="px-5 py-2.5 rounded-xl bg-white text-emerald-950 font-bold text-xs shadow-md hover:bg-emerald-50 transition-colors cursor-pointer self-start sm:self-center"
              >
                Withdraw to UPI / Bank
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-white/15 text-xs">
              <div>
                <div className="text-[11px] text-emerald-100">Available</div>
                <div className="font-mono font-bold text-sm tabular-nums">
                  {formatPaise(wallet?.available_paise)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-emerald-100">Pending Verification</div>
                <div className="font-mono font-bold text-sm text-amber-300 tabular-nums">
                  {formatPaise(wallet?.pending_paise)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-emerald-100">In Payout Processing</div>
                <div className="font-mono font-bold text-sm text-sky-200 tabular-nums">
                  {formatPaise(wallet?.withdrawal_locked_paise)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-emerald-100">Total Withdrawn</div>
                <div className="font-mono font-bold text-sm tabular-nums">
                  {formatPaise(wallet?.withdrawn_paise)}
                </div>
              </div>
            </div>
          </div>

          {/* 80% Task-Earned Withdrawal Rule Progress Breakdown Card */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 rounded-xl shrink-0 flex items-center justify-center ${
                    isWithdrawalTaskRatioEligible
                      ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                      : 'bg-violet-500/12 text-violet-600 dark:text-violet-400'
                  }`}
                >
                  <Target className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <div className="font-display font-bold text-sm text-slate-900 dark:text-white">
                    {minTaskPercentRequired}% Task-Earning Withdrawal Rule
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                    {taskRuleMessage}
                  </p>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div
                  className={`font-mono font-extrabold text-base tabular-nums ${
                    isWithdrawalTaskRatioEligible
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-violet-600 dark:text-violet-400'
                  }`}
                >
                  {taskEarningPercent.toFixed(1)}%
                </div>
                <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  of {minTaskPercentRequired}% goal
                </div>
              </div>
            </div>

            {/* Dual-Segment Progress Bar with 80% Threshold Marker */}
            <div className="space-y-1.5">
              <div className="relative h-3 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                <div
                  style={{ width: `${Math.min(100, Math.max(0, taskEarningPercent))}%` }}
                  className="h-full bg-emerald-500 transition-all duration-500"
                />
                <div
                  style={{ width: `${Math.min(100 - Math.min(100, Math.max(0, taskEarningPercent)), Math.max(0, bonusEarningPercent))}%` }}
                  className="h-full bg-amber-400/90 dark:bg-amber-500/80 transition-all duration-500"
                />
                {/* 80% Target Marker */}
                <div
                  style={{ left: `${minTaskPercentRequired}%` }}
                  className="absolute top-0 bottom-0 w-0.5 bg-slate-900/80 dark:bg-white/90"
                  title={`${minTaskPercentRequired}% required task-earning threshold`}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                <span>0%</span>
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  {minTaskPercentRequired}% Task Goal
                </span>
                <span>100%</span>
              </div>
            </div>

            {/* Breakdown Metrics */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/70 dark:border-emerald-900/60">
                <div className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                  Approved Task Earnings
                </div>
                <div className="mt-0.5 font-mono font-bold text-sm text-emerald-950 dark:text-white tabular-nums">
                  {formatPaise(taskEarnedPaise)}{' '}
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    ({taskEarningPercent.toFixed(1)}%)
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-emerald-700/80 dark:text-emerald-300/80 font-mono tabular-nums">
                  {approvedTaskCount} approved {approvedTaskCount === 1 ? 'task' : 'tasks'}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-900/60">
                <div className="text-[11px] font-medium text-amber-900 dark:text-amber-300">
                  Bonus, Spin &amp; Referrals
                </div>
                <div className="mt-0.5 font-mono font-bold text-sm text-amber-950 dark:text-white tabular-nums">
                  {formatPaise(nonTaskEarnedPaise)}{' '}
                  <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                    ({bonusEarningPercent.toFixed(1)}%)
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-amber-800/80 dark:text-amber-300/80">
                  Promotional perks
                </div>
              </div>
            </div>

            {!isWithdrawalTaskRatioEligible && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                <div className="text-xs text-slate-700 dark:text-slate-300">
                  {additionalTaskPaiseNeeded > 0 ? (
                    <>
                      Additional task earnings needed:{' '}
                      <strong className="font-mono tabular-nums text-violet-700 dark:text-violet-300">
                        +{formatPaise(additionalTaskPaiseNeeded)}
                      </strong>
                    </>
                  ) : (
                    <span>Complete at least 1 approved task to unlock withdrawals.</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onSelectTab('tasks')}
                  className="px-4 py-2 min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shrink-0 self-start sm:self-center cursor-pointer transition-colors"
                >
                  Complete Tasks Now
                </button>
              </div>
            )}
          </div>

          {/* Withdrawal Eligibility Banner (Minimum 2 Successful Referrals Rule) */}
          <div
            className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              isWithdrawalReferralEligible
                ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-950 dark:text-emerald-200'
                : 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-200'
            }`}
          >
            <div className="space-y-0.5">
              <div className="font-display font-bold text-xs sm:text-sm">
                {isWithdrawalReferralEligible
                  ? '✅ Withdrawal Referral Requirement Met'
                  : 'You need at least 2 successful referrals to withdraw your money.'}
              </div>
              <div className="text-xs opacity-90">
                Current Successful Referrals: <strong className="font-mono">{qualifiedReferralsCount}</strong> of{' '}
                <strong className="font-mono">{minReferralsRequiredForWithdrawal}</strong> required · Remaining Required:{' '}
                <strong className="font-mono">{remainingReferralsForWithdrawal}</strong>
              </div>
            </div>
            {!isWithdrawalReferralEligible && (
              <button
                onClick={() => onSelectTab('refer')}
                className="px-3.5 py-2 rounded-xl bg-amber-600 text-white font-bold text-xs shrink-0 self-start sm:self-center cursor-pointer"
              >
                Invite Friends Now
              </button>
            )}
          </div>

          {/* ====================================================================
              USER HISTORY CENTRE (6 DEDICATED TABS · HUMAN-READABLE LANGUAGE ONLY)
             ==================================================================== */}
          <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display font-bold text-base sm:text-lg text-slate-900 dark:text-white flex items-center gap-2">
                  <History className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                  Activity & Reward History Centre
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Clear summary of your tasks, referrals, wallet transactions, check-ins, spins, and withdrawals.
                </p>
              </div>

              {/* Status Filter */}
              <div className="flex items-center gap-1.5">
                {[
                  { id: 'ALL', label: 'All' },
                  { id: 'SUCCESSFUL', label: 'Successful' },
                  { id: 'PENDING', label: 'Pending' },
                  { id: 'REJECTED', label: 'Rejected' },
                ].map((flt) => (
                  <button
                    key={flt.id}
                    onClick={() => {
                      setHistoryStatusFilter(flt.id);
                      setHistoryPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                      historyStatusFilter === flt.id
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {flt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 6 History Tabs Navigation */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 border-b border-slate-200 dark:border-slate-800">
              {[
                {
                  id: 'TASKS' as HistoryTabKey,
                  label: `Task History (${(historyCentre.taskHistory || []).length})`,
                },
                {
                  id: 'REFERRALS' as HistoryTabKey,
                  label: `Referral History (${(historyCentre.referralHistory || []).length})`,
                },
                {
                  id: 'TRANSACTIONS' as HistoryTabKey,
                  label: `Transaction History (${(historyCentre.transactionHistory || []).length})`,
                },
                {
                  id: 'CHECKINS' as HistoryTabKey,
                  label: `Daily Check-in History (${(historyCentre.checkinHistory || []).length})`,
                },
                {
                  id: 'SPIN_SCRATCH' as HistoryTabKey,
                  label: `Spin & Scratch History (${(historyCentre.spinScratchHistory || []).length})`,
                },
                {
                  id: 'WITHDRAWALS' as HistoryTabKey,
                  label: `Withdrawal History (${(historyCentre.withdrawalHistory || []).length})`,
                },
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => {
                    setActiveHistoryTab(tab.id);
                    setHistoryPage(1);
                  }}
                  className={`px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                    activeHistoryTab === tab.id
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Human-Readable History Entries List */}
            {paginatedHistoryItems.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <div className="font-display font-bold text-sm text-slate-700 dark:text-slate-300">
                  No records found in this view
                </div>
                <p className="text-xs text-slate-500">
                  Complete tasks, check in daily, or spin the wheel to see your activity history here.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {paginatedHistoryItems.map((entry: any, idx: number) => {
                  const isNegative = entry.direction === 'DEBIT';
                  const isSuccess =
                    String(entry.status || '').toLowerCase().includes('success') ||
                    String(entry.status || '').toLowerCase().includes('approved');
                  const isRejected =
                    String(entry.status || '').toLowerCase().includes('reject') ||
                    String(entry.status || '').toLowerCase().includes('not eligible');

                  return (
                    <div
                      key={idx}
                      className="p-3.5 rounded-2xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="font-display font-bold text-sm text-slate-900 dark:text-white">
                          {entry.title}
                        </div>
                        {entry.summary && (
                          <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {entry.summary}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>{formatHumanDate(entry.timestamp)}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            Amount:{' '}
                            <strong className="font-mono text-slate-800 dark:text-slate-200">
                              {formatPaise(entry.amountPaise)}
                            </strong>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            Status:{' '}
                            <strong
                              className={
                                isSuccess
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : isRejected
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }
                            >
                              {entry.status}
                            </strong>
                          </span>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div
                          className={`font-mono font-extrabold text-sm tabular-nums ${
                            isRejected
                              ? 'text-slate-400 line-through'
                              : isNegative
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {isNegative ? '-' : '+'}
                          {formatPaise(entry.amountPaise)}
                        </div>
                        <div className="text-[10px] font-semibold text-slate-400">{entry.status}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Pagination Footer */}
            {totalHistoryPages > 1 && (
              <div className="pt-2 flex items-center justify-between text-xs">
                <span className="text-slate-500">
                  Page {safeHistoryPage} of {totalHistoryPages} ({filteredHistoryItems.length} entries)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setHistoryPage((p) => Math.max(1, p - 1))}
                    disabled={safeHistoryPage <= 1}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" /> Prev
                  </button>
                  <button
                    onClick={() => setHistoryPage((p) => Math.min(totalHistoryPages, p + 1))}
                    disabled={safeHistoryPage >= totalHistoryPages}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
                  >
                    Next <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
          TAB 5: PROFILE (1-Device Policy Status, Device Change Request, Direct Support Group & Update Channel)
         ==================================================================== */}
      {activeTab === 'profile' && (
        <div className="space-y-4">
          {/* Identity + Direct Support Group & Update Channel Card */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
            <div className="sm:col-span-6 p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-500 via-teal-500 to-indigo-600 text-white font-display font-extrabold text-lg flex items-center justify-center shadow-sm">
                  {user?.first_name?.[0] || 'C'}
                </div>
                <div>
                  <h1 className="font-display font-bold text-base text-slate-900 dark:text-white">
                    {user?.first_name} {user?.last_name || ''}
                  </h1>
                  <div className="text-xs text-slate-500">
                    @{user?.username} · Invite Code: <span className="font-mono font-bold">{user?.referral_code}</span>
                  </div>
                </div>
              </div>

              <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Account Reward Status</span>
                  <span
                    className={`font-bold ${
                      isRestrictedDuplicate
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {isRestrictedDuplicate ? 'Restricted (Duplicate Device Hold)' : 'Active Primary Earner ✓'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Official Channels</span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {user?.updates_channel_verified && user?.discussion_group_verified
                      ? 'Verified ✓'
                      : 'Verification Pending'}
                  </span>
                </div>
              </div>

              <div className="pt-1 flex items-center gap-2">
                <button
                  onClick={() => openHistoryCentreTab('TRANSACTIONS')}
                  className="w-full py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <History className="w-3.5 h-3.5 text-indigo-600" />
                  Open 6-Tab Activity & History Centre
                </button>
              </div>
            </div>

            {/* Direct Support Group & Update Channel Destination Card */}
            <div className="sm:col-span-6 p-4 rounded-2xl bg-gradient-to-br from-sky-500 via-blue-600 to-indigo-700 text-white shadow-sm flex flex-col justify-between space-y-3">
              <div className="space-y-1">
                <div className="text-[11px] font-semibold text-sky-100">Official Community & Help</div>
                <h2 className="font-display font-bold text-base">
                  Support Group & Official Update Channel
                </h2>
                <p className="text-xs text-sky-100 leading-relaxed">
                  Get instant assistance from moderators in our Support Group and follow new task alerts, gift codes, and payout proofs in our Update Channel.
                </p>
              </div>

              <div className={`grid ${updatesChannelUrl ? 'grid-cols-2' : 'grid-cols-1'} gap-2`}>
                <a
                  href={supportGroupUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="py-2.5 px-3 rounded-xl bg-white text-blue-950 font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs hover:bg-sky-50 transition-colors"
                >
                  <MessageCircle className="w-4 h-4 text-blue-600" />
                  Support Group
                </a>
                {updatesChannelUrl && (
                  <a
                    href={updatesChannelUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="py-2.5 px-3 rounded-xl bg-slate-950/40 backdrop-blur-md border border-white/25 text-white font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-slate-950/60 transition-colors"
                  >
                    <Megaphone className="w-4 h-4 text-amber-300" />
                    Update Channel
                  </a>
                )}
              </div>
            </div>
          </div>

          {/* STRICT ONE-ACCOUNT-PER-REGISTERED-DEVICE POLICY & PHONE REPLACEMENT REQUEST */}
          <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-emerald-500" />
                  Strict One-Account-Per-Device Policy & Phone Replacement
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Each physical device can have only 1 active rewards account. IP address alone is never used to restrict accounts.
                </p>
              </div>
              <button
                onClick={handleVerifyDevice}
                className="px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold text-xs cursor-pointer"
              >
                Verify Device Signature
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  Registered Device: <strong>{deviceSecurity?.deviceProfile?.platform_os || 'Android 15 (Telegram WebView)'}</strong>
                </span>
                <span
                  className={`font-bold ${
                    isRestrictedDuplicate ? 'text-rose-600' : 'text-emerald-600'
                  }`}
                >
                  {isRestrictedDuplicate
                    ? 'Secondary Duplicate Account (Rewards Blocked)'
                    : 'Primary Registered Owner (Active)'}
                </span>
              </div>
              <div className="text-[11px] text-slate-500">
                Accounts detected on this device:{' '}
                {(deviceSecurity?.householdAccountsOnDevice || [])
                  .map((acc: any) =>
                    `${acc.first_name} (${acc.account_status === 'ACTIVE' ? 'Primary Active' : 'Restricted Duplicate'})`
                  )
                  .join(' · ')}
              </div>
            </div>

            {/* Legitimate Phone Replacement / Device Change Request Form */}
            <form
              onSubmit={handleSubmitDeviceChangeRequest}
              className="p-3.5 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-800/60 space-y-3"
            >
              <div className="font-display font-bold text-xs text-slate-900 dark:text-white">
                Changed Your Phone? Submit a Legitimate Device Replacement Request
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <input
                  type="text"
                  value={newDeviceIdInput}
                  onChange={(e) => setNewDeviceIdInput(e.target.value)}
                  placeholder="New Device Hardware Token..."
                  className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                />
                <input
                  type="text"
                  value={newDeviceModelInput}
                  onChange={(e) => setNewDeviceModelInput(e.target.value)}
                  placeholder="New Phone Model (e.g. Redmi Note 14 / Pixel 9)"
                  className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={deviceChangeReason}
                  onChange={(e) => setDeviceChangeReason(e.target.value)}
                  placeholder="Reason for changing phone..."
                  className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                />
                <button
                  type="submit"
                  disabled={submittingDeviceChange}
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs shrink-0 cursor-pointer"
                >
                  {submittingDeviceChange ? 'Submitting...' : 'Submit Device Change Request'}
                </button>
              </div>
            </form>

            {/* User's Device Change Request History */}
            {(deviceSecurity?.changeRequests || []).length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Your Device Change Requests:
                </div>
                {(deviceSecurity?.changeRequests || []).map((reqItem: any, idx: number) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="font-semibold">
                        New Phone: {reqItem.new_platform_os} — &ldquo;{reqItem.reason}&rdquo;
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Submitted {formatHumanDate(reqItem.requested_at)}
                        {reqItem.admin_notes ? ` · Note: ${reqItem.admin_notes}` : ''}
                      </div>
                    </div>
                    <span
                      className={`font-bold text-xs ${
                        reqItem.status === 'APPROVED'
                          ? 'text-emerald-600'
                          : reqItem.status === 'REJECTED'
                          ? 'text-rose-600'
                          : 'text-amber-600'
                      }`}
                    >
                      {reqItem.status === 'APPROVED'
                        ? 'Approved ✓'
                        : reqItem.status === 'REJECTED'
                        ? 'Rejected'
                        : 'Pending Review'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Achievement Milestones */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h2 className="font-display font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
              <Award className="w-4 h-4 text-purple-500" />
              Achievement Milestones
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(rewards.achievements || [])
                .filter(
                  (ach: any) =>
                    ach.id !== 'ach_refer_5' &&
                    ach.code !== 'SQUAD_LEADER' &&
                    ach.milestone_type !== 'REFERRALS_QUALIFIED'
                )
                .map((ach: any) => (
                <div
                  key={ach.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="font-display font-bold text-xs sm:text-sm text-slate-900 dark:text-white">
                      {ach.title}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{ach.description}</p>
                    <div className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400">
                      Progress:{' '}
                      {ach.milestone_type === 'EARNINGS_PAISE'
                        ? formatPaise(ach.current_progress)
                        : ach.current_progress}{' '}
                      /{' '}
                      {ach.milestone_type === 'EARNINGS_PAISE'
                        ? formatPaise(ach.target_value)
                        : ach.target_value}
                    </div>
                  </div>
                  <div className="shrink-0">
                    {ach.is_claimed ? (
                      <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        Claimed ✓
                      </span>
                    ) : ach.is_completed ? (
                      <button
                        onClick={() => handleClaimAchievement(ach.id)}
                        disabled={isRestrictedDuplicate}
                        className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-bold text-xs shadow-xs disabled:opacity-50 cursor-pointer"
                      >
                        Claim +{formatPaise(ach.reward_paise)}
                      </button>
                    ) : (
                      <span className="font-mono text-xs text-slate-400">
                        +{formatPaise(ach.reward_paise)}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 1: TASK EXECUTION BOTTOM SHEET (1-to-7 Ordered Steps + Optional Tutorial Video + Photo/Video/Both/None Proof)
         ==================================================================== */}
      {selectedTask && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-xl bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 max-h-[90vh] overflow-y-auto p-5 space-y-4 shadow-2xl">
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0">
                  <SafeIllustratedImage
                    src={selectedTask.thumbnail_url || CASHVIBE_IMAGES.HOME_WELCOME_BANNER}
                    alt={selectedTask.title}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div>
                  <div className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                    {TASK_CATEGORY_META[selectedTask.category]?.label || selectedTask.category} · Est.{' '}
                    {selectedTask.estimated_completion_minutes || 2} min
                  </div>
                  <h3 className="font-display font-bold text-base sm:text-lg text-slate-900 dark:text-white">
                    {selectedTask.title}
                  </h3>
                </div>
              </div>
              <button
                onClick={() => setSelectedTask(null)}
                className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Reward & Slots Bar */}
            <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between">
              <div className="text-xs text-emerald-800 dark:text-emerald-200">
                Task Reward ·{' '}
                {Math.max(0, selectedTask.max_user_completions - selectedTask.current_completions)} slots remaining
              </div>
              <div className="font-mono font-extrabold text-base text-emerald-700 dark:text-emerald-300 tabular-nums">
                +{formatPaise(selectedTask.reward_paise)}
              </div>
            </div>

            {/* Detailed Description */}
            {(selectedTask.detailed_description || selectedTask.description) && (
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {selectedTask.detailed_description || selectedTask.description}
              </p>
            )}

            {/* OPTIONAL TUTORIAL VIDEO BUTTON (Shown ONLY when tutorial_video_url exists) */}
            {Boolean(selectedTask.tutorial_video_url && String(selectedTask.tutorial_video_url).trim()) && (() => {
              const tutInfo = getTutorialVideoEmbedInfo(selectedTask.tutorial_video_url);
              return (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800">
                    <div className="flex items-center gap-2">
                      <Video className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                      <div>
                        <div className="font-display font-bold text-xs text-rose-950 dark:text-rose-200">
                          Step-by-Step Video Tutorial Available
                        </div>
                        <div className="text-[11px] text-rose-700 dark:text-rose-300">
                          Watch the tutorial inside CashVibe or open it externally.
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowTutorialPlayer((prev) => !prev)}
                        className="px-3.5 py-2 rounded-xl bg-rose-600 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs hover:bg-rose-700 transition-colors cursor-pointer shrink-0"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        {showTutorialPlayer ? 'Hide Tutorial' : 'Play Tutorial'}
                      </button>
                      <a
                        href={tutInfo.directUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-bold text-xs flex items-center gap-1 shadow-2xs hover:bg-rose-100/60"
                      >
                        Open Tutorial Video Externally
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>

                  {showTutorialPlayer && (
                    <div className="p-3.5 rounded-2xl bg-slate-950 text-white space-y-2.5 border border-slate-800">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-rose-300">Tutorial Video Guide</span>
                        <a
                          href={tutInfo.directUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-sky-300 hover:underline flex items-center gap-1 font-semibold"
                        >
                          Open Tutorial Video Externally <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>

                      {tutInfo.mode === 'IFRAME' && tutInfo.embedUrl ? (
                        <div className="w-full aspect-video rounded-xl overflow-hidden bg-black border border-slate-800">
                          <iframe
                            src={tutInfo.embedUrl}
                            title={`${selectedTask.title} Tutorial`}
                            className="w-full h-full"
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                            allowFullScreen
                          />
                        </div>
                      ) : tutInfo.mode === 'VIDEO_TAG' && tutInfo.embedUrl ? (
                        <div className="w-full rounded-xl overflow-hidden bg-black border border-slate-800">
                          <video
                            src={tutInfo.embedUrl}
                            controls
                            preload="metadata"
                            className="w-full max-h-64"
                          />
                        </div>
                      ) : (
                        <div className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-xs text-slate-300 flex items-center justify-between gap-2">
                          <span>Direct embedding is not available for this video provider.</span>
                          <a
                            href={tutInfo.directUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold text-xs inline-flex items-center gap-1 shrink-0"
                          >
                            Open Tutorial Video Externally <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* ORDERED 1-TO-7 CUSTOM STEPS */}
            <div className="space-y-2.5">
              <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Complete These Steps in Order ({(selectedTask.custom_steps || []).length} Steps):
              </div>
              <div className="space-y-2">
                {(selectedTask.custom_steps || []).map((step: any, idx: number) => (
                  <div
                    key={idx}
                    className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 space-y-2"
                  >
                    <div className="flex items-start gap-2.5">
                      <span className="w-6 h-6 rounded-lg bg-indigo-600 text-white font-mono font-bold text-xs flex items-center justify-center shrink-0">
                        {step.stepNumber || idx + 1}
                      </span>
                      <div className="flex-1 space-y-1.5">
                        <p className="text-xs text-slate-800 dark:text-slate-100 leading-relaxed font-medium">
                          {step.text}
                        </p>
                        {step.linkUrl && (
                          <a
                            href={step.linkUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold text-[11px] shadow-xs hover:bg-indigo-700"
                          >
                            {step.linkLabel || `Open Step ${step.stepNumber || idx + 1} Link`}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {step.imageUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewStepImageUrl(
                                step.imageUrl.startsWith('/api/')
                                  ? resolveApiUrl(step.imageUrl)
                                  : step.imageUrl
                              )
                            }
                            className="mt-2 block w-full rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-indigo-400 transition-colors text-left cursor-pointer"
                          >
                            <SafeIllustratedImage
                              src={step.imageUrl}
                              alt={`Step ${idx + 1} demo screenshot`}
                              className="w-full max-h-64 object-contain bg-slate-100/70 dark:bg-slate-950/60"
                            />
                            <div className="px-2.5 py-1.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 flex items-center justify-between bg-slate-50 dark:bg-slate-900/90 border-t border-slate-200/70 dark:border-slate-800">
                              <span>Demo Screenshot · Step {step.stepNumber || idx + 1}</span>
                              <span>Tap to zoom</span>
                            </div>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* PROOF SUBMISSION SECTION (PHOTO / VIDEO / BOTH / NONE) */}
            {selectedTask.proof_requirement === 'NONE' ||
            selectedTask.category === 'TELEGRAM_JOIN' ||
            selectedTask.verification_type === 'AUTO_TELEGRAM_JOIN' ||
            selectedTask.verification_type === 'TELEGRAM_CHAT_MEMBER' ? (
              <div className="space-y-2.5">
                {(selectedTask.target_channel_username ||
                  selectedTask.telegram_target_chat_id ||
                  selectedTask.target_url) && (
                  <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-bold text-sky-900 dark:text-sky-200 truncate">
                        Target: {selectedTask.target_channel_username || selectedTask.telegram_target_chat_id || 'Telegram Channel'}
                      </div>
                      <div className="text-[11px] text-sky-700 dark:text-sky-300">
                        Join on Telegram first. Membership is verified live before reward credit.
                      </div>
                    </div>
                    {(selectedTask.target_url || selectedTask.telegram_invite_link || selectedTask.target_channel_username) && (
                      <a
                        href={
                          selectedTask.target_url ||
                          selectedTask.telegram_invite_link ||
                          `https://t.me/${String(selectedTask.target_channel_username || '').replace(/^@/, '')}`
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="px-3 py-1.5 rounded-lg bg-sky-600 text-white font-bold text-[11px] shrink-0 flex items-center gap-1"
                      >
                        Join <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                )}
                <button
                  onClick={() => handleAutoVerifyTask(selectedTask)}
                  disabled={submittingTask || isRestrictedDuplicate}
                  className="w-full py-3 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 text-white font-bold text-xs sm:text-sm shadow-md disabled:opacity-50 cursor-pointer"
                >
                  {submittingTask
                    ? 'Verifying Telegram Membership...'
                    : `Verify Channel Membership & Claim ${formatPaise(selectedTask.reward_paise)}`}
                </button>
              </div>
            ) : selectedTask.verification_type === 'AUTO_TIMER_CHECK' ? (
              <div className="space-y-2.5">
                {watchCountdown === null ? (
                  <button
                    onClick={() => handleStartWatchTimer(5)}
                    disabled={isRestrictedDuplicate}
                    className="w-full py-3 rounded-2xl bg-gradient-to-r from-rose-500 to-orange-500 text-white font-bold text-xs sm:text-sm shadow-md flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    Start Verified Watch Timer (5s Demo)
                  </button>
                ) : watchCountdown > 0 ? (
                  <div className="w-full py-3 rounded-2xl bg-slate-100 dark:bg-slate-800 text-center font-mono font-bold text-xs text-amber-600">
                    Watching... {watchCountdown}s remaining
                  </div>
                ) : (
                  <button
                    onClick={() => handleAutoVerifyTask(selectedTask)}
                    disabled={submittingTask || isRestrictedDuplicate}
                    className="w-full py-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-bold text-xs sm:text-sm shadow-md cursor-pointer"
                  >
                    Timer Complete! Claim {formatPaise(selectedTask.reward_paise)} Now
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                {(() => {
                  const reqMode = String(selectedTask.proof_requirement || 'PHOTO').toUpperCase();
                  const isVideoTask = reqMode === 'VIDEO';
                  const isBothTask = reqMode === 'BOTH';
                  const acceptAttr = isVideoTask
                    ? 'video/mp4,video/webm,video/quicktime'
                    : isBothTask
                    ? 'image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime'
                    : 'image/jpeg,image/png,image/webp';
                  const isSelectedVideo = String(proofImageMime || '').toLowerCase().startsWith('video/');

                  return (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                          Required Proof:{' '}
                          <span className="text-indigo-600 dark:text-indigo-400">
                            {isVideoTask
                              ? 'Upload Video Proof from Your Device'
                              : isBothTask
                              ? 'Upload Screenshot Image or Video Proof'
                              : 'Upload Screenshot Image from Your Device'}
                          </span>
                        </span>
                        <span className="text-[10px] font-mono text-slate-500">
                          {isVideoTask
                            ? 'MP4 / WebM / MOV · Max 15 MB'
                            : isBothTask
                            ? 'Image (5 MB) or Video (15 MB)'
                            : 'JPEG / PNG / WebP · Max 5 MB'}
                        </span>
                      </div>

                      {selectedTask.proof_instructions && (
                        <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200">
                          <strong>Proof Instructions:</strong> {selectedTask.proof_instructions}
                        </div>
                      )}

                      <div className="space-y-2">
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          {isVideoTask
                            ? 'Select Proof Video from Device *'
                            : isBothTask
                            ? 'Select Screenshot Image or Video Proof from Device *'
                            : 'Select Proof Screenshot Image from Device *'}
                        </label>
                        <label className="flex flex-col items-center justify-center gap-1.5 p-4 rounded-2xl border-2 border-dashed border-emerald-400/70 dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/20 hover:bg-emerald-50/80 dark:hover:bg-emerald-950/40 transition-colors cursor-pointer text-center">
                          <input
                            type="file"
                            accept={acceptAttr}
                            onChange={handleProofFileSelect}
                            className="hidden"
                          />
                          {isVideoTask ? (
                            <Video className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <ImageIcon className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
                          )}
                          <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                            {proofImageName
                              ? `Selected: ${proofImageName} (${(proofImageSize / 1024).toFixed(1)} KB)`
                              : isVideoTask
                              ? 'Tap to Choose Proof Video from Phone / Gallery'
                              : 'Tap to Choose Screenshot from Phone / Gallery'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {isVideoTask
                              ? 'Upload your screen recording or proof video directly from your device.'
                              : 'No image links required — select your screenshot directly from your device.'}
                          </div>
                        </label>

                        {proofImageDataUrl && (
                          <div className="p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2">
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex items-center gap-2.5 min-w-0">
                                {!isSelectedVideo && (
                                  <img
                                    src={proofImageDataUrl}
                                    alt="Selected Proof Preview"
                                    className="w-12 h-12 rounded-xl object-cover border border-slate-300 dark:border-slate-600 shrink-0"
                                  />
                                )}
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                                    {proofImageName}
                                  </div>
                                  <div className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                                    {(proofImageSize / 1024).toFixed(1)} KB · {isSelectedVideo ? 'Video Proof Ready' : 'Screenshot Ready'}
                                  </div>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setProofImageDataUrl(null);
                                  setProofImageName('');
                                  setProofImageMime('');
                                  setProofImageSize(0);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[11px] font-bold cursor-pointer shrink-0"
                              >
                                Remove
                              </button>
                            </div>
                            {isSelectedVideo && (
                              <video
                                src={proofImageDataUrl}
                                controls
                                preload="metadata"
                                className="w-full max-h-48 rounded-xl bg-black border border-slate-700"
                              />
                            )}
                          </div>
                        )}
                      </div>
                    </>
                  );
                })()}

                <textarea
                  value={proofNotes}
                  onChange={(e) => setProofNotes(e.target.value)}
                  placeholder="Optional note (e.g. your registered username or reference details)..."
                  rows={2}
                  className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                />

                <button
                  onClick={() => handleSubmitManualProof(selectedTask)}
                  disabled={submittingTask || isRestrictedDuplicate || !proofImageDataUrl}
                  className="w-full py-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-bold text-xs sm:text-sm shadow-md flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  {submittingTask
                    ? 'Uploading Proof to Verification System...'
                    : `Submit Proof for ${formatPaise(selectedTask.reward_paise)}`}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 2: FREE LUCKY SPIN WHEEL
         ==================================================================== */}
      {spinModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 text-center shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="text-left">
                <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white">
                  Free Lucky Spin Wheel
                </h3>
                <p className="text-[11px] text-slate-500">
                  100% Free Daily Spins · Limit: {config?.dailySpinLimit || 2}/day ({config?.weeklySpinLimit || 14}/week)
                </p>
              </div>
              <button
                onClick={() => setSpinModalOpen(false)}
                className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative mx-auto w-52 h-52 flex items-center justify-center">
              <div className="absolute -top-2 z-20 w-4 h-6 bg-amber-400 rounded-b-full shadow-md" />
              <div
                style={{
                  transform: `rotate(${wheelRotation}deg)`,
                  transition: spinning ? 'transform 2.4s cubic-bezier(0.16, 1, 0.3, 1)' : 'none',
                }}
                className="w-48 h-48 rounded-full border-8 border-purple-600 shadow-xl bg-gradient-to-tr from-emerald-500 via-purple-600 to-amber-500 flex items-center justify-center relative overflow-hidden"
              >
                <div className="grid grid-cols-2 gap-1.5 p-3 text-white font-mono font-bold text-xs">
                  {(rewards.spinSlices || []).map((s: any) => (
                    <div key={s.id} className="px-2 py-1 rounded-lg bg-black/30 backdrop-blur-xs">
                      {formatPaise(s.reward_paise)}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {lastSpinWin && (
              <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 text-emerald-800 dark:text-emerald-200 font-bold text-xs">
                You Won: {lastSpinWin.label} (+{formatPaise(lastSpinWin.reward_paise)})!
              </div>
            )}

            <button
              onClick={handleSpinWheel}
              disabled={spinning || isRestrictedDuplicate}
              className="w-full py-3 rounded-2xl bg-gradient-to-r from-purple-600 via-indigo-600 to-pink-600 text-white font-bold text-xs sm:text-sm shadow-lg disabled:opacity-50 cursor-pointer"
            >
              {spinning ? 'Spinning Wheel...' : 'Spin Free Now'}
            </button>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 3: FREE GOLDEN SCRATCH CARD
         ==================================================================== */}
      {scratchModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 text-center shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="text-left">
                <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white">
                  Free Golden Scratch Card
                </h3>
                <p className="text-[11px] text-slate-500">
                  100% Free Instant Reveal · Limit: {config?.dailyScratchLimit || 2}/day ({config?.weeklyScratchLimit || 14}/week)
                </p>
              </div>
              <button
                onClick={() => setScratchModalOpen(false)}
                className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              onClick={() => !scratchRevealed && !isRestrictedDuplicate && handleScratchCard()}
              className={`h-44 rounded-3xl flex flex-col items-center justify-center p-5 transition-all cursor-pointer select-none ${
                scratchRevealed
                  ? 'bg-gradient-to-br from-emerald-500 via-teal-600 to-indigo-700 text-white'
                  : 'bg-gradient-to-br from-amber-300 via-yellow-400 to-orange-500 text-slate-950 shadow-inner'
              }`}
            >
              {scratchRevealed && lastScratchWin ? (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-emerald-200">{lastScratchWin.tierName}</div>
                  <div className="font-mono text-3xl font-extrabold tabular-nums">
                    +{formatPaise(lastScratchWin.rewardPaise)}
                  </div>
                  <div className="text-xs text-emerald-100">Added to Available Balance!</div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <Sparkles className="w-9 h-9 mx-auto text-slate-900" />
                  <div className="font-display font-extrabold text-base">
                    {scratchLoading ? 'Revealing Card...' : 'Tap to Scratch & Reveal Free Reward!'}
                  </div>
                  <div className="text-xs font-medium opacity-80">
                    Guaranteed instant cash reward
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 4: UPI / BANK IMPS WITHDRAWAL DRAWER
         ==================================================================== */}
      {withdrawModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white">
                Withdraw to UPI or Bank
              </h3>
              <button
                onClick={() => setWithdrawModalOpen(false)}
                className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleRequestWithdrawal} className="space-y-3.5">
              {/* 80% Task-Earning Rule Breakdown Inside Withdrawal Modal */}
              <div
                className={`p-3.5 rounded-2xl border text-xs space-y-2.5 ${
                  isWithdrawalTaskRatioEligible
                    ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800 text-emerald-950 dark:text-emerald-100'
                    : 'bg-rose-50 dark:bg-rose-950/35 border-rose-300 dark:border-rose-800 text-rose-950 dark:text-rose-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">
                    {isWithdrawalTaskRatioEligible
                      ? `✅ ${minTaskPercentRequired}% Task-Earning Rule Satisfied`
                      : `${minTaskPercentRequired}% Task-Earning Rule Required`}
                  </span>
                  <span className="font-mono font-extrabold tabular-nums">
                    {taskEarningPercent.toFixed(1)}% / {minTaskPercentRequired}%
                  </span>
                </div>

                {/* Progress Bar */}
                <div className="relative h-2.5 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden flex">
                  <div
                    style={{ width: `${Math.min(100, Math.max(0, taskEarningPercent))}%` }}
                    className="h-full bg-emerald-500"
                  />
                  <div
                    style={{ width: `${Math.min(100 - Math.min(100, Math.max(0, taskEarningPercent)), Math.max(0, bonusEarningPercent))}%` }}
                    className="h-full bg-amber-400"
                  />
                  <div
                    style={{ left: `${minTaskPercentRequired}%` }}
                    className="absolute top-0 bottom-0 w-0.5 bg-slate-900 dark:bg-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums">
                  <div>
                    Tasks: <strong>{formatPaise(taskEarnedPaise)}</strong> ({taskEarningPercent.toFixed(1)}%)
                  </div>
                  <div className="text-right">
                    Bonus/Ref: <strong>{formatPaise(nonTaskEarnedPaise)}</strong> ({bonusEarningPercent.toFixed(1)}%)
                  </div>
                </div>

                {!isWithdrawalTaskRatioEligible && (
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-rose-200/80 dark:border-rose-800/70">
                    <span className="text-[11px] leading-snug">
                      {additionalTaskPaiseNeeded > 0
                        ? `Earn ${formatPaise(additionalTaskPaiseNeeded)} more from approved tasks to unlock.`
                        : 'Complete at least 1 approved task first.'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setWithdrawModalOpen(false);
                        onSelectTab('tasks');
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white font-bold text-[11px] shrink-0 cursor-pointer"
                    >
                      Go to Tasks
                    </button>
                  </div>
                )}
              </div>

              {/* Minimum 2 Successful Referrals Rule Notice Inside Withdrawal Modal */}
              <div
                className={`p-3 rounded-2xl border text-xs space-y-1 ${
                  isWithdrawalReferralEligible
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                    : 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                }`}
              >
                <div className="font-bold">
                  {isWithdrawalReferralEligible
                    ? '✅ Referral Requirement Satisfied'
                    : 'You need at least 2 successful referrals to withdraw your money.'}
                </div>
                <div className="font-mono text-[11px] tabular-nums">
                  Current Successful Referrals: <strong>{qualifiedReferralsCount}</strong> /{' '}
                  <strong>{minReferralsRequiredForWithdrawal}</strong> · Remaining Required:{' '}
                  <strong>{remainingReferralsForWithdrawal}</strong>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Amount in Rupees (Min: {formatPaise(config?.minWithdrawalPaise || 5000)} · Available:{' '}
                  {formatPaise(wallet?.available_paise)})
                </label>
                <input
                  type="number"
                  min={Math.round((config?.minWithdrawalPaise || 5000) / 100)}
                  step="1"
                  value={withdrawRupeesInput}
                  onChange={(e) => setWithdrawRupeesInput(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-base font-bold"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPayoutMethod('UPI_ID')}
                  className={`py-2 rounded-xl font-semibold text-xs border cursor-pointer ${
                    payoutMethod === 'UPI_ID'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Instant UPI ID
                </button>
                <button
                  type="button"
                  onClick={() => setPayoutMethod('BANK_IMPS')}
                  className={`py-2 rounded-xl font-semibold text-xs border cursor-pointer ${
                    payoutMethod === 'BANK_IMPS'
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  Bank IMPS Transfer
                </button>
              </div>

              {payoutMethod === 'UPI_ID' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Verified UPI ID
                  </label>
                  <input
                    type="text"
                    value={upiVpa}
                    onChange={(e) => setUpiVpa(e.target.value)}
                    placeholder="yourname@okaxis"
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-xs"
                  />
                </div>
              ) : (
                <div className="space-y-2">
                  <input
                    type="text"
                    value={bankHolder}
                    onChange={(e) => setBankHolder(e.target.value)}
                    placeholder="Account Holder Name"
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
                  />
                  <input
                    type="text"
                    value={bankAccount}
                    onChange={(e) => setBankAccount(e.target.value)}
                    placeholder="Bank Account Number"
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-xs"
                  />
                  <input
                    type="text"
                    value={bankIfsc}
                    onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                    placeholder="IFSC Code (e.g. HDFC0001234)"
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-xs uppercase"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={!canSubmitWithdrawal}
                className={`w-full h-12 rounded-2xl font-bold text-xs sm:text-sm transition-all ${
                  canSubmitWithdrawal
                    ? 'bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-lg cursor-pointer'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                }`}
              >
                {!isWithdrawalTaskRatioEligible
                  ? `Locked · Reach ${minTaskPercentRequired}% Task Earnings First`
                  : !isWithdrawalReferralEligible
                  ? `Locked · Need ${remainingReferralsForWithdrawal} More Referral${remainingReferralsForWithdrawal === 1 ? '' : 's'}`
                  : 'Submit Withdrawal Request'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* FULLSCREEN STEP DEMO SCREENSHOT LIGHTBOX */}
      {previewStepImageUrl && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewStepImageUrl(null)}
        >
          <div
            className="relative max-w-2xl w-full max-h-[88vh] flex flex-col items-center gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPreviewStepImageUrl(null)}
              className="self-end p-2 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              aria-label="Close image preview"
            >
              <X className="w-5 h-5" />
            </button>
            <img
              src={previewStepImageUrl}
              alt="Task step demo screenshot enlarged"
              className="max-h-[78vh] w-auto max-w-full object-contain rounded-2xl border border-white/15 shadow-2xl bg-slate-900"
            />
          </div>
        </div>
      )}

      {/* ====================================================================
          COMPACT 5-TAB MOBILE BOTTOM NAVIGATION BAR
         ==================================================================== */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border-t border-slate-200/80 dark:border-slate-800">
        <div className="max-w-lg mx-auto grid grid-cols-5 items-center h-14 px-1.5">
          {[
            { id: 'home', label: 'Home', icon: Home },
            { id: 'tasks', label: 'Tasks', icon: CheckSquare },
            { id: 'refer', label: 'Refer', icon: Users },
            { id: 'wallet', label: 'Wallet', icon: Wallet },
            { id: 'profile', label: 'Profile', icon: User },
          ].map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onSelectTab(item.id as MiniAppTab)}
                className={`h-12 flex flex-col items-center justify-center rounded-xl transition-colors cursor-pointer ${
                  isActive
                    ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'stroke-[2.5px]' : 'stroke-[1.75px]'}`} />
                <span className="text-[10px] tracking-tight mt-0.5 whitespace-nowrap shrink-0">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
