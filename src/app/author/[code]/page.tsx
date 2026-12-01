import type { Metadata } from 'next';
import { AuthorEditor } from '@/components/author/AuthorEditor';

export const metadata: Metadata = {
  title: 'The Traitors: edit a sealed question set',
  // The address carries a private key: keep it out of search engines and referrers.
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function AuthorEditPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ [k: string]: string | string[] | undefined }>;
}) {
  const { code } = await params;
  const sp = await searchParams;
  const key = typeof sp.key === 'string' ? sp.key : '';
  const clean = decodeURIComponent(code).toUpperCase();
  return <AuthorEditor key={clean} code={clean} editKey={key} />;
}
