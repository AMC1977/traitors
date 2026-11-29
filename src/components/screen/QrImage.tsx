'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/** QR code for `${origin}/play?code=XXXXX`, rendered client-side. */
export function joinUrl(joinCode: string): string {
  if (typeof window === 'undefined') return `/play?code=${joinCode}`;
  return `${window.location.origin}/play?code=${encodeURIComponent(joinCode)}`;
}

export function QrImage({ text, className, alt }: { text: string; className?: string; alt?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(text, { margin: 1, width: 600, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } })
      .then((url) => {
        if (!cancelled) setSrc(url);
      })
      .catch(() => {
        if (!cancelled) setSrc(null);
      });
    return () => {
      cancelled = true;
    };
  }, [text]);
  if (!src) return <div className={className} aria-label="QR code loading" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt ?? 'QR code'} className={className} />;
}

/** Join URL for the current origin, computed after mount (avoids hydration mismatch). */
export function useJoinUrl(joinCode: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(joinCode ? joinUrl(joinCode) : null);
  }, [joinCode]);
  return url;
}
