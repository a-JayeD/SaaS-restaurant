// S-OWN-12…14: live table overview (read-only operations), session view with close for forgotten tables, manage tables.
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, CheckCircle, PencilSimple, Plus, Prohibit, Receipt, Table as TableIcon, Wrench, Eye } from '@phosphor-icons/react';
import { L, useI18n } from '@/i18n/i18n';
import { useRestaurant } from '@/app/session';
import { qk, useManageTables, useOpenSessionForTable, useSessionDetail, useTableOverview } from '@/modules/api';
import { supabase } from '@/lib/supabase';
import { toAppError } from '@/lib/errors';
import { Button, Card, EmptyState, ErrorState, Field, ListRow, LoadingList, Money, Page, SectionTitle, Segmented, Sheet, TextInput, TopBar } from '@/components/ui';
import { BillStatusBadge, OrderCard, RealtimeDot, TableTile } from '@/components/domain';
import { CloseTableSection } from '@/components/close-table';
import { toast } from '@/components/toast';
import { useNow } from '@/experiences/waiter/TablesPages';
import type { RestaurantTable } from '@/types/domain';

export function OwnerTables() {
  const r = useRestaurant();
  const navigate = useNavigate();
  const now = useNow();
  const { data, isLoading, error, refetch } = useTableOverview(r.id);
  const [filter, setFilter] = useState<'all' | 'available' | 'occupied'>('all');
  const list = (data ?? []).filter((t) => filter === 'all' || (filter === 'occupied' ? !!t.session : !t.session));
  return (
    <>
      <TopBar title="nav_tables" right={<><RealtimeDot /><Button variant="neutral" icon={Wrench} label="manage_tables" className="min-h-11 px-3" onClick={() => navigate('/owner/tables/manage')} /></>} />
      <Page wide>
        <div className="mb-4"><Segmented value={filter} onChange={setFilter} options={[{ value: 'all', label: 'wtr_filter_all' }, { value: 'available', label: 'wtr_filter_available' }, { value: 'occupied', label: 'wtr_filter_occupied' }]} /></div>
        {isLoading ? <LoadingList rows={6} /> : error ? <ErrorState error={error} onRetry={refetch} /> : !data?.length ? (
          <EmptyState icon={TableIcon} title="no_tables" action={<Button size="lg" icon={Plus} label="add_table" onClick={() => navigate('/owner/tables/manage')} />} />
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {list.map((t) => <TableTile key={t.table_id} t={t} now={now} onClick={() => navigate(`/owner/tables/${t.table_id}`)} />)}
          </div>
        )}
      </Page>
    </>
  );
}

