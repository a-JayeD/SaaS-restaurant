// S-AUTH-01…04: one login screen for everyone (phone + password, no role selection, no registration).
import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { CaretRight, DownloadSimple, LockKey, Phone, ShieldCheck, SignOut, Storefront, Translate, WarningCircle } from '@phosphor-icons/react';
import { L, useI18n } from '@/i18n/i18n';
import { supabase } from '@/lib/supabase';
import { identifierFor, normalizeBdMobile } from '@/lib/phone';
import { env } from '@/lib/env';
import { rpc } from '@/lib/rpc';
import { useInstallPrompt } from '@/lib/device';
import { accessibleWorkspaces, landingPath, signOut, useAuth, useMe, type ActiveWorkspace } from '@/app/session';
import { usePrefs, useWorkspaceStore } from '@/app/stores';
import { useDestination, FullScreenSpinner } from '@/app/guards';
import { Button, Card, Field, PasswordInput, PhoneInput, Sheet, cx } from '@/components/ui';
import { toast } from '@/components/toast';
import { publicImageUrl } from '@/lib/storage';

function LanguageToggle() {
  const { mode, s } = useI18n();
  const set = usePrefs((s) => s.set);
  const next = mode === 'bn_en' ? 'en' : mode === 'en' ? 'bn' : 'bn_en';
  return (
    <button className="btn btn-neutral min-h-12 px-3 text-[14px]" onClick={() => set({ lang: next })} aria-label={s('language')}>
      <Translate size={20} aria-hidden />
      {mode === 'bn_en' ? 'বাংলা + EN' : mode === 'en' ? 'English' : 'বাংলা'}
    </button>
  );
}

export function LoginPage() {
  const { s } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const { session, ready } = useAuth();
  const dest = useDestination();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'phone_invalid' | 'login_failed' | 'err_NETWORK' | null>(null);
  const [failures, setFailures] = useState(0);
  const [waitUntil, setWaitUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [forgot, setForgot] = useState(false);
  const [shake, setShake] = useState(false);
  const install = useInstallPrompt();
  const requirePick = useWorkspaceStore((st) => st.requirePick);

  useEffect(() => {
    if (waitUntil <= now) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [waitUntil, now]);

  if (ready && session && !busy && dest.path && dest.path !== '/login' && !params.get('revoked')) return <Navigate to={dest.path} replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const e164 = normalizeBdMobile(phone);
    if (!e164) {
      setError('phone_invalid');
      return;
    }
    if (Date.now() < waitUntil) return;
    setBusy(true);
    try {
      const { error: err } = await supabase.auth.signInWithPassword({ email: identifierFor(e164, env.identifierDomain), password });
      if (err) {
        const network = /fetch|network/i.test(err.message);
        setError(network ? 'err_NETWORK' : 'login_failed');
        setShake(true);
        setTimeout(() => setShake(false), 400);
        const f = failures + 1;
        setFailures(f);
        if (f >= 3) setWaitUntil(Date.now() + Math.min(2 ** (f - 3) * 5000, 60_000));   // client backoff after 3 failures
        setBusy(false);
        return;
      }
      setFailures(0);
      requirePick(true);
      await qc.invalidateQueries({ queryKey: ['me'] });
      navigate('/', { replace: true });
    } catch {
      setError('err_NETWORK');
      setBusy(false);
    }
  };
  const waitS = Math.max(0, Math.ceil((waitUntil - now) / 1000));

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pb-8 pt-[calc(16px+var(--safe-top))]">
      <div className="flex items-center justify-between">
        <span className="text-[15px] font-extrabold text-brand"><L k="app_name" inline /></span>
        <LanguageToggle />
      </div>
      {env.isDemo && <p className="mt-2 rounded-xl bg-warn-tint px-3 py-1 text-center text-[13px] font-bold text-warn-ink"><L k="demo_ribbon" inline /></p>}
      <div className="mb-6 mt-10 flex flex-col items-center text-center">
        <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-[26px] bg-brand text-white shadow-[var(--shadow-e2)]"><Storefront size={44} weight="fill" aria-hidden /></div>
        <h1 className="text-[28px] font-bold"><L k="login_title" /></h1>
        <p className="mt-1 text-ink-2"><L k="login_subtitle" /></p>
      </div>
      <form onSubmit={submit} className={cx('frost p-5', shake && 'shake')} noValidate>
        <Field label="phone" htmlFor="phone" error={error === 'phone_invalid' ? 'phone_invalid' : null}>
          <PhoneInput id="phone" value={phone} onChange={setPhone} invalid={error === 'phone_invalid'} autoFocus />
        </Field>
        <Field label="password" htmlFor="password">
          <PasswordInput id="password" value={password} onChange={setPassword} />
        </Field>
        {(error === 'login_failed' || error === 'err_NETWORK') && (
          <p className="mb-3 flex items-center gap-2 rounded-xl bg-bad-tint px-3 py-2 font-semibold text-bad-ink" role="alert">
            <WarningCircle size={22} aria-hidden /><L k={error} inline />
          </p>
        )}
        {waitS > 0 && <p className="mb-3 text-[14px] font-semibold text-warn"><L k="login_wait" vars={{ s: waitS }} inline /></p>}
        <Button type="submit" size="lg" block icon={LockKey} label="login_button" loading={busy} disabled={!phone || !password || waitS > 0} />
        <button type="button" className="btn btn-ghost mt-2 w-full" onClick={() => setForgot(true)}><L k="forgot_password" inline /></button>
      </form>
      <p className="mt-4 text-center text-[13px] text-ink-2"><L k="no_registration" /></p>
      {install.available && <Button className="mx-auto mt-4" variant="neutral" icon={DownloadSimple} label="install_app" onClick={() => void install.install()} />}
      <Sheet open={forgot} onClose={() => setForgot(false)} title="forgot_password">
        <div className="flex flex-col gap-3">
          <Card><L k="forgot_staff" /></Card>
          <Card><L k="forgot_owner" /></Card>
          {env.supportPhone && <a className="btn btn-primary btn-lg w-full" href={`tel:${env.supportPhone}`}><Phone size={26} weight="fill" aria-hidden /><L k="call_support" /></a>}
          <Button variant="neutral" size="lg" block label="close" onClick={() => setForgot(false)} />
        </div>
      </Sheet>
      <span className="sr-only">{s('login_title')}</span>
    </main>
  );
}

