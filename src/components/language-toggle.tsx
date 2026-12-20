// Header language switch: বাংলা | English | both. Remembered on the phone and, when logged in, on the account.
import { useQueryClient } from '@tanstack/react-query';
import { useI18n } from '@/i18n/i18n';
import { useMe } from '@/app/session';
import { usePrefs, type UiLanguage } from '@/app/stores';
import { supabase } from '@/lib/supabase';
import { haptic } from '@/lib/device';

const OPTIONS: Array<{ value: UiLanguage; short: string; name: string }> = [
  { value: 'bn', short: 'বাং', name: 'বাংলা' },
  { value: 'en', short: 'EN', name: 'English' },
  { value: 'bn_en', short: 'বাং+EN', name: 'বাংলা + English' },
];

export function LanguageToggle({ className }: { className?: string }) {
  const { mode, s } = useI18n();
  const setPrefs = usePrefs((st) => st.set);
  const { data: me } = useMe();
  const qc = useQueryClient();
  const choose = (lang: UiLanguage) => {
    haptic.tap();
    setPrefs({ lang });
    const id = me?.profile?.id;
    if (id) void supabase.from('user_profiles').update({ ui_language: lang }).eq('id', id).then(() => qc.invalidateQueries({ queryKey: ['me'] }), () => {});
  };
  return (
    <div className={`lang ${className ?? ''}`} role="group" aria-label={s('language')} data-i={OPTIONS.findIndex((o) => o.value === mode)}>
      <span className="lang-thumb" aria-hidden />
      {OPTIONS.map((o) => <button key={o.value} type="button" aria-pressed={mode === o.value} aria-label={o.name} onClick={() => choose(o.value)}>{o.short}</button>)}
    </div>
  );
}