export function OwnerSession() {
  const r = useRestaurant();
  const { tableId = '' } = useParams();
  const navigate = useNavigate();
  const now = useNow();
  const { digits } = useI18n();
  const t = useOpenSessionForTable(r.id, tableId);
  const d = useSessionDetail(r.id, t.data?.session_id);
  const label = t.data?.label ?? '';
  return (
    <>
      <TopBar back="/owner/tables" titleNode={<L k="table_label_x" vars={{ label }} />} />
      <Page>
        {t.isLoading || d.isLoading ? <LoadingList /> : t.error ? <ErrorState error={t.error} onRetry={t.refetch} /> : !t.data?.session_id ? (
          <EmptyState icon={CheckCircle} title="no_session" />
        ) : d.error || !d.data ? <ErrorState error={d.error} onRetry={d.refetch} /> : (
          <>
            <SectionTitle k="orders_on_table" />
            <div className="flex flex-col gap-3">{d.data.orders.map((o) => <OrderCard key={o.id} order={o} now={now} showPrices />)}</div>
            {d.data.bills.length > 0 && (
              <>
                <SectionTitle k="bills_on_table" />
                <Card className="py-1">
                  {d.data.bills.map((b) => (
                    <ListRow key={b.id} leading={<Receipt size={24} className="text-brand" aria-hidden />} title={<>#{digits(String(b.bill_no))} · <Money value={b.total_amount} /></>}
                      subtitle={b.created_by_name} right={<BillStatusBadge status={b.status} />}
                      onClick={() => navigate(b.status === 'open' ? `/owner/bills/${b.id}/pay` : `/owner/bills/${b.id}`)} />
                  ))}
                </Card>
              </>
            )}
            <CloseTableSection rid={r.id} detail={d.data} base="owner" onClosed={() => navigate('/owner/tables', { replace: true })} />
          </>
        )}
      </Page>
    </>
  );
}

export function ManageTables() {
  const r = useRestaurant();
  const qc = useQueryClient();
  const { digits, s } = useI18n();
  const { data, isLoading, error, refetch } = useManageTables(r.id);
  const [editing, setEditing] = useState<RestaurantTable | 'new' | null>(null);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const active = (data ?? []).filter((t) => t.is_active);
  const inactive = (data ?? []).filter((t) => !t.is_active);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: qk.manageTables(r.id) });
    void qc.invalidateQueries({ queryKey: qk.tables(r.id) });
  };
  const run = async (fn: () => PromiseLike<{ error: unknown }>) => {
    setBusy(true);
    try {
      const { error: e } = await fn();
      if (e) throw toAppError(e);
      toast.success('saved');
      refresh();
      return true;
    } catch (e) {
      toast.error(e);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    const v = label.trim();
    if (!v) return;
    const ok = editing === 'new'
      ? await run(() => supabase.from('restaurant_tables').insert({ restaurant_id: r.id, label: v, sort_order: (data?.length ?? 0) + 1 }))
      : await run(() => supabase.from('restaurant_tables').update({ label: v }).eq('id', (editing as RestaurantTable).id));
    if (ok) setEditing(null);
  };
  const move = async (t: RestaurantTable, dir: -1 | 1) => {
    const idx = active.findIndex((x) => x.id === t.id);
    const other = active[idx + dir];
    if (!other) return;
    await run(async () => {
      const a = await supabase.from('restaurant_tables').update({ sort_order: other.sort_order === t.sort_order ? t.sort_order + dir : other.sort_order }).eq('id', t.id);
      if (a.error) return a;
      return supabase.from('restaurant_tables').update({ sort_order: t.sort_order }).eq('id', other.id);
    });
  };
  return (
    <>
      <TopBar back="/owner/tables" title="manage_tables" right={<Button icon={Plus} label="add_table" className="min-h-11 px-3" onClick={() => { setLabel(''); setEditing('new'); }} />} />
      <Page>
        {isLoading ? <LoadingList /> : error ? <ErrorState error={error} onRetry={refetch} /> : !data?.length ? (
          <EmptyState icon={TableIcon} title="no_tables" action={<Button size="lg" icon={Plus} label="add_table" onClick={() => { setLabel(''); setEditing('new'); }} />} />
        ) : (
          <>
            <Card className="py-1">
              {active.map((t, i) => (
                <div key={t.id} className="flex items-center gap-2 border-b border-line py-2 last:border-0">
                  <span className="flex-1 text-[19px] font-bold">{digits(t.label)}</span>
                  <Button variant="neutral" className="h-12 w-12 p-0" icon={ArrowUp} aria-label={s('move_up')} disabled={i === 0 || busy} onClick={() => void move(t, -1)} />
                  <Button variant="neutral" className="h-12 w-12 p-0" icon={ArrowDown} aria-label={s('move_down')} disabled={i === active.length - 1 || busy} onClick={() => void move(t, 1)} />
                  <Button variant="neutral" className="h-12 w-12 p-0" icon={PencilSimple} aria-label={s('edit')} onClick={() => { setLabel(t.label); setEditing(t); }} />
                  <Button variant="danger" className="h-12 px-3" icon={Prohibit} label="deactivate_table" inline disabled={busy}
                    onClick={() => void run(() => supabase.from('restaurant_tables').update({ is_active: false }).eq('id', t.id))} />
                </div>
              ))}
            </Card>
            {inactive.length > 0 && (
              <>
                <SectionTitle k="disabled_tables" />
                <Card className="py-1">
                  {inactive.map((t) => (
                    <ListRow key={t.id} title={<span className="text-ink-2">{digits(t.label)}</span>}
                      right={<Button variant="neutral" icon={Eye} label="activate_table" inline disabled={busy} onClick={() => void run(() => supabase.from('restaurant_tables').update({ is_active: true }).eq('id', t.id))} />} />
                  ))}
                </Card>
              </>
            )}
          </>
        )}
      </Page>
      <Sheet open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'add_table' : 'edit'}>
        <Field label="table_label" hint="table_label_hint">
          <TextInput value={label} maxLength={20} autoFocus onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void save()} />
        </Field>
        <Button size="lg" block label="save" loading={busy} disabled={!label.trim()} onClick={() => void save()} />
      </Sheet>
    </>
  );
}
