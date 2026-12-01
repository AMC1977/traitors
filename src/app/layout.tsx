import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = { title: 'The Traitors Quiz' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0b0b10' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB">
      <body>{children}</body>
    </html>
  );
}
