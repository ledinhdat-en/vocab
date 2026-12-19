import { useAppStore } from '@/stores/app.store';
import { TRANSLATIONS, type AppLanguage } from './translations';

export function useI18n() {
  const language = useAppStore((s) => s.settings.language);
  const lang: AppLanguage = language === 'en' ? 'en' : 'vi';
  return {
    lang,
    t: TRANSLATIONS[lang],
  };
}
