// S-ADM-03…07: create restaurant (Edge Function, atomic, link-existing safe), restaurant detail with tabs:
// info/edit, owners (reset password, add owner, change phone, deactivate), fees, status, activity.
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowCounterClockwise, Archive, CopySimple, Key, LinkSimple, Pause, PencilSimple, Plus, Prohibit, Storefront, UserPlus, CheckCircle } from '@phosphor-icons/react';
import { L, useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { callFunction, rpc } from '@/lib/rpc';
import { supabase } from '@/lib/supabase';
import { toAppError } from '@/lib/errors';
import { displayPhone, formatLocalInput, normalizeBdContact, normalizeBdMobile } from '@/lib/phone';
import { parseAmount } from '@/lib/money';
import { publicMenuUrl } from '@/lib/env';
import {
  BottomActionBar, Button, Card, ConfirmDialog, ErrorState, Field, ListRow, LoadingList, Money, MoneyInput, Page, PasswordInput, PhoneInput,
  Segmented, Sheet, SuccessCheck, TextInput, TopBar,
} from '@/components/ui';
import { toast } from '@/components/toast';
import { MethodLabel } from '@/components/domain';
import { actionLabel, FeeBadge, FeePaymentSheet, RestaurantStatusBadge } from './AdminPages';

function genPassword() {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const buf = new Uint8Array(10);
  crypto.getRandomValues(buf);
  return Array.from(buf).map((b) => alphabet[b % alphabet.length]).join('');
}

function CopyRow({ label, value }: { label: MessageKey; value: string }) {
  const { s } = useI18n();
  return (
    <div className="flex items-center justify-between gap-2 rounded-2xl bg-surface-2 p-3">
      <div className="min-w-0"><div className="text-[13px] text-ink-2"><L k={label} inline /></div><div className="select-all break-all text-[18px] font-bold">{value}</div></div>
      <Button variant="neutral" icon={CopySimple} aria-label={s('copy')} onClick={async () => { await navigator.clipboard.writeText(value); toast.success('copied'); }} />
    </div>
  );
}

export function RestaurantCreate() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const defaults = useQuery({
    queryKey: ['admin', 'system-settings'],
    queryFn: async () => Object.fromEntries(((await supabase.from('system_settings').select('key, value')).data ?? []).map((x: { key: string; value: unknown }) => [x.key, x.value])) as Record<string, unknown>,
  });
  const [f, setF] = useState({ name: '', ownerName: '', ownerPhone: '', contactPhone: '', address: '', password: '', monthlyFee: '', accountCreatedOn: new Date().toISOString().slice(0, 10), status: 'active' as 'active' | 'suspended' });
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<null | { restaurantId: string; menuCode: string; owner: { phone: string; linkedExisting: boolean }; temporaryPassword: string | null }>(null);
  useEffect(() => {
    if (defaults.data && !f.monthlyFee) setF((x) => ({ ...x, monthlyFee: String(defaults.data.default_monthly_fee ?? '') }));
  }, [defaults.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const ownerPhone = normalizeBdMobile(f.ownerPhone);
  const contact = normalizeBdContact(f.contactPhone || f.ownerPhone);
  const fee = parseAmount(f.monthlyFee || '0');
  const errors = {
    name: f.name.trim().length < 2, ownerName: f.ownerName.trim().length < 2, ownerPhone: !ownerPhone, contactPhone: !contact,
    address: f.address.trim().length < 5, password: !!f.password && f.password.length < 8, fee: fee === null,
  };
  const valid = !Object.values(errors).some(Boolean);
  const submit = async () => {
    setTouched(true);
    if (!valid) return;
    setBusy(true);
    try {
      const res = await callFunction<NonNullable<typeof done>>('admin-create-restaurant', {
        restaurant: { name: f.name.trim(), ownerName: f.ownerName.trim(), ownerPhone, contactPhone: contact, address: f.address.trim(), monthlyFee: fee, accountCreatedOn: f.accountCreatedOn, status: f.status },
        ownerPassword: f.password || null,
      });
      void qc.invalidateQueries({ queryKey: ['admin'] });
      setDone({ ...res, temporaryPassword: res.temporaryPassword ?? (res.owner.linkedExisting ? null : f.password || null) });
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  if (done) {
    return (
      <>
        <TopBar back="/admin/restaurants" title="adm_created_title" />
        <Page>
          <div className="mb-4 flex flex-col items-center text-center"><SuccessCheck size={96} /><h1 className="mt-2 text-[24px] font-bold"><L k="adm_created_title" /></h1><p className="text-[18px] font-semibold">{f.name}</p></div>
          <div className="flex flex-col gap-2">
            <CopyRow label="adm_owner_phone" value={displayPhone(done.owner.phone)} />
            {done.owner.linkedExisting ? <p className="rounded-2xl bg-info-tint p-3 text-info-ink"><L k="adm_linked_existing" /></p> : done.temporaryPassword && (
              <><CopyRow label="adm_temp_password" value={done.temporaryPassword} /><p className="rounded-2xl bg-warn-tint p-3 text-warn-ink"><L k="adm_credentials_once" /></p></>
            )}
            <CopyRow label="adm_menu_link" value={publicMenuUrl(done.menuCode)} />
          </div>
          <div className="mt-6 flex flex-col gap-2">
            <Button size="lg" block label="details" onClick={() => navigate(`/admin/restaurants/${done.restaurantId}`, { replace: true })} />
            <Button size="lg" block variant="neutral" icon={Plus} label="adm_new_restaurant" onClick={() => { setDone(null); setTouched(false); setF((x) => ({ ...x, name: '', ownerName: '', ownerPhone: '', contactPhone: '', address: '', password: '' })); }} />
          </div>
        </Page>
      </>
    );
  }
  const err = (k: keyof typeof errors, key: MessageKey = 'err_VALIDATION_FAILED') => (touched && errors[k] ? key : null);
  return (
    <>
      <TopBar back="/admin/restaurants" title="adm_new_restaurant" />
      <Page>
        <Field label="adm_restaurant_name" error={err('name')}><TextInput value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="adm_owner_name" error={err('ownerName')}><TextInput value={f.ownerName} maxLength={80} onChange={(e) => setF({ ...f, ownerName: e.target.value })} /></Field>
        <Field label="adm_owner_phone" error={err('ownerPhone', 'phone_invalid')}><PhoneInput value={f.ownerPhone} onChange={(v) => setF({ ...f, ownerPhone: v })} invalid={touched && errors.ownerPhone} /></Field>
        <Field label="adm_contact_phone" error={err('contactPhone', 'phone_invalid')}><TextInput inputMode="tel" placeholder="01XXXXXXXXX / 02XXXXXXX" value={f.contactPhone} onChange={(e) => setF({ ...f, contactPhone: e.target.value })} /></Field>
        <Field label="adm_location" error={err('address')}><TextInput value={f.address} maxLength={300} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
        <Field label="adm_initial_password" vars={{ n: 8 }} hint="password_min" error={err('password', 'password_min')}><PasswordInput value={f.password} onChange={(v) => setF({ ...f, password: v })} autoComplete="new-password" /></Field>
        <Button className="-mt-2 mb-4" variant="ghost" icon={Key} label="adm_generate_password" onClick={() => setF({ ...f, password: genPassword() })} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="adm_monthly_fee" error={err('fee')}><MoneyInput value={f.monthlyFee} onChange={(v) => setF({ ...f, monthlyFee: v })} /></Field>
          <Field label="adm_created_on"><TextInput type="date" value={f.accountCreatedOn} onChange={(e) => setF({ ...f, accountCreatedOn: e.target.value })} /></Field>
        </div>
        <p className="field-label"><L k="status" inline /></p>
        <Segmented value={f.status} onChange={(v) => setF({ ...f, status: v })} options={[{ value: 'active', label: 'restaurant_active' }, { value: 'suspended', label: 'restaurant_suspended' }]} />
      </Page>
      <BottomActionBar><Button size="lg" block icon={Storefront} label="adm_create" loading={busy} onClick={() => void submit()} /></BottomActionBar>
    </>
  );
}

type StatusData = {
  restaurant: { id: string; name: string; owner_name: string; owner_phone: string; contact_phone: string; address: string; menu_code: string; monthly_fee: number; account_created_on: string; status: string; status_reason: string | null; status_changed_at: string | null; timezone: string; created_at: string };
  staff: { owners: number; waiters: number; chefs: number; inactive: number };
  owners: Array<{ membership_id: string; user_id: string; full_name: string; phone: string; membership_status: string; profile_active: boolean; last_seen_at: string | null; must_change_password: boolean }>;
  tables: number; menu_items: number; open_sessions: number; last_activity_at: string | null;
  fees: Array<{ id: string; period_month: string; amount_due: number; amount_paid: number; status: string; paid_on: string | null; method: string | null; note: string | null }>;
  activity: Array<{ id: number; action: string; created_at: string; actor_name: string | null; metadata: Record<string, unknown> | null }>;
};

const STATUS_REASONS: MessageKey[] = ['adm_reason_fee', 'adm_reason_owner_request', 'adm_reason_closed', 'adm_reason_paid', 'rsn_other'];

export function RestaurantDetail() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const { digits, date, dateTime } = useI18n();
  const [tab, setTab] = useState<'info' | 'owners' | 'fees' | 'status' | 'activity'>('info');
  const q = useQuery({ queryKey: ['admin', 'restaurant', id], queryFn: () => rpc<StatusData>('admin_restaurant_status', { p_restaurant_id: id }) });
  const [edit, setEdit] = useState(false);
  const [form, setForm] = useState({ name: '', owner_name: '', owner_phone: '', contact_phone: '', address: '', monthly_fee: '', account_created_on: '' });
  const [statusAction, setStatusAction] = useState<'active' | 'suspended' | 'archived' | null>(null);
  const [resetFor, setResetFor] = useState<StatusData['owners'][number] | null>(null);
  const [temp, setTemp] = useState<string | null>(null);
  const [phoneFor, setPhoneFor] = useState<StatusData['owners'][number] | null>(null);
  const [newPhone, setNewPhone] = useState('');
  const [addOwner, setAddOwner] = useState(false);
  const [owner, setOwner] = useState({ name: '', phone: '', password: '' });
  const [ownerDone, setOwnerDone] = useState<{ password: string | null; linked: boolean } | null>(null);
  const [toggleFor, setToggleFor] = useState<StatusData['owners'][number] | null>(null);
  const [paying, setPaying] = useState<StatusData['fees'][number] | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['admin'] });
  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      refresh();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  if (q.isLoading) return <><TopBar back="/admin/restaurants" title="nav_restaurants" /><Page><LoadingList /></Page></>;
  if (q.error || !q.data) return <><TopBar back="/admin/restaurants" title="nav_restaurants" /><ErrorState error={q.error} onRetry={q.refetch} /></>;
  const d = q.data;
  const r = d.restaurant;
  const openEdit = () => {
    setForm({ name: r.name, owner_name: r.owner_name, owner_phone: formatLocalInput(r.owner_phone), contact_phone: r.contact_phone, address: r.address, monthly_fee: String(Number(r.monthly_fee)), account_created_on: r.account_created_on });
    setEdit(true);
  };
  const saveEdit = () => guard(async () => {
    const payload = {
      name: form.name.trim(), owner_name: form.owner_name.trim(), owner_phone: normalizeBdMobile(form.owner_phone), contact_phone: normalizeBdContact(form.contact_phone),
      address: form.address.trim(), monthly_fee: parseAmount(form.monthly_fee), account_created_on: form.account_created_on,
    };
    if (!payload.owner_phone || !payload.contact_phone || payload.monthly_fee === null) throw toAppError({ message: 'VALIDATION_FAILED' });
    const { error } = await supabase.from('restaurants').update(payload).eq('id', r.id);
    if (error) throw toAppError(error);
    toast.success('saved');
    setEdit(false);
  });
  const info = (k: MessageKey, v: React.ReactNode) => <div className="flex justify-between gap-3 border-b border-line py-2 last:border-0"><span className="text-ink-2"><L k={k} inline /></span><span className="text-right font-medium">{v}</span></div>;
  return (
    <>
      <TopBar back="/admin/restaurants" titleNode={r.name} right={<RestaurantStatusBadge status={r.status} />} />
      <Page wide>
        <div className="no-scrollbar mb-4 overflow-x-auto">
          <Segmented value={tab} onChange={setTab} options={[{ value: 'info', label: 'adm_tab_info' }, { value: 'owners', label: 'adm_tab_owners' }, { value: 'fees', label: 'adm_tab_fees' }, { value: 'status', label: 'adm_tab_status' }, { value: 'activity', label: 'adm_tab_activity' }]} />
        </div>
        {tab === 'info' && (
          <>
            <Card>
              {info('adm_restaurant_name', r.name)}
              {info('adm_owner_name', r.owner_name)}
              {info('adm_owner_phone', displayPhone(r.owner_phone))}
              {info('adm_contact_phone', r.contact_phone)}
              {info('adm_location', r.address)}
              {info('adm_monthly_fee', <Money value={r.monthly_fee} />)}
              {info('adm_created_on', date(r.account_created_on))}
              {info('adm_menu_link', <a className="text-brand" href={publicMenuUrl(r.menu_code)} target="_blank" rel="noopener noreferrer"><LinkSimple size={16} className="inline" aria-hidden /> /m/{r.menu_code}</a>)}
              <Button className="mt-3" variant="neutral" icon={PencilSimple} label="edit" onClick={openEdit} />
            </Card>
            <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
              <Card><div className="text-[13px] text-ink-2"><L k="adm_staff_count" inline /></div><div className="text-[22px] font-bold">{digits(String(d.staff.owners + d.staff.waiters + d.staff.chefs))}</div><div className="text-[12px] text-ink-2">{d.staff.owners} / {d.staff.waiters} / {d.staff.chefs}</div></Card>
              <Card><div className="text-[13px] text-ink-2"><L k="adm_tables_count" inline /></div><div className="text-[22px] font-bold">{digits(String(d.tables))}</div></Card>
              <Card><div className="text-[13px] text-ink-2"><L k="adm_items_count" inline /></div><div className="text-[22px] font-bold">{digits(String(d.menu_items))}</div></Card>
              <Card><div className="text-[13px] text-ink-2"><L k="adm_open_sessions" inline /></div><div className="text-[22px] font-bold">{digits(String(d.open_sessions))}</div></Card>
            </div>
            <p className="mt-3 text-[14px] text-ink-2"><L k="adm_last_activity" inline />: {d.last_activity_at ? dateTime(d.last_activity_at) : '—'}</p>
          </>
        )}
        {tab === 'owners' && (
          <>
            <Card className="py-1">
              {d.owners.map((o) => (
                <div key={o.membership_id} className="border-b border-line py-3 last:border-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div><p className="font-bold">{o.full_name}</p><p className="text-ink-2">{displayPhone(o.phone)}</p>
                      <p className="text-[13px] text-ink-2"><L k="adm_last_activity" inline />: {o.last_seen_at ? dateTime(o.last_seen_at) : '—'}</p></div>
                    <div className="flex gap-1">
                      {o.membership_status !== 'active' && <span className="badge bg-mute-tint text-mute-ink"><L k="inactive" inline /></span>}
                      {!o.profile_active && <span className="badge bg-bad-tint text-bad-ink"><L k="adm_deactivate_account" inline /></span>}
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button variant="neutral" icon={Key} label="adm_reset_password" onClick={() => { setTemp(null); setResetFor(o); }} />
                    <Button variant="neutral" icon={PencilSimple} label="adm_change_phone" onClick={() => { setNewPhone(formatLocalInput(o.phone)); setPhoneFor(o); }} />
                    <Button variant={o.profile_active ? 'danger' : 'success'} icon={o.profile_active ? Prohibit : CheckCircle} label={o.profile_active ? 'adm_deactivate_account' : 'adm_activate_account'} onClick={() => setToggleFor(o)} />
                  </div>
                </div>
              ))}
            </Card>
            <Button className="mt-3" variant="neutral" icon={UserPlus} label="adm_add_owner" onClick={() => { setOwner({ name: '', phone: '', password: '' }); setOwnerDone(null); setAddOwner(true); }} />
          </>
        )}
        {tab === 'fees' && (
          <Card className="py-1">
            {d.fees.length ? d.fees.map((f) => (
              <ListRow key={f.id} title={date(f.period_month)}
                subtitle={<><Money value={f.amount_paid} /> / <Money value={f.amount_due} />{f.paid_on ? ` · ${date(f.paid_on)}` : ''}{f.method ? <> · <MethodLabel method={f.method as never} /></> : null}{f.note ? ` · ${f.note}` : ''}</>}
                right={<span className="flex items-center gap-2"><FeeBadge status={f.status} />{(f.status === 'unpaid' || f.status === 'partially_paid') && <Button variant="neutral" className="min-h-11 px-3" label="adm_record_payment" inline onClick={() => setPaying(f)} />}</span>} />
            )) : <p className="py-3 text-ink-2"><L k="empty_list" inline /></p>}
          </Card>
        )}
        {tab === 'status' && (
          <Card>
            <div className="mb-3 flex items-center gap-2"><RestaurantStatusBadge status={r.status} />{r.status_reason && <span className="text-ink-2">{r.status_reason}</span>}</div>
            {r.status_changed_at && <p className="mb-3 text-[13px] text-ink-2">{dateTime(r.status_changed_at)}</p>}
            <div className="flex flex-col gap-2">
              {r.status !== 'active' && <Button size="lg" variant="success" icon={ArrowCounterClockwise} label="adm_restore" onClick={() => setStatusAction('active')} />}
              {r.status !== 'suspended' && <Button size="lg" variant="danger" icon={Pause} label="adm_suspend" onClick={() => setStatusAction('suspended')} />}
              {r.status !== 'archived' && <Button size="lg" variant="danger" icon={Archive} label="adm_archive" onClick={() => setStatusAction('archived')} />}
            </div>
          </Card>
        )}
        {tab === 'activity' && (
          <Card className="py-1">
            {d.activity.length ? d.activity.map((a) => (
              <ListRow key={a.id} title={<span className="capitalize">{actionLabel(a.action)}</span>} subtitle={<>{a.actor_name ?? 'system'} · {dateTime(a.created_at)}{a.metadata?.reason ? ` · ${String(a.metadata.reason)}` : ''}</>} />
            )) : <p className="py-3 text-ink-2"><L k="empty_list" inline /></p>}
          </Card>
        )}
      </Page>

      <Sheet open={edit} onClose={() => setEdit(false)} title="edit">
        <Field label="adm_restaurant_name"><TextInput value={form.name} maxLength={120} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="adm_owner_name"><TextInput value={form.owner_name} maxLength={80} onChange={(e) => setForm({ ...form, owner_name: e.target.value })} /></Field>
        <Field label="adm_owner_phone"><PhoneInput value={form.owner_phone} onChange={(v) => setForm({ ...form, owner_phone: v })} /></Field>
        <Field label="adm_contact_phone"><TextInput inputMode="tel" value={form.contact_phone} onChange={(e) => setForm({ ...form, contact_phone: e.target.value })} /></Field>
        <Field label="adm_location"><TextInput value={form.address} maxLength={300} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="adm_monthly_fee"><MoneyInput value={form.monthly_fee} onChange={(v) => setForm({ ...form, monthly_fee: v })} /></Field>
          <Field label="adm_created_on"><TextInput type="date" value={form.account_created_on} onChange={(e) => setForm({ ...form, account_created_on: e.target.value })} /></Field>
        </div>
        <Button size="lg" block label="save" loading={busy} onClick={() => void saveEdit()} />
      </Sheet>

      <ConfirmDialog open={!!statusAction} onClose={() => setStatusAction(null)} busy={busy} requireReason reasons={STATUS_REASONS}
        title={statusAction === 'active' ? 'adm_restore' : statusAction === 'suspended' ? 'adm_suspend' : 'adm_archive'} explain="adm_status_reason_hint"
        variant={statusAction === 'active' ? 'success' : 'danger'} confirmLabel="confirm"
        onConfirm={(reason) => void guard(async () => { await rpc('admin_set_restaurant_status', { p_restaurant_id: r.id, p_status: statusAction, p_reason: reason }); toast.success('saved'); setStatusAction(null); })} />

      <Sheet open={!!resetFor} onClose={() => setResetFor(null)} title="adm_reset_password">
        {temp ? (
          <><CopyRow label="adm_temp_password" value={temp} /><p className="mt-3 rounded-2xl bg-warn-tint p-3 text-warn-ink"><L k="adm_credentials_once" /></p>
            <Button className="mt-3" size="lg" block variant="ghost" label="done" onClick={() => setResetFor(null)} /></>
        ) : (
          <><p className="mb-3">{resetFor?.full_name} · {displayPhone(resetFor?.phone)}</p><p className="mb-4 text-ink-2"><L k="adm_reset_explain" /></p>
            <Button size="lg" block variant="danger-solid" icon={Key} label="adm_reset_password" loading={busy}
              onClick={() => void guard(async () => { const res = await callFunction<{ temporaryPassword: string }>('admin-reset-owner-password', { restaurantId: r.id, userId: resetFor!.user_id }); setTemp(res.temporaryPassword); })} /></>
        )}
      </Sheet>

      <Sheet open={!!phoneFor} onClose={() => setPhoneFor(null)} title="adm_change_phone">
        <Field label="phone" hint="phone_change_note" error={newPhone && !normalizeBdMobile(newPhone) ? 'phone_invalid' : null}><PhoneInput value={newPhone} onChange={setNewPhone} /></Field>
        <Button size="lg" block label="save" loading={busy} disabled={!normalizeBdMobile(newPhone)}
          onClick={() => void guard(async () => { await callFunction('staff-update-identity', { restaurantId: r.id, userId: phoneFor!.user_id, phone: normalizeBdMobile(newPhone) }); toast.success('saved'); setPhoneFor(null); })} />
      </Sheet>

      <ConfirmDialog open={!!toggleFor} onClose={() => setToggleFor(null)} busy={busy} requireReason
        title={toggleFor?.profile_active ? 'adm_deactivate_account' : 'adm_activate_account'} explain={toggleFor?.profile_active ? 'adm_reset_explain' : undefined}
        variant={toggleFor?.profile_active ? 'danger' : 'success'} confirmLabel="confirm"
        onConfirm={(reason) => void guard(async () => { await rpc('admin_set_user_active', { p_user_id: toggleFor!.user_id, p_active: !toggleFor!.profile_active, p_reason: reason }); toast.success('saved'); setToggleFor(null); })} />

      <Sheet open={addOwner} onClose={() => setAddOwner(false)} title="adm_add_owner">
        {ownerDone ? (
          <>{ownerDone.linked ? <p className="rounded-2xl bg-info-tint p-3 text-info-ink"><L k="adm_linked_existing" /></p> : ownerDone.password && <CopyRow label="adm_temp_password" value={ownerDone.password} />}
            <Button className="mt-3" size="lg" block variant="ghost" label="done" onClick={() => setAddOwner(false)} /></>
        ) : (
          <>
            <Field label="adm_owner_name"><TextInput value={owner.name} maxLength={80} onChange={(e) => setOwner({ ...owner, name: e.target.value })} /></Field>
            <Field label="adm_owner_phone"><PhoneInput value={owner.phone} onChange={(v) => setOwner({ ...owner, phone: v })} /></Field>
            <Field label="adm_initial_password" optional vars={{ n: 8 }} hint="password_min"><PasswordInput value={owner.password} onChange={(v) => setOwner({ ...owner, password: v })} autoComplete="new-password" /></Field>
            <Button size="lg" block icon={UserPlus} label="save" loading={busy} disabled={owner.name.trim().length < 2 || !normalizeBdMobile(owner.phone) || (!!owner.password && owner.password.length < 8)}
              onClick={() => void guard(async () => {
                const res = await callFunction<{ linkedExisting: boolean; temporaryPassword: string | null }>('staff-create', { restaurantId: r.id, role: 'owner', fullName: owner.name.trim(), phone: normalizeBdMobile(owner.phone), password: owner.password || null });
                setOwnerDone({ password: res.temporaryPassword ?? (owner.password || null), linked: res.linkedExisting });
              })} />
          </>
        )}
      </Sheet>

      <FeePaymentSheet record={paying} onClose={() => setPaying(null)} onDone={refresh} />
    </>
  );
}
