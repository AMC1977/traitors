import type { Metadata } from 'next';
import { SessionConsole } from '@/components/host/SessionConsole';

export const metadata: Metadata = { title: 'Console: The Traitors Quiz' };

export default async function HostSessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SessionConsole sessionId={decodeURIComponent(id)} />;
}
