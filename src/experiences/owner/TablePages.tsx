// S-OWN-12…14: live table overview (read-only operations), session view with close for forgotten tables, manage tables.
import { useState } from 'react';
import { useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowsDownUp, Check, CheckCircle, Eye, PencilSimple, Plus, Prohibit, Receipt, Table as TableIcon } from '@phosphor-icons/react';
import { useNav } from '@/lib/nav';
import { useListMotion } from '@/lib/motion';
import { L } from '@/i18n/i18n';
import { useRestaurant } from '@/app/session';
import { qk, useManageTables, useOpenSessionForTable, useSessionDetail, useTableOverview } from '@/modules/api';
import { supabase } from '@/lib/supabase';
import { toAppError } from '@/lib/errors';
import { Button, Card, EmptyState, ErrorState, Field, IconButton, IconTile, ListRow, LoadingList, Money, MoveButtons, Page, SectionTitle, Segmented, Sheet, TextInput, TopBar } from '@/components/ui';
import { BillStatusBadge, OrderCard, RealtimeDot, TableTile } from '@/components/domain';
import { CloseTableSection } from '@/components/close-table';
import { toast } from '@/components/toast';
import { useNow } from '@/experiences/waiter/TablesPages';
import type { RestaurantTable } from '@/types/domain';

export function OwnerTables() {
  const r = useRestaurant();
  const navigate = useNav();
  const now = useNow();
  const { data, isLoading, error, refetch } = useTableOverview(r.id);
  const [filter, setFilter] = useState<'all' | 'available' | 'occupied'>('all');
  const busyCount = (data ?? []).filter((t) => t.session).length;
  const list = (data ?? []).filter((t) => filter === 'all' || (filter === 'occupied' ? !!t.session : !t.session));
  return (
    <>
      <TopBar title="nav_tables" right={<RealtimeDot />} />
      <Page wide>
        <div className="mb-3"><Segmented value={filter} onChange={setFilter} options={[{ value: 'all', label: 'wtr_filter_all' }, { value: 'available', label: 'wtr_filter_available', count: data && data.length - busyCount }, { value: 'occupied', label: 'wtr_filter_occupied', count: data && busyCount }]} /></div>
        <div className="mb-3 flex justify-end"><Button variant="soft" icon={PencilSimple} label="manage_tables" onClick={() => navigate('/owner/tables/manage')} /></div>
        {isLoading ? <LoadingList rows={6} /> : error ? <ErrorState error={error} onRetry={refetch} /> : !data?.length ? (
          <EmptyState icon={TableIcon} title="no_tables" action={<Button size="lg" icon={Plus} label="add_table" onClick={() => navigate('/owner/tables/manage')} />} />
        ) : (
          <div key={filter} className="stagger grid grid-cols-2 gap-3 pt-1 sm:grid-cols-3 lg:grid-cols-5">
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
  const navigate = useNav();
  const now = useNow();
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
                    <ListRow key={b.id} leading={<IconTile icon={Receipt} tone="warn" />} title={<>#{b.bill_no} · <Money value={b.total_amount} /></>}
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
    const { data, isLoading, error, refetch } = useManageTables(r.id);
  const [editing, setEditing] = useState<RestaurantTable | 'new' | null>(null);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [arrange, setArrange] = useState(false);
  const listRef = useListMotion<HTMLDivElement>();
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
      <TopBar back="/owner/tables" title="manage_tables" />
      <Page>
        {isLoading ? <LoadingList /> : error ? <ErrorState error={error} onRetry={refetch} /> : !data?.length ? (
          <EmptyState icon={TableIcon} title="no_tables" action={<Button size="lg" icon={Plus} label="add_table" onClick={() => { setLabel(''); setEditing('new'); }} />} />
        ) : (
          <>
            <div className="mb-3 flex gap-2">
              <Button variant="soft" icon={Plus} label="add_table" onClick={() => { setLabel(''); setEditing('new'); }} />
              {active.length > 1 && <Button variant={arrange ? 'soft' : 'neutral'} icon={arrange ? Check : ArrowsDownUp} label={arrange ? 'done' : 'arrange'} onClick={() => setArrange(!arrange)} />}
            </div>
            <div ref={listRef} className="flex flex-col gap-2">
              {active.map((t, i) => (
                <div key={t.id} data-key={t.id} className="frost flex items-center gap-2 p-2.5 pl-4">
                  <span className="min-w-0 flex-1 truncate text-[21px] font-bold">{t.label}</span>
                  {arrange ? <MoveButtons first={i === 0} last={i === active.length - 1} busy={busy} onMove={(d) => void move(t, d)} /> : (
                    <>
                      <IconButton icon={PencilSimple} label="edit" onClick={() => { setLabel(t.label); setEditing(t); }} />
                      <IconButton variant="danger" icon={Prohibit} label="deactivate_table" disabled={busy}
                        onClick={() => void run(() => supabase.from('restaurant_tables').update({ is_active: false }).eq('id', t.id))} />
                    </>
                  )}
                </div>
              ))}
            </div>
            {inactive.length > 0 && (
              <>
                <SectionTitle k="disabled_tables" />
                <Card className="py-1">
                  {inactive.map((t) => (
                    <ListRow key={t.id} title={<span className="text-ink-2">{t.label}</span>}
                      action={<Button variant="soft" icon={Eye} label="activate_table" disabled={busy} onClick={() => void run(() => supabase.from('restaurant_tables').update({ is_active: true }).eq('id', t.id))} />} />
                  ))}
                </Card>
              </>
            )}
          </>
        )}
      </Page>
      <Sheet open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'add_table' : 'edit'}>
        <Field label="table_label" hint="table_label_hint">
          <TextInput value={label} maxLength={20} data-autofocus onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void save()} />
        </Field>
        <Button size="lg" block label="save" loading={busy} disabled={!label.trim()} onClick={() => void save()} />
      </Sheet>
    </>
  );
}
