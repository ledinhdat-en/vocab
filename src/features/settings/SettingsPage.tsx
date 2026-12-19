import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  User,
  RefreshCw,
  Palette,
  Dumbbell,
  Volume2,
  Sparkles,
  Shield,
  Info,
  Download,
  Trash2,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import { PageContainer } from '@/components/layout/PageContainer';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Select } from '@/components/ui/Input';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { useAppStore } from '@/stores/app.store';
import { useUIStore } from '@/stores/ui.store';
import { APP_CONFIG } from '@/app/app-config';
import { PRACTICE_MODES } from '@/core/domain/practice';
import type { AIProviderType, ThemePreference, TimerPreset } from '@/core/domain/settings';
import { usernameToEmail } from '@/core/utils/normalize';
import { formatDateTime } from '@/core/utils/date';
import { getErrorMessage } from '@/core/utils/errors';
import { AudioEngine } from '@/features/practice/AudioEngine';
import { aiService } from '@/infrastructure/ai/AIService';
import { EdgeFunctionPoolAdapter } from '@/infrastructure/ai/EdgeFunctionPoolAdapter';
import { EDITABLE_PROMPT_TASKS } from '@/infrastructure/ai/prompts';
import { SystemPromptEditor } from '@/features/ai-studio/SystemPromptEditor';
import { useI18n } from '@/core/i18n/useI18n';
import {
  downloadTextFile,
  exportItemsToCsv,
  exportItemsToTsv,
} from '@/core/services/ExportService';

type SettingsSection =
  | 'account'
  | 'sync'
  | 'appearance'
  | 'practice'
  | 'audio'
  | 'ai'
  | 'privacy'
  | 'about';

const SECTION_IDS: { id: SettingsSection; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'account', icon: User },
  { id: 'sync', icon: RefreshCw },
  { id: 'appearance', icon: Palette },
  { id: 'practice', icon: Dumbbell },
  { id: 'audio', icon: Volume2 },
  { id: 'ai', icon: Sparkles },
  { id: 'privacy', icon: Shield },
  { id: 'about', icon: Info },
];

