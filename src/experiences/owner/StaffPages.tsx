// S-OWN-22…24: staff list, add (Edge Function staff-create), detail: edit identity/photo, role, reset password, deactivate.
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Camera, ChefHat, CopySimple, Key, MagnifyingGlass, PencilSimple, Plus, Prohibit, ShareNetwork, CheckCircle, UserCircle, CallBell, ArrowCounterClockwise,
} from '@phosphor-icons/react';
import { useNav } from '@/lib/nav';
import { L, useI18n } from '@/i18n/i18n';
import { useRestaurant } from '@/app/session';
import { qk } from '@/modules/api';
import { supabase } from '@/lib/supabase';
import { callFunction, rpc } from '@/lib/rpc';
import { AppError, toAppError } from '@/lib/errors';
import { displayPhone, formatLocalInput, normalizeBdMobile } from '@/lib/phone';
import { prepareAvatar } from '@/lib/images';
import { uploadAvatar } from '@/lib/storage';
import { env } from '@/lib/env';
import {
  BottomActionBar, Button, Card, Chip, ConfirmDialog, cx, EmptyState, ErrorState, Field, IconButton, ListRow, LoadingList, Page, PasswordInput, PhoneInput, Segmented, Sheet, SuccessCheck, Switch, TextInput, TopBar,
} from '@/components/ui';
import { Avatar } from '@/components/domain';
import { toast } from '@/components/toast';

type StaffRow = {
  id: string; role: 'owner' | 'waiter' | 'chef'; status: 'active' | 'inactive'; short_address: string | null; joined_on: string; user_id: string;
  user_profiles: { id: string; full_name: string; phone: string; avatar_path: string | null };
};

function useStaff(rid: string) {
  return useQuery({
    queryKey: qk.staff(rid),
    queryFn: async () => {
      const { data, error } = await supabase.from('restaurant_memberships')
        .select('id, role, status, short_address, joined_on, user_id, user_profiles!restaurant_memberships_user_id_fkey(id, full_name, phone, avatar_path)')
        .eq('restaurant_id', rid).order('created_at');
      if (error) throw toAppError(error);
      return data as unknown as StaffRow[];
    },
  });
}

const RoleIcon = ({ role, size = 18 }: { role: string; size?: number }) => role === 'chef' ? <ChefHat size={size} weight="fill" aria-hidden /> : role === 'waiter' ? <CallBell size={size} weight="fill" aria-hidden /> : <UserCircle size={size} weight="fill" aria-hidden />;

