// S-ADM-01, 02, 08–10: platform overview, restaurant list (search/filter), monthly fee ledger, platform settings.
// The admin sees metadata and aggregates only — never tenant orders, bills or payments (D-16).
import { useEffect, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChartBar, CheckCircle, HandCoins, MagnifyingGlass, Pause, Plus, Storefront, Archive, Hourglass, ShieldCheck } from '@phosphor-icons/react';
import { useNav } from '@/lib/nav';
import { AccountCard } from '@/experiences/shared/AccountPage';
import { L, useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { rpc } from '@/lib/rpc';
import { supabase } from '@/lib/supabase';
import { toAppError } from '@/lib/errors';
import { parseAmount } from '@/lib/money';
import { normalizeBdContact } from '@/lib/phone';
import {
  Button, Card, Chip, cx, EmptyState, ErrorState, Field, IconButton, IconTile, KpiCard, ListRow, LoadingList, Money, MoneyInput, Page, SectionTitle, Sheet, TextInput, TopBar,
} from '@/components/ui';
import { MethodLabel } from '@/components/domain';
import { toast } from '@/components/toast';
import { PAYMENT_METHODS, type PaymentMethod } from '@/types/domain';

type Summary = {
  restaurants: { active: number; suspended: number; archived: number; total: number };
  period_month: string;
  fees_this_month: { due: number; paid: number; outstanding: number; records: number; unpaid_count: number };
  staff: { active_memberships: number; owners: number };
  recent_restaurants: Array<{ id: string; name: string; status: string; created_at: string; menu_code: string }>;
  recent_activity: Array<{ id: number; action: string; created_at: string; restaurant_id: string | null; restaurant_name: string | null; actor_name: string | null; metadata: Record<string, unknown> | null }>;
};

export function RestaurantStatusBadge({ status }: { status: string }) {
  const cls = status === 'active' ? 'bg-ok-tint text-ok-ink' : status === 'suspended' ? 'bg-warn-tint text-warn-ink' : 'bg-mute-tint text-mute-ink';
  const Icon = status === 'active' ? CheckCircle : status === 'suspended' ? Pause : Archive;
  return <span className={cx('badge', cls)}><Icon size={14} weight="fill" aria-hidden /><L k={`restaurant_${status}` as MessageKey} inline /></span>;
}
export function FeeBadge({ status }: { status: string | null }) {
  if (!status) return null;
  const cls = status === 'paid' ? 'bg-ok-tint text-ok-ink' : status === 'waived' ? 'bg-mute-tint text-mute-ink' : status === 'partially_paid' ? 'bg-warn-tint text-warn-ink' : 'bg-bad-tint text-bad-ink';
  return <span className={cx('badge', cls)}><L k={`fee_${status}` as MessageKey} inline /></span>;
}
export function actionLabel(action: string): string {
  return action.replace(/[._]/g, ' ');
}

export function AdminDashboard() {
  const navigate = useNav();
  const { money, dateTime, date } = useI18n();
  const q = useQuery({ queryKey: ['admin', 'summary'], staleTime: 60_000, queryFn: () => rpc<Summary>('admin_platform_summary') });
  const s = q.data;
  return (
    <>
      <TopBar title="adm_overview" right={<IconButton variant="primary" icon={Plus} label="adm_new_restaurant" onClick={() => navigate('/admin/restaurants/new')} />} />
      <Page wide>
        {q.isLoading ? <LoadingList /> : q.error ? <ErrorState error={q.error} onRetry={q.refetch} /> : s && (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <KpiCard label="adm_active" icon={Storefront} tone="ok" value={s.restaurants.active} onClick={() => navigate('/admin/restaurants?status=active')} />
              <KpiCard label="adm_suspended" icon={Pause} tone="warn" value={s.restaurants.suspended} onClick={() => navigate('/admin/restaurants?status=suspended')} />
              <KpiCard label="adm_fees_collected" icon={HandCoins} tone="brand" value={money(s.fees_this_month.paid)} sub={<><L k="adm_fees_month" inline /> · {date(s.period_month)}</>} onClick={() => navigate('/admin/fees')} />
              <KpiCard label="adm_fees_outstanding" icon={Hourglass} tone="due" value={money(s.fees_this_month.outstanding)} sub={s.fees_this_month.unpaid_count} onClick={() => navigate('/admin/fees')} />
            </div>
            <p className="mt-3 flex items-center gap-2 text-[14px] text-ink-2"><ShieldCheck size={16} aria-hidden /><L k="adm_no_financials" inline /></p>
            <div className="mt-2 grid gap-4 lg:grid-cols-2">
              <section>
                <SectionTitle k="adm_recent_restaurants" />
                <Card className="py-1">
                  {s.recent_restaurants.length ? s.recent_restaurants.map((r) => (
                    <ListRow key={r.id} leading={<IconTile icon={Storefront} size={40} />} title={r.name} subtitle={<>{date(r.created_at)} · /m/{r.menu_code}</>} right={<RestaurantStatusBadge status={r.status} />} onClick={() => navigate(`/admin/restaurants/${r.id}`)} />
                  )) : <p className="py-3 text-ink-2"><L k="empty_list" inline /></p>}
                </Card>
              </section>
              <section>
                <SectionTitle k="adm_recent_activity" />
                <Card className="py-1">
                  {s.recent_activity.length ? s.recent_activity.map((a) => (
                    <ListRow key={a.id} leading={<IconTile icon={ChartBar} tone="info" size={40} />} title={<span className="capitalize">{actionLabel(a.action)}</span>}
                      subtitle={<>{a.restaurant_name ? `${a.restaurant_name} · ` : ''}{a.actor_name ?? 'system'} · {dateTime(a.created_at)}{a.metadata?.reason ? ` · ${String(a.metadata.reason)}` : ''}</>}
                      onClick={a.restaurant_id ? () => navigate(`/admin/restaurants/${a.restaurant_id}`) : undefined} />
                  )) : <p className="py-3 text-ink-2"><L k="empty_list" inline /></p>}
                </Card>
              </section>
            </div>
          </>
        )}
      </Page>
    </>
  );
}

type RestaurantRow = { id: string; name: string; owner_name: string; owner_phone: string; status: string; menu_code: string; monthly_fee: number; current_fee_status: string | null; staff_count: number; last_activity_at: string | null };

export function RestaurantsList() {
  const navigate = useNav();
  const { s, dateTime } = useI18n();
  const initial = new URLSearchParams(window.location.search).get('status');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [status, setStatus] = useState<string | null>(initial);
  const [fee, setFee] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  const q = useInfiniteQuery({
    queryKey: ['admin', 'restaurants', debounced, status, fee],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => rpc<{ total: number; rows: RestaurantRow[] }>('admin_list_restaurants', { p_search: debounced || null, p_status: status, p_fee_status: fee, p_limit: 30, p_offset: pageParam }),
    getNextPageParam: (last, all) => (all.reduce((a, p) => a + p.rows.length, 0) < last.total ? all.reduce((a, p) => a + p.rows.length, 0) : undefined),
  });
  const rows = q.data?.pages.flatMap((p) => p.rows) ?? [];
  return (
    <>
      <TopBar title="nav_restaurants" right={<IconButton variant="primary" icon={Plus} label="adm_new_restaurant" onClick={() => navigate('/admin/restaurants/new')} />} />
      <Page wide>
        <div className="input mb-3 flex items-center gap-2 py-0">
          <MagnifyingGlass size={22} weight="bold" className="shrink-0 text-ink-3" aria-hidden />
          <input className="min-h-12 min-w-0 flex-1 bg-transparent outline-none" placeholder={s('search_placeholder')} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="no-scrollbar mb-2 flex gap-2 overflow-x-auto pb-1">
          <Chip selected={!status} onClick={() => setStatus(null)}><L k="all" inline /></Chip>
          {(['active', 'suspended', 'archived'] as const).map((x) => <Chip key={x} selected={status === x} onClick={() => setStatus(x)}><L k={`restaurant_${x}`} inline /></Chip>)}
        </div>
        <div className="no-scrollbar mb-4 flex gap-2 overflow-x-auto pb-1">
          <span className="self-center text-[14px] font-semibold text-ink-2"><L k="adm_fee_status" inline />:</span>
          <Chip selected={!fee} onClick={() => setFee(null)}><L k="all" inline /></Chip>
          {(['unpaid', 'partially_paid', 'paid', 'waived'] as const).map((x) => <Chip key={x} selected={fee === x} onClick={() => setFee(x)}><L k={`fee_${x}`} inline /></Chip>)}
        </div>
        {q.isLoading ? <LoadingList /> : q.error ? <ErrorState error={q.error} onRetry={q.refetch} /> : !rows.length ? (
          <EmptyState icon={Storefront} title="empty_list" action={<Button size="lg" icon={Plus} label="adm_new_restaurant" onClick={() => navigate('/admin/restaurants/new')} />} />
        ) : (
          <Card className="py-1">
            {rows.map((r) => (
              <ListRow key={r.id} leading={<IconTile icon={Storefront} />} title={r.name}
                subtitle={<span className="flex flex-wrap items-center gap-2">{r.owner_name} · {r.owner_phone} · /m/{r.menu_code}
                  <span><L k="adm_staff_count" inline />: {r.staff_count}</span>
                  {r.last_activity_at && <span><L k="adm_last_activity" inline />: {dateTime(r.last_activity_at)}</span>}</span>}
                right={<span className="flex flex-col items-end gap-1"><RestaurantStatusBadge status={r.status} /><FeeBadge status={r.current_fee_status} /></span>}
                onClick={() => navigate(`/admin/restaurants/${r.id}`)} />
            ))}
          </Card>
        )}
        {q.hasNextPage && <Button className="mt-3" block variant="neutral" label="load_more" loading={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} />}
      </Page>
    </>
  );
}

type FeeRow = { id: string; restaurant_id: string; restaurant_name: string; restaurant_status: string; period_month: string; amount_due: number; amount_paid: number; status: string; paid_on: string | null; method: PaymentMethod | null; note: string | null };

export function FeePaymentSheet({ record, onClose, onDone }: { record: { id: string; amount_due: number; amount_paid: number } | null; onClose: () => void; onDone: () => void }) {
  const { s } = useI18n();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('bkash');
  const [paidOn, setPaidOn] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (record) {
      setAmount(String(Number(record.amount_due) - Number(record.amount_paid)));
      setNote('');
    }
  }, [record]);
  const submit = async (waive: boolean) => {
    setBusy(true);
    try {
      await rpc('admin_record_subscription_payment', { p_record_id: record!.id, p_amount_paid: waive ? null : parseAmount(amount), p_paid_on: paidOn, p_method: waive ? null : method, p_note: note.trim() || null, p_waive: waive });
      toast.success('saved');
      onDone();
      onClose();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={!!record} onClose={onClose} title="adm_record_payment">
      {record && (
        <>
          <p className="mb-3 text-ink-2"><L k="adm_amount_due" inline />: <Money value={record.amount_due} /> · <L k="adm_amount_paid" inline />: <Money value={record.amount_paid} /></p>
          <Field label="amount"><MoneyInput value={amount} onChange={setAmount} /></Field>
          <div className="mb-3 flex flex-wrap gap-2">{PAYMENT_METHODS.map((m) => <Chip key={m} selected={method === m} onClick={() => setMethod(m)}><MethodLabel method={m} /></Chip>)}</div>
          <Field label="adm_paid_on"><TextInput type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} /></Field>
          <Field label="note" optional><TextInput value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={s('note_placeholder')} /></Field>
          <Button size="lg" block variant="success" label="save" loading={busy} disabled={!(parseAmount(amount) ?? 0)} onClick={() => void submit(false)} />
          <Button className="mt-2" size="lg" block variant="neutral" label="adm_waive" loading={busy} disabled={!note.trim()} onClick={() => void submit(true)} />
        </>
      )}
    </Sheet>
  );
}

