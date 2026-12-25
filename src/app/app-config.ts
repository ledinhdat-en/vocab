export const APP_CONFIG = {
  appName: 'LexiFlow',
  version: '2.0.0',
  supabaseUrl:
    import.meta.env.VITE_SUPABASE_URL || 'https://valrbxleolpewwaepsde.supabase.co',
  supabasePublishableKey:
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    'sb_publishable_NaHyhDfNZ0-PX_xASW1qDQ_Zz4Kr-dZ',
  geminiPoolUrl:
    import.meta.env.VITE_GEMINI_POOL_URL ||
    'https://valrbxleolpewwaepsde.supabase.co/functions/v1/gemini-pool',
  youtubeTranscriptUrl:
    import.meta.env.VITE_YOUTUBE_TRANSCRIPT_URL ||
    `${String(import.meta.env.VITE_SUPABASE_URL || 'https://valrbxleolpewwaepsde.supabase.co').replace(/\/+$/, '')}/functions/v1/youtube-transcript`,
  deepInfraUrl: 'https://api.deepinfra.com/v1/openai/chat/completions',
  deepInfraDefaultModel: 'deepseek-ai/DeepSeek-V4-Flash',
  geminiDefaultModel: 'gemini-3.8-flash',
  geminiModels: ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'],
  dbName: 'lexiflow_v2',
  dbVersion: 1,
  legacyDbName: 'LexiFlowDB_v2',
  legacyStorageKeys: {
    settings: 'lexiflow_settings_v2',
    activeSession: 'lexiflow_active_session_v2',
    syncQueue: 'lexiflow_sync_queue_v2',
    aiProvider: 'lexiflow_ai_provider_v2',
    deepInfraKey: 'lexiflow_deepinfra_key_v2',
    deepInfraModel: 'lexiflow_deepinfra_model_v2',
    geminiPrivateKey: 'lexiflow_gemini_private_key_v2',
    geminiModel: 'lexiflow_gemini_model_v2',
  },
  storageKeys: {
    settings: 'lexiflow_v2_settings',
    deviceId: 'lexiflow_v2_device_id',
    aiPrefs: 'lexiflow_v2_ai_prefs',
    customPrompts: 'lexiflow_v2_custom_prompts',
    migrationVersion: 'lexiflow_v2_migration_version',
  },
  features: {
    communityKeyDonationEnabled: true,
  },
  aiLimits: {
    maxPassageChars: 12000,
    wordListBatchSize: 12,
    minActionGapMs: 900,
    requestTimeoutMs: 45000,
    requestVideoTimeoutMs: 120000,
    cacheMaxEntries: 40,
  },
} as const;
