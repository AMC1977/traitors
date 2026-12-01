import type { Metadata } from 'next';
import { BigScreen } from '@/components/screen/BigScreen';

export const metadata: Metadata = { title: 'The Traitors: big screen' };

export default async function ScreenPage({ params }: { params: Promise<{ screenToken: string }> }) {
  const { screenToken } = await params;
  return <BigScreen screenToken={decodeURIComponent(screenToken)} />;
}
