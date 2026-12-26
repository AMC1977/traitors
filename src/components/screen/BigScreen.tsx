'use client';

import { useEffect, useRef, useState } from 'react';
import type { AnswerSpread, PublicAwards, PublicHouseResult, PublicLeaderboardEntry, PublicTeam, Role, ScreenStage, ScreenView } from '@/lib/types';
import { OPTION_LETTERS } from '@/lib/types';
import { usePoll } from '@/lib/client/usePoll';
import { formatClock, useCountdown } from '@/lib/client/countdown';
import { Garland } from './Garland';
import { QrImage, useJoinUrl } from './QrImage';
import { audioReady, play, unlockAudio, type SoundName } from './sound';
import s from './screen.module.css';

type Stage<T extends ScreenStage['type']> = Extract<ScreenStage, { type: T }>;

// ---------------------------------------------------------------------------
// Helpers

function useTeams(v: ScreenView) {
  const m = new Map(v.teams.map((t) => [t.id, t]));
  return (id: string): PublicTeam | undefined => m.get(id);
}

/** Animates a number towards `value`, starting from `from` (or the previous value). */
function CountUp({ value, from, delayMs = 0, durationMs = 1400 }: { value: number; from?: number; delayMs?: number; durationMs?: number }) {
  const [shown, setShown] = useState(from ?? value);
  const shownRef = useRef(shown);
  shownRef.current = shown;
  useEffect(() => {
    const start = from ?? shownRef.current;
    if (start === value) {
      setShown(value);
      return;
    }
    setShown(start);
    let raf = 0;
    let t0 = 0;
    const timeout = window.setTimeout(() => {
      const step = (t: number) => {
        if (!t0) t0 = t;
        const k = Math.min(1, (t - t0) / durationMs);
        const eased = 1 - Math.pow(1 - k, 3);
        setShown(Math.round(start + (value - start) * eased));
        if (k < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }, delayMs);
    return () => {
      window.clearTimeout(timeout);
      cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, from]);
  return <>{shown}</>;
}

/** House party session (one table, pot against a target). Absent mode = teams. */
function isHouse(v: ScreenView): boolean {
  return v.mode === 'house';
}

function andList(xs: string[]): string {
  return xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

function Swatch({ colour }: { colour: string }) {
  return <span className={s.swatch} style={{ background: colour, color: colour }} />;
}

/** Which sound (if any) a view calls for, keyed so each cue plays once. */
function cueFor(v: ScreenView): { key: string; sound: SoundName | null } | null {
  const st = v.stage;
  switch (st.type) {
    case 'nextUp':
      return { key: `nu:${st.label}`, sound: 'card' };
    case 'question':
      return st.stage === 'answer' ? { key: `qa:${st.number}`, sound: 'open' } : { key: `qd:${st.number}`, sound: null };
    case 'questionReveal':
      return { key: `qr:${st.number}`, sound: 'reveal' };
    case 'tableReveal': {
      const cur = st.teams.find((t) => t.teamId === st.currentTeamId);
      let sound: SoundName | null = null;
      if (st.beat === 'NAME' && cur) sound = cur.banishedName ? 'banish' : 'faithful';
      if (st.beat === 'ROLE' && cur?.role) sound = cur.role === 'traitor' ? 'traitor' : 'faithful';
      if (st.beat === 'VOTES') sound = 'tick';
      return { key: `tr:${st.table}:${st.beat}:${st.currentTeamId ?? ''}`, sound };
    }
    case 'finalDecisionReveal':
      return { key: 'fdr', sound: 'reveal' };
    case 'finale': {
      const cur = st.teams.find((t) => t.teamId === st.currentTeamId);
      let sound: SoundName | null = null;
      if (st.beat === 'VERDICT' && cur) sound = cur.traitorNames && cur.traitorNames.length > 0 ? 'traitor' : 'faithful';
      if (st.beat === 'POT' && cur) sound = cur.heldBy && cur.heldBy !== 'team' ? 'steal' : 'reveal';
      if (st.beat === 'WINNER') sound = 'fanfare';
      if (st.beat === 'DETECTIVE' || st.beat === 'AWARDS') sound = 'reveal';
      if (st.beat === 'LEADERBOARD') sound = 'card';
      return { key: `fi:${st.beat}:${st.currentTeamId ?? ''}`, sound };
    }
    case 'tiebreakQuestion':
      return { key: 'tbq', sound: 'open' };
    case 'splitStealTalk':
      return { key: 'sst', sound: 'card' };
    case 'splitStealChoose':
      return { key: 'ssc', sound: 'open' };
    case 'splitStealReveal': {
      let sound: SoundName | null = null;
      if (st.beat === 'JACKPOT') sound = 'reveal';
      if (st.beat === 'CHOICE') {
        const cur = st.parties.find((p) => p.key === st.currentPartyKey);
        sound = cur?.decision === 'steal' ? 'traitor' : 'faithful';
      }
      if (st.beat === 'OUTCOME') sound = st.outcome === 'all_steal' ? 'banish' : st.outcome === 'all_split' ? 'fanfare' : 'steal';
      return { key: `ssr:${st.beat}:${st.currentPartyKey ?? ''}`, sound };
    }
    case 'tiebreakReveal': {
      const sound: SoundName = st.beat === 'WINNER' ? 'fanfare' : st.beat === 'ANSWER' ? 'reveal' : 'tick';
      return { key: `tbr:${st.beat}:${st.currentPartyKey ?? ''}`, sound };
    }
    case 'successor':
      return { key: `su:${st.table}`, sound: 'traitor' };
    case 'roleCheck':
      return { key: `rc:${st.table}`, sound: 'card' };
    case 'eyesDown':
      return { key: `ed:${st.round}`, sound: 'card' };
    case 'houseFinale': {
      const cur = st.players.find((p) => p.current);
      let sound: SoundName | null = null;
      if (st.beat === 'TARGET') sound = 'reveal';
      // PLAYER_ROLE: the role sound plays when the card turns (HouseRoleCard), not here.
      if (st.beat === 'PLAYER_ROLE') sound = 'card';
      if (st.beat === 'WINNER') sound = st.outcome === 'traitors' ? 'steal' : st.outcome === 'faithful' ? 'fanfare' : 'banish';
      if (st.beat === 'DETECTIVE' || st.beat === 'AWARDS') sound = 'reveal';
      return { key: `hf:${st.beat}:${cur?.name ?? ''}`, sound };
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------

export function BigScreen({ screenToken: firstToken }: { screenToken: string }) {
  const [screenToken, setScreenToken] = useState(firstToken);
  const poll = usePoll<ScreenView>(`/api/screen/${encodeURIComponent(screenToken)}`);
  const v = poll.data;
  const remaining = useCountdown(v?.timer ?? null, poll.serverOffsetMs);
  const [unlocked, setUnlocked] = useState(false);
  const lastCue = useRef<string | null>(null);

  // A replay: follow the players to the new game without a reload, so sound stays on.
  const next = v?.nextScreenToken ?? null;
  useEffect(() => {
    if (!next || next === screenToken) return;
    lastCue.current = null;
    window.history.replaceState(null, '', `/screen/${encodeURIComponent(next)}`);
    setScreenToken(next);
  }, [next, screenToken]);

  // Sound cues.
  useEffect(() => {
    if (!v) return;
    const cue = cueFor(v);
    const key = cue ? `${v.phase}:${cue.key}` : `${v.phase}`;
    if (lastCue.current === null) {
      lastCue.current = key; // do not replay on first load
      return;
    }
    if (key === lastCue.current) return;
    lastCue.current = key;
    if (cue?.sound && v.soundOn && audioReady()) play(cue.sound);
  }, [v]);

  const rejoinUrl = useJoinUrl(v?.joinCode);

  const enableSound = async () => {
    if (await unlockAudio()) setUnlocked(true);
  };

  if (!v) {
    return (
      <div className={s.outer} onClick={enableSound}>
        <div className={s.stage}>
          <div className={s.body}>
            {poll.error ? (
              <>
                <div className={s.kicker}>Big screen</div>
                <h1 className={s.title}>{poll.error.error === 'not_found' ? 'This screen link is not valid.' : 'Connecting…'}</h1>
              </>
            ) : (
              <h1 className={s.title}>The Traitors</h1>
            )}
          </div>
        </div>
      </div>
    );
  }

  const st = v.stage;
  const house = isHouse(v);
  const showStrip =
    ['question', 'questionReveal', 'tableDiscuss', 'tableVote', 'tableReveal', 'finalDecision', 'finalDecisionReveal', 'nextUp', 'eyesDown', 'successor', 'roleCheck'].includes(st.type);
  const timed = !!v.timer && (v.timer.endsAt != null || v.timer.paused);
  const urgent = remaining != null && remaining <= 5000 && (st.type === 'question' || st.type === 'tableVote' || st.type === 'finalDecision');

  return (
    <div className={s.outer} onClick={enableSound}>
      {/* House: fill the whole viewport (a tablet in landscape is nearer 4:3 than 16:9). */}
      <div className={house ? s.stageFill : s.stage}>
        <Garland />
        <div className={s.topbar}>
          <div className={s.topSide}>{v.timer?.paused && <div className={s.pausedTag}>Paused</div>}</div>
          <div className={s.topMid}>{showStrip && (house && v.house ? <HouseBar pot={v.house.potDisplay} target={v.house.potTarget} /> : <PotsStrip v={v} />)}</div>
          <div className={s.topSide} style={{ justifyContent: 'flex-end' }}>
            {timed && st.type !== 'briefing' && st.type !== 'eyesDown' && <div className={urgent ? s.clockLow : s.clock}>{formatClock(remaining)}</div>}
          </div>
        </div>
        <FitBox key={st.type}>
          <StageView v={v} remaining={remaining} />
        </FitBox>
        <div className={s.footerBar}>
          {st.type !== 'lobby' && st.type !== 'notOpen' && (
            <>
              <div className={s.miniQr}>{rejoinUrl && <QrImage text={rejoinUrl} alt="Scan to rejoin" />}</div>
              <div className={s.footer}>
                {house ? 'Phone dropped out? Scan to rejoin' : 'Lost your link? Scan to rejoin'}, or use code {v.joinCode}
              </div>
            </>
          )}
        </div>
        {v.soundOn && !unlocked && (
          <button className={s.soundHint} onClick={enableSound}>
            Click to enable sound
          </button>
        )}
        {!poll.online && <div className={s.offline}>Reconnecting…</div>}
      </div>
    </div>
  );
}

/**
 * Fills the space between the top bar and the footer. Content keeps its
 * designed size and is scaled down (never up) when it would not fit, so nothing
 * ever overlaps the strip or the footer.
 */
function FitBox({ children }: { children: React.ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ k: 1, dy: 0 });
  useEffect(() => {
    const o = outer.current;
    const i = inner.current;
    if (!o || !i) return;
    const measure = () => {
      const oh = o.clientHeight;
      const ow = o.clientWidth;
      const ih = i.offsetHeight;
      const iw = i.scrollWidth;
      if (!oh || !ih) return;
      const k = Math.min(1, oh / ih, ow / Math.max(iw, 1));
      const dy = Math.max(0, (oh - ih * k) / 2);
      setFit((f) => (Math.abs(f.k - k) < 0.002 && Math.abs(f.dy - dy) < 0.5 ? f : { k, dy }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(o);
    ro.observe(i);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={outer} className={s.fitOuter}>
      <div
        ref={inner}
        className={s.fitInner}
        style={{ transform: `translateY(${fit.dy}px) scale(${fit.k})` }}
      >
        {children}
      </div>
    </div>
  );
}

function PotsStrip({ v }: { v: ScreenView }) {
  return (
    <div className={s.strip}>
      {v.teams.map((t) => (
        <div key={t.id} className={s.pot} style={{ borderColor: t.colour }}>
          <Swatch colour={t.colour} />
          <span className={s.potName}>{t.name}</span>
          <span className={s.potLiving}>
            {t.living}/{t.startingSize}
          </span>
          <span className={s.potValue}>
            <CountUp value={t.potDisplay} />
          </span>
        </div>
      ))}
    </div>
  );
}

function StageView({ v, remaining }: { v: ScreenView; remaining: number | null }) {
  const st = v.stage;
  if (isHouse(v)) {
    switch (st.type) {
      case 'lobby':
        return <HouseLobby v={v} st={st} />;
      case 'eyesDown':
        return <EyesDown st={st} remaining={remaining} />;
      case 'question':
        return <QuestionStage v={v} st={st} />;
      case 'questionReveal':
        return <HouseReveal v={v} st={st} />;
      case 'tableDiscuss':
        return <HouseTableDiscuss v={v} st={st} />;
      case 'tableVote':
        return <HouseTableVote st={st} />;
      case 'tableReveal':
        return <HouseTableReveal st={st} />;
      case 'finalDecision':
        return <HouseFinalDecision st={st} />;
      case 'finalDecisionReveal':
        return <HouseFinalDecisionReveal st={st} />;
      case 'houseFinale':
        return <HouseFinale v={v} st={st} />;
      case 'ended':
        if (st.house) return <HouseEnded v={v} st={st} house={st.house} />;
        break;
      default:
        break;
    }
  }
  switch (st.type) {
    case 'notOpen':
      return (
        <div className={s.enter}>
          <div className={s.kicker}>{v.sessionName}</div>
          <h1 className={s.titleGold}>The Traitors</h1>
          <div className={s.sub}>The game will start soon.</div>
        </div>
      );
    case 'lobby':
      return <Lobby v={v} st={st} />;
    case 'briefing':
      return <Briefing v={v} st={st} remaining={remaining} />;
    case 'roles':
      return (
        <div className={s.enter}>
          <div className={s.kicker}>Your role</div>
          <h1 className={s.title}>Check your phone. Tell nobody.</h1>
          <div className={s.sub}>
            There {st.traitorCount === 1 ? 'is' : 'are'} <strong style={{ color: 'var(--gold)' }}>{st.traitorCount}</strong>{' '}
            {st.traitorCount === 1 ? 'traitor' : 'traitors'} among you.
          </div>
          <div style={{ width: '40em', margin: '3em auto 0' }}>
            <div className={s.meter}>
              <div className={s.meterFill} style={{ width: `${st.total ? (100 * st.confirmed) / st.total : 0}%` }} />
            </div>
            <div className={s.sub} style={{ fontSize: '2em' }}>
              {st.confirmed} of {st.total} ready
            </div>
          </div>
        </div>
      );
    case 'successor':
      return <SuccessorStage st={st} />;
    case 'roleCheck':
      return <RoleCheckStage st={st} />;
    case 'nextUp':
      return (
        <div className={s.nextUp} key={st.label}>
          <div className={s.kicker}>Next up</div>
          <h1 className={s.nextUpLabel}>{st.label}</h1>
        </div>
      );
    case 'question':
      return <QuestionStage v={v} st={st} />;
    case 'questionReveal':
      return <RevealStage v={v} st={st} />;
    case 'tableDiscuss':
      return <TableDiscuss v={v} st={st} />;
    case 'tableVote':
      return <TableVote v={v} st={st} />;
    case 'tableReveal':
      return <TableReveal v={v} st={st} />;
    case 'finalDecision':
      return <FinalDecision v={v} st={st} />;
    case 'finalDecisionReveal':
      return <FinalDecisionReveal v={v} st={st} />;
    case 'finale':
      return <Finale v={v} st={st} />;
    case 'tiebreakQuestion':
      return <TiebreakQuestionStage st={st} />;
    case 'splitStealTalk':
      return <SplitStealTalkStage st={st} />;
    case 'splitStealChoose':
      return <SplitStealChooseStage st={st} />;
    case 'splitStealReveal':
      return <SplitStealRevealStage st={st} />;
    case 'tiebreakReveal':
      return <TiebreakRevealStage st={st} />;
    case 'ended':
      if (st.house) return <HouseEnded v={v} st={st} house={st.house} />;
      return (
        <div className={s.enter} style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <div className={s.kicker}>Final results</div>
          <Leaderboard entries={st.leaderboard} showWinner />
          {st.awards !== undefined && <AwardCards awards={st.awards} compact />}
          <Detective d={st.detective} />
        </div>
      );
    case 'eyesDown':
      return <EyesDown st={st} remaining={remaining} />;
    case 'houseFinale':
      return <HouseFinale v={v} st={st} />;
  }
}

// ---------------------------------------------------------------------------

function Lobby({ v, st }: { v: ScreenView; st: Stage<'lobby'> }) {
  const url = useJoinUrl(v.joinCode);
  const team = useTeams(v);
  const joined = st.teams.reduce((n, t) => n + t.players.filter((p) => p.joined).length, 0);
  const total = st.teams.reduce((n, t) => n + t.players.length, 0);
  return (
    <div className={s.lobby}>
      <div className={s.qr}>{url && <QrImage text={url} alt="Scan to join" />}</div>
      <div>
        <div className={s.kicker}>{v.sessionName}</div>
        <h1 className={s.title} style={{ fontSize: '4.4em' }}>
          Open your link, or scan to join
        </h1>
        <div className={s.code}>{v.joinCode}</div>
        <div className={s.sub} style={{ marginTop: 0, fontSize: '2em' }}>
          {url ? url.replace(/^https?:\/\//, '') : ''} · {joined} of {total} phones in
        </div>
        <div className={s.lobbyTeams}>
          {st.teams.map((t) => {
            const pt = team(t.teamId);
            return (
              <div key={t.teamId} className={s.lobbyTeam} style={{ borderColor: pt?.colour }}>
                <h3 style={{ color: pt?.colour }}>{pt?.name}</h3>
                <div className={s.names}>
                  {t.players.map((p, i) => (
                    <span key={i} className={p.joined ? s.nameJoined : s.name}>
                      {p.name}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Briefing({ v, st, remaining }: { v: ScreenView; st: Stage<'briefing'>; remaining: number | null }) {
  const sections = st.rules.sections;
  const n = Math.max(1, sections.length);
  const dur = v.timer?.durationMs ?? null;
  let idx = 0;
  if (dur && remaining != null) {
    const elapsed = Math.max(0, dur - remaining);
    idx = Math.min(n - 1, Math.floor(elapsed / (dur / n)));
  }
  const sec = sections[idx];
  if (!sec) return <h1 className={s.title}>Listen to the games master</h1>;
  return (
    <div className={s.rulesCard} key={idx}>
      <div className={`${s.kicker} ${s.enter}`}>The rules · {formatClock(remaining)}</div>
      <div className={s.enter}>
        <h2>{sec.title}</h2>
        <ol>
          {sec.items.map((it, i) => (
            <li key={i}>{it}</li>
          ))}
        </ol>
      </div>
      <div className={s.dots}>
        {sections.map((_, i) => (
          <span key={i} className={i === idx ? s.dotOn : s.dotOff} />
        ))}
      </div>
    </div>
  );
}

function QuestionStage({ v, st }: { v: ScreenView; st: Stage<'question'> }) {
  const team = useTeams(v);
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div className={s.qHead}>
        <span>Round {st.round}</span>
        <span>Question {st.number} of 11</span>
        <span>{st.value} points</span>
      </div>
      <h1 className={s.qText}>{st.text}</h1>
      {st.stage === 'answer' && <div className={s.answerNow}>Answer now</div>}
      <div className={s.options}>
        {st.options.map((o, i) => (
          <div key={i} className={s.option}>
            <span className={s.letter}>{OPTION_LETTERS[i]}</span>
            <span>{o}</span>
          </div>
        ))}
      </div>
      <div className={s.counts}>
        {isHouse(v) ? (
          st.stage === 'discuss' ? (
            <span className={s.count} style={{ color: 'var(--muted)' }}>Talk it over at the table. Answer on your phone when you are ready.</span>
          ) : (
            <span className={s.count}>
              Answers in: {st.teams[0]?.answered ?? 0} of {st.teams[0]?.living ?? 0}
            </span>
          )
        ) : st.stage === 'discuss' ? (
          <span className={s.count} style={{ color: 'var(--muted)' }}>Talk it over with your team. Answer on your phone when you are ready.</span>
        ) : (
          st.teams.map((t) => {
            const pt = team(t.teamId);
            return (
              <span key={t.teamId} className={s.count}>
                {pt && <Swatch colour={pt.colour} />}
                {pt?.name} {t.answered} of {t.living} answered
              </span>
            );
          })
        )}
      </div>
    </div>
  );
}

function RevealStage({ v, st }: { v: ScreenView; st: Stage<'questionReveal'> }) {
  const team = useTeams(v);
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div className={s.qHead}>
        <span>Round {st.round}</span>
        <span>Question {st.number} of 11</span>
      </div>
      <h1 className={s.qTextSmall}>{st.text}</h1>
      <div className={s.optionsSmall}>
        {st.options.map((o, i) => (
          <div key={i} className={i === st.correctIndex ? s.optionCorrect : s.optionDim}>
            <span className={s.letter}>{OPTION_LETTERS[i]}</span>
            <span>{o}</span>
          </div>
        ))}
      </div>
      {st.funFact && <div className={s.funFact}>{st.funFact}</div>}
      <div className={s.teamResults}>
        {st.teams.map((t) => {
          const pt = team(t.teamId);
          return (
            <div key={t.teamId} className={`${s.teamResult} ${s.enter}`} style={{ borderColor: pt?.colour, animationDelay: '0.6s' }}>
              <span style={{ color: pt?.colour, fontWeight: 700 }}>{pt?.name}</span>
              <strong>
                {t.correct} of {t.living}
              </strong>
              <ScreenSpread spread={t.spread} correctIndex={st.correctIndex} />
              <div className={s.resultLine}>
                {t.gainedDisplay > 0 && <span className={s.gain}>+{t.gainedDisplay}</span>}
                <span>
                  Pot <CountUp from={t.potBeforeDisplay} value={t.potAfterDisplay} delayMs={1200} />
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function tableTitle(t: 1 | 2 | 3) {
  return t === 3 ? 'The final vote' : `Round table ${t}`;
}

function Jurors({ v }: { v: ScreenView }) {
  const banished = v.revealedRoles.filter((r) => r.table != null);
  if (banished.length === 0) return null;
  return (
    <div className={s.jurors}>
      The jury:{' '}
      {banished.map((r, i) => (
        <span key={r.playerId}>
          {i > 0 && ', '}
          {r.name} ({r.role === 'traitor' ? 'traitor' : 'faithful'})
        </span>
      ))}
    </div>
  );
}

function TableDiscuss({ v, st }: { v: ScreenView; st: Stage<'tableDiscuss'> }) {
  const team = useTeams(v);
  return (
    <div style={{ width: '100%' }}>
      <div className={s.kicker}>{tableTitle(st.table)}</div>
      <h1 className={s.title} style={{ fontSize: '4.6em' }}>
        {st.table === 3 ? 'End the game, or banish once more?' : 'Who do you trust?'}
      </h1>
      <div className={s.tableGrid}>
        {st.teams.map((t) => {
          const pt = team(t.teamId);
          return (
            <div key={t.teamId} className={s.tableTeam} style={{ borderColor: pt?.colour }}>
              <h3 style={{ color: pt?.colour }}>{pt?.name}</h3>
              {!t.eligible && <div className={s.sitsOut}>Two left: sits out</div>}
              <div className={s.history}>
                {t.history.map((h) => (
                  <div key={h.number} className={s.histItem}>
                    <small>Q{h.number}</small>
                    {h.correct}/{h.living}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <Jurors v={v} />
    </div>
  );
}

/** VOTE_GRACE headline. */
function WaitingFor({ names }: { names: string[] }) {
  return (
    <>
      Waiting for <span style={{ color: 'var(--gold)' }}>{andList(names) || 'the last vote'}</span>
      <span className={s.sub} style={{ display: 'block', marginTop: '0.6em', fontSize: '0.45em' }}>
        When the clock runs out, the game votes for you at random.
      </span>
    </>
  );
}

/** TABLE_SUCCESSOR and ROLE_CHECK, both modes. Never says who. */
function SuccessorStage({ st }: { st: Stage<'successor'> }) {
  const many = st.traitorNames.length > 1;
  return (
    <div className={s.enter} key="successor">
      <div className={s.kicker}>{tableTitle(st.table)}</div>
      <h1 className={s.titleGold}>{many ? 'The traitors are naming successors' : 'The traitor is naming a successor'}</h1>
      <div className={s.sub}>
        {andList(st.traitorNames)} {many ? 'are' : 'is'} choosing in secret. One of you is about to become a traitor.
      </div>
    </div>
  );
}

function RoleCheckStage({ st }: { st: Stage<'roleCheck'> }) {
  return (
    <div className={s.enter} key="roleCheck">
      <div className={s.kicker}>Role check</div>
      {st.successors > 0 ? (
        <h1 className={s.titleGold}>{st.successors > 1 ? 'The traitors have named their successors' : 'The traitor has named a successor'}</h1>
      ) : (
        <h1 className={s.title}>Check your role</h1>
      )}
      <div className={s.sub}>Everyone: hold to check your role on your phone. Tell nobody.</div>
    </div>
  );
}

function TableVote({ v, st }: { v: ScreenView; st: Stage<'tableVote'> }) {
  const team = useTeams(v);
  return (
    <div style={{ width: '100%' }}>
      <div className={s.kicker}>{tableTitle(st.table)}</div>
      <h1 className={s.title} style={{ fontSize: '5em' }}>
        {st.waitingFor ? <WaitingFor names={st.waitingFor} /> : st.stage === 'revote' ? 'A tie. Vote again.' : 'Vote now. Everyone must vote.'}
      </h1>
      <div className={s.tableGrid}>
        {st.teams.map((t) => {
          const pt = team(t.teamId);
          const active = st.stage === 'revote' ? t.revoting : t.voting;
          return (
            <div key={t.teamId} className={s.tableTeam} style={{ borderColor: pt?.colour, opacity: active ? 1 : 0.55 }}>
              <h3 style={{ color: pt?.colour }}>{pt?.name}</h3>
              {active ? (
                <>
                  <div className={s.big}>
                    {t.voted} of {t.living} votes in
                  </div>
                  <div className={s.meter}>
                    <div className={s.meterFill} style={{ width: `${t.living ? (100 * t.voted) / t.living : 0}%` }} />
                  </div>
                </>
              ) : (
                <div className={s.sitsOut}>
                  {t.skipReason === 'two_left'
                    ? 'Two left: sits out'
                    : t.skipReason === 'chose_end'
                      ? 'Chose to end the game'
                      : st.stage === 'revote'
                        ? 'Not tied: waiting'
                        : 'Sits out'}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DrawNote() {
  return (
    <div className={s.sub} style={{ fontSize: '0.55em', marginTop: '0.3em' }}>
      Still tied, so the game drew the name at random
    </div>
  );
}

function TableReveal({ v, st }: { v: ScreenView; st: Stage<'tableReveal'> }) {
  const team = useTeams(v);
  if (st.beat === 'INTRO') {
    return (
      <div className={s.enter}>
        <div className={s.kicker}>{tableTitle(st.table)}</div>
        <h1 className={s.titleGold}>The votes are in</h1>
        <div className={s.sub}>One team at a time.</div>
      </div>
    );
  }
  return (
    <div style={{ width: '100%' }}>
      <div className={s.kicker}>{tableTitle(st.table)}: the verdict</div>
      <div className={s.tableGrid}>
        {st.teams.map((t) => {
          const pt = team(t.teamId);
          const max = Math.max(1, ...t.tally.map((x) => x.votes));
          const current = t.teamId === st.currentTeamId;
          return (
            <div key={t.teamId} className={current ? s.tableTeamCurrent : s.tableTeam} style={{ borderColor: pt?.colour }}>
              <h3 style={{ color: pt?.colour }}>{pt?.name}</h3>
              <div className={s.tally}>
                {[...t.tally]
                  .sort((a, b) => b.votes - a.votes)
                  .map((x) => (
                    <div key={x.label} className={s.tallyRow}>
                      <span style={{ textAlign: 'right' }}>{x.label}</span>
                      <span>
                        <span className={s.bar} style={{ display: 'block', width: `${(100 * x.votes) / max}%`, opacity: x.votes ? 1 : 0.15, minWidth: '0.4em' }} />
                      </span>
                      <span>{x.votes}</span>
                    </div>
                  ))}
              </div>
              {t.nameShown &&
                (t.banishedName ? (
                  <div className={s.banished}>
                    {pt?.name} banishes <strong>{t.banishedName}</strong>
                    {t.byDraw && <DrawNote />}
                  </div>
                ) : (
                  <div className={s.banished}>{pt?.name} banishes nobody</div>
                ))}
              {t.banishedName && t.nameShown && !t.role && current && st.beat === 'PAUSE' && (
                <div className={s.suspense}>{t.banishedName} was…</div>
              )}
              {t.role && (
                <div className={t.role === 'traitor' ? s.roleTraitor : s.roleFaithful}>{t.role === 'traitor' ? 'A traitor' : 'Faithful'}</div>
              )}
              {t.role && t.catchBonus != null && t.catchBonus > 0 && (
                <div className={s.catchBonus}>+{fmt(t.catchBonus)} for catching a traitor</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FinalDecision({ v, st }: { v: ScreenView; st: Stage<'finalDecision'> }) {
  const team = useTeams(v);
  return (
    <div style={{ width: '100%' }}>
      <div className={s.kicker}>The final vote</div>
      <h1 className={s.title} style={{ fontSize: '5em' }}>
        End the game, or banish once more?
      </h1>
      <div className={s.tableGrid}>
        {st.teams.map((t) => {
          const pt = team(t.teamId);
          return (
            <div key={t.teamId} className={s.tableTeam} style={{ borderColor: pt?.colour, opacity: t.eligible ? 1 : 0.55 }}>
              <h3 style={{ color: pt?.colour }}>{pt?.name}</h3>
              {t.eligible ? (
                <>
                  <div className={s.big}>
                    {t.chosen} of {t.living} have chosen
                  </div>
                  <div className={s.meter}>
                    <div className={s.meterFill} style={{ width: `${t.living ? (100 * t.chosen) / t.living : 0}%` }} />
                  </div>
                </>
              ) : (
                <div className={s.sitsOut}>Two left: sits out</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FinalDecisionReveal({ v, st }: { v: ScreenView; st: Stage<'finalDecisionReveal'> }) {
  const team = useTeams(v);
  return (
    <div style={{ width: '100%' }}>
      <div className={s.kicker}>The final vote</div>
      <h1 className={s.titleGold} style={{ fontSize: '5em' }}>
        The teams have decided
      </h1>
      <div className={s.tableGrid}>
        {st.teams.map((t, i) => {
          const pt = team(t.teamId);
          return (
            <div key={t.teamId} className={`${s.tableTeam} ${s.enter}`} style={{ borderColor: pt?.colour, animationDelay: `${0.3 + i * 0.4}s` }}>
              <h3 style={{ color: pt?.colour }}>{pt?.name}</h3>
              <div className={t.outcome === 'banish' ? s.roleTraitor : s.big} style={t.outcome === 'banish' ? { fontSize: '3em' } : undefined}>
                {t.outcome === 'banish' ? 'Banish once more' : t.outcome === 'end' ? 'End the game' : 'Sits out'}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Leaderboard({ entries, showWinner }: { entries: PublicLeaderboardEntry[]; showWinner: boolean }) {
  return (
    <div className={s.leaderboard}>
      {entries.map((e, i) => (
        <div
          key={`${e.kind}:${e.label}:${i}`}
          className={showWinner && e.winner ? s.lbWinner : s.lbRow}
          style={{ borderColor: e.colour, animationDelay: `${(entries.length - 1 - i) * 0.35}s` }}
        >
          <span className={s.lbRank}>{e.rank}</span>
          <span className={s.lbLabel}>
            {showWinner && e.winner && <span className={s.crown}>♛</span>}
            {e.label}
            <small>{e.kind === 'traitor' ? 'Traitor, took the pot' : e.memberNames.join(', ')}</small>
          </span>
          {/* Final totals, shown as they are: a count-up from 0 would briefly rank the winner below the runner-up. */}
          <span className={s.lbPoints}>{e.display}</span>
        </div>
      ))}
    </div>
  );
}

function Detective({ d, house = false }: { d: { awarded: boolean; winnerName: string | null; correct: number | null }; house?: boolean }) {
  return (
    <div className={`${s.detective} ${s.enter}`}>
      {d.awarded && d.winnerName ? (
        <>
          Best detective: <strong>{d.winnerName}</strong>
          {d.correct != null && ` with ${d.correct} ${d.correct === 1 ? 'traitor' : 'traitors'} named`}
        </>
      ) : house ? (
        'No best detective this time.'
      ) : (
        'No best detective this time: the jury did not name a traitor.'
      )}
    </div>
  );
}

function Finale({ v, st }: { v: ScreenView; st: Stage<'finale'> }) {
  const team = useTeams(v);
  if (st.beat === 'INTRO') {
    return (
      <div className={s.enter}>
        <div className={s.kicker}>The finale</div>
        <h1 className={s.titleGold}>Is there a traitor among you?</h1>
        <div className={s.sub}>Team by team, the truth comes out.</div>
      </div>
    );
  }
  if (st.beat === 'AWARDS') {
    return (
      <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <div className={s.kicker}>The awards</div>
        <AwardCards awards={st.awards ?? null} />
      </div>
    );
  }
  if (st.leaderboard && (st.beat === 'LEADERBOARD' || st.beat === 'WINNER' || st.beat === 'DETECTIVE')) {
    const winners = st.leaderboard.filter((e) => e.winner);
    return (
      <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <div className={s.kicker}>{st.showWinner ? 'The winner' : 'The leaderboard'}</div>
        {st.showWinner && winners.length > 0 && (
          <h1 className={`${s.titleGold} ${s.enter}`} style={{ fontSize: '5em' }}>
            {andList(winners.map((w) => w.label))} {winners.length > 1 ? 'win' : 'wins'}!
          </h1>
        )}
        <Leaderboard entries={st.leaderboard} showWinner={st.showWinner} />
        {st.detective && <Detective d={st.detective} />}
      </div>
    );
  }
  const cur = st.teams.find((t) => t.teamId === st.currentTeamId);
  const pt = cur ? team(cur.teamId) : undefined;
  return (
    <div style={{ width: '100%' }}>
      <div className={s.kicker}>The finale</div>
      {cur && pt && (
        <div key={`${cur.teamId}:${st.beat}`} className={s.enter}>
          <h1 className={s.title} style={{ color: pt.colour }}>
            {pt.name}
          </h1>
          {cur.traitorNames === undefined ? (
            <div className={st.beat === 'PAUSE' ? s.suspense : s.sub} style={{ fontSize: '3.4em' }}>
              Is there a traitor among you?
            </div>
          ) : cur.traitorNames.length > 0 ? (
            <div className={s.roleTraitor} style={{ fontSize: '4.6em' }}>
              {andList(cur.traitorNames)} {cur.traitorNames.length > 1 ? 'are traitors' : 'is a traitor'}
            </div>
          ) : (
            <div className={s.roleFaithful} style={{ fontSize: '4.6em' }}>
              No traitor. {pt.name} is clean.
            </div>
          )}
          {cur.heldBy && (
            <div className={s.banished} style={{ fontSize: '3.6em' }}>
              {cur.heldBy === 'team'
                ? `${pt.name} keeps the pot: `
                : cur.heldBy === 'traitor'
                  ? `${cur.traitorNames?.[0] ?? 'The traitor'} steals the pot: `
                  : `${andList(cur.traitorNames ?? [])} split the pot: `}
              <strong style={{ color: 'var(--gold)' }}>
                <CountUp from={0} value={cur.potDisplay} />
              </strong>
            </div>
          )}
        </div>
      )}
      <div className={s.tableGrid} style={{ marginTop: '3em' }}>
        {st.teams.map((t) => {
          const p = team(t.teamId);
          return (
            <div
              key={t.teamId}
              className={t.teamId === st.currentTeamId ? s.tableTeamCurrent : s.tableTeam}
              style={{ borderColor: p?.colour, padding: '0.8em 1.2em', opacity: t.asked ? 1 : 0.5 }}
            >
              <h3 style={{ color: p?.colour, fontSize: '2.4em' }}>{p?.name}</h3>
              <div style={{ fontSize: '2em' }}>
                {t.traitorNames === undefined ? 'Pot ' : t.traitorNames.length ? `Traitor: ${t.traitorNames.join(', ')} · ` : 'Clean · '}
                {t.potDisplay}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** End-of-game awards (MODIFICATIONS 8): three titled cards. `compact` for the final results page. */
function AwardCards({ awards, house = false, compact = false }: { awards: PublicAwards | null; house?: boolean; compact?: boolean }) {
  const cards = [
    { key: 'mostCorrect', title: 'Most correct answers', sub: null, award: awards?.mostCorrect ?? null, what: (n: number) => plural(n, 'right answer', 'right answers') },
    {
      key: 'loneCorrect',
      title: 'Best lone answers',
      sub: house ? 'The only one at the table to get it right' : 'The only one on their team to get it right',
      award: awards?.loneCorrect ?? null,
      what: (n: number) => plural(n, 'time', 'times'),
    },
    { key: 'mostVotedInnocent', title: 'Most-suspected innocent', sub: null, award: awards?.mostVotedInnocent ?? null, what: (n: number) => plural(n, 'vote', 'votes') },
  ];
  if (cards.every((c) => !c.award)) {
    return <div className={`${s.detective} ${s.enter}`}>No awards this time.</div>;
  }
  return (
    <div className={compact ? s.awardsCompact : s.awards}>
      {cards.map((c, i) => (
        <div key={c.key} className={`${s.awardCard} ${s.enter}`} style={{ animationDelay: compact ? undefined : `${0.2 + i * 0.5}s` }}>
          <div className={s.awardTitle}>{c.title}</div>
          {c.sub && !compact && <div className={s.awardSub}>{c.sub}</div>}
          {c.award ? (
            <>
              <div className={s.awardNames}>{andList(c.award.names)}</div>
              <div className={s.awardValue}>{c.what(c.award.value)}</div>
            </>
          ) : (
            <div className={s.awardValue}>Nobody this time</div>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Answer spread and tie-break

function ScreenSpread({ spread, correctIndex }: { spread: AnswerSpread | null | undefined; correctIndex: number }) {
  if (!spread) return null;
  const keys = ['A', 'B', 'C', 'D'] as const;
  return (
    <div className={s.spreadRow} aria-label="How the team answered">
      {keys.map((k, i) => (
        <span key={k} className={i === correctIndex ? s.spreadCorrect : s.spreadCell}>
          {k} {spread[k]}
        </span>
      ))}
      {spread.none > 0 && <span className={s.spreadCell}>– {spread.none}</span>}
    </div>
  );
}

/** Tie-break numbers. Years (no unit, 1000 to 2999) get no thousands separator, as on the phone. */
function num(n: number | null | undefined, unit?: string | null): string {
  if (n == null) return '';
  if (!unit && Number.isInteger(n) && n >= 1000 && n <= 2999) return String(n);
  return n.toLocaleString('en-GB', { maximumFractionDigits: 3 });
}

function TiebreakQuestionStage({ st }: { st: Stage<'tiebreakQuestion'> }) {
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div className={s.kicker}>Tie-break: closest guess wins</div>
      <h1 className={s.qText}>{st.text}</h1>
      <div className={s.answerNow}>Guess on your phone{st.unit ? ` (in ${st.unit})` : ''}</div>
      <div className={s.tableGrid}>
        {st.parties.map((p) => {
          const done = p.eligible > 0 && p.submitted >= p.eligible;
          return (
            <div key={p.key} className={s.tableTeam} style={{ borderColor: p.colour, maxWidth: '36em' }}>
              <h3 style={{ color: p.colour }}>
                {p.label} {done && <span className={s.tick}>✓</span>}
              </h3>
              {p.kind === 'traitor' && <div className={s.sitsOut}>Traitor</div>}
              <div className={s.big}>
                {p.kind === 'traitor' ? (p.submitted > 0 ? 'Guess in' : 'Thinking…') : `${p.submitted} of ${p.eligible} guessed`}
              </div>
              {p.kind === 'team' && (
                <div className={s.meter}>
                  <div className={s.meterFill} style={{ width: `${p.eligible ? (100 * p.submitted) / p.eligible : 0}%` }} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TiebreakRevealStage({ st }: { st: Stage<'tiebreakReveal'> }) {
  const unit = st.unit ? ` ${st.unit}` : '';
  const winners = st.winnerLabels ?? [];
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div className={s.kicker}>Tie-break</div>
      <h1 className={s.qTextSmall}>{st.text}</h1>
      {st.answer != null && (
        <div className={`${s.tbAnswer} ${s.enter}`}>
          {num(st.answer, st.unit)}
          {unit}
        </div>
      )}
      {st.answer != null && st.funFact && <div className={s.funFact}>{st.funFact}</div>}
      {winners.length > 0 && (
        <h2 className={`${s.titleGold} ${s.enter}`} style={{ fontSize: '4.4em', margin: '0.3em 0 0' }}>
          {andList(winners)} {winners.length > 1 ? 'win' : 'wins'}!
        </h2>
      )}
      {st.crownPassedTo && st.crownPassedTo.length > 0 && (
        <div className={`${s.ssCrown} ${s.enter}`}>Nobody guessed. The crown passes to {andList(st.crownPassedTo)}.</div>
      )}
      <div className={s.tableGrid}>
        {st.parties.map((p) => {
          const won = winners.includes(p.label);
          const current = p.key === st.currentPartyKey;
          return (
            <div
              key={p.key}
              className={`${current || won ? s.tableTeamCurrent : s.tableTeam} ${won ? s.tbWinner : ''}`}
              style={{ borderColor: p.colour, maxWidth: '36em', textAlign: 'center' }}
            >
              <h3 style={{ color: p.colour }}>
                {won && <span className={s.crown}>♛</span>}
                {p.label}
              </h3>
              {p.shown ? (
                <div className={s.enter}>
                  <div className={s.tbGuess}>{p.guess == null ? 'No guess' : `${num(p.guess, st.unit)}${unit}`}</div>
                  {p.distance != null && <div className={s.sub} style={{ fontSize: '2em', marginTop: '0.2em' }}>off by {num(p.distance, st.unit)}</div>}
                </div>
              ) : (
                <div className={current ? s.suspense : s.sitsOut}>{current ? 'Their guess…' : 'Waiting'}</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Split or steal

const SS_RULE = 'Both split: share it. One steals: they take it all. Both steal: nobody gets it.';

function SplitStealTalkStage({ st }: { st: Stage<'splitStealTalk'> }) {
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <h1 className={s.ssTitle}>
        <span className={s.ssSplit}>Split</span> or <span className={s.ssSteal}>steal</span>
      </h1>
      <div className={s.ssJackpotLabel}>The jackpot</div>
      <div className={s.ssJackpot}>
        <CountUp from={0} value={st.jackpot} />
      </div>
      <div className={s.ssVersus}>
        {st.parties.map((p, i) => (
          <div key={p.key} className={s.ssVsItem}>
            {i > 0 && <span className={s.ssVs}>vs</span>}
            <div className={s.ssParty} style={{ borderColor: p.colour }}>
              <div className={s.ssPartyName} style={{ color: p.colour }}>
                {p.label}
              </div>
              <div className={s.ssPartySub}>
                {p.kind === 'traitor' ? 'Traitor' : 'Team'} · {p.display}
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className={s.ssRule}>{SS_RULE}</div>
      <div className={s.sub} style={{ fontSize: '2em', marginTop: '0.4em' }}>Talk it over. Then choose in secret.</div>
    </div>
  );
}

function SplitStealChooseStage({ st }: { st: Stage<'splitStealChoose'> }) {
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div className={s.kicker}>Split or steal</div>
      <h1 className={s.title}>Choose in secret</h1>
      <div className={s.ssJackpotSmall}>Jackpot {st.jackpot}</div>
      <div className={s.ssVersus}>
        {st.parties.map((p) => {
          const locked = p.eligible > 0 && p.chosen >= p.eligible;
          return (
            <div key={p.key} className={s.ssVsItem}>
              <div className={`${s.ssParty} ${locked ? s.ssLocked : ''}`} style={{ borderColor: p.colour }}>
                <div className={s.ssPartyName} style={{ color: p.colour }}>
                  {p.label}
                </div>
                <div className={s.ssLockText}>
                  {locked ? (
                    <>
                      <span className={s.tick}>✓</span> Locked in
                    </>
                  ) : p.kind === 'team' ? (
                    `${p.chosen} of ${p.eligible} chosen`
                  ) : (
                    'Choosing…'
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className={s.ssRule}>{SS_RULE}</div>
    </div>
  );
}

function SplitStealRevealStage({ st }: { st: Stage<'splitStealReveal'> }) {
  const outcomeLine = (() => {
    if (st.beat !== 'OUTCOME' || !st.outcome) return null;
    const stealers = st.parties.filter((p) => p.decision === 'steal').map((p) => p.label);
    const splitters = st.parties.filter((p) => p.decision === 'split').map((p) => p.label);
    switch (st.outcome) {
      case 'all_split':
        return 'Everyone split! The jackpot is shared.';
      case 'one_steals':
        return `${andList(stealers)} ${stealers.length > 1 ? 'steal' : 'steals'} the lot!`;
      case 'splitter_takes':
        return `Greed punished: ${andList(splitters)} ${splitters.length > 1 ? 'take' : 'takes'} it all.`;
      case 'all_steal':
        return 'Everyone stole. Nobody gets the jackpot.';
    }
  })();
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div className={s.kicker}>Split or steal</div>
      <div className={st.beat === 'JACKPOT' ? s.ssJackpot : s.ssJackpotSmall}>
        {st.beat === 'JACKPOT' ? <CountUp from={0} value={st.jackpot} /> : `Jackpot ${st.jackpot}`}
      </div>
      <div className={s.ssVersus} style={{ marginTop: '1.2em' }}>
        {st.parties.map((p) => {
          const current = p.key === st.currentPartyKey;
          const winner = !!st.winnerLabels?.includes(p.label);
          return (
            <div key={p.key} className={s.ssVsItem}>
              <div className={s.ssCardWrap}>
                <div className={s.ssCardName} style={{ color: p.colour }}>
                  {winner && <span className={s.crown}>♛</span>}
                  {p.label}
                </div>
                <div className={`${s.ssCard} ${p.shown ? s.ssFlipped : ''} ${current ? s.ssCurrent : ''}`}>
                  <div className={s.ssFront} style={{ borderColor: p.colour }}>
                    <span>?</span>
                  </div>
                  <div className={`${s.ssBack} ${p.decision === 'steal' ? s.ssBackSteal : s.ssBackSplit}`}>
                    {p.decision === 'steal' ? 'STEAL' : p.decision === 'split' ? 'SPLIT' : ''}
                  </div>
                </div>
                {p.payoutDisplay != null && st.beat === 'OUTCOME' && (
                  <div className={`${s.ssPayout} ${s.enter}`}>
                    {p.payoutDisplay > 0 ? '+' : ''}
                    <CountUp from={0} value={p.payoutDisplay} />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {outcomeLine && <h2 className={`${s.ssOutcome} ${s.enter}`}>{outcomeLine}</h2>}
      {st.beat === 'OUTCOME' && st.winnerLabels && st.winnerLabels.length > 0 && st.outcome !== 'all_steal' && (
        <div className={`${s.sub} ${s.enter}`} style={{ marginTop: '0.3em' }}>
          {andList(st.winnerLabels)} {st.winnerLabels.length > 1 ? 'win' : 'wins'} the night.
        </div>
      )}
      {st.crownPassedTo && st.crownPassedTo.length > 0 && (
        <div className={`${s.ssCrown} ${s.enter}`}>
          ♛ The crown passes to {andList(st.crownPassedTo)}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// House party (one table, a pot against a target, a playing host)

/** The most a house pot can reach (11 questions, everyone right). The bar's scale. */
const HOUSE_POT_MAX = 1400;

function fmt(n: number): string {
  return n.toLocaleString('en-GB');
}

/** The pot-against-target bar that replaces the team strip in house sessions. */
function HouseBar({ pot, target, large = false }: { pot: number; target: number; large?: boolean }) {
  // The large finale bar counts up from zero; the strip follows the live pot.
  const scale = Math.max(HOUSE_POT_MAX, pot, target, 1);
  const reached = pot >= target;
  const fillPct = Math.min(100, (100 * Math.max(0, pot)) / scale);
  const markPct = Math.min(100, (100 * target) / scale);
  return (
    <div className={large ? s.houseBarLarge : s.houseBar} aria-label={`Pot ${pot} against a target of ${target}`}>
      <div className={s.houseBarNums}>
        <span className={s.houseBarLabel}>Pot</span>
        <span className={reached ? s.houseBarPotReached : s.houseBarPot}>
          <CountUp value={pot} from={large ? 0 : undefined} />
        </span>
        <span className={s.houseBarLabel}>
          {reached ? 'Target reached' : `${fmt(target - pot)} to go`}
        </span>
      </div>
      <div className={s.houseTrack}>
        <div className={`${reached ? s.houseFillReached : s.houseFill} ${large ? s.houseFillGrow : ''}`} style={{ width: `${fillPct}%` }} />
        <div className={s.houseMark} style={{ left: `${markPct}%` }}>
          <span>Target {fmt(target)}</span>
        </div>
      </div>
    </div>
  );
}

function HouseLobby({ v, st }: { v: ScreenView; st: Stage<'lobby'> }) {
  const url = useJoinUrl(v.joinCode);
  const players = st.teams.flatMap((t) => t.players);
  const joined = players.filter((p) => p.joined);
  const waiting = players.filter((p) => !p.joined);
  const partyName = v.house?.partyName || v.sessionName;
  return (
    <div className={s.lobby}>
      <div className={s.qr}>{url && <QrImage text={url} alt="Scan to join" />}</div>
      <div style={{ minWidth: 0 }}>
        <div className={s.kicker}>The Traitors</div>
        <h1 className={s.housePartyName}>{partyName}</h1>
        <div className={s.houseScan}>Scan and enter your name</div>
        <div className={s.code}>{v.joinCode}</div>
        <div className={s.sub} style={{ marginTop: 0, fontSize: '2em' }}>
          {url ? url.replace(/^https?:\/\//, '') : ''} · {joined.length} at the table
        </div>
        <div className={s.houseNames}>
          {joined.map((p, i) => (
            <span key={`j${i}`} className={s.houseName}>
              {p.name}
            </span>
          ))}
          {waiting.map((p, i) => (
            <span key={`w${i}`} className={s.houseNameWaiting}>
              {p.name}
            </span>
          ))}
          {players.length === 0 && <span className={s.houseNameWaiting}>Nobody yet</span>}
        </div>
      </div>
    </div>
  );
}

function EyesDown({ st, remaining }: { st: Stage<'eyesDown'>; remaining: number | null }) {
  return (
    <div className={s.enter} key={st.round}>
      <div className={s.kicker}>{st.label}</div>
      <h1 className={s.titleGold} style={{ fontSize: '7em' }}>
        Eyes down.
      </h1>
      <h2 className={s.title} style={{ fontSize: '4.6em', marginTop: '0.2em' }}>
        Study your phone.
      </h2>
      {remaining != null && <div className={s.eyesClock}>{formatClock(remaining)}</div>}
      <div className={s.sub}>Keep your eyes on your own screen.</div>
    </div>
  );
}

function HouseReveal({ v, st }: { v: ScreenView; st: Stage<'questionReveal'> }) {
  const t = st.teams[0];
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div className={s.qHead}>
        <span>Round {st.round}</span>
        <span>Question {st.number} of 11</span>
      </div>
      <h1 className={s.qTextSmall}>{st.text}</h1>
      <div className={s.optionsSmall}>
        {st.options.map((o, i) => (
          <div key={i} className={i === st.correctIndex ? s.optionCorrect : s.optionDim}>
            <span className={s.letter}>{OPTION_LETTERS[i]}</span>
            <span>{o}</span>
          </div>
        ))}
      </div>
      {st.funFact && <div className={s.funFact}>{st.funFact}</div>}
      {t && (
        <div className={s.teamResults}>
          <div className={`${s.teamResult} ${s.enter}`} style={{ borderColor: 'var(--house)', animationDelay: '0.6s' }}>
            <span style={{ color: 'var(--house)', fontWeight: 700 }}>Right answers</span>
            <strong>
              {t.correct} of {t.living}
            </strong>
            <ScreenSpread spread={t.spread} correctIndex={st.correctIndex} />
            <div className={s.resultLine}>
              {t.gainedDisplay > 0 && <span className={s.gain}>+{t.gainedDisplay}</span>}
              <span>
                Pot <CountUp from={t.potBeforeDisplay} value={t.potAfterDisplay} delayMs={1200} />
                {v.house ? ` of ${fmt(v.house.potTarget)}` : ''}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function tooFewLine(): string {
  return 'Four or fewer are left at the table.';
}

function HouseTableDiscuss({ v, st }: { v: ScreenView; st: Stage<'tableDiscuss'> }) {
  const t = st.teams[0];
  const skip = t && !t.eligible;
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div className={s.kicker}>{tableTitle(st.table)}</div>
      <h1 className={s.title} style={{ fontSize: '4.6em' }}>
        {skip ? 'No vote this time' : st.table === 3 ? 'End the game, or banish once more?' : 'Who do you trust?'}
      </h1>
      {t && (
        <div className={s.tableGrid}>
          <div className={s.tableTeam} style={{ borderColor: 'var(--house)', maxWidth: '64em' }}>
            <h3 style={{ color: 'var(--house)' }}>The table so far</h3>
            {skip && <div className={s.sitsOut}>{t.skipReason === 'chose_end' ? 'The table chose to end the game' : tooFewLine()}</div>}
            <div className={s.history}>
              {t.history.map((h) => (
                <div key={h.number} className={s.histItem}>
                  <small>Q{h.number}</small>
                  {h.correct}/{h.living}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      <Jurors v={v} />
    </div>
  );
}

function HouseTableVote({ st }: { st: Stage<'tableVote'> }) {
  const t = st.teams[0];
  const active = t ? (st.stage === 'revote' ? t.revoting : t.voting) : false;
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div className={s.kicker}>{tableTitle(st.table)}</div>
      <h1 className={s.title} style={{ fontSize: '5em' }}>
        {!active ? 'No vote this time' : st.waitingFor ? <WaitingFor names={st.waitingFor} /> : st.stage === 'revote' ? 'A tie. Vote again.' : 'Vote now. Everyone must vote.'}
      </h1>
      {t && (
        <div className={s.tableGrid}>
          <div className={s.tableTeam} style={{ borderColor: 'var(--house)', maxWidth: '50em', textAlign: 'center' }}>
            {active ? (
              <>
                <div className={s.big}>
                  Votes in: {t.voted} of {t.living}
                </div>
                <div className={s.meter}>
                  <div className={s.meterFill} style={{ width: `${t.living ? (100 * t.voted) / t.living : 0}%` }} />
                </div>
              </>
            ) : (
              <div className={s.sitsOut}>
                {t.skipReason === 'too_few' || t.skipReason === 'two_left'
                  ? tooFewLine()
                  : t.skipReason === 'chose_end'
                    ? 'The table chose to end the game'
                    : 'No vote'}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function HouseTableReveal({ st }: { st: Stage<'tableReveal'> }) {
  if (st.beat === 'INTRO') {
    return (
      <div className={s.enter}>
        <div className={s.kicker}>{tableTitle(st.table)}</div>
        <h1 className={s.titleGold}>The votes are in</h1>
        <div className={s.sub}>The table has spoken.</div>
      </div>
    );
  }
  const t = st.teams[0];
  if (!t) {
    return (
      <div className={s.enter}>
        <div className={s.kicker}>{tableTitle(st.table)}: the verdict</div>
        <h1 className={s.title}>The votes are in</h1>
      </div>
    );
  }
  const max = Math.max(1, ...t.tally.map((x) => x.votes));
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div className={s.kicker}>{tableTitle(st.table)}: the verdict</div>
      <div className={s.tableGrid}>
        <div className={s.tableTeamCurrent} style={{ borderColor: 'var(--house)', maxWidth: '64em' }}>
          <div className={s.tally}>
            {[...t.tally]
              .sort((a, b) => b.votes - a.votes)
              .map((x) => (
                <div key={x.label} className={s.tallyRowWide}>
                  <span style={{ textAlign: 'right' }}>{x.label}</span>
                  <span>
                    <span className={s.bar} style={{ display: 'block', width: `${(100 * x.votes) / max}%`, opacity: x.votes ? 1 : 0.15, minWidth: '0.4em' }} />
                  </span>
                  <span>{x.votes}</span>
                </div>
              ))}
          </div>
          {t.nameShown &&
            (t.banishedName ? (
              <div className={s.banished}>
                The table banishes <strong>{t.banishedName}</strong>
                {t.byDraw && <DrawNote />}
              </div>
            ) : (
              <div className={s.banished}>The table banishes nobody</div>
            ))}
          {t.banishedName && t.nameShown && !t.role && st.beat === 'PAUSE' && <div className={s.suspense}>{t.banishedName} was…</div>}
          {t.role && <div className={t.role === 'traitor' ? s.roleTraitor : s.roleFaithful}>{t.role === 'traitor' ? 'A traitor' : 'Faithful'}</div>}
          {t.role && t.catchBonus != null && t.catchBonus > 0 && <div className={s.catchBonus}>+{fmt(t.catchBonus)} for catching a traitor</div>}
        </div>
      </div>
    </div>
  );
}

function HouseFinalDecision({ st }: { st: Stage<'finalDecision'> }) {
  const t = st.teams[0];
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div className={s.kicker}>The final vote</div>
      <h1 className={s.title} style={{ fontSize: '5em' }}>
        End the game, or banish once more?
      </h1>
      {t && (
        <div className={s.tableGrid}>
          <div className={s.tableTeam} style={{ borderColor: 'var(--house)', maxWidth: '50em', textAlign: 'center' }}>
            {t.eligible ? (
              <>
                <div className={s.big}>
                  {t.chosen} of {t.living} have chosen
                </div>
                <div className={s.meter}>
                  <div className={s.meterFill} style={{ width: `${t.living ? (100 * t.chosen) / t.living : 0}%` }} />
                </div>
              </>
            ) : (
              <div className={s.sitsOut}>{tooFewLine()}</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function HouseFinalDecisionReveal({ st }: { st: Stage<'finalDecisionReveal'> }) {
  const t = st.teams[0];
  const outcome = t?.outcome ?? 'sits_out';
  return (
    <div className={s.enter}>
      <div className={s.kicker}>The final vote</div>
      <h1 className={s.titleGold} style={{ fontSize: '5em' }}>
        The table has decided
      </h1>
      <div className={outcome === 'banish' ? s.roleTraitor : s.big} style={{ fontSize: outcome === 'banish' ? '4em' : '3.6em', marginTop: '0.6em' }}>
        {outcome === 'banish' ? 'Banish once more' : outcome === 'end' ? 'End the game' : 'No vote this time'}
      </div>
    </div>
  );
}

function roleWord(role: Role): string {
  return role === 'traitor' ? 'Traitor' : 'Faithful';
}

/** The current player's card: their name first, then (after a beat) their role. */
function HouseRoleCard({ name, role, soundOn }: { name: string; role: Role | null; soundOn: boolean }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!role) return;
    const t = window.setTimeout(() => {
      setShown(true);
      if (soundOn && audioReady()) play(role === 'traitor' ? 'traitor' : 'faithful');
    }, 1800);
    return () => window.clearTimeout(t);
  }, [role, soundOn]);
  return (
    <div className={s.enter}>
      <h1 className={s.title} style={{ fontSize: '7em' }}>
        {name}
      </h1>
      {role && shown ? (
        <div className={role === 'traitor' ? s.roleTraitor : s.roleFaithful} style={{ fontSize: '5em', marginTop: '0.2em' }}>
          {role === 'traitor' ? 'A traitor' : 'Faithful'}
        </div>
      ) : (
        <div className={s.suspense} style={{ fontSize: '3.4em', marginTop: '0.3em' }}>
          is…
        </div>
      )}
    </div>
  );
}

function HouseOutcome({ outcome, winnerNames, pot, target }: { outcome: 'short' | 'traitors' | 'faithful'; winnerNames: string[]; pot: number; target: number }) {
  if (outcome === 'short') {
    return (
      <div className={s.enter}>
        <h1 className={s.title} style={{ fontSize: '7em', color: '#ff6b70' }}>
          Nobody wins
        </h1>
        <div className={s.sub}>
          The pot of {fmt(pot)} fell short of the {fmt(target)} target. Everybody loses, traitors included.
        </div>
      </div>
    );
  }
  if (outcome === 'traitors') {
    return (
      <div className={s.enter}>
        <h1 className={s.roleTraitor} style={{ fontSize: '5.6em', textTransform: 'none', letterSpacing: 0 }}>
          {andList(winnerNames)} {winnerNames.length > 1 ? 'take' : 'takes'} the pot
        </h1>
        <div className={s.sub}>
          The traitors survived. {winnerNames.length > 1 ? 'They split' : 'They take'} <strong style={{ color: 'var(--gold)' }}>{fmt(pot)}</strong>.
        </div>
      </div>
    );
  }
  return (
    <div className={s.enter}>
      <h1 className={s.titleGold} style={{ fontSize: '7em' }}>
        The faithful win
      </h1>
      <div className={s.sub}>
        Every traitor was found, and the pot of {fmt(pot)} is shared.
        {winnerNames.length > 0 && (
          <>
            <br />
            <span style={{ color: 'var(--ink)' }}>{andList(winnerNames)}</span>
          </>
        )}
      </div>
    </div>
  );
}

function HouseRolesRow({ players }: { players: { name: string; role: Role | null; dim?: boolean; note?: string }[] }) {
  if (players.length === 0) return null;
  return (
    <div className={s.houseRoles}>
      {players.map((p, i) => (
        <span key={`${p.name}:${i}`} className={p.role === 'traitor' ? s.houseRoleTraitor : p.role === 'faithful' ? s.houseRoleFaithful : s.houseRoleUnknown} style={p.dim ? { opacity: 0.6 } : undefined}>
          <strong>{p.name}</strong>
          <small>
            {p.role ? roleWord(p.role) : '?'}
            {p.note ? ` · ${p.note}` : ''}
          </small>
        </span>
      ))}
    </div>
  );
}

function HouseFinale({ v, st }: { v: ScreenView; st: Stage<'houseFinale'> }) {
  const partyName = v.house?.partyName || v.sessionName;
  const cur = st.players.find((p) => p.current);
  const done = st.players.filter((p) => !p.current);
  const col = { width: '100%', display: 'flex', flexDirection: 'column' as const, alignItems: 'center' };

  if (st.beat === 'TARGET' || st.beat === 'INTRO') {
    return (
      <div style={col} className={s.enter}>
        <div className={s.kicker}>{partyName}: the finale</div>
        <h1 className={s.title} style={{ fontSize: '5em' }}>
          Did the pot reach the target?
        </h1>
        <div style={{ width: '70em', maxWidth: '100%', margin: '2.4em 0 0' }}>
          <HouseBar pot={st.potDisplay} target={st.target} large />
        </div>
        {st.reached != null && (
          <div
            className={st.reached ? s.roleFaithful : s.roleTraitor}
            style={{ fontSize: '4.4em', marginTop: '0.6em', animationDelay: '1.6s' }}
          >
            {st.reached ? 'Target reached' : 'Short of the target'}
          </div>
        )}
      </div>
    );
  }

  if (st.beat === 'PLAYER_ROLE') {
    return (
      <div style={col}>
        <div className={s.kicker}>{partyName}: who was who</div>
        {cur ? <HouseRoleCard key={cur.name} name={cur.name} role={cur.role} soundOn={v.soundOn} /> : <h1 className={s.title}>Who was who</h1>}
        <HouseRolesRow players={done} />
        <div className={s.sub} style={{ fontSize: '1.8em' }}>
          Pot {fmt(st.potDisplay)} · target {fmt(st.target)} · {st.reached ? 'reached' : 'short'}
        </div>
      </div>
    );
  }

  if (st.beat === 'AWARDS') {
    return (
      <div style={col}>
        <div className={s.kicker}>{partyName}: the awards</div>
        <AwardCards awards={st.awards ?? null} house />
      </div>
    );
  }

  // WINNER and DETECTIVE (and anything after).
  return (
    <div style={col}>
      <div className={s.kicker}>{partyName}: the winners</div>
      {st.outcome ? (
        <HouseOutcome outcome={st.outcome} winnerNames={st.winnerNames ?? []} pot={st.potDisplay} target={st.target} />
      ) : (
        <h1 className={s.title}>And the winners are…</h1>
      )}
      <HouseRolesRow players={st.players} />
      {st.detective && <Detective d={st.detective} house />}
    </div>
  );
}

function HouseEnded({ v, st, house }: { v: ScreenView; st: Stage<'ended'>; house: PublicHouseResult }) {
  const partyName = v.house?.partyName || v.sessionName;
  const statusNote = (status: string) => (status === 'banished' ? 'banished' : undefined);
  return (
    <div className={s.enter} style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <div className={s.kicker}>{partyName}: final results</div>
      <HouseOutcome outcome={house.outcome} winnerNames={house.winnerNames} pot={house.potDisplay} target={house.target} />
      <div style={{ width: '64em', maxWidth: '100%', margin: '1.6em 0 0' }}>
        <HouseBar pot={house.potDisplay} target={house.target} />
      </div>
      <HouseRolesRow
        players={house.roles.map((r) => ({ name: r.name, role: r.role, dim: r.status !== 'active', note: statusNote(r.status) }))}
      />
      {st.awards !== undefined && <AwardCards awards={st.awards} house compact />}
      <Detective d={st.detective} house />
    </div>
  );
}
