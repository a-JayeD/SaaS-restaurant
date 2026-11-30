// S-ADM-11 / S-OWN-30 / S-WTR-14: profile, preferences, workspace switch, password change, logout.
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowsLeftRight, ChartBar, DownloadSimple, Gear, Hourglass, Key, QrCode, Receipt, SignOut, SpeakerHigh, UsersThree, Wrench,
} from '@phosphor-icons/react';
import { L, useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { accessibleWorkspaces, signOut, useActiveWorkspace, useMe } from '@/app/session';
import { usePrefs, useWorkspaceStore, type Lite, type Theme, type UiLanguage } from '@/app/stores';
import { Button, Card, ListRow, Page, SectionTitle, Segmented, Switch, TopBar } from '@/components/ui';
import { Avatar } from '@/components/domain';
import { displayPhone } from '@/lib/phone';
import { hasBanglaVoice, play, speak } from '@/lib/audio';
import { useInstallPrompt } from '@/lib/device';
import { supabase } from '@/lib/supabase';

export function PreferencesCard() {
  const prefs = usePrefs();
  const { mode, numerals } = useI18n();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const persist = async (patch: Record<string, unknown>) => {
    if (!me?.profile) return;
    await supabase.from('user_profiles').update(patch).eq('id', me.profile.id);
    void qc.invalidateQueries({ queryKey: ['me'] });
  };
  return (
    <Card>
      <p className="mb-2 font-semibold"><L k="language" /></p>
      <Segmented<UiLanguage> value={mode} onChange={(v) => { prefs.set({ lang: v }); void persist({ ui_language: v }); }}
        options={[{ value: 'bn', label: 'lang_bn' }, { value: 'bn_en', label: 'lang_bn_en' }, { value: 'en', label: 'lang_en' }]} />
      <p className="mb-2 mt-4 font-semibold"><L k="numerals" /></p>
      <Segmented<'latin' | 'bangla'> value={numerals} onChange={(v) => { prefs.set({ numerals: v }); void persist({ numeral_style: v }); }}
        options={[{ value: 'latin', label: 'numerals_latin' }, { value: 'bangla', label: 'numerals_bangla' }]} />
      <p className="mb-2 mt-4 font-semibold"><L k="theme" /></p>
      <Segmented<Theme> value={prefs.theme} onChange={(v) => { prefs.set({ theme: v }); void persist({ theme: v }); }}
        options={[{ value: 'system', label: 'theme_system' }, { value: 'light', label: 'theme_light' }, { value: 'dark', label: 'theme_dark' }]} />
      <p className="mb-2 mt-4 font-semibold"><L k="lite_mode" /></p>
      <Segmented<Lite> value={prefs.lite} onChange={(v) => { prefs.set({ lite: v }); void persist({ lite_mode: v }); }}
        options={[{ value: 'auto', label: 'lite_auto' }, { value: 'on', label: 'lite_on' }, { value: 'off', label: 'lite_off' }]} />
      <div className="mt-3 border-t border-line pt-2">
        <Switch label="sound" checked={prefs.sound} onChange={(v) => prefs.set({ sound: v })} />
        <Switch label="voice" checked={prefs.voice} onChange={(v) => { prefs.set({ voice: v }); void persist({ audio_assist: v }); }} />
        {prefs.voice && !hasBanglaVoice() && <p className="text-[13px] text-ink-2"><L k="voice_unavailable" /></p>}
        <Button variant="neutral" icon={SpeakerHigh} label="sound_test" onClick={() => { play('ready'); if (prefs.voice) speak('শব্দ চালু আছে', 'Sound is on'); }} />
      </div>
    </Card>
  );
}

export function MorePage() {
  const { data: me } = useMe();
  const ws = useActiveWorkspace();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const requirePick = useWorkspaceStore((s) => s.requirePick);
  const install = useInstallPrompt();
  const canSwitch = accessibleWorkspaces(me).length > 1;
  const isOwner = ws?.kind === 'restaurant' && ws.role === 'owner';
  const ownerLinks: Array<{ to: string; icon: typeof Gear; label: MessageKey }> = [
    { to: '/owner/staff', icon: UsersThree, label: 'nav_staff' },
    { to: '/owner/direct-sale/new', icon: Receipt, label: 'nav_direct_sale' },
    { to: '/owner/dues', icon: Hourglass, label: 'nav_dues' },
    { to: '/owner/bills/open', icon: Receipt, label: 'nav_open_bills' },
    { to: '/owner/corrections', icon: Wrench, label: 'nav_corrections' },
    { to: '/owner/sales', icon: ChartBar, label: 'nav_sales' },
    { to: '/owner/qr', icon: QrCode, label: 'nav_qr' },
    { to: '/owner/settings', icon: Gear, label: 'nav_settings' },
  ];
  return (
    <>
      <TopBar title="nav_more" />
      <Page>
        <Card className="flex items-center gap-4">
          <Avatar path={me?.profile?.avatar_path} name={me?.profile?.full_name ?? ''} size={56} />
          <div className="min-w-0">
            <p className="truncate text-[19px] font-bold">{me?.profile?.full_name}</p>
            <p className="text-ink-2">{displayPhone(me?.profile?.phone)}</p>
            {ws?.kind === 'restaurant' && <p className="text-[14px] text-ink-2">{ws.display_name_bn || ws.name} · <L k={`role_${ws.role}`} inline /></p>}
            {ws?.kind === 'admin' && <p className="text-[14px] text-ink-2"><L k="role_admin" inline /></p>}
          </div>
        </Card>
        {isOwner && (
          <>
            <SectionTitle k="more" />
            <Card className="py-1">
              {ownerLinks.map((l) => (
                <ListRow key={l.to} leading={<l.icon size={24} className="text-brand" aria-hidden />} title={<L k={l.label} inline />} onClick={() => navigate(l.to)} />
              ))}
            </Card>
          </>
        )}
        <SectionTitle k="prefs_title" />
        <PreferencesCard />
        <SectionTitle k="profile" />
        <Card className="py-1">
          {canSwitch && <ListRow leading={<ArrowsLeftRight size={24} className="text-brand" aria-hidden />} title={<L k="workspace_switch" inline />}
            onClick={() => { requirePick(true); qc.removeQueries({ queryKey: ['r'] }); navigate('/workspace'); }} />}
          <ListRow leading={<Key size={24} className="text-brand" aria-hidden />} title={<L k="change_password" inline />} onClick={() => navigate('/change-password')} />
          {install.available && <ListRow leading={<DownloadSimple size={24} className="text-brand" aria-hidden />} title={<L k="install_app" inline />} onClick={() => void install.install()} />}
        </Card>
        <Button className="mt-6" variant="danger" size="lg" block icon={SignOut} label="logout"
          onClick={async () => { await signOut(); navigate('/login', { replace: true }); }} />
      </Page>
    </>
  );
}
