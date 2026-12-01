'use client';

import { useEffect, useState } from 'react';
import type { HostView } from '@/lib/types';
import { fmtAnswer, fmtNum, nameLookup, TabProps, TeamDot } from './ui';
import s from './host.module.css';

/** Tie-break progress and results (console run and results pages). */
export function TiebreakPanel({ view }: { view: HostView }) {
  const tb = view.tiebreak;
  if (!tb) return null;
  const name = nameLookup(view);
  const resultOf = new Map((tb.results ?? []).map((r) => [r.key, r]));
  const unit = tb.question.unit ? ` ${tb.question.unit}` : '';
  return (
    <div className={s.card}>
      <div className={s.row}>
        <h2 className={s.h2} style={{ margin: 0 }}>Tie-break</h2>
        {view.finalResults?.decidedByTiebreak && <span className={s.badgeGold}>The win was decided by the tie-break</span>}
      </div>
      <p style={{ fontSize: 17, margin: '8px 0 4px' }}>{tb.question.text}</p>
      <p style={{ margin: 0 }}>
        Answer: <strong className={s.correctCell}>{fmtAnswer(tb.question.answer, tb.question.unit)}{unit}</strong>
      </p>
      {tb.question.funFact && <p className={`${s.muted} ${s.small}`}>{tb.question.funFact}</p>}
      <table className={s.table} style={{ marginTop: 8 }}>
        <thead>
          <tr>
            <th>Party</th>
            <th>Guesses</th>
            <th>Used guess</th>
            <th>Off by</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {tb.parties.map((p) => {
            const r = resultOf.get(p.key);
            const guesses = tb.guesses.filter((g) => p.memberIds.includes(g.playerId));
            const won = tb.winnerKeys?.includes(p.key);
            return (
              <tr key={p.key}>
                <td>
                  <span className={s.row}>
                    <TeamDot colour={p.colour} />
                    {p.label}
                    {p.kind === 'traitor' && <span className={s.badge}>traitor</span>}
                  </span>
                </td>
                <td className={s.small}>
                  {guesses.length === 0
                    ? <span className={s.muted}>none yet ({p.memberIds.length} can guess)</span>
                    : guesses.map((g) => `${name(g.playerId)} ${fmtAnswer(g.value, tb.question.unit)}`).join(' · ')}
                </td>
                <td>{r ? (r.guess == null ? 'no guess' : `${fmtAnswer(r.guess, tb.question.unit)}${unit}`) : ''}</td>
                <td>{r?.distance != null ? fmtNum(r.distance) : ''}</td>
                <td>{won && <span className={s.badgeGold}>Winner</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className={`${s.muted} ${s.small}`}>A team&apos;s guess is the median of its members&apos; guesses. Closest wins.</p>
    </div>
  );
}

/** Setup: the session's tie-break question, editable or picked from the bank. */
export function TiebreakSetup({ view, act }: TabProps) {
  const q = view.tiebreakQuestion;
  const locked = view.questionsLocked;
  const [text, setText] = useState(q?.text ?? '');
  const [answer, setAnswer] = useState(q ? String(q.answer) : '');
  const [unit, setUnit] = useState(q?.unit ?? '');
  const [fact, setFact] = useState(q?.funFact ?? '');
  const key = q ? `${q.id}|${q.text}|${q.answer}|${q.unit ?? ''}|${q.funFact ?? ''}` : '';
  useEffect(() => {
    setText(q?.text ?? '');
    setAnswer(q ? String(q.answer) : '');
    setUnit(q?.unit ?? '');
    setFact(q?.funFact ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const num = Number(answer);
  const valid = text.trim().length > 0 && answer.trim() !== '' && Number.isFinite(num);
  const dirty = !q || text !== q.text || answer !== String(q.answer) || unit !== (q.unit ?? '') || fact !== (q.funFact ?? '');

  return (
    <div className={s.card}>
      <div className={s.row}>
        <h2 className={s.h2} style={{ margin: 0 }}>Tie-break question</h2>
        <span className={`${s.muted} ${s.small}`}>Used only if first place is tied at the end. Closest number wins.</span>
      </div>
      <div className={s.stack} style={{ marginTop: 10 }}>
        <label className={s.label}>
          Question
          <input className={s.inputWide} disabled={locked} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <div className={s.row}>
          <label className={s.label}>
            Answer (a number)
            <input className={s.input} disabled={locked} inputMode="decimal" value={answer} onChange={(e) => setAnswer(e.target.value)} />
          </label>
          <label className={s.label}>
            Unit (optional)
            <input className={s.input} disabled={locked} value={unit} placeholder="e.g. metres" onChange={(e) => setUnit(e.target.value)} />
          </label>
        </div>
        <label className={s.label}>
          Fun fact (optional)
          <input className={s.inputWide} disabled={locked} value={fact} onChange={(e) => setFact(e.target.value)} />
        </label>
        <div className={s.row}>
          <button
            className={s.btnPrimary}
            disabled={locked || !valid || !dirty}
            onClick={() =>
              act({
                type: 'set_tiebreak_question',
                question: { text: text.trim(), answer: num, unit: unit.trim() || undefined, funFact: fact.trim() || undefined },
              })
            }
          >
            Save tie-break question
          </button>
          <button className={s.btn} disabled={locked} onClick={() => act({ type: 'pick_tiebreak_question' })}>
            Pick another from the bank
          </button>
          {view.tiebreakBank.length > 0 && (
            <select
              className={s.select}
              disabled={locked}
              value=""
              onChange={(e) => e.target.value && act({ type: 'pick_tiebreak_question', questionId: e.target.value })}
              aria-label="Choose from the bank"
            >
              <option value="">Choose from the bank…</option>
              {view.tiebreakBank.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.text.slice(0, 80)} ({fmtAnswer(b.answer, b.unit)}
                  {b.unit ? ` ${b.unit}` : ''})
                </option>
              ))}
            </select>
          )}
        </div>
        {locked && <p className={`${s.muted} ${s.small}`}>Locked while the briefings are published.</p>}
      </div>
    </div>
  );
}

const OUTCOME_TEXT: Record<string, string> = {
  all_split: 'Everyone split: the jackpot is shared.',
  one_steals: 'One party stole and takes the whole jackpot.',
  splitter_takes: 'Two or more stole, so the splitter takes the jackpot.',
  all_steal: 'Everyone stole: nobody gets the jackpot.',
};

/** Split-or-steal showdown: parties, every member's pick (host only), decisions and payouts. */
export function SplitStealPanel({ view }: { view: HostView }) {
  const ss = view.splitSteal;
  if (!ss) return null;
  const name = nameLookup(view);
  const resultOf = new Map((ss.results ?? []).map((r) => [r.key, r]));
  return (
    <div className={s.card}>
      <div className={s.row}>
        <h2 className={s.h2} style={{ margin: 0 }}>Split or steal</h2>
        <span className={s.badgeGold}>Jackpot {ss.jackpotDisplay}</span>
        {view.finalResults?.decidedBy === 'split_steal' && <span className={s.badgeGold}>Decided the win</span>}
      </div>
      <table className={s.table} style={{ marginTop: 8 }}>
        <thead>
          <tr>
            <th>Party</th>
            <th>Points in</th>
            <th>Picks</th>
            <th>Decision</th>
            <th>Payout</th>
          </tr>
        </thead>
        <tbody>
          {ss.parties.map((p) => {
            const r = resultOf.get(p.key);
            const picks = p.memberIds.map((id) => ({ id, pick: ss.picks.find((x) => x.playerId === id) }));
            const won = ss.winnerKeys?.includes(p.key);
            return (
              <tr key={p.key}>
                <td>
                  <span className={s.row}>
                    <TeamDot colour={p.colour} />
                    {p.label}
                    {p.kind === 'traitor' && <span className={s.badge}>traitor</span>}
                    {won && <span className={s.badgeGold}>Winner</span>}
                  </span>
                </td>
                <td>{p.display}</td>
                <td className={s.small}>
                  {picks.map(({ id, pick }) => (
                    <span key={id} style={{ marginRight: 8, whiteSpace: 'nowrap' }}>
                      {name(id)}{' '}
                      {pick ? (
                        <strong className={pick.choice === 'steal' ? s.roleTraitor : s.correctCell}>{pick.choice}</strong>
                      ) : (
                        <span className={s.muted}>no pick</span>
                      )}
                    </span>
                  ))}
                </td>
                <td>
                  {r ? (
                    <>
                      <strong className={r.decision === 'steal' ? s.roleTraitor : s.correctCell}>{r.decision.toUpperCase()}</strong>{' '}
                      <span className={`${s.muted} ${s.small}`}>
                        ({r.steals} of {r.chose} chose steal)
                      </span>
                    </>
                  ) : (
                    ''
                  )}
                </td>
                <td>{r ? r.payoutDisplay : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {ss.outcome && <p style={{ margin: '8px 0 0' }}>{OUTCOME_TEXT[ss.outcome] ?? ss.outcome}</p>}
      {ss.crownPassedTo && ss.crownPassedTo.length > 0 && (
        <p className={s.muted} style={{ margin: '4px 0 0' }}>
          The crown passes to {ss.crownPassedTo.join(', ')}.
        </p>
      )}
      <p className={`${s.muted} ${s.small}`}>A team steals only if a strict majority of those who chose picked steal. A traitor with no pick splits.</p>
    </div>
  );
}
