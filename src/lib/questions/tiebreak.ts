import type { TiebreakQuestion } from '@/lib/types';

/**
 * Tie-break bank: numeric questions used only when first place is tied at the
 * finale. Stable, well-documented facts that a guest is unlikely to know exactly,
 * none of which can be worked out on paper. About half are Christmas-themed.
 * No answer (or subject) overlaps the starter bank; at publish the engine also
 * skips any question whose answer appears in the session's own 11 questions.
 */
export const TIEBREAK_QUESTIONS: TiebreakQuestion[] = [
  {
    id: 'tb_101',
    text: 'In what year was the song we now call Jingle Bells first published?',
    answer: 1857,
    funFact: 'It first appeared as "The One Horse Open Sleigh", by James Lord Pierpont.',
  },
  {
    id: 'tb_102',
    text: "In what year did Haddon Sundblom's Santa Claus first appear in Coca-Cola adverts?",
    answer: 1931,
    funFact: 'Sundblom went on painting Santa for Coca-Cola for more than 30 years.',
  },
  {
    id: 'tb_103',
    text: 'In what year was the Christmas carol "Silent Night" first performed?',
    answer: 1818,
    funFact: 'It was first sung on Christmas Eve in Oberndorf, Austria, with a guitar accompaniment.',
  },
  {
    id: 'tb_104',
    text: 'In what year was the Christmas film "It\'s a Wonderful Life" released?',
    answer: 1946,
    funFact: 'It was not a box-office hit at first, and found its audience through television repeats.',
  },
  {
    id: 'tb_105',
    text: 'In what year did Tchaikovsky\'s Christmas ballet "The Nutcracker" have its premiere?',
    answer: 1892,
    funFact: "It opened in St Petersburg on a double bill with Tchaikovsky's opera Iolanta.",
  },
  {
    id: 'tb_106',
    text: 'In what year was "A Charlie Brown Christmas" first shown on television?',
    answer: 1965,
    funFact: 'The makers feared it would flop; it won an Emmy and a Peabody Award.',
  },
  {
    id: 'tb_107',
    text: 'In what year was a Christmas tree first lit with electric light bulbs?',
    answer: 1882,
    funFact: "Edward H. Johnson, a colleague of Thomas Edison, hand-wired 80 red, white and blue bulbs.",
  },
  {
    id: 'tb_108',
    text: 'How long is the main span of the Golden Gate Bridge, in metres?',
    answer: 1280,
    unit: 'metres',
    funFact: 'It was the longest suspension bridge span in the world when it opened in 1937.',
  },
  {
    id: 'tb_109',
    text: 'How fast does sound travel through air at 20 °C, in metres per second?',
    answer: 343,
    unit: 'metres per second',
    funFact: 'Sound travels more than four times faster through water.',
  },
  {
    id: 'tb_110',
    text: 'In what year was the Eiffel Tower completed?',
    answer: 1889,
    funFact: "It was built for a World's Fair and was meant to stand for only 20 years.",
  },
  {
    id: 'tb_111',
    text: 'How tall is Mount Kilimanjaro, in metres?',
    answer: 5895,
    unit: 'metres',
    funFact: 'It is the highest free-standing mountain in the world.',
  },
  {
    id: 'tb_112',
    text: 'How long is the River Severn, in kilometres?',
    answer: 354,
    unit: 'km',
    funFact: 'It is the longest river in Great Britain, rising in the Cambrian Mountains of Wales.',
  },
  {
    id: 'tb_113',
    text: 'How tall is Blackpool Tower, in metres?',
    answer: 158,
    unit: 'metres',
    funFact: 'It was inspired by the Eiffel Tower and opened in 1894.',
  },
  {
    id: 'tb_114',
    text: "How many steps lead up to the Golden Gallery at the top of St Paul's Cathedral's dome?",
    answer: 528,
    unit: 'steps',
    funFact: 'The Whispering Gallery, 257 steps up, carries a whisper all the way round the dome.',
  },
  {
    id: 'tb_115',
    text: 'In what year did Concorde make its first flight?',
    answer: 1969,
    funFact: 'In service it flew from London to New York in about three and a half hours.',
  },
];
