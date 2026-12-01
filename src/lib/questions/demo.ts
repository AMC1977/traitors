import type { Question, QuestionSet } from '@/lib/types';
import { FAMILY_SAFE_THEME } from './starter';

/**
 * Demo questions for rehearsal only. The games master sees these while
 * rehearsing, so none of them may appear in the starter bank or a real game.
 * Played in array order: 1-4 are round 1, 5-8 round 2, 9-11 round 3.
 * Rounds 1 and 2 open with one knowable question; round 3 is all unknowable.
 */

const DEMO = 'demo';
const themes = (...extra: string[]): string[] => [DEMO, FAMILY_SAFE_THEME, ...extra];

export const DEMO_QUESTIONS: Question[] = [
  // ---- Round 1 ----
  {
    id: 'q_demo_001',
    text: 'How many players does each netball team have on the court?',
    options: ['5', '6', '7', '8'],
    correctIndex: 2,
    tag: 'knowable',
    themes: themes('sport'),
    funFact: 'Each player wears a bib with letters such as GS, WA or C showing where they may go.',
  },
  {
    id: 'q_demo_002',
    text: 'How tall is Nelson\'s Column, including the statue, to the nearest metre?',
    options: ['52 m', '44 m', '61 m', '70 m'],
    correctIndex: 0,
    tag: 'unknowable',
    themes: themes('london', 'numbers'),
    funFact: 'It was first planned at about 62 metres, then cut down over worries about stability.',
  },
  {
    id: 'q_demo_003',
    text: 'In which year was the first issue of the Beano comic published?',
    options: ['1932', '1938', '1945', '1951'],
    correctIndex: 1,
    tag: 'unknowable',
    themes: themes('history'),
    funFact: 'It cost 2d and came with a free gift: a Whoopee Mask.',
  },
  {
    id: 'q_demo_004',
    text: 'How many teeth does an adult dog usually have?',
    options: ['32', '36', '38', '42'],
    correctIndex: 3,
    tag: 'unknowable',
    themes: themes('nature', 'numbers'),
    funFact: 'Puppies have 28 baby teeth, and the adult set is usually complete by about 7 months.',
  },
  // ---- Round 2 ----
  {
    id: 'q_demo_005',
    text: 'How many minutes are there in a day?',
    options: ['1,240', '1,340', '1,440', '1,540'],
    correctIndex: 2,
    tag: 'knowable',
    themes: themes('numbers'),
    funFact: 'That makes 86,400 seconds in a day.',
  },
  {
    id: 'q_demo_006',
    text: 'In which year were the first Wimbledon tennis championships held?',
    options: ['1877', '1868', '1884', '1899'],
    correctIndex: 0,
    tag: 'unknowable',
    themes: themes('sport', 'history'),
    funFact: 'The men\'s singles was the only event, and 22 players entered.',
  },
  {
    id: 'q_demo_007',
    text: 'In which year did the Forth Bridge, the red railway bridge near Edinburgh, open?',
    options: ['1871', '1879', '1898', '1890'],
    correctIndex: 3,
    tag: 'unknowable',
    themes: themes('britain', 'history'),
    funFact: 'The future Edward VII opened it by driving in a final gold-plated rivet.',
  },
  {
    id: 'q_demo_008',
    text: 'In which year did the chocolate bar we now call the Kit Kat go on sale?',
    options: ['1925', '1935', '1947', '1956'],
    correctIndex: 1,
    tag: 'unknowable',
    themes: themes('food', 'history'),
    funFact: 'It was launched by Rowntree\'s of York as the Chocolate Crisp, and renamed in 1937.',
  },
  // ---- Round 3 ----
  {
    id: 'q_demo_009',
    text: 'How many steps are there up to the viewing platform of the Monument in London?',
    options: ['247', '286', '311', '336'],
    correctIndex: 2,
    tag: 'unknowable',
    themes: themes('london', 'numbers'),
    funFact: 'It is 202 feet tall, the same as its distance from where the Great Fire began.',
  },
  {
    id: 'q_demo_010',
    text: 'In which year was the Penny Black, the world\'s first postage stamp, issued?',
    options: ['1828', '1834', '1846', '1840'],
    correctIndex: 3,
    tag: 'unknowable',
    themes: themes('history'),
    funFact: 'About 68 million were printed, each showing a young Queen Victoria.',
  },
  {
    id: 'q_demo_011',
    text: 'How long is the main span of the Humber Bridge, to the nearest 10 metres?',
    options: ['1,170 m', '1,410 m', '1,290 m', '1,530 m'],
    correctIndex: 1,
    tag: 'unknowable',
    themes: themes('britain', 'numbers'),
    funFact: 'When it opened in 1981 it was the longest single-span suspension bridge in the world.',
  },
];

export const DEMO_SET: QuestionSet = {
  id: 'demo',
  name: 'Demo questions (rehearsal only)',
  questions: DEMO_QUESTIONS,
  updatedAt: 0,
  readOnly: true,
};
