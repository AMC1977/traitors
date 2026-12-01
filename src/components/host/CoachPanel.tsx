'use client';

import type { CoachMessage, HostAction } from '@/lib/types';
import { fmtSeconds, fmtTime } from './api';
import type { TabProps } from './ui';
import { recommendedKey } from './YourMove';
import s from './host.module.css';

/** The one handler for a coach host_action button (confirms destructive ones). */
export function runCoachAction(action: HostAction, label: string, act: TabProps['act']): void {
  const destructive = action.type === 'remove_player' || action.type === 'appoint_replacement_traitor';
  if (destructive && !window.confirm(`${label}?`)) return;
  void act(action);
}

function MessageRow({ m, act, go }: { m: CoachMessage; go: boolean } & Pick<TabProps, 'act'>) {
  const cls = m.severity === 'problem' ? s.msgProblem : m.severity === 'action' ? s.msgAction : s.msgInfo;
  const tag = m.severity === 'problem' ? 'Problem' : m.severity === 'action' ? 'Action' : 'Note';
  return (
    <div className={cls}>
      <span className={m.severity === 'problem' ? s.badgeBad : m.severity === 'action' ? s.badgeWarn : s.badge}>{tag}</span>
      <span className={s.msgText}>{m.text}</span>
      {m.actions.map((a, i) =>
        a.kind === 'link' ? (
          <a key={i} className={s.btnSmall} href={a.href} target="_blank" rel="noopener">
            {a.label}
          </a>
        ) : (
          <button
            key={i}
            className={i === 0 ? `${s.btnPrimary} ${go ? s.go : ''}` : s.btnSmall}
            onClick={() => runCoachAction(a.action, a.label, act)}
          >
            {a.label}
          </button>
        ),
      )}
      {m.dismissable && (
        <button className={s.btnGhost} onClick={() => act({ type: 'dismiss_coach_message', messageId: m.id })}>
          Dismiss
        </button>
      )}
    </div>
  );
}

export function CoachPanel({ view, act }: TabProps) {
  const c = view.coach;
  const p = c.projection;
  const goKey = recommendedKey(view);
  return (
    <section className={s.coach} aria-label="Coach">
      <div>
        <div className={s.coachLabel}>Now</div>
        <div className={s.coachNow}>{c.now}</div>
        <div className={s.coachLabel} style={{ marginTop: 12 }}>Next</div>
        <div className={c.nextNeedsHost ? `${s.coachNext} ${s.needsHost}` : s.coachNext}>
          {c.nextNeedsHost && '▶ '}
          {c.next}
        </div>
      </div>
      <div>
        <div className={s.coachLabel}>Say this</div>
        <div className={s.sayThis}>
          {c.sayThis.length === 0 ? <p className={s.muted}>Nothing to read out yet.</p> : c.sayThis.map((line, i) => <p key={i}>{line}</p>)}
        </div>
      </div>
      <div>
        <div className={s.coachLabel}>{view.redacted ? 'Still to act' : 'For your eyes only'}</div>
        <div className={s.eyes}>
          {c.forYourEyes.length === 0 ? (
            <span className={s.muted}>{view.redacted ? 'Nobody to wait for.' : 'Nothing private to note.'}</span>
          ) : (
            <ul>
              {c.forYourEyes.map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          )}
        </div>
        {c.checklist && (
          <ul className={s.checklist} style={{ marginTop: 10 }}>
            {c.checklist.map((x) => (
              <li key={x.id} className={x.done ? s.checkDone : x.current ? s.checkCurrent : undefined}>
                <span>{x.done ? '✓' : x.current ? '▸' : '○'}</span>
                {x.label}
              </li>
            ))}
          </ul>
        )}
      </div>
      {p && (
        <div className={s.projection}>
          <span className={p.status === 'late' ? s.badgeBad : p.status === 'early' ? s.badgeWarn : s.badgeOk}>
            {p.status === 'late' ? 'Running late' : p.status === 'early' ? 'Running early' : 'On time'}
          </span>
          <span>
            Projected run {fmtSeconds(p.projectedRunSeconds)} against a {fmtSeconds(p.targetRunSeconds)} target (
            {p.deltaSeconds >= 0 ? '+' : '−'}
            {fmtSeconds(Math.abs(p.deltaSeconds))}), finishing about {fmtTime(p.projectedEndAt)}.
          </span>
          {c.fix && (
            <>
              <span className={s.muted}>
                Suggested: {c.fix.label} (projected {fmtSeconds(c.fix.projectedRunSecondsAfter)})
              </span>
              <button className={s.btnPrimary} onClick={() => act({ type: 'apply_coach_fix', fixId: c.fix!.id })}>
                Apply timing fix
              </button>
            </>
          )}
        </div>
      )}
      {c.messages.length > 0 && (
        <div className={s.msgs}>
          {c.messages.map((m) => (
            <MessageRow key={m.id} m={m} act={act} go={goKey === `coach:${m.id}`} />
          ))}
        </div>
      )}
    </section>
  );
}