function workspaceTitle(w: ActiveWorkspace) {
  return w.kind === 'admin' ? null : w.display_name_bn || w.display_name_en || w.name;
}

export function WorkspacePage() {
  const { data: me, isLoading } = useMe();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { activeId, setActive } = useWorkspaceStore();
  if (isLoading) return <FullScreenSpinner />;
  const list = accessibleWorkspaces(me);
  if (!list.length) return <Navigate to="/blocked" replace />;
  const open = (w: ActiveWorkspace) => {
    if (w.id !== activeId) qc.removeQueries({ queryKey: ['r'] });   // switching clears the workspace cache
    setActive(w.id);
    navigate(landingPath(w), { replace: true });
  };
  return (
    <main className="mx-auto min-h-dvh max-w-lg px-5 pb-10 pt-[calc(24px+var(--safe-top))]">
      <h1 className="mb-1 text-[26px] font-bold"><L k="workspace_title" /></h1>
      <p className="mb-6 text-ink-2">{me?.profile?.full_name}</p>
      <div className="flex flex-col gap-3">
        {list.map((w) => (
          <button key={w.id} onClick={() => open(w)}
            className={cx('frost flex min-h-[84px] items-center gap-4 p-4 text-left', w.id === activeId && 'ring-2 ring-brand')}>
            {w.kind === 'admin' ? (
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-ink text-white"><ShieldCheck size={32} weight="fill" aria-hidden /></span>
            ) : w.logo_path ? (
              <img src={publicImageUrl(w.logo_path)!} alt="" className="h-14 w-14 rounded-2xl object-cover" />
            ) : (
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-tint text-brand"><Storefront size={32} weight="fill" aria-hidden /></span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[19px] font-bold">{w.kind === 'admin' ? <L k="platform_console" /> : workspaceTitle(w)}</span>
              {w.kind === 'restaurant' && <span className="badge mt-1 bg-surface-2"><L k={`role_${w.role}`} inline /></span>}
            </span>
            <CaretRight size={24} className="text-ink-3" aria-hidden />
          </button>
        ))}
      </div>
      <Button className="mt-8" variant="neutral" block icon={SignOut} label="logout" onClick={async () => { await signOut(); navigate('/login', { replace: true }); }} />
    </main>
  );
}

export function ChangePasswordPage() {
  const { data: me } = useMe();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const forced = !!me?.profile?.must_change_password;
  const isOwnerOrAdmin = !!me && (me.is_platform_admin || me.workspaces.some((w) => w.role === 'owner'));
  const min = isOwnerOrAdmin ? 8 : 6;
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);
  const tooShort = pw.length < min;
  const mismatch = pw !== pw2;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (tooShort || mismatch) return;
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: pw });
      if (error) throw error;
      await rpc('clear_must_change_password');
      await qc.invalidateQueries({ queryKey: ['me'] });
      toast.success('password_changed');
      navigate('/', { replace: true });
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="mx-auto min-h-dvh max-w-md px-5 pb-10 pt-[calc(24px+var(--safe-top))]">
      {!forced && <Button variant="ghost" label="back" onClick={() => navigate(-1)} />}
      <h1 className="mb-1 mt-2 text-[26px] font-bold"><L k="change_password" /></h1>
      {forced && <p className="mb-4 rounded-xl bg-warn-tint px-3 py-2 font-semibold text-warn-ink"><L k="change_password_forced" /></p>}
      <form onSubmit={submit} className="frost p-5" noValidate>
        <Field label="new_password" vars={{ n: min }} error={touched && tooShort ? 'password_min' : null}>
          <PasswordInput value={pw} onChange={setPw} autoComplete="new-password" />
        </Field>
        <Field label="confirm_password" error={touched && mismatch ? 'password_mismatch' : null}>
          <PasswordInput value={pw2} onChange={setPw2} autoComplete="new-password" />
        </Field>
        <Button type="submit" size="lg" block label="save" loading={busy} />
      </form>
      {forced && <Button className="mt-6" variant="neutral" block icon={SignOut} label="logout" onClick={async () => { await signOut(); navigate('/login', { replace: true }); }} />}
      <p className="mt-3 text-center text-[13px] text-ink-2"><L k="password_min" vars={{ n: min }} inline /></p>
    </main>
  );
}