export function FeesPage() {
  const qc = useQueryClient();
  const navigate = useNav();
  const { date } = useI18n();
  const thisMonth = new Date(new Date().getTime() + 6 * 3600_000).toISOString().slice(0, 8) + '01';   // Asia/Dhaka month
  const [month, setMonth] = useState(thisMonth);
  const [includeSuspended, setIncludeSuspended] = useState(false);
  const [paying, setPaying] = useState<FeeRow | null>(null);
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ['admin', 'fees', month], queryFn: () => rpc<FeeRow[]>('admin_list_fees', { p_period_month: month }) });
  const totals = (q.data ?? []).reduce((a, f) => ({ due: a.due + (f.status === 'waived' ? 0 : Number(f.amount_due)), paid: a.paid + Number(f.amount_paid) }), { due: 0, paid: 0 });
  const generate = async () => {
    setBusy(true);
    try {
      const res = await rpc<{ created: number }>('admin_generate_subscription_records', { p_period_month: month, p_include_suspended: includeSuspended });
      toast.success('adm_generated', { n: res.created });
      void qc.invalidateQueries({ queryKey: ['admin'] });
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <TopBar title="nav_fees" />
      <Page wide>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <Field label="adm_month"><TextInput type="month" value={month.slice(0, 7)} onChange={(e) => e.target.value && setMonth(`${e.target.value}-01`)} /></Field>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Chip selected={includeSuspended} onClick={() => setIncludeSuspended((v) => !v)}><L k="adm_include_suspended" inline /></Chip>
            <Button variant="neutral" label="adm_generate_month" loading={busy} onClick={() => void generate()} />
          </div>
        </div>
        <Card className="mb-4 grid grid-cols-2 gap-3">
          <div><div className="text-[14px] text-ink-2"><L k="adm_amount_due" inline /> · {date(month)}</div><Money value={totals.due} className="text-[22px] font-bold" /></div>
          <div><div className="text-[14px] text-ink-2"><L k="adm_amount_paid" inline /></div><Money value={totals.paid} className="text-[22px] font-bold text-ok" /></div>
        </Card>
        {q.isLoading ? <LoadingList /> : q.error ? <ErrorState error={q.error} onRetry={q.refetch} /> : !q.data?.length ? <EmptyState icon={HandCoins} title="empty_list" /> : (
          <Card className="py-1">
            {q.data.map((f) => (
              <ListRow key={f.id} title={f.restaurant_name}
                subtitle={<><Money value={f.amount_paid} /> / <Money value={f.amount_due} />{f.paid_on ? ` · ${date(f.paid_on)}` : ''}{f.method ? <> · <MethodLabel method={f.method} /></> : ''}{f.note ? ` · ${f.note}` : ''}</>}
                right={<FeeBadge status={f.status} />} stack
                action={(f.status === 'unpaid' || f.status === 'partially_paid') && <Button variant="soft" className="justify-center px-3" label="adm_record_payment" onClick={() => setPaying(f)} />}
                onClick={() => navigate(`/admin/restaurants/${f.restaurant_id}`)} />
            ))}
          </Card>
        )}
      </Page>
      <FeePaymentSheet record={paying} onClose={() => setPaying(null)} onDone={() => void qc.invalidateQueries({ queryKey: ['admin'] })} />
    </>
  );
}

