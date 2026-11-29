import type { OptionIndex, Question, QuestionSet, QuestionTag } from '@/lib/types';

/**
 * The built-in starter bank (TECH_SPEC 14, SPEC 7 "Writing the questions").
 * About 70% unknowable (nobody should be sure; a confident answer is suspicious),
 * about 30% knowable (cover for traitors, points for the faithful). Options are
 * kept close so a guess is a real guess.
 */

type Row = [
  text: string,
  options: [string, string, string, string],
  correct: OptionIndex,
  tag: QuestionTag,
  themes: string[],
  funFact: string,
];

const K: QuestionTag = 'knowable';
const U: QuestionTag = 'unknowable';
const XMAS = 'christmas';

const ROWS: Row[] = [
  // ---- Christmas ----
  [
    'In which year was the first commercial Christmas card produced in Britain?',
    ['1837', '1843', '1851', '1862'],
    1, U, [XMAS, 'history'],
    'It was commissioned by Henry Cole, who later became the first director of what is now the V&A.',
  ],
  [
    'In which year was the monarch\'s Christmas message first shown on television?',
    ['1952', '1953', '1957', '1960'],
    2, U, [XMAS, 'royals', 'tv'],
    'The first royal Christmas broadcast was on the radio, given by King George V in 1932.',
  ],
  [
    'Since 1947, which city has given London the Christmas tree for Trafalgar Square?',
    ['Bergen', 'Copenhagen', 'Stockholm', 'Oslo'],
    3, K, [XMAS, 'london'],
    'It is a thank-you for Britain\'s support of Norway during the Second World War.',
  ],
  [
    'In "The Twelve Days of Christmas", how many gifts are given in total?',
    ['364', '312', '366', '144'],
    0, K, [XMAS, 'music', 'numbers'],
    'That is one gift for every day of the year, bar one.',
  ],
  [
    'How many ghosts visit Scrooge in "A Christmas Carol", counting Marley?',
    ['3', '4', '5', '6'],
    1, K, [XMAS, 'books'],
    'Dickens wrote it in about six weeks, and it was published on 19 December 1843.',
  ],
  [
    'In which year did "All I Want for Christmas Is You" first reach number one in the UK?',
    ['1994', '2011', '2017', '2020'],
    3, U, [XMAS, 'music'],
    'On its release in 1994 it was kept off the top by East 17\'s "Stay Another Day".',
  ],
  [
    'How many reindeer pull the sleigh in the 1823 poem "A Visit from St. Nicholas"?',
    ['6', '8', '9', '12'],
    1, K, [XMAS, 'books'],
    'Rudolph joined later, in a 1939 booklet written for a US department store.',
  ],
  [
    'In which year did Royal Mail issue its first Christmas stamps?',
    ['1952', '1958', '1966', '1971'],
    2, U, [XMAS, 'history'],
    'The two designs were chosen from a competition for children.',
  ],
  [
    'In which year was "Fairytale of New York" by The Pogues and Kirsty MacColl released?',
    ['1987', '1983', '1985', '1989'],
    0, U, [XMAS, 'music'],
    'It reached number 2, held off the top by the Pet Shop Boys\' "Always on My Mind".',
  ],
  [
    'The Advent wreath tradition began in which country?',
    ['Sweden', 'Austria', 'Netherlands', 'Germany'],
    3, U, [XMAS, 'traditions'],
    'The first was made in Hamburg in 1839 by Johann Hinrich Wichern, for the children in his care.',
  ],
  [
    'In "Home Alone", which city are the McCallisters flying to when they leave Kevin behind?',
    ['London', 'Paris', 'Rome', 'Miami'],
    1, K, [XMAS, 'film'],
    'The family live in Winnetka, a suburb of Chicago.',
  ],
  [
    'How many UK Christmas number ones did the Beatles have?',
    ['2', '3', '4', '5'],
    2, U, [XMAS, 'music'],
    'LadBaby went one better with five Christmas number ones in a row, from 2018 to 2022.',
  ],
  [
    'In which year was the animated film "The Snowman" first shown on Channel 4?',
    ['1979', '1982', '1985', '1988'],
    1, U, [XMAS, 'tv'],
    'Raymond Briggs\'s original picture book has no words at all.',
  ],
  [
    'In which year did the Illustrated London News print its picture of Victoria and Albert\'s Christmas tree?',
    ['1840', '1848', '1856', '1861'],
    1, U, [XMAS, 'royals', 'history'],
    'Queen Charlotte, the German wife of George III, had set up a tree at Windsor in 1800.',
  ],
  [
    'In "The Muppet Christmas Carol", which Muppet plays Bob Cratchit?',
    ['Fozzie Bear', 'Gonzo', 'Rizzo the Rat', 'Kermit the Frog'],
    3, K, [XMAS, 'film'],
    'Gonzo narrates as Charles Dickens, with Rizzo the Rat at his side.',
  ],
  [
    'In which year was Cliff Richard\'s "Mistletoe and Wine" the Christmas number one?',
    ['1984', '1986', '1988', '1990'],
    2, U, [XMAS, 'music'],
    'Cliff was back at Christmas number one in 1990 with "Saviour\'s Day".',
  ],
  [
    'In "Die Hard", what is the name of the Los Angeles skyscraper?',
    ['Nakatomi Plaza', 'Takagi Tower', 'Gennero Plaza', 'Klaxon Tower'],
    0, K, [XMAS, 'film'],
    'The real building is Fox Plaza in Century City, then the new home of 20th Century Fox.',
  ],
  [
    'In which year was the film "Love Actually" released?',
    ['2001', '2002', '2003', '2005'],
    2, U, [XMAS, 'film'],
    'Its "Christmas Is All Around" reworks "Love Is All Around", first a hit for the Troggs.',
  ],
  [
    'Who wrote the song "White Christmas"?',
    ['Cole Porter', 'Irving Berlin', 'Johnny Mercer', 'Sammy Cahn'],
    1, U, [XMAS, 'music'],
    'Bing Crosby\'s recording is often cited as the best-selling single of all time.',
  ],
  [
    'In which year was Slade\'s "Merry Xmas Everybody" the Christmas number one?',
    ['1971', '1973', '1975', '1978'],
    1, U, [XMAS, 'music'],
    'Wizzard\'s "I Wish It Could Be Christmas Everyday" came out the same month and peaked at number 4.',
  ],
  [
    'In which year was the first episode of "Coronation Street" broadcast?',
    ['1955', '1960', '1964', '1968'],
    1, U, ['tv'],
    'It first aired on 9 December 1960 and was originally planned to run for just 13 episodes.',
  ],

  // ---- Britain and history ----
  [
    'How tall is the Elizabeth Tower, home of Big Ben, to the nearest metre?',
    ['84 m', '96 m', '112 m', '73 m'],
    1, U, ['london', 'numbers'],
    'Strictly speaking, Big Ben is the name of the great bell, not the tower.',
  ],
  [
    'In which year did the London Underground open its first line?',
    ['1855', '1863', '1871', '1890'],
    1, U, ['london', 'history'],
    'The Metropolitan Railway ran steam trains between Paddington and Farringdon.',
  ],
  [
    'How many of the Isles of Scilly are inhabited?',
    ['3', '7', '5', '9'],
    2, U, ['britain', 'numbers'],
    'Tresco, one of the five, is home to the subtropical Abbey Garden.',
  ],
  [
    'How long is the M25, to the nearest mile?',
    ['98 miles', '132 miles', '143 miles', '117 miles'],
    3, U, ['britain', 'numbers'],
    'It was completed in 1986 and opened by Margaret Thatcher.',
  ],
  [
    'How long is a cricket pitch, from stumps to stumps?',
    ['18 yards', '20 yards', '22 yards', '24 yards'],
    2, K, ['sport'],
    'Twenty-two yards is one chain, an old surveyors\' unit of length.',
  ],
  [
    'In which year did the Channel Tunnel open?',
    ['1989', '1991', '1994', '1997'],
    2, U, ['britain', 'history'],
    'It is about 50 km long, with roughly 38 km of it under the sea.',
  ],
  [
    'How high is Snowdon (Yr Wyddfa), to the nearest metre?',
    ['978 m', '1,085 m', '1,165 m', '1,203 m'],
    1, U, ['britain', 'numbers'],
    'Ben Nevis, Britain\'s highest peak, is about 260 metres taller.',
  ],
  [
    'In which year was the first Glastonbury Festival held?',
    ['1967', '1970', '1973', '1976'],
    1, U, ['music', 'britain'],
    'Tickets cost one pound and came with free milk from the farm.',
  ],
  [
    'In which year did the UK switch to decimal currency?',
    ['1966', '1968', '1971', '1973'],
    2, K, ['britain', 'history'],
    'Decimal Day was 15 February 1971. Before it, a pound was worth 240 pence.',
  ],
  [
    'How long is Hadrian\'s Wall, to the nearest mile?',
    ['61 miles', '73 miles', '84 miles', '96 miles'],
    1, U, ['history', 'numbers'],
    'That is 80 Roman miles, coast to coast from Wallsend to Bowness-on-Solway.',
  ],
  [
    'In which year was "Blue Peter" first broadcast?',
    ['1954', '1958', '1962', '1966'],
    1, U, ['tv'],
    'It is the longest-running children\'s TV show in the world.',
  ],
  [
    'How many episodes of "Fawlty Towers" were made?',
    ['12', '14', '18', '24'],
    0, U, ['tv'],
    'Two series of six, broadcast four years apart, in 1975 and 1979.',
  ],
  [
    'How many squares are there around the edge of a UK Monopoly board?',
    ['36', '40', '44', '48'],
    1, U, ['games', 'numbers'],
    'The most expensive square on the UK board is Mayfair, at 400 pounds.',
  ],
  [
    'In which year was the first episode of "Doctor Who" broadcast?',
    ['1961', '1963', '1966', '1968'],
    1, K, ['tv'],
    'It aired on 23 November 1963, the day after President Kennedy was assassinated.',
  ],
  [
    'How tall is the Shard, to the nearest metre?',
    ['287 m', '296 m', '310 m', '334 m'],
    2, U, ['london', 'numbers'],
    'It was designed by the Italian architect Renzo Piano.',
  ],
  [
    'In which year was the original Mini launched?',
    ['1955', '1959', '1963', '1966'],
    1, U, ['britain', 'history'],
    'It was designed by Alec Issigonis.',
  ],
  [
    'For how many weeks was Wet Wet Wet\'s "Love Is All Around" number one in 1994?',
    ['11', '13', '15', '16'],
    2, U, ['music'],
    'The band deleted it while it was still on top, so Bryan Adams kept his 16-week record.',
  ],
  [
    'How many prime ministers served during the reign of Elizabeth II?',
    ['12', '13', '15', '17'],
    2, U, ['royals', 'history'],
    'The first was Winston Churchill; the last, Liz Truss, was appointed two days before the Queen died.',
  ],
  [
    'In which year was the BBC founded, as the British Broadcasting Company?',
    ['1919', '1922', '1927', '1932'],
    1, U, ['tv', 'history'],
    'It became the British Broadcasting Corporation, under a royal charter, in 1927.',
  ],
  [
    'How long is the River Thames, to the nearest mile?',
    ['184 miles', '196 miles', '215 miles', '247 miles'],
    2, U, ['britain', 'numbers'],
    'Its source is in Gloucestershire, near the village of Kemble.',
  ],
  [
    'In which year was the first FA Cup final played?',
    ['1863', '1872', '1879', '1888'],
    1, U, ['sport', 'history'],
    'Wanderers beat Royal Engineers 1-0 at the Kennington Oval.',
  ],
  [
    'How many years did the Hundred Years\' War actually last?',
    ['99', '100', '116', '124'],
    2, U, ['history', 'numbers'],
    'It ran from 1337 to 1453, with long truces in between.',
  ],

  // ---- Science, nature and the wider world ----
  [
    'How many bones are there in an adult human body?',
    ['198', '206', '212', '226'],
    1, K, ['science', 'numbers'],
    'Babies are born with around 300, and many of them fuse as they grow.',
  ],
  [
    'How many hearts does an octopus have?',
    ['1', '2', '3', '4'],
    2, K, ['nature'],
    'Its blood is blue, thanks to a copper-based protein called haemocyanin.',
  ],
  [
    'How many keys are there on a standard modern piano?',
    ['76', '84', '88', '92'],
    2, K, ['music', 'numbers'],
    'Fifty-two of them are white and thirty-six are black.',
  ],
  [
    'How many people have walked on the Moon?',
    ['9', '12', '14', '18'],
    1, U, ['science', 'space'],
    'The last of them, Gene Cernan, left the Moon in December 1972.',
  ],
  [
    'How many lifeboats did the Titanic carry?',
    ['16', '20', '24', '32'],
    1, U, ['history', 'numbers'],
    'That was actually more than the regulations of the day required.',
  ],
  [
    'How many teeth does an adult usually have, including wisdom teeth?',
    ['28', '30', '32', '36'],
    2, K, ['science', 'numbers'],
    'Tooth enamel is the hardest substance in the human body.',
  ],
  [
    'How long is a marathon, in miles?',
    ['24.8 miles', '25.4 miles', '26.2 miles', '27.5 miles'],
    2, K, ['sport', 'numbers'],
    'The odd distance was set at the 1908 London Olympics, from Windsor Castle to the royal box.',
  ],
  [
    'Roughly what percentage of the Earth\'s surface is covered by water?',
    ['65%', '71%', '78%', '82%'],
    1, U, ['science', 'numbers'],
    'About 97% of all that water is salty sea water.',
  ],
  [
    'How many lines are there in a sonnet?',
    ['10', '12', '14', '16'],
    2, K, ['books'],
    'Shakespeare\'s 154 sonnets were published together in 1609.',
  ],
  [
    'How many Wimbledon singles titles did Roger Federer win?',
    ['6', '7', '8', '9'],
    2, U, ['sport'],
    'Martina Navratilova holds the singles record, with nine.',
  ],
  [
    'How many dots are there on a standard six-sided dice?',
    ['18', '21', '24', '27'],
    1, K, ['games', 'numbers'],
    'Opposite faces always add up to seven.',
  ],
  [
    'How many Oscars did the 1997 film "Titanic" win?',
    ['9', '11', '12', '14'],
    1, U, ['film'],
    'That ties the record held with "Ben-Hur" and "The Return of the King".',
  ],
];

function pad3(n: number): string {
  return String(n).padStart(3, '0');
}

/**
 * Rows are authored with options in natural (mostly ascending) order. To spread
 * `correctIndex` evenly across A-D, question i's options are rotated so the correct
 * one lands at index i % 4 (cyclic order is kept). Play order is shuffled per
 * session at publish anyway.
 */
function rotateTo(options: [string, string, string, string], correct: OptionIndex, target: OptionIndex): [string, string, string, string] {
  const shift = (correct - target + 4) % 4;
  return [0, 1, 2, 3].map((k) => options[(k + shift) % 4]) as [string, string, string, string];
}

export const STARTER_QUESTIONS: Question[] = ROWS.map(([text, options, correct, tag, themes, funFact], i) => {
  const target = (i % 4) as OptionIndex;
  return {
    id: `q_starter_${pad3(i + 1)}`,
    text,
    options: rotateTo(options, correct, target),
    correctIndex: target,
    tag,
    themes,
    funFact,
  };
});

export const STARTER_SET: QuestionSet = {
  id: 'starter',
  name: 'Starter bank',
  questions: STARTER_QUESTIONS,
  updatedAt: 0,
  readOnly: true,
};
