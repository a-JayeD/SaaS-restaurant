import { useNav } from '@/lib/nav';
import { MagnifyingGlass } from '@phosphor-icons/react';
import { Button, EmptyState } from '@/components/ui';

export function NotFound() {
  const navigate = useNav();
  return (
    <main className="mx-auto max-w-md px-4 pt-20">
      <EmptyState icon={MagnifyingGlass} title="page_not_found" action={<Button size="lg" label="go_home" onClick={() => navigate('/')} />} />
    </main>
  );
}