type SysSetting = { key: string; value: unknown };

export function AdminSettings() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['admin', 'system-settings'],
    queryFn: async () => {
      const { data, error } = await supabase.from('system_settings').select('key, value');
      if (error) throw toAppError(error);
      return Object.fromEntries((data as SysSetting[]).map((x) => [x.key, x.value])) as Record<string, unknown>;
    },
  });
  const [phone, setPhone] = useState('');
  const [fee, setFee] = useState('');
  const [banner, setBanner] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.data) {
      setPhone(String(q.data.support_phone ?? ''));
      setFee(String(q.data.default_monthly_fee ?? ''));
      setBanner((q.data.maintenance_banner as string | null) ?? '');
    }
  }, [q.data]);
  const phoneOk = !phone || !!normalizeBdContact(phone);
  const save = async () => {
    setBusy(true);
    try {
      const updates: Array<[string, unknown]> = [['support_phone', normalizeBdContact(phone) ?? phone], ['default_monthly_fee', parseAmount(fee) ?? 0], ['maintenance_banner', banner.trim() || null]];
      for (const [key, value] of updates) {
        const { error } = await supabase.from('system_settings').update({ value }).eq('key', key);
        if (error) throw toAppError(error);
      }
      toast.success('saved');
      void qc.invalidateQueries({ queryKey: ['admin', 'system-settings'] });
      void qc.invalidateQueries({ queryKey: ['me'] });
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <TopBar title="adm_platform_settings" />
      <Page>
        {q.isLoading ? <LoadingList /> : q.error ? <ErrorState error={q.error} onRetry={q.refetch} /> : (
          <Card>
            <Field label="adm_support_phone" error={!phoneOk ? 'phone_invalid' : null}><TextInput value={phone} inputMode="tel" onChange={(e) => setPhone(e.target.value)} /></Field>
            <Field label="adm_default_fee"><MoneyInput value={fee} onChange={setFee} /></Field>
            <Field label="adm_banner" optional><TextInput value={banner} maxLength={200} onChange={(e) => setBanner(e.target.value)} /></Field>
            <Button size="lg" block className="justify-center" label="save" loading={busy} disabled={!phoneOk} onClick={() => void save()} />
          </Card>
        )}
        <SectionTitle k="account" />
        <AccountCard />
      </Page>
    </>
  );
}