export function BlockedPage() {
  const { data: me, refetch, isFetching } = useMe();
  const navigate = useNavigate();
  const ref = useRef(false);
  const reason = !me?.profile?.is_active ? 'blocked_profile'
    : me.workspaces.some((w) => w.restaurant_status !== 'active') ? 'blocked_suspended'
      : me.workspaces.some((w) => w.membership_status === 'inactive') ? 'blocked_membership' : 'blocked_none';
  useEffect(() => {
    if (ref.current) return;
    ref.current = true;
    if (me && accessibleWorkspaces(me).length) navigate('/', { replace: true });
  }, [me, navigate]);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
      <div className="mb-5 flex h-24 w-24 items-center justify-center rounded-full bg-bad-tint text-bad"><LockKey size={52} weight="fill" aria-hidden /></div>
      <h1 className="text-[26px] font-bold"><L k="blocked_title" /></h1>
      <p className="mt-2 text-[17px]"><L k={reason} /></p>
      <p className="mt-2 text-ink-2"><L k="blocked_help" /></p>
      <div className="mt-8 flex w-full flex-col gap-2">
        <Button variant="neutral" size="lg" block label="refresh" loading={isFetching} onClick={async () => { const r = await refetch(); if (r.data && accessibleWorkspaces(r.data).length) navigate('/', { replace: true }); }} />
        <Button variant="primary" size="lg" block icon={SignOut} label="logout" onClick={async () => { await signOut(); navigate('/login', { replace: true }); }} />
      </div>
    </main>
  );
}
