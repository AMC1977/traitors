import type { TiebreakQuestion } from '@/lib/types';

/**
 * Tie-break bank: numeric questions used only when first place is tied at the
 * finale. Stable, well-documented facts that a guest is unlikely to know exactly.
 * About half are Christmas-themed. Never part of the 11 or of any briefing.
 */
export const TIEBREAK_QUESTIONS: TiebreakQuestion[] = [
  {
    id: 'tb_001',
    text: 'In what year was A Christmas Carol by Charles Dickens first published?',
    answer: 1843,
    funFact: 'The first print run sold out by Christmas Eve.',
  },
  {
    id: 'tb_002',
    text: 'In what year did a British monarch first broadcast a Christmas message, on the radio?',
    answer: 1932,
    funFact: "King George V's first Christmas speech was written by Rudyard Kipling.",
  },
  {
    id: 'tb_003',
    text: 'Add up every gift in all twelve verses of The Twelve Days of Christmas. How many gifts?',
    answer: 364,
    unit: 'gifts',
    funFact: 'That is one gift for every day of the year bar one.',
  },
  {
    id: 'tb_004',
    text: 'In what year was the song Jingle Bells first published?',
    answer: 1857,
    funFact: 'In 1965 it was played in space by the crew of Gemini 6.',
  },
  {
    id: 'tb_005',
    text: 'In what year did Norway first give London the Christmas tree that stands in Trafalgar Square?',
    answer: 1947,
    funFact: "Oslo sends a tree every year as thanks for Britain's help during the Second World War.",
  },
  {
    id: 'tb_006',
    text: 'In what year was Rudolph the Red-Nosed Reindeer created?',
    answer: 1939,
    funFact: 'Robert L. May wrote the story for a Montgomery Ward department store booklet.',
  },
  {
    id: 'tb_007',
    text: 'How tall is the Elizabeth Tower, home of Big Ben, in metres?',
    answer: 96,
    unit: 'metres',
    funFact: 'Big Ben is the name of the great bell, not the tower.',
  },
  {
    id: 'tb_008',
    text: 'How long is the River Thames, in kilometres?',
    answer: 346,
    unit: 'km',
    funFact: 'It is the longest river entirely in England.',
  },
  {
    id: 'tb_009',
    text: 'What is the average distance from the Earth to the Moon, in kilometres?',
    answer: 384400,
    unit: 'km',
    funFact: 'The Moon drifts about 3.8 cm further from the Earth every year.',
  },
  {
    id: 'tb_010',
    text: 'In what year did the Channel Tunnel open?',
    answer: 1994,
    funFact: 'Its undersea section is the longest of any tunnel in the world.',
  },
  {
    id: 'tb_011',
    text: 'In what year did Tower Bridge in London open?',
    answer: 1894,
    funFact: 'Its bascules were raised by steam-powered hydraulics until 1976.',
  },
  {
    id: 'tb_012',
    text: 'How tall is the Shard in London, in metres?',
    answer: 310,
    unit: 'metres',
    funFact: 'It was designed by the Italian architect Renzo Piano.',
  },
];