export function SettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initial = (searchParams.get('tab') as SettingsSection) || 'account';
  const [active, setActive] = useState<SettingsSection>(
    SECTION_IDS.some((s) => s.id === initial) ? initial : 'account'
  );

  useEffect(() => {
    const tab = searchParams.get('tab') as SettingsSection | null;
    if (tab && SECTION_IDS.some((s) => s.id === tab)) setActive(tab);
  }, [searchParams]);

  const selectSection = (id: SettingsSection) => {
    setActive(id);
    setSearchParams({ tab: id });
  };

  const { lang, t } = useI18n();

  const user = useAppStore((s) => s.user);
  const getUsername = useAppStore((s) => s.getUsername);
  const signIn = useAppStore((s) => s.signIn);
  const signUp = useAppStore((s) => s.signUp);
  const signOut = useAppStore((s) => s.signOut);

  const syncState = useAppStore((s) => s.syncState);
  const isOnline = useAppStore((s) => s.isOnline);
  const triggerSync = useAppStore((s) => s.triggerSync);
  const retrySync = useAppStore((s) => s.retrySync);

  const settings = useAppStore((s) => s.settings);
  const updateSetting = useAppStore((s) => s.updateSetting);

  const aiProvider = useAppStore((s) => s.aiProvider);
  const geminiModel = useAppStore((s) => s.geminiModel);
  const deepInfraModel = useAppStore((s) => s.deepInfraModel);
  const sessionGeminiKey = useAppStore((s) => s.sessionGeminiKey);
  const sessionDeepInfraKey = useAppStore((s) => s.sessionDeepInfraKey);
  const setAIPrefs = useAppStore((s) => s.setAIPrefs);
  const setSessionApiKey = useAppStore((s) => s.setSessionApiKey);
  const clearSessionApiKeys = useAppStore((s) => s.clearSessionApiKeys);
  const legacyKeysDetected = useAppStore((s) => s.legacyKeysDetected);
  const removeLegacyPlaintextKeys = useAppStore((s) => s.removeLegacyPlaintextKeys);
  const customSystemPrompts = useAppStore((s) => s.customSystemPrompts);
  const resetAllCustomSystemPrompts = useAppStore((s) => s.resetAllCustomSystemPrompts);
  const getAIRuntimeConfig = useAppStore((s) => s.getAIRuntimeConfig);

  const items = useAppStore((s) => s.items);
  const progressMap = useAppStore((s) => s.progressMap);
  const logs = useAppStore((s) => s.logs);
  const exportFullBackupJson = useAppStore((s) => s.exportFullBackupJson);
  const clearLocalData = useAppStore((s) => s.clearLocalData);
  const pushToast = useUIStore((s) => s.pushToast);

  const [authUser, setAuthUser] = useState('');
  const [authPass, setAuthPass] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [healthBusy, setHealthBusy] = useState(false);
  const [healthMsg, setHealthMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [donateKeyInput, setDonateKeyInput] = useState('');
  const [donateBusy, setDonateBusy] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  const handleAuth = async (mode: 'signin' | 'signup') => {
    const email = usernameToEmail(authUser);
    if (!email || authPass.length < 6) {
      pushToast(t.settings.passwordPlaceholder, 'warning');
      return;
    }
    setAuthBusy(true);
    try {
      if (mode === 'signup') await signUp(email, authPass, authUser.trim());
      else await signIn(email, authPass);
      setAuthPass('');
      pushToast(mode === 'signup' ? t.settings.signUp : t.settings.signIn, 'success');
    } catch (err) {
      pushToast(getErrorMessage(err), 'error');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleHealthCheck = async () => {
    setHealthBusy(true);
    setHealthMsg(null);
    try {
      const res = await aiService.checkHealth(getAIRuntimeConfig());
      setHealthMsg({ ok: res.ok, text: `${res.message} (${res.latencyMs}ms)` });
    } finally {
      setHealthBusy(false);
    }
  };

  const handleDonateKey = async () => {
    const raw = donateKeyInput.trim();
    if (!raw) return;
    setDonateBusy(true);
    try {
      const poolAdapter = new EdgeFunctionPoolAdapter(geminiModel);
      const res = await poolAdapter.donateKey(raw, getUsername() || 'anonymous');
      setDonateKeyInput('');
      pushToast(res.message, 'success');
    } catch (err) {
      pushToast(getErrorMessage(err), 'error');
    } finally {
      setDonateBusy(false);
    }
  };

  return (
    <PageContainer className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-6">
        <nav className="flex md:flex-col gap-1.5 md:gap-1 overflow-x-auto no-scrollbar md:overflow-visible -mx-3.5 px-3.5 md:mx-0 md:px-0 pb-1 md:pb-0">
          {SECTION_IDS.map(({ id, icon: Icon }) => (
            <button
              key={id}
              onClick={() => selectSection(id)}
              className={`flex items-center gap-2 h-9 px-3 rounded-full md:rounded-[9px] border md:border-transparent text-xs sm:text-sm font-medium transition-ui whitespace-nowrap text-left shrink-0 ${
                active === id
                  ? 'bg-primary-soft text-primary border-primary/30'
                  : 'bg-surface md:bg-transparent border-border text-text-secondary hover:text-text-primary hover:bg-surface-secondary'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{t.settings.sections[id]}</span>
            </button>
          ))}
        </nav>

        <div className="max-w-2xl space-y-5">
          {active === 'account' ? (
            <section className="bg-surface border border-border rounded-card p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold">{t.settings.accountTitle}</h2>
                <p className="text-xs text-text-secondary">{t.settings.accountDesc}</p>
              </div>
              {user ? (
                <div className="p-4 rounded-[10px] bg-surface-secondary border border-border flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-text-primary">@{getUsername()}</div>
                    <div className="text-xs text-text-secondary font-mono">{user.email}</div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await signOut();
                      pushToast(t.settings.signOut, 'info');
                    }}
                  >
                    {t.settings.signOut}
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Input
                      value={authUser}
                      onChange={(e) => setAuthUser(e.target.value)}
                      placeholder={t.settings.usernamePlaceholder}
                    />
                    <Input
                      type="password"
                      value={authPass}
                      onChange={(e) => setAuthPass(e.target.value)}
                      placeholder={t.settings.passwordPlaceholder}
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button variant="primary" disabled={authBusy} onClick={() => void handleAuth('signin')}>
                      {t.settings.signIn}
                    </Button>
                    <Button variant="secondary" disabled={authBusy} onClick={() => void handleAuth('signup')}>
                      {t.settings.signUp}
                    </Button>
                  </div>
                  <p className="text-[11px] text-text-secondary">{t.settings.realEmailHint}</p>
                </div>
              )}
            </section>
          ) : null}

          {active === 'sync' ? (
            <section className="bg-surface border border-border rounded-card p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold">{t.settings.syncTitle}</h2>
                  <p className="text-xs text-text-secondary">{t.settings.syncDesc}</p>
                </div>
                <Badge
                  tone={
                    syncState.status === 'synced'
                      ? 'success'
                      : syncState.status === 'error'
                        ? 'danger'
                        : syncState.status === 'pending'
                          ? 'warning'
                          : 'neutral'
                  }
                >
                  {t.sync[syncState.status]}
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-[9px] bg-surface-secondary">
                  <div className="text-text-secondary">{t.settings.network}</div>
                  <div className="font-semibold mt-0.5">
                    {isOnline ? t.settings.online : t.settings.offline}
                  </div>
                </div>
                <div className="p-3 rounded-[9px] bg-surface-secondary">
                  <div className="text-text-secondary">{t.settings.pendingQueue}</div>
                  <div className="font-mono font-semibold mt-0.5">{syncState.pendingCount}</div>
                </div>
              </div>

              <div className="text-xs text-text-secondary">
                {t.settings.lastSynced}:{' '}
                <span className="font-mono text-text-primary">
                  {syncState.lastSyncedAt ? formatDateTime(syncState.lastSyncedAt) : t.settings.neverSynced}
                </span>
              </div>

              {syncState.lastError ? (
                <div className="p-3 rounded-[9px] bg-danger-soft border border-danger/30 text-xs text-danger">
                  {syncState.lastError}
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  disabled={!user || syncState.status === 'syncing'}
                  onClick={async () => {
                    const res = await triggerSync(true);
                    if (res.ok) pushToast(t.sync.synced, 'success');
                    else pushToast(res.error || t.sync.error, 'error');
                  }}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {t.settings.syncNow}
                </Button>
                {syncState.failedCount > 0 ? (
                  <Button
                    variant="secondary"
                    onClick={async () => {
                      const res = await retrySync();
                      if (res.ok) pushToast(t.sync.synced, 'success');
                      else pushToast(res.error || t.sync.error, 'error');
                    }}
                  >
                    {t.settings.retryFailed} ({syncState.failedCount})
                  </Button>
                ) : null}
              </div>
            </section>
          ) : null}

          {active === 'appearance' ? (
            <section className="bg-surface border border-border rounded-card p-6 space-y-6">
              <div>
                <h2 className="text-base font-semibold">{t.settings.appearanceTitle}</h2>
                <p className="text-xs text-text-secondary">{t.settings.appearanceDesc}</p>
              </div>

              {/* Theme selector with distinct Deep Dark vs System */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-text-secondary">{t.settings.themeLabel}</div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'light', label: t.settings.themeLight, swatch: 'bg-[#F7F8FC] border-[#E5E7EF]' },
                      { id: 'system', label: t.settings.themeSystem, swatch: 'bg-[#0D111C] border-[#283144]' },
                      { id: 'dark', label: t.settings.themeDark, swatch: 'bg-[#05070C] border-[#1E2738]' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      onClick={() => updateSetting('theme', item.id as ThemePreference)}
                      className={`p-3 rounded-[10px] border text-sm font-medium transition-ui flex flex-col items-center gap-2 ${
                        settings.theme === item.id
                          ? 'bg-primary-soft border-primary text-primary'
                          : 'bg-surface border-border text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      <span className={`w-8 h-5 rounded border ${item.swatch}`} />
                      <span className="text-xs sm:text-sm">{item.label}</span>
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-text-secondary">{t.settings.themeHint}</p>
              </div>

              {/* Language selector */}
              <div className="space-y-2 pt-4 border-t border-border">
                <div className="text-xs font-medium text-text-secondary">{t.settings.languageLabel}</div>
                <div className="grid grid-cols-2 gap-2 max-w-sm">
                  {(
                    [
                      { id: 'vi', label: t.settings.langVi },
                      { id: 'en', label: t.settings.langEn },
                    ] as const
                  ).map((option) => (
                    <button
                      key={option.id}
                      onClick={() => updateSetting('language', option.id)}
                      className={`h-10 rounded-[10px] border text-sm font-medium transition-ui ${
                        lang === option.id
                          ? 'bg-primary-soft border-primary text-primary'
                          : 'bg-surface border-border text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          ) : null}

          {active === 'practice' ? (
            <section className="bg-surface border border-border rounded-card p-6 space-y-4">
              <h2 className="text-base font-semibold">{t.settings.practiceTitle}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <label className="space-y-1.5">
                  <span className="text-xs text-text-secondary">{t.settings.dailyGoal}</span>
                  <Input
                    type="number"
                    min={5}
                    max={200}
                    value={settings.dailyGoal}
                    onChange={(e) => updateSetting('dailyGoal', Math.max(5, Math.min(200, Number(e.target.value) || 20)))}
                  />
                </label>
                <label className="space-y-1.5">
                  <span className="text-xs text-text-secondary">{t.settings.questionsPerSession}</span>
                  <Select
                    value={String(settings.questionsPerSession)}
                    onChange={(e) => updateSetting('questionsPerSession', Number(e.target.value))}
                  >
                    {[10, 15, 20, 30].map((n) => (
                      <option key={n} value={n}>
                        {n} {t.common.questions}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="space-y-1.5">
                  <span className="text-xs text-text-secondary">{t.settings.timerPreset}</span>
                  <Select
                    value={settings.timerPreset}
                    onChange={(e) => updateSetting('timerPreset', e.target.value as TimerPreset)}
                  >
                    <option value="relaxed">{t.settings.timerRelaxed}</option>
                    <option value="normal">{t.settings.timerNormal}</option>
                    <option value="fast">{t.settings.timerFast}</option>
                  </Select>
                </label>
                <label className="space-y-1.5">
                  <span className="text-xs text-text-secondary">{t.settings.defaultMode}</span>
                  <Select
                    value={settings.practiceMode}
                    onChange={(e) => updateSetting('practiceMode', e.target.value as typeof settings.practiceMode)}
                  >
                    <option value="adaptive">{t.settings.adaptiveMode}</option>
                    {PRACTICE_MODES.map((m) => (
                      <option key={m} value={m}>
                        {t.modes[m].label}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
            </section>
          ) : null}

          {active === 'audio' ? (
            <section className="bg-surface border border-border rounded-card p-6 space-y-4">
              <h2 className="text-base font-semibold">{t.settings.audioTitle}</h2>
              <div className="space-y-3 text-sm">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.autoPlayAudio}
                    onChange={(e) => updateSetting('autoPlayAudio', e.target.checked)}
                    className="rounded accent-primary"
                  />
                  <span>{t.settings.autoPlay}</span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.soundEffects}
                    onChange={(e) => updateSetting('soundEffects', e.target.checked)}
                    className="rounded accent-primary"
                  />
                  <span>{t.settings.soundEffects}</span>
                </label>
                <label className="block space-y-1.5 pt-2 max-w-xs">
                  <span className="text-xs text-text-secondary">
                    {t.settings.speechRate} ({settings.speechRate.toFixed(2)}×)
                  </span>
                  <input
                    type="range"
                    min={0.7}
                    max={1.2}
                    step={0.05}
                    value={settings.speechRate}
                    onChange={(e) => updateSetting('speechRate', Number(e.target.value))}
                    className="w-full accent-primary"
                  />
                </label>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => AudioEngine.speak('substantially mitigate climate change', false, settings.speechRate)}
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  {t.settings.testVoice}
                </Button>
              </div>
            </section>
          ) : null}

          {active === 'ai' ? (
            <div className="space-y-5">
              <section className="bg-surface border border-border rounded-card p-6 space-y-5">
                <div>
                  <h2 className="text-base font-semibold">{t.settings.aiTitle}</h2>
                  <p className="text-xs text-text-secondary">{t.settings.aiDesc}</p>
                </div>

                {(legacyKeysDetected.hasGeminiPrivateKey || legacyKeysDetected.hasDeepInfraKey) ? (
                  <div className="p-4 rounded-[10px] bg-warning-soft border border-warning/35 space-y-2 text-xs">
                    <div className="flex items-start gap-2 text-warning font-semibold">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{t.settings.legacyKeyTitle}</span>
                    </div>
                    <p className="text-text-primary/85 leading-relaxed">{t.settings.legacyKeyDesc}</p>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        removeLegacyPlaintextKeys();
                        pushToast(t.common.done, 'success');
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {t.settings.deleteOldKeys}
                    </Button>
                  </div>
                ) : null}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  {(
                    [
                      { id: 'pool_gemini', title: t.settings.providerPoolTitle, sub: t.settings.providerPoolSub },
                      { id: 'private_gemini', title: t.settings.providerGeminiTitle, sub: t.settings.providerGeminiSub },
                      { id: 'private_deepinfra', title: t.settings.providerDeepInfraTitle, sub: t.settings.providerDeepInfraSub },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      onClick={() => setAIPrefs({ provider: p.id as AIProviderType })}
                      className={`p-3 rounded-[10px] border text-left transition-ui ${
                        aiProvider === p.id
                          ? 'bg-primary-soft border-primary text-primary'
                          : 'bg-surface border-border text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      <div className="font-semibold">{p.title}</div>
                      <div className="text-[11px] opacity-80 mt-0.5">{p.sub}</div>
                    </button>
                  ))}
                </div>

                {aiProvider === 'pool_gemini' ? (
                  <div className="space-y-3">
                    <label className="block space-y-1.5 max-w-xs">
                      <span className="text-xs text-text-secondary">{t.settings.modelLabel}</span>
                      <Select value={geminiModel} onChange={(e) => setAIPrefs({ geminiModel: e.target.value })}>
                        {APP_CONFIG.geminiModels.map((m) => (
                          <option key={m} value={m}>{m}</option>
                        ))}
                      </Select>
                    </label>
                    {APP_CONFIG.features.communityKeyDonationEnabled ? (
                      <div className="p-3.5 rounded-[10px] bg-surface-secondary border border-border space-y-2">
                        <div className="text-xs font-semibold text-text-primary">{t.settings.donateTitle}</div>
                        <p className="text-[11px] text-text-secondary">{t.settings.donateDesc}</p>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <Input
                            type="password"
                            value={donateKeyInput}
                            onChange={(e) => setDonateKeyInput(e.target.value)}
                            placeholder={t.settings.donatePlaceholder}
                            className="flex-1 text-xs"
                          />
                          <Button
                            size="sm"
                            variant="success"
                            disabled={donateBusy}
                            onClick={() => void handleDonateKey()}
                          >
                            {donateBusy ? t.settings.donateBusy : t.settings.donateBtn}
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : aiProvider === 'private_gemini' ? (
                  <div className="space-y-3">
                    <Input
                      type="password"
                      value={sessionGeminiKey}
                      onChange={(e) => setSessionApiKey('gemini', e.target.value)}
                      placeholder="Gemini API Key"
                    />
                    <Input
                      value={geminiModel}
                      onChange={(e) => setAIPrefs({ geminiModel: e.target.value })}
                      className="font-mono"
                    />
                    {sessionGeminiKey ? (
                      <Button size="sm" variant="ghost" onClick={clearSessionApiKeys}>
                        {t.settings.clearSessionKey}
                      </Button>
                    ) : null}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <Input
                      type="password"
                      value={sessionDeepInfraKey}
                      onChange={(e) => setSessionApiKey('deepinfra', e.target.value)}
                      placeholder="DeepInfra API Key"
                    />
                    <Input
                      value={deepInfraModel}
                      onChange={(e) => setAIPrefs({ deepInfraModel: e.target.value })}
                      className="font-mono"
                    />
                    {sessionDeepInfraKey ? (
                      <Button size="sm" variant="ghost" onClick={clearSessionApiKeys}>
                        {t.settings.clearSessionKey}
                      </Button>
                    ) : null}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-border">
                  <Button size="sm" variant="secondary" disabled={healthBusy} onClick={() => void handleHealthCheck()}>
                    {healthBusy ? t.settings.checking : t.settings.healthCheck}
                  </Button>
                  {healthMsg ? (
                    <span className={`inline-flex items-center gap-1.5 text-xs ${healthMsg.ok ? 'text-success' : 'text-danger'}`}>
                      {healthMsg.ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                      {healthMsg.text}
                    </span>
                  ) : null}
                </div>
              </section>

              <section className="bg-surface border border-border rounded-card p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-semibold">{t.settings.customPromptsTitle}</h2>
                    <p className="text-xs text-text-secondary">{t.settings.customPromptsDesc}</p>
                  </div>
                  {Object.keys(customSystemPrompts).length > 0 ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        resetAllCustomSystemPrompts();
                        pushToast(t.common.done, 'info');
                      }}
                    >
                      {t.settings.resetAll}
                    </Button>
                  ) : null}
                </div>
                <div className="space-y-2">
                  {EDITABLE_PROMPT_TASKS.map((task) => (
                    <SystemPromptEditor key={task} task={task} compact={false} />
                  ))}
                </div>
              </section>
            </div>
          ) : null}

          {active === 'privacy' ? (
            <section className="bg-surface border border-border rounded-card p-6 space-y-5">
              <div>
                <h2 className="text-base font-semibold">{t.settings.privacyTitle}</h2>
                <p className="text-xs text-text-secondary">{t.settings.privacyDesc}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    downloadTextFile(
                      `lexiflow-backup-${new Date().toISOString().slice(0, 10)}.json`,
                      exportFullBackupJson(),
                      'application/json'
                    );
                    pushToast(t.common.done, 'success');
                  }}
                >
                  <Download className="w-3.5 h-3.5" /> JSON ({items.length} {t.common.words}, {logs.length} {t.common.turns})
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => downloadTextFile('lexiflow-vocabulary.csv', exportItemsToCsv(items, progressMap), 'text/csv')}
                >
                  CSV
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => downloadTextFile('lexiflow-flashcards.tsv', exportItemsToTsv(items), 'text/tab-separated-values')}
                >
                  TSV
                </Button>
              </div>

              <div className="pt-4 border-t border-border space-y-2">
                <h3 className="text-sm font-semibold text-danger">{t.settings.clearLocalTitle}</h3>
                <p className="text-xs text-text-secondary">{t.settings.clearLocalDesc}</p>
                <Button size="sm" variant="danger" onClick={() => setResetConfirmOpen(true)}>
                  <Trash2 className="w-3.5 h-3.5" />
                  {t.settings.clearLocalBtn}
                </Button>
              </div>
            </section>
          ) : null}

          {active === 'about' ? (
            <section className="bg-surface border border-border rounded-card p-6 space-y-3 text-sm">
              <h2 className="text-base font-semibold">{t.settings.aboutTitle}</h2>
              <p className="text-xs text-text-secondary leading-relaxed">{t.settings.aboutDesc}</p>
            </section>
          ) : null}
        </div>
      </div>

      <ConfirmDialog
        open={resetConfirmOpen}
        onOpenChange={setResetConfirmOpen}
        title={t.settings.clearConfirmTitle}
        description={t.settings.clearConfirmDesc}
        confirmLabel={t.settings.clearConfirmBtn}
        destructive
        onConfirm={async () => {
          await clearLocalData(true);
          pushToast(t.common.done, 'info');
        }}
      />
    </PageContainer>
  );
}
