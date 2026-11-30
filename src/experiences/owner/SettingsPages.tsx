// S-OWN-26…29: restaurant settings, approval PIN & policy, customization presets, branding; data export.
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Camera, DownloadSimple, Palette, Plus, ShieldCheck, SlidersHorizontal, Trash, Info } from '@phosphor-icons/react';
import { L, useI18n } from '@/i18n/i18n';
import { useRestaurant } from '@/app/session';
import { qk, useRestaurantRow, useSettings } from '@/modules/api';
import { supabase } from '@/lib/supabase';
import { rpc } from '@/lib/rpc';
import { toAppError } from '@/lib/errors';
import { prepareBrandImage } from '@/lib/images';
import { publicImageUrl, removePublic, uploadPublic } from '@/lib/storage';
import { downloadBlob } from '@/lib/qr';
import { addDays } from '@/lib/time';
import {
  BottomActionBar, Button, Card, Field, ListRow, LoadingList, Page, PinPad, SectionTitle, Segmented, Spinner, Switch, TextInput, TopBar, ErrorState,
} from '@/components/ui';
import { toast } from '@/components/toast';
import type { Customization, Settings } from '@/types/domain';
import { PreferencesCard } from '@/experiences/shared/MorePage';

function useSaveSettings() {
  const r = useRestaurant();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const save = async (patch: Partial<Settings>) => {
    setBusy(true);
    try {
      const { error } = await supabase.from('restaurant_settings').update(patch).eq('restaurant_id', r.id);
      if (error) throw toAppError(error);
      toast.success('saved');
      void qc.invalidateQueries({ queryKey: qk.settings(r.id) });
      void qc.invalidateQueries({ queryKey: ['me'] });
      return true;
    } catch (e) {
      toast.error(e);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { save, busy };
}

export function SettingsPage() {
  const r = useRestaurant();
  const navigate = useNavigate();
  const { data, isLoading, error, refetch } = useSettings(r.id);
  const row = useRestaurantRow(r.id);
  const { save, busy } = useSaveSettings();
  const [f, setF] = useState<Partial<Settings>>({});
  const [exporting, setExporting] = useState(false);
  useEffect(() => {
    if (data) setF({
      default_ui_language: data.default_ui_language, numeral_style: data.numeral_style, business_day_start_hour: data.business_day_start_hour,
      vat_percent: data.vat_percent, service_charge_percent: data.service_charge_percent, kitchen_late_minutes: data.kitchen_late_minutes,
      show_unavailable_on_public_menu: data.show_unavailable_on_public_menu, receipt_footer_bn: data.receipt_footer_bn, receipt_footer_en: data.receipt_footer_en,
    });
  }, [data]);
  const num = (v: unknown) => Number(v ?? 0);
  const valid = num(f.vat_percent) >= 0 && num(f.vat_percent) <= 30 && num(f.service_charge_percent) >= 0 && num(f.service_charge_percent) <= 30
    && num(f.business_day_start_hour) >= 0 && num(f.business_day_start_hour) <= 23 && num(f.kitchen_late_minutes) >= 5 && num(f.kitchen_late_minutes) <= 120;
  const exportData = async (days: number | null) => {
    setExporting(true);
    try {
      const to = r.current_business_date;
      const data = await rpc<unknown>('export_restaurant_data', { p_restaurant_id: r.id, p_from: days ? addDays(to, -days) : null, p_to: days ? to : null });
      downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `restaurant-os-export-${r.menu_code ?? r.id}-${to}.json`);
    } catch (e) {
      toast.error(e);
    } finally {
      setExporting(false);
    }
  };
  return (
    <>
      <TopBar title="settings_title" />
      <Page>
        <Card className="mb-4 py-1">
          <ListRow leading={<ShieldCheck size={24} className="text-brand" aria-hidden />} title={<L k="approval_pin" inline />} onClick={() => navigate('/owner/settings/pin')} />
          <ListRow leading={<SlidersHorizontal size={24} className="text-brand" aria-hidden />} title={<L k="presets" inline />} onClick={() => navigate('/owner/settings/presets')} />
          <ListRow leading={<Palette size={24} className="text-brand" aria-hidden />} title={<L k="branding" inline />} onClick={() => navigate('/owner/settings/branding')} />
        </Card>
        {isLoading ? <LoadingList /> : error ? <ErrorState error={error} onRetry={refetch} /> : (
          <Card>
            <p className="field-label"><L k="default_language" inline /></p>
            <Segmented value={(f.default_ui_language ?? 'bn_en') as 'bn' | 'en' | 'bn_en'} onChange={(v) => setF({ ...f, default_ui_language: v })}
              options={[{ value: 'bn', label: 'lang_bn' }, { value: 'bn_en', label: 'lang_bn_en' }, { value: 'en', label: 'lang_en' }]} />
            <p className="field-label mt-4"><L k="numerals" inline /></p>
            <Segmented value={(f.numeral_style ?? 'latin') as 'latin' | 'bangla'} onChange={(v) => setF({ ...f, numeral_style: v })}
              options={[{ value: 'latin', label: 'numerals_latin' }, { value: 'bangla', label: 'numerals_bangla' }]} />
            <div className="mt-4 grid grid-cols-2 gap-3">
              <Field label="business_day_start" hint="business_day_hint"><TextInput type="number" inputMode="numeric" min={0} max={23} value={String(f.business_day_start_hour ?? 4)} onChange={(e) => setF({ ...f, business_day_start_hour: Number(e.target.value) })} /></Field>
              <Field label="kitchen_late"><TextInput type="number" inputMode="numeric" min={5} max={120} value={String(f.kitchen_late_minutes ?? 15)} onChange={(e) => setF({ ...f, kitchen_late_minutes: Number(e.target.value) })} /></Field>
              <Field label="vat_percent" hint="zero_hidden"><TextInput type="number" inputMode="decimal" min={0} max={30} step="0.01" value={String(f.vat_percent ?? 0)} onChange={(e) => setF({ ...f, vat_percent: e.target.value })} /></Field>
              <Field label="service_charge_percent" hint="zero_hidden"><TextInput type="number" inputMode="decimal" min={0} max={30} step="0.01" value={String(f.service_charge_percent ?? 0)} onChange={(e) => setF({ ...f, service_charge_percent: e.target.value })} /></Field>
            </div>
            <Switch label="show_unavailable_public" checked={!!f.show_unavailable_on_public_menu} onChange={(v) => setF({ ...f, show_unavailable_on_public_menu: v })} />
            <Field label="receipt_footer_bn" optional><TextInput lang="bn" maxLength={200} value={f.receipt_footer_bn ?? ''} onChange={(e) => setF({ ...f, receipt_footer_bn: e.target.value || null })} /></Field>
            <Field label="receipt_footer_en" optional><TextInput lang="en" maxLength={200} value={f.receipt_footer_en ?? ''} onChange={(e) => setF({ ...f, receipt_footer_en: e.target.value || null })} /></Field>
          </Card>
        )}
        {row.data && (
          <Card className="mt-4">
            <p className="font-bold">{row.data.name}</p>
            <p className="text-[14px] text-ink-2">{row.data.address} · {row.data.contact_phone}</p>
            <p className="mt-2 flex items-center gap-2 text-[13px] text-ink-2"><Info size={16} aria-hidden /><L k="legal_info_admin" inline /></p>
          </Card>
        )}
        <SectionTitle k="data_export" />
        <Card>
          <p className="mb-3 text-ink-2"><L k="data_export_explain" /></p>
          <div className="flex flex-wrap gap-2">
            <Button variant="neutral" icon={DownloadSimple} label="this_month" loading={exporting} onClick={() => void exportData(31)} />
            <Button variant="neutral" icon={DownloadSimple} label="export_data" loading={exporting} onClick={() => void exportData(null)} />
          </div>
        </Card>
        <SectionTitle k="prefs_title" />
        <PreferencesCard />
      </Page>
      <BottomActionBar><Button size="lg" block label="save" loading={busy} disabled={!valid || !data} onClick={() => void save(f)} /></BottomActionBar>
    </>
  );
}

export function PinPage() {
  const r = useRestaurant();
  const qc = useQueryClient();
  const { dateTime } = useI18n();
  const settings = useSettings(r.id);
  const status = useQuery({ queryKey: ['r', r.id, 'pin-status'], queryFn: () => rpc<{ is_set: boolean; set_at: string | null; locked_until: string | null }>('get_approval_pin_status', { p_restaurant_id: r.id }) });
  const { save, busy: savingPolicy } = useSaveSettings();
  const [step, setStep] = useState<'idle' | 'first' | 'second'>('idle');
  const first = useRef('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { p } = useI18n();
  const onPin = async (pin: string) => {
    if (step === 'first') {
      first.current = pin;
      setErr(null);
      setStep('second');
      return;
    }
    if (pin !== first.current) {
      const m = p('password_mismatch');
      setErr(`${m.bn} · ${m.en}`);
      setStep('first');
      return;
    }
    setBusy(true);
    try {
      await rpc('set_approval_pin', { p_restaurant_id: r.id, p_pin: pin });
      toast.success('pin_saved');
      setStep('idle');
      void qc.invalidateQueries({ queryKey: ['r', r.id, 'pin-status'] });
    } catch (e) {
      toast.error(e);
      setStep('first');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <TopBar back="/owner/settings" title="approval_pin" />
      <Page>
        <Card className="mb-4 flex items-center gap-3">
          <ShieldCheck size={36} weight="fill" className={status.data?.is_set ? 'text-ok' : 'text-warn'} aria-hidden />
          <div>
            <p className="font-bold"><L k={status.data?.is_set ? 'pin_status_set' : 'pin_status_unset'} /></p>
            {status.data?.set_at && <p className="text-[13px] text-ink-2">{dateTime(status.data.set_at)}</p>}
          </div>
        </Card>
        {step === 'idle' ? (
          <Button size="lg" block label="set_pin" onClick={() => { setErr(null); setStep('first'); }} />
        ) : (
          <Card><PinPad key={step} title={step === 'first' ? 'pin_enter_new' : 'pin_enter_again'} onSubmit={(v) => void onPin(v)} error={err} busy={busy} /></Card>
        )}
        <SectionTitle k="correction_policy" />
        <Card>
          {settings.data && (
            <Segmented value={settings.data.served_correction_policy} onChange={(v) => void save({ served_correction_policy: v })}
              options={[{ value: 'owner_pin', label: 'policy_owner_pin' }, { value: 'reason_only', label: 'policy_reason_only' }]} />
          )}
          {savingPolicy && <Spinner className="mt-2" />}
        </Card>
      </Page>
    </>
  );
}

export function PresetsPage() {
  const r = useRestaurant();
  const { data, isLoading } = useSettings(r.id);
  const { save, busy } = useSaveSettings();
  const { s } = useI18n();
  const [list, setList] = useState<Customization[]>([]);
  useEffect(() => {
    if (data) setList(data.customization_presets);
  }, [data]);
  const update = (i: number, patch: Partial<Customization>) => setList((l) => l.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: -1 | 1) => setList((l) => {
    const n = [...l];
    const t = n[i + d];
    if (!t) return l;
    n[i + d] = n[i];
    n[i] = t;
    return n;
  });
  const valid = list.length <= 30 && list.every((p) => (p.bn.trim() || p.en.trim()) && p.key);
  return (
    <>
      <TopBar back="/owner/settings" title="presets" />
      <Page>
        {isLoading ? <LoadingList /> : (
          <div className="flex flex-col gap-2">
            {list.map((p, i) => (
              <Card key={p.key} className="flex items-center gap-2">
                <div className="grid flex-1 grid-cols-2 gap-2">
                  <TextInput lang="bn" value={p.bn} maxLength={30} onChange={(e) => update(i, { bn: e.target.value })} aria-label={s('lang_bn')} />
                  <TextInput lang="en" value={p.en} maxLength={30} onChange={(e) => update(i, { en: e.target.value })} aria-label={s('lang_en')} />
                </div>
                <div className="flex flex-col gap-1">
                  <Button variant="neutral" className="h-10 w-10 min-h-10 p-0" icon={ArrowUp} aria-label={s('move_up')} disabled={i === 0} onClick={() => move(i, -1)} />
                  <Button variant="neutral" className="h-10 w-10 min-h-10 p-0" icon={ArrowDown} aria-label={s('move_down')} disabled={i === list.length - 1} onClick={() => move(i, 1)} />
                </div>
                <Button variant="danger" className="h-12 w-12 p-0" icon={Trash} aria-label={s('remove')} onClick={() => setList((l) => l.filter((_, j) => j !== i))} />
              </Card>
            ))}
            <Button variant="ghost" icon={Plus} label="preset_add" disabled={list.length >= 30}
              onClick={() => setList((l) => [...l, { key: `c_${Date.now().toString(36)}`, bn: '', en: '' }])} />
          </div>
        )}
      </Page>
      <BottomActionBar><Button size="lg" block label="save" loading={busy} disabled={!valid} onClick={() => void save({ customization_presets: list.map((p) => ({ key: p.key, bn: p.bn.trim(), en: p.en.trim() })) })} /></BottomActionBar>
    </>
  );
}

export function BrandingPage() {
  const r = useRestaurant();
  const { data, isLoading } = useSettings(r.id);
  const { save, busy } = useSaveSettings();
  const [f, setF] = useState<Partial<Settings>>({});
  const [uploading, setUploading] = useState<'logo' | 'cover' | null>(null);
  const logoRef = useRef<HTMLInputElement>(null);
  const coverRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (data) setF({ display_name_bn: data.display_name_bn, display_name_en: data.display_name_en, tagline_bn: data.tagline_bn, tagline_en: data.tagline_en, logo_path: data.logo_path, cover_path: data.cover_path });
  }, [data]);
  const upload = async (kind: 'logo' | 'cover', file: File | undefined) => {
    if (!file) return;
    setUploading(kind);
    try {
      const img = await prepareBrandImage(file, kind);
      const path = await uploadPublic(`${r.id}/brand/${kind}-${img.hash}.${img.ext}`, img.blob);
      setF((x) => ({ ...x, [kind === 'logo' ? 'logo_path' : 'cover_path']: path }));
    } catch (e) {
      toast.error(e);
    } finally {
      setUploading(null);
    }
  };
  const onSave = async () => {
    const ok = await save(f);
    if (ok && data) void removePublic([data.logo_path !== f.logo_path ? data.logo_path : null, data.cover_path !== f.cover_path ? data.cover_path : null]);
  };
  return (
    <>
      <TopBar back="/owner/settings" title="branding" />
      <Page>
        {isLoading ? <LoadingList /> : (
          <>
            <Card className="mb-4">
              <p className="field-label"><L k="cover_photo" inline /></p>
              <div className="relative overflow-hidden rounded-2xl bg-surface-2" style={{ aspectRatio: '16 / 9' }}>
                {f.cover_path && <img src={publicImageUrl(f.cover_path)!} alt="" className="h-full w-full object-cover" />}
                {uploading === 'cover' && <div className="absolute inset-0 flex items-center justify-center bg-black/40"><Spinner className="text-white" /></div>}
              </div>
              <input ref={coverRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => void upload('cover', e.target.files?.[0])} />
              <div className="mt-2 flex gap-2">
                <Button variant="neutral" icon={Camera} label={f.cover_path ? 'change_photo' : 'add_photo'} onClick={() => coverRef.current?.click()} />
                {f.cover_path && <Button variant="danger" icon={Trash} label="remove_photo" onClick={() => setF({ ...f, cover_path: null })} />}
              </div>
              <p className="field-label mt-4"><L k="logo" inline /></p>
              <div className="flex items-center gap-3">
                <div className="relative h-20 w-20 overflow-hidden rounded-2xl bg-surface-2">
                  {f.logo_path && <img src={publicImageUrl(f.logo_path)!} alt="" className="h-full w-full object-cover" />}
                  {uploading === 'logo' && <div className="absolute inset-0 flex items-center justify-center bg-black/40"><Spinner className="text-white" /></div>}
                </div>
                <input ref={logoRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => void upload('logo', e.target.files?.[0])} />
                <Button variant="neutral" icon={Camera} label={f.logo_path ? 'change_photo' : 'add_photo'} onClick={() => logoRef.current?.click()} />
                {f.logo_path && <Button variant="danger" icon={Trash} label="remove_photo" onClick={() => setF({ ...f, logo_path: null })} />}
              </div>
            </Card>
            <Field label="display_name_bn" optional><TextInput lang="bn" maxLength={120} value={f.display_name_bn ?? ''} onChange={(e) => setF({ ...f, display_name_bn: e.target.value || null })} /></Field>
            <Field label="display_name_en" optional><TextInput lang="en" maxLength={120} value={f.display_name_en ?? ''} onChange={(e) => setF({ ...f, display_name_en: e.target.value || null })} /></Field>
            <Field label="tagline_bn" optional><TextInput lang="bn" maxLength={120} value={f.tagline_bn ?? ''} onChange={(e) => setF({ ...f, tagline_bn: e.target.value || null })} /></Field>
            <Field label="tagline_en" optional><TextInput lang="en" maxLength={120} value={f.tagline_en ?? ''} onChange={(e) => setF({ ...f, tagline_en: e.target.value || null })} /></Field>
          </>
        )}
      </Page>
      <BottomActionBar><Button size="lg" block label="save" loading={busy} disabled={!!uploading} onClick={() => void onSave()} /></BottomActionBar>
    </>
  );
}
