import { useNavigate } from 'react-router';
import { MagnifyingGlass } from '@phosphor-icons/react';
import { Button, EmptyState } from '@/components/ui';

export function NotFound() {
  const navigate = useNavigate();
  return (
    <main className="mx-auto max-w-md px-4 pt-20">
      <EmptyState icon={MagnifyingGlass} title="page_not_found" action={<Button size="lg" label="go_home" onClick={() => navigate('/')} />} />
    </main>
  );
}
