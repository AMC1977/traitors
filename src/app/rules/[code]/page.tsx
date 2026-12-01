import type { Metadata } from 'next';
import { RulesPage } from '@/components/rules/RulesPage';

export const metadata: Metadata = { title: 'Rules | The Traitors Quiz', robots: { index: false } };

export default async function SessionRules({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <RulesPage code={code} />;
}
