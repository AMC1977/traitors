import type { Metadata } from 'next';
import { PlayerApp } from '@/components/play/PlayerApp';

export const metadata: Metadata = {
  title: 'The Traitors Quiz',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

/** Personal link. Rendered on the client only: no game data is in the page source. */
export default async function PlayPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <PlayerApp token={token} />;
}
