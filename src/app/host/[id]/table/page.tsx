import type { Metadata } from 'next';
import { TableView } from '@/components/host/TableView';

export const metadata: Metadata = { title: 'Rehearsal table' };

export default async function HostTablePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TableView sessionId={decodeURIComponent(id)} />;
}
