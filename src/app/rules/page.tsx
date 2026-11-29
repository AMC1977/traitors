import type { Metadata } from 'next';
import { RulesPage } from '@/components/rules/RulesPage';

export const metadata: Metadata = { title: 'Rules | The Traitors Quiz' };

export default function Rules() {
  return <RulesPage code={null} />;
}
