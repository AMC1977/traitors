'use client';

import type { HostView, OriginRecord } from '@/lib/types';
import { fmtDateTime } from './api';
import s from './host.module.css';

function place(o: OriginRecord): string {
  return [o.city, o.region, o.country].filter(Boolean).join(', ') || 'Not known';
}

/** Console only: where the session was created and, for a house party, where the host joined from. */
export function OriginsCard({ view }: { view: HostView }) {
  const { creator, hosts } = view.origins;
  const rows: { what: string; o: OriginRecord }[] = [];
  if (creator) rows.push({ what: 'Created in the console', o: creator });
  for (const h of hosts) rows.push({ what: `Host joined: ${h.playerName || 'unnamed'}`, o: h });
  return (
    <details className={s.card}>
      <summary className={s.h2} style={{ cursor: 'pointer', margin: 0 }}>
        Hosted from
      </summary>
      {rows.length === 0 ? (
        <p className={s.muted}>Nothing recorded. This session was made before hosting details were kept.</p>
      ) : (
        <div className={s.tableScroll}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>What</th>
                <th>When</th>
                <th>IP address</th>
                <th>Rough location</th>
                <th>Device</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td>{r.what}</td>
                  <td>{fmtDateTime(r.o.at)}</td>
                  <td className={s.mono}>{r.o.ip}</td>
                  <td>{place(r.o)}</td>
                  <td>{r.o.device}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className={`${s.muted} ${s.small}`}>
        Shown only here in the console. An IP address is the connection (a home, office or mobile network), not a person. Browsers do not
        send a device name or MAC address, so neither can be recorded.
      </p>
    </details>
  );
}
