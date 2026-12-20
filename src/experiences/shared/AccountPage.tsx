// S-WTR-14 and the account section of every Settings screen: who is logged in, change password, install app, log out.
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowsLeftRight, DeviceMobile, DotsThreeVertical, DownloadSimple, Export, Key, SignOut } from '@phosphor-icons/react';
import { useNav } from '@/lib/nav';
import { L } from '@/i18n/i18n';
import { accessibleWorkspaces, signOut, useActiveWorkspace, useMe } from '@/app/session';
import { useWorkspaceStore } from '@/app/stores';
import { Button, Card, IconTile, ListRow, Page, Sheet, TopBar } from '@/components/ui';
import { Avatar } from '@/components/domain';
import { displayPhone } from '@/lib/phone';
import { isStandalone, useInstallPrompt } from '@/lib/device';

/** Shown when the browser cannot open its own install window (iPhone, or already dismissed). */
function InstallHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  const step = (icon: React.ReactNode, k: 'install_ios' | 'install_android') => (
    <li className="flex items-center gap-3 rounded-2xl bg-surface-2 p-3">{icon}<span className="font-medium"><L k={k} /></span></li>
  );
  return (
    <Sheet open={open} onClose={onClose} title="install_app">
      <ul className="flex flex-col gap-3">
        {step(<DotsThreeVertical size={30} weight="bold" className="shrink-0 text-brand" aria-hidden />, 'install_android')}
        {step(<Export size={30} weight="bold" className="shrink-0 text-brand" aria-hidden />, 'install_ios')}
      </ul>
      <Button className="mt-5" block size="lg" variant="primary" label="got_it" onClick={onClose} />
    </Sheet>
  );
}

export function AccountCard() {
  const { data: me } = useMe();
  const ws = useActiveWorkspace();
  const navigate = useNav();
  const qc = useQueryClient();
  const requirePick = useWorkspaceStore((s) => s.requirePick);
  const install = useInstallPrompt();
  const [help, setHelp] = useState(false);
  const canSwitch = accessibleWorkspaces(me).length > 1;
  return (
    <>
      <Card>
        <div className="flex items-center gap-4 border-b border-line pb-4">
          <Avatar path={me?.profile?.avatar_path} name={me?.profile?.full_name ?? ''} size={58} />
          <div className="min-w-0">
            <p className="truncate text-[20px] font-bold leading-tight">{me?.profile?.full_name}</p>
            <p className="money text-ink-2">{displayPhone(me?.profile?.phone)}</p>
            {ws && <p className="truncate text-[15px] text-ink-2">{ws.kind === 'restaurant' ? <>{ws.display_name_bn || ws.name} · <L k={`role_${ws.role}`} inline /></> : <L k="role_admin" inline />}</p>}
          </div>
        </div>
        {canSwitch && <ListRow leading={<IconTile icon={ArrowsLeftRight} tone="info" />} title={<L k="workspace_switch" />}
          onClick={() => { requirePick(true); qc.removeQueries({ queryKey: ['r'] }); navigate('/workspace'); }} />}
        <ListRow leading={<IconTile icon={Key} tone="due" />} title={<L k="change_password" />} onClick={() => navigate('/change-password')} />
        {!isStandalone() && <ListRow leading={<IconTile icon={install.available ? DownloadSimple : DeviceMobile} tone="brand" />} title={<L k="install_app" />}
          onClick={() => (install.available ? void install.install() : setHelp(true))} />}
      </Card>
      <Button className="mt-4 justify-center" variant="danger" size="lg" block icon={SignOut} label="logout"
        onClick={async () => { await signOut(); navigate('/login', { replace: true }); }} />
      <InstallHelp open={help} onClose={() => setHelp(false)} />
    </>
  );
}

export function AccountPage() {
  return (
    <>
      <TopBar title="nav_settings" />
      <Page><AccountCard /></Page>
    </>
  );
}
