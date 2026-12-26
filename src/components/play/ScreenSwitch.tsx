'use client';

import type { PlayerView } from '@/lib/types';
import type { Act } from './PlayerApp';
import { BriefingScreen } from './BriefingScreen';
import { RoleCheckScreen, RoleScreen } from './RoleScreen';
import { QuestionResultScreen, QuestionScreen } from './QuestionScreens';
import { FinalDecisionRevealScreen, FinalDecisionScreen, SuccessorScreen, TableDiscussScreen, VerdictScreen, VoteScreen } from './TableScreens';
import { EndedScreen, FinaleScreen } from './EndScreens';
import { TiebreakQuestionScreen, TiebreakRevealScreen } from './TiebreakScreens';
import { SplitStealChooseScreen, SplitStealRevealScreen, SplitStealTalkScreen } from './SplitStealScreens';
import { ListenScreen, LobbyScreen, NextUpScreen, RemovedScreen, WithdrawnScreen } from './Simple';
import { EyesDownScreen, EyesDownWaitScreen } from './EyesDownScreens';

/** Remount a screen (dropping local selections) when its step changes. */
export function screenKey(view: PlayerView): string {
  const s = view.screen;
  switch (s.type) {
    case 'question':
    case 'questionResult':
      return `${s.type}:${s.number}`;
    case 'vote':
      return `vote:${s.table}:${s.stage}`;
    case 'tableDiscuss':
    case 'verdict':
    case 'successor':
    case 'roleCheck':
      return `${s.type}:${s.table}`;
    case 'eyesDown':
    case 'eyesDownWait':
      return `${s.type}:${s.round}`;
    default:
      return s.type;
  }
}

/** One screen per PlayerView.screen.type. Driven only by the view. */
export function ScreenSwitch({ view, act }: { view: PlayerView; act: Act }) {
  const s = view.screen;
  const house = view.mode === 'house';
  switch (s.type) {
    case 'withdrawn':
      return <WithdrawnScreen house={house} partyName={view.house?.partyName ?? view.sessionName} />;
    case 'briefing':
      return <BriefingScreen view={view} b={s} />;
    case 'lobby':
      return <LobbyScreen view={view} teammates={s.teammates} />;
    case 'listen':
      return <ListenScreen traitorCount={s.traitorCount} />;
    case 'role':
      return <RoleScreen role={s.role} howToWin={s.howToWin} confirmed={s.confirmed} replacementBriefing={s.replacementBriefing} act={act} />;
    case 'nextUp':
      return <NextUpScreen target={s.target} label={s.label} house={house} />;
    case 'successor':
      return <SuccessorScreen d={s} act={act} />;
    case 'roleCheck':
      return <RoleCheckScreen check={s.check} />;
    case 'question':
      return <QuestionScreen q={s} act={act} />;
    case 'questionResult':
      return <QuestionResultScreen r={s} house={view.house ?? null} />;
    case 'tableDiscuss':
      return <TableDiscussScreen view={view} d={s} />;
    case 'vote':
      return <VoteScreen view={view} v={s} act={act} />;
    case 'finalDecision':
      return <FinalDecisionScreen view={view} d={s} act={act} />;
    case 'finalDecisionReveal':
      return <FinalDecisionRevealScreen view={view} r={s} />;
    case 'verdict':
      return <VerdictScreen v={s} house={house} />;
    case 'finale':
      return <FinaleScreen myResult={s.myResult} house={house} />;
    case 'ended':
      return <EndedScreen view={view} e={s} />;
    case 'tiebreakQuestion':
      return <TiebreakQuestionScreen t={s} act={act} />;
    case 'tiebreakReveal':
      return <TiebreakRevealScreen t={s} />;
    case 'splitStealTalk':
      return <SplitStealTalkScreen t={s} />;
    case 'splitStealChoose':
      return <SplitStealChooseScreen c={s} act={act} />;
    case 'splitStealReveal':
      return <SplitStealRevealScreen r={s} />;
    case 'eyesDown':
      return <EyesDownScreen e={s} />;
    case 'eyesDownWait':
      return <EyesDownWaitScreen round={s.round} />;
    case 'removed':
      return <RemovedScreen house={house} />;
    default: {
      const never: never = s;
      return never;
    }
  }
}
