import type { Metadata } from 'next';
import { AuthorEditor } from '@/components/author/AuthorEditor';

export const metadata: Metadata = { title: 'The Traitors: write a sealed question set', referrer: 'no-referrer' };

export default function AuthorPage() {
  return <AuthorEditor />;
}
