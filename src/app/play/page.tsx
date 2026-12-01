import type { Metadata } from 'next';
import { JoinFlow } from '@/components/play/JoinFlow';

export const metadata: Metadata = { title: 'Join | The Traitors Quiz', robots: { index: false } };

export default async function JoinPage({ searchParams }: { searchParams: Promise<{ code?: string | string[] }> }) {
  const sp = await searchParams;
  const raw = Array.isArray(sp.code) ? sp.code[0] : sp.code;
  const code = (raw ?? '').trim().toUpperCase().slice(0, 5);
  return <JoinFlow initialCode={code} />;
}
