import type { Metadata } from 'next';
import { RulesPage } from '@/components/rules/RulesPage';

export const metadata: Metadata = { title: 'Rules | The Traitors Quiz' };

/** `/rules?mode=house` shows the generic house party rules. */
export default async function Rules({ searchParams }: { searchParams: Promise<{ mode?: string | string[] }> }) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.mode) ? sp.mode[0] : sp.mode;
  return <RulesPage code={null} mode={raw === 'house' ? 'house' : null} />;
}