export function StaffList() {
  const r = useRestaurant();
  const navigate = useNav();
  const { s } = useI18n();
  const { data, isLoading, error, refetch } = useStaff(r.id);
  const [q, setQ] = useState('');
  const [role, setRole] = useState<'all' | 'waiter' | 'chef' | 'owner'>('all');
  const [status, setStatus] = useState<'active' | 'inactive'>('active');
  const list = (data ?? []).filter((m) => (role === 'all' || m.role === role) && m.status === status
    && (!q || `${m.user_profiles.full_name} ${m.user_profiles.phone}`.toLowerCase().includes(q.toLowerCase().replace(/^0/, ''))));
  return (
    <>
      <TopBar back="/owner" title="staff_title" right={<IconButton variant="primary" icon={Plus} label="add_staff" onClick={() => navigate('/owner/staff/new')} />} />
      <Page>
        <div className="input mb-3 flex items-center gap-2 py-0">
          <MagnifyingGlass size={22} weight="bold" className="shrink-0 text-ink-3" aria-hidden />
          <input className="min-h-12 min-w-0 flex-1 bg-transparent outline-none" placeholder={s('search_placeholder')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="mb-2 flex flex-wrap gap-2">
          {(['all', 'waiter', 'chef', 'owner'] as const).map((x) => (
            <Chip key={x} selected={role === x} onClick={() => setRole(x)}>{x === 'all' ? <L k="all" inline /> : <L k={`role_${x}`} inline />}</Chip>
          ))}
        </div>
        <div className="mb-4"><Segmented value={status} onChange={setStatus} options={[{ value: 'active', label: 'active' }, { value: 'inactive', label: 'inactive' }]} /></div>
        {isLoading ? <LoadingList /> : error ? <ErrorState error={error} onRetry={refetch} /> : !list.length ? (
          <EmptyState icon={UserCircle} title="no_staff" action={<Button size="lg" icon={Plus} label="add_staff" onClick={() => navigate('/owner/staff/new')} />} />
        ) : (
          <Card className="rise py-1">
            {list.map((m) => (
              <ListRow key={m.id} leading={<Avatar path={m.user_profiles.avatar_path} name={m.user_profiles.full_name} size={48} />}
                title={m.user_profiles.full_name}
                subtitle={<span className="flex flex-wrap items-center gap-2">{displayPhone(m.user_profiles.phone)}
                  <span className={cx('badge', m.role === 'chef' ? 'bg-warn-tint text-warn-ink' : m.role === 'waiter' ? 'bg-info-tint text-info-ink' : 'bg-due-tint text-due-ink')}><RoleIcon role={m.role} size={14} /><L k={`role_${m.role}`} inline /></span>
                  {m.status === 'inactive' && <span className="badge bg-mute-tint text-mute-ink"><L k="inactive" inline /></span>}</span>}
                onClick={() => navigate(`/owner/staff/${m.id}`)} />
            ))}
          </Card>
        )}
      </Page>
    </>
  );
}

function randomDigits(n: number) {
  const out: string[] = [];
  const buf = new Uint8Array(1);
  while (out.length < n) {
    crypto.getRandomValues(buf);
    if (buf[0] < 250) out.push(String(buf[0] % 10));
  }
  return out.join('');
}

function CredentialsSheet({ open, onClose, name, phone, password, linked }: { open: boolean; onClose: () => void; name: string; phone: string; password: string | null; linked: boolean }) {
  const { p } = useI18n();
  const text = password ? `${p('credentials_text', { app: `${p('app_name').bn} — ${name}`, phone: displayPhone(phone), password, url: env.appOrigin }).bn}\n\n${p('credentials_text', { app: `${p('app_name').en} — ${name}`, phone: displayPhone(phone), password, url: env.appOrigin }).en}` : '';
  return (
    <Sheet open={open} onClose={onClose}>
      <div className="flex flex-col items-center text-center">
        <SuccessCheck size={84} />
        <h2 className="mt-2 text-[22px] font-bold"><L k="staff_created" /></h2>
        <p className="mt-1 text-[17px] font-semibold">{name} · {displayPhone(phone)}</p>
      </div>
      {linked ? <p className="mt-4 rounded-2xl bg-info-tint p-3 text-info-ink"><L k="staff_linked" /></p> : password && (
        <div className="mt-4 rounded-2xl bg-surface-2 p-4 text-center">
          <p className="text-[14px] text-ink-2"><L k="new_password_shown" inline /></p>
          <p className="money mt-1 select-all text-[34px] font-bold tracking-widest">{password}</p>
        </div>
      )}
      <div className="mt-4 flex flex-col gap-2">
        {password && 'share' in navigator && <Button size="lg" block icon={ShareNetwork} label="share_credentials" onClick={() => void navigator.share({ text }).catch(() => {})} />}
        {password && <Button size="lg" block variant="neutral" icon={CopySimple} label="copy" onClick={async () => { await navigator.clipboard.writeText(text); toast.success('copied'); }} />}
        <Button size="lg" block variant="ghost" label="done" onClick={onClose} />
      </div>
    </Sheet>
  );
}

export function StaffNew() {
  const r = useRestaurant();
  const navigate = useNav();
  const qc = useQueryClient();
  const [role, setRole] = useState<'waiter' | 'chef'>('waiter');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [password, setPassword] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const [done, setDone] = useState<{ phone: string; password: string | null; linked: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const e164 = normalizeBdMobile(phone);
  const nameOk = name.trim().length >= 2;
  const pwOk = !password || password.length >= 6;
  const submit = async () => {
    setTouched(true);
    if (!nameOk || !e164 || !pwOk) return;
    setBusy(true);
    try {
      const res = await callFunction<{ membershipId: string; userId: string; linkedExisting: boolean; temporaryPassword: string | null }>('staff-create', {
        restaurantId: r.id, role, fullName: name.trim(), phone: e164, shortAddress: address.trim() || null, password: password || null,
      });
      if (photo && !res.linkedExisting) {
        try {
          const a = await prepareAvatar(photo);
          const path = await uploadAvatar(`${r.id}/${res.userId}/${a.hash}.${a.ext}`, a.blob);
          await callFunction('staff-update-identity', { restaurantId: r.id, userId: res.userId, avatarPath: path });
        } catch {
          /* photo is optional; the account is created */
        }
      }
      void qc.invalidateQueries({ queryKey: qk.staff(r.id) });
      void qc.invalidateQueries({ queryKey: qk.directory(r.id) });
      setDone({ phone: e164, password: res.temporaryPassword, linked: res.linkedExisting });
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <TopBar back="/owner/staff" title="add_staff" />
      <Page>
        <p className="field-label"><L k="staff_role" inline /></p>
        <div className="mb-4 grid grid-cols-2 gap-3">
          {(['waiter', 'chef'] as const).map((x) => (
            <button key={x} onClick={() => setRole(x)} aria-pressed={role === x}
              className={cx('frost press flex min-h-[112px] flex-col items-center justify-center gap-2 p-3 text-center text-[18px] font-bold', role === x ? 'border-brand-bright bg-brand-tint text-brand ring-2 ring-brand-bright' : 'text-ink-2')}>
              <RoleIcon role={x} size={36} /><L k={`role_${x}`} />
            </button>
          ))}
        </div>
        <Field label="name" error={touched && !nameOk ? 'err_VALIDATION_FAILED' : null}><TextInput value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="phone" error={touched && !e164 ? 'phone_invalid' : null}><PhoneInput value={phone} onChange={setPhone} invalid={touched && !e164} /></Field>
        <Field label="short_address" optional><TextInput value={address} maxLength={120} onChange={(e) => setAddress(e.target.value)} /></Field>
        <Field label="photo" optional>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
          <Button variant="neutral" icon={Camera} label={photo ? 'change_photo' : 'add_photo'} onClick={() => fileRef.current?.click()} />
          {photo && <span className="ml-2 text-[14px] text-ink-2">{photo.name}</span>}
        </Field>
        <Field label="password" vars={{ n: 6 }} error={touched && !pwOk ? 'password_min' : null} hint="password_min">
          <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" />
        </Field>
        <Button variant="ghost" icon={Key} label="make_easy_password" onClick={() => setPassword(randomDigits(6))} />
      </Page>
      <BottomActionBar><Button size="lg" block label="save" loading={busy} onClick={() => void submit()} /></BottomActionBar>
      {done && <CredentialsSheet open onClose={() => navigate('/owner/staff', { replace: true })} name={name} phone={done.phone} password={done.password} linked={done.linked} />}
    </>
  );
}

export function StaffDetail() {
  const r = useRestaurant();
  const { membershipId = '' } = useParams();
  const qc = useQueryClient();
  const { date } = useI18n();
  const { data, isLoading, error, refetch } = useStaff(r.id);
  const m = data?.find((x) => x.id === membershipId);
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusQ, setStatusQ] = useState(false);
  const [resetQ, setResetQ] = useState(false);
  const [mustChange, setMustChange] = useState(false);
  const [temp, setTemp] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (m && edit) {
      setName(m.user_profiles.full_name);
      setPhone(formatLocalInput(m.user_profiles.phone));
      setAddress(m.short_address ?? '');
    }
  }, [m, edit]);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: qk.staff(r.id) });
    void qc.invalidateQueries({ queryKey: qk.directory(r.id) });
  };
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
  if (isLoading) return <><TopBar back="/owner/staff" title="staff_title" /><Page><LoadingList /></Page></>;
  if (error || !m) return <><TopBar back="/owner/staff" title="staff_title" /><ErrorState error={error ?? new AppError('MEMBERSHIP_NOT_FOUND')} onRetry={refetch} /></>;
  const p = m.user_profiles;
  const isStaff = m.role !== 'owner';
  const e164 = normalizeBdMobile(phone);
  const saveIdentity = () => guard(async () => {
    const changes: Record<string, unknown> = { restaurantId: r.id, userId: m.user_id };
    if (name.trim() !== p.full_name) changes.fullName = name.trim();
    if (e164 && e164 !== p.phone) changes.phone = e164;
    if (changes.fullName || changes.phone) await callFunction('staff-update-identity', changes);
    if ((address.trim() || null) !== m.short_address) {
      const { error: e } = await supabase.from('restaurant_memberships').update({ short_address: address.trim() || null }).eq('id', m.id);
      if (e) throw toAppError(e);
    }
    toast.success('saved');
    setEdit(false);
  });
  const onPhoto = (file: File | undefined) => file && guard(async () => {
    const a = await prepareAvatar(file);
    const path = await uploadAvatar(`${r.id}/${m.user_id}/${a.hash}.${a.ext}`, a.blob);
    await callFunction('staff-update-identity', { restaurantId: r.id, userId: m.user_id, avatarPath: path });
    toast.success('saved');
  });
  return (
    <>
      <TopBar back="/owner/staff" titleNode={p.full_name} />
      <Page>
        <Card className="flex items-center gap-4">
          <Avatar path={p.avatar_path} name={p.full_name} size={72} />
          <div className="min-w-0 flex-1">
            <p className="text-[20px] font-bold">{p.full_name}</p>
            <a className="font-semibold text-brand" href={`tel:${p.phone}`}>{displayPhone(p.phone)}</a>
            <p className="text-[14px] text-ink-2"><L k={`role_${m.role}`} inline /> · <L k="joined" inline /> {date(m.joined_on)}</p>
            {m.short_address && <p className="text-[14px] text-ink-2">{m.short_address}</p>}
            {m.status === 'inactive' && <span className="badge mt-1 bg-mute-tint text-mute-ink"><L k="inactive" inline /></span>}
          </div>
        </Card>
        {isStaff && (
          <div className="mt-4 flex flex-col gap-2">
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => void onPhoto(e.target.files?.[0])} />
            <Button variant="neutral" size="lg" block icon={PencilSimple} label="edit" onClick={() => setEdit(true)} />
            <Button variant="neutral" size="lg" block icon={Camera} label={p.avatar_path ? 'change_photo' : 'add_photo'} loading={busy} onClick={() => fileRef.current?.click()} />
            <p className="field-label mt-2"><L k="staff_role" inline /></p>
            <Segmented value={m.role as 'waiter' | 'chef'} onChange={(v) => void guard(async () => {
              const { error: e } = await supabase.from('restaurant_memberships').update({ role: v }).eq('id', m.id);
              if (e) throw toAppError(e);
              toast.success('saved');
            })} options={[{ value: 'waiter', label: 'role_waiter' }, { value: 'chef', label: 'role_chef' }]} />
            <Button className="mt-2" variant="neutral" size="lg" block icon={Key} label="reset_password" onClick={() => setResetQ(true)} />
            {m.status === 'active'
              ? <Button variant="danger" size="lg" block icon={Prohibit} label="deactivate" onClick={() => setStatusQ(true)} />
              : <Button variant="success" size="lg" block icon={ArrowCounterClockwise} label="reactivate" loading={busy} onClick={() => void guard(async () => { await rpc('set_membership_status', { p_membership_id: m.id, p_status: 'active', p_reason: null }); toast.success('saved'); })} />}
          </div>
        )}
      </Page>
      <Sheet open={edit} onClose={() => setEdit(false)} title="edit">
        <Field label="name"><TextInput value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="phone" hint="phone_change_note" error={phone && !e164 ? 'phone_invalid' : null}><PhoneInput value={phone} onChange={setPhone} invalid={!!phone && !e164} /></Field>
        <Field label="short_address" optional><TextInput value={address} maxLength={120} onChange={(e) => setAddress(e.target.value)} /></Field>
        <Button size="lg" block label="save" loading={busy} disabled={name.trim().length < 2 || !e164} onClick={() => void saveIdentity()} />
      </Sheet>
      <ConfirmDialog open={statusQ} onClose={() => setStatusQ(false)} title="deactivate_q" titleVars={{ name: p.full_name }} explain="deactivate_explain"
        confirmLabel="deactivate" variant="danger" busy={busy}
        onConfirm={(reason) => void guard(async () => { await rpc('set_membership_status', { p_membership_id: m.id, p_status: 'inactive', p_reason: reason || null }); setStatusQ(false); toast.success('saved'); })} />
      <Sheet open={resetQ} onClose={() => { setResetQ(false); setTemp(null); }} title="reset_password">
        {temp ? (
          <div className="text-center">
            <CheckCircle size={56} weight="fill" className="mx-auto text-ok" aria-hidden />
            <p className="mt-2 text-ink-2"><L k="new_password_shown" /></p>
            <p className="money mt-2 select-all text-[34px] font-bold tracking-widest">{temp}</p>
            <Button className="mt-4" size="lg" block variant="neutral" icon={CopySimple} label="copy" onClick={async () => { await navigator.clipboard.writeText(temp); toast.success('copied'); }} />
            <Button className="mt-2" size="lg" block variant="ghost" label="done" onClick={() => { setResetQ(false); setTemp(null); }} />
          </div>
        ) : (
          <>
            <p className="mb-3 text-ink-2"><L k="adm_reset_explain" /></p>
            <Switch label="must_change_next" checked={mustChange} onChange={setMustChange} />
            <Button className="mt-3" size="lg" block variant="danger-solid" icon={Key} label="reset_password" loading={busy}
              onClick={() => void guard(async () => { const res = await callFunction<{ temporaryPassword: string }>('staff-reset-password', { restaurantId: r.id, userId: m.user_id, mustChange }); setTemp(res.temporaryPassword); })} />
          </>
        )}
      </Sheet>
    </>
  );
}
