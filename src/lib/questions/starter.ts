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
/** Suitable for a mixed family table, children and grandparents included. */
export const FAMILY_SAFE_THEME = 'family-safe';
const FAMILY = FAMILY_SAFE_THEME;

const ROWS: Row[] = [
  // ---- Christmas ----
  [
    'In which year was the first commercial Christmas card produced in Britain?',
    ['1837', '1843', '1851', '1862'],
    1, U, [XMAS, 'history', FAMILY],
    'It was commissioned by Henry Cole, who later became the first director of what is now the V&A.',
  ],
  [
    'In which year was the monarch\'s Christmas message first shown on television?',
    ['1952', '1953', '1957', '1960'],
    2, U, [XMAS, 'royals', 'tv', FAMILY],
    'The first royal Christmas broadcast was on the radio, given by King George V in 1932.',
  ],
  [
    'Since 1947, which city has given London the Christmas tree for Trafalgar Square?',
    ['Bergen', 'Copenhagen', 'Stockholm', 'Oslo'],
    3, K, [XMAS, 'london', FAMILY],
    'It is a thank-you for Britain\'s support of Norway during the Second World War.',
  ],
  [
    'In "The Twelve Days of Christmas", how many gifts are given in total?',
    ['364', '312', '366', '144'],
    0, K, [XMAS, 'music', 'numbers', FAMILY],
    'That is one gift for every day of the year, bar one.',
  ],
  [
    'How many ghosts visit Scrooge in "A Christmas Carol", counting Marley?',
    ['3', '4', '5', '6'],
    1, K, [XMAS, 'books', FAMILY],
    'Dickens wrote it in about six weeks, and it was published on 19 December 1843.',
  ],
  [
    'In which year did "All I Want for Christmas Is You" first reach number one in the UK?',
    ['1994', '2011', '2017', '2020'],
    3, U, [XMAS, 'music', FAMILY],
    'On its release in 1994 it was kept off the top by East 17\'s "Stay Another Day".',
  ],
  [
    'How many reindeer pull the sleigh in the 1823 poem "A Visit from St. Nicholas"?',
    ['6', '8', '9', '12'],
    1, K, [XMAS, 'books', FAMILY],
    'Rudolph joined later, in a 1939 booklet written for a US department store.',
  ],
  [
    'In which year did Royal Mail issue its first Christmas stamps?',
    ['1952', '1958', '1966', '1971'],
    2, U, [XMAS, 'history', FAMILY],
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
    3, U, [XMAS, 'traditions', FAMILY],
    'The first was made in Hamburg in 1839 by Johann Hinrich Wichern, for the children in his care.',
  ],
  [
    'In "Home Alone", which city are the McCallisters flying to when they leave Kevin behind?',
    ['London', 'Paris', 'Rome', 'Miami'],
    1, K, [XMAS, 'film', FAMILY],
    'The family live in Winnetka, a suburb of Chicago.',
  ],
  [
    'How many UK Christmas number ones did the Beatles have?',
    ['2', '3', '4', '5'],
    2, U, [XMAS, 'music', FAMILY],
    'LadBaby went one better with five Christmas number ones in a row, from 2018 to 2022.',
  ],
  [
    'In which year was the animated film "The Snowman" first shown on Channel 4?',
    ['1979', '1982', '1985', '1988'],
    1, U, [XMAS, 'tv', FAMILY],
    'Raymond Briggs\'s original picture book has no words at all.',
  ],
  [
    'In which year did the Illustrated London News print its picture of Victoria and Albert\'s Christmas tree?',
    ['1840', '1848', '1856', '1861'],
    1, U, [XMAS, 'royals', 'history', FAMILY],
    'Queen Charlotte, the German wife of George III, had set up a tree at Windsor in 1800.',
  ],
  [
    'In "The Muppet Christmas Carol", which Muppet plays Bob Cratchit?',
    ['Fozzie Bear', 'Gonzo', 'Rizzo the Rat', 'Kermit the Frog'],
    3, K, [XMAS, 'film', FAMILY],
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
    1, K, [XMAS, 'music', FAMILY],
    'Bing Crosby\'s recording is often cited as the best-selling single of all time.',
  ],
  [
    'In which year was Slade\'s "Merry Xmas Everybody" the Christmas number one?',
    ['1971', '1973', '1975', '1978'],
    1, U, [XMAS, 'music', FAMILY],
    'Wizzard\'s "I Wish It Could Be Christmas Everyday" came out the same month and peaked at number 4.',
  ],
  [
    'In which year was the first episode of "Coronation Street" broadcast?',
    ['1955', '1960', '1964', '1968'],
    1, U, ['tv', FAMILY],
    'It first aired on 9 December 1960 and was originally planned to run for just 13 episodes.',
  ],

  // ---- Britain and history ----
  [
    'How tall is the Elizabeth Tower, home of Big Ben, to the nearest metre?',
    ['84 m', '96 m', '112 m', '73 m'],
    1, U, ['london', 'numbers', FAMILY],
    'Strictly speaking, Big Ben is the name of the great bell, not the tower.',
  ],
  [
    'In which year did the London Underground open its first line?',
    ['1855', '1863', '1871', '1890'],
    1, U, ['london', 'history', FAMILY],
    'The Metropolitan Railway ran steam trains between Paddington and Farringdon.',
  ],
  [
    'How many of the Isles of Scilly are inhabited?',
    ['3', '7', '5', '9'],
    2, U, ['britain', 'numbers', FAMILY],
    'Tresco, one of the five, is home to the subtropical Abbey Garden.',
  ],
  [
    'How long is the M25, to the nearest mile?',
    ['98 miles', '132 miles', '143 miles', '117 miles'],
    3, U, ['britain', 'numbers', FAMILY],
    'It was completed in 1986 and opened by Margaret Thatcher.',
  ],
  [
    'How long is a cricket pitch, from stumps to stumps?',
    ['18 yards', '20 yards', '22 yards', '24 yards'],
    2, K, ['sport', FAMILY],
    'Twenty-two yards is one chain, an old surveyors\' unit of length.',
  ],
  [
    'In which year did the Channel Tunnel open?',
    ['1989', '1991', '1994', '1997'],
    2, U, ['britain', 'history', FAMILY],
    'It is about 50 km long, with roughly 38 km of it under the sea.',
  ],
  [
    'How high is Snowdon (Yr Wyddfa), to the nearest metre?',
    ['978 m', '1,085 m', '1,165 m', '1,203 m'],
    1, U, ['britain', 'numbers', FAMILY],
    'Ben Nevis, Britain\'s highest peak, is about 260 metres taller.',
  ],
  [
    'In which year was the first Glastonbury Festival held?',
    ['1967', '1970', '1973', '1976'],
    1, U, ['music', 'britain', FAMILY],
    'Tickets cost one pound and came with free milk from the farm.',
  ],
  [
    'In which year did the UK switch to decimal currency?',
    ['1966', '1968', '1971', '1973'],
    2, K, ['britain', 'history', FAMILY],
    'Decimal Day was 15 February 1971. Before it, a pound was worth 240 pence.',
  ],
  [
    'How long is Hadrian\'s Wall, to the nearest mile?',
    ['61 miles', '73 miles', '79 miles', '91 miles'],
    1, U, ['history', 'numbers', FAMILY],
    'That is 80 Roman miles, coast to coast from Wallsend to Bowness-on-Solway.',
  ],
  [
    'In which year was "Blue Peter" first broadcast?',
    ['1954', '1958', '1962', '1966'],
    1, U, ['tv', FAMILY],
    'It is the longest-running children\'s TV show in the world.',
  ],
  [
    'How many episodes of "Fawlty Towers" were made?',
    ['12', '14', '18', '24'],
    0, U, ['tv', FAMILY],
    'Two series of six, broadcast four years apart, in 1975 and 1979.',
  ],
  [
    'How many squares are there around the edge of a UK Monopoly board?',
    ['36', '40', '44', '48'],
    1, K, ['games', 'numbers', FAMILY],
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
    2, U, ['london', 'numbers', FAMILY],
    'It was designed by the Italian architect Renzo Piano.',
  ],
  [
    'In which year was the original Mini launched?',
    ['1955', '1959', '1963', '1966'],
    1, U, ['britain', 'history', FAMILY],
    'It was designed by Alec Issigonis.',
  ],
  [
    'For how many weeks was Wet Wet Wet\'s "Love Is All Around" number one in 1994?',
    ['11', '13', '15', '16'],
    2, U, ['music', FAMILY],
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
    1, U, ['tv', 'history', FAMILY],
    'It became the British Broadcasting Corporation, under a royal charter, in 1927.',
  ],
  [
    'How long is the River Thames, to the nearest mile?',
    ['184 miles', '196 miles', '215 miles', '247 miles'],
    2, U, ['britain', 'numbers', FAMILY],
    'Its source is in Gloucestershire, near the village of Kemble.',
  ],
  [
    'In which year was the first FA Cup final played?',
    ['1863', '1872', '1879', '1888'],
    1, U, ['sport', 'history', FAMILY],
    'Wanderers beat Royal Engineers 1-0 at the Kennington Oval.',
  ],
  [
    'How many years did the Hundred Years\' War last?',
    ['100', '106', '116', '124'],
    2, U, ['history', 'numbers'],
    'It ran from 1337 to 1453, with long truces in between.',
  ],

  // ---- Science, nature and the wider world ----
  [
    'How many bones are there in an adult human body?',
    ['198', '206', '212', '226'],
    1, K, ['science', 'numbers', FAMILY],
    'Babies are born with around 300, and many of them fuse as they grow.',
  ],
  [
    'How many hearts does an octopus have?',
    ['1', '2', '3', '4'],
    2, K, ['nature', FAMILY],
    'Its blood is blue, thanks to a copper-based protein called haemocyanin.',
  ],
  [
    'How many keys are there on a standard modern piano?',
    ['76', '84', '88', '92'],
    2, K, ['music', 'numbers', FAMILY],
    'Fifty-two of them are white and thirty-six are black.',
  ],
  [
    'How many people have walked on the Moon?',
    ['9', '12', '14', '18'],
    1, U, ['science', 'space', FAMILY],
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
    2, K, ['science', 'numbers', FAMILY],
    'Tooth enamel is the hardest substance in the human body.',
  ],
  [
    'How long is a marathon, in miles?',
    ['24.8 miles', '25.4 miles', '26.2 miles', '27.5 miles'],
    2, K, ['sport', 'numbers', FAMILY],
    'The odd distance was set at the 1908 London Olympics, from Windsor Castle to the royal box.',
  ],
  [
    'Roughly what percentage of the Earth\'s surface is covered by water?',
    ['65%', '71%', '78%', '82%'],
    1, U, ['science', 'numbers', FAMILY],
    'About 97% of all that water is salty sea water.',
  ],
  [
    'How many lines are there in a sonnet?',
    ['10', '12', '14', '16'],
    2, K, ['books', FAMILY],
    'Shakespeare\'s 154 sonnets were published together in 1609.',
  ],
  [
    'How many Wimbledon singles titles did Roger Federer win?',
    ['6', '7', '8', '9'],
    2, U, ['sport', FAMILY],
    'Martina Navratilova holds the singles record, with nine.',
  ],
  [
    'How many dots are there on a standard six-sided dice?',
    ['18', '21', '24', '27'],
    1, K, ['games', 'numbers', FAMILY],
    'Opposite faces always add up to seven.',
  ],
  [
    'How many Oscars did the 1997 film "Titanic" win?',
    ['9', '11', '12', '14'],
    1, U, ['film'],
    'That ties the record held with "Ben-Hur" and "The Return of the King".',
  ],
  // ---- Added for house parties: all family-safe ----
  [
    'In "How the Grinch Stole Christmas!", on which mountain does the Grinch live?',
    ['Mount Crumpit', 'Mount Grumble', 'Mount Whoopit', 'Mount Snowdrift'],
    0, K, [XMAS, 'books', FAMILY],
    'Dr. Seuss published the book in 1957, and the first edition was printed in just red and black ink.',
  ],
  [
    'In which year was the film "Elf", starring Will Ferrell, released?',
    ['2001', '2003', '2005', '2007'],
    1, U, [XMAS, 'film', FAMILY],
    'The director, Jon Favreau, also plays the doctor and voices Mr Narwhal.',
  ],
  [
    'In which year was the animated film "The Polar Express" released?',
    ['2002', '2004', '2006', '2008'],
    1, U, [XMAS, 'film', FAMILY],
    'Tom Hanks plays several parts in it, including the Conductor and Santa Claus.',
  ],
  [
    'In which year was "The Snowman and the Snowdog" first shown on Channel 4?',
    ['2008', '2010', '2012', '2014'],
    2, U, [XMAS, 'tv', FAMILY],
    'Like the 1982 original it was drawn by hand, with more than 17,000 hand-coloured frames.',
  ],
  [
    'In which year did Wham!\'s "Last Christmas" first reach number one in the UK?',
    ['1984', '2017', '2021', '2023'],
    2, U, [XMAS, 'music', FAMILY],
    'It took 36 years from its 1984 release, the longest wait ever for a UK number one.',
  ],
  [
    'In which year was Raymond Briggs\'s picture book "Father Christmas" first published?',
    ['1970', '1973', '1976', '1979'],
    1, U, [XMAS, 'books', FAMILY],
    'It won the Kate Greenaway Medal for illustration, the second time Briggs had won it.',
  ],
  [
    'How many sides does a UK 50p coin have?',
    ['6', '7', '8', '9'],
    1, K, ['britain', 'numbers', FAMILY],
    'Its curved edges give it a constant width, so it still rolls smoothly through coin machines.',
  ],
  [
    'How many small squares are there on a chessboard?',
    ['49', '64', '81', '100'],
    1, K, ['games', 'numbers', FAMILY],
    'Count every size of square, from one cell up to the whole board, and there are 204.',
  ],
  [
    'In which year was the first Harry Potter book published in the UK?',
    ['1995', '1997', '1999', '2001'],
    1, K, ['books', FAMILY],
    'The first hardback print run was just 500 copies.',
  ],
  [
    'How many players does each side have on the pitch in rugby union?',
    ['11', '13', '15', '17'],
    2, K, ['sport', FAMILY],
    'Rugby league, which split from union in 1895, plays with 13 a side.',
  ],
  [
    'How long is an Olympic swimming pool?',
    ['25 m', '40 m', '50 m', '60 m'],
    2, K, ['sport', 'numbers', FAMILY],
    'At 2 metres deep it holds about 2.5 million litres of water.',
  ],
  [
    'How many moons does Mars have?',
    ['0', '1', '2', '4'],
    2, U, ['science', 'space', FAMILY],
    'They are called Phobos and Deimos, from the Greek words for fear and dread.',
  ],
  [
    'In which year did LEGO apply to patent its famous stud-and-tube brick?',
    ['1949', '1958', '1963', '1972'],
    1, U, ['games', 'history', FAMILY],
    'The name comes from the Danish words "leg godt", meaning "play well".',
  ],
  [
    'In which year was the first Paddington Bear book published?',
    ['1952', '1958', '1964', '1970'],
    1, U, ['books', FAMILY],
    'Michael Bond spotted a lonely toy bear in Selfridges on Christmas Eve 1956.',
  ],
  [
    'In which year did Wallace and Gromit first appear, in "A Grand Day Out"?',
    ['1985', '1989', '1993', '1995'],
    1, U, ['film', 'tv', FAMILY],
    'Nick Park began it in 1982 as his student film at the National Film and Television School.',
  ],
  [
    'How many passenger capsules are there on the London Eye?',
    ['24', '28', '32', '36'],
    2, U, ['london', 'numbers', FAMILY],
    'They are numbered 1 to 33, because there is no capsule 13.',
  ],
  [
    'How many bones are there in a giraffe\'s neck?',
    ['7', '12', '19', '24'],
    0, U, ['nature', 'numbers', FAMILY],
    'That is the same as a human neck, but each giraffe bone can be about 25 cm long.',
  ],
  [
    'How many eyes does a honeybee have?',
    ['2', '3', '5', '8'],
    2, U, ['nature', FAMILY],
    'Two large compound eyes, plus three small simple eyes on top of its head.',
  ],
  [
    'Roughly how long does light from the Sun take to reach Earth?',
    ['8 seconds', '80 seconds', '8 minutes', '80 minutes'],
    2, U, ['science', 'space', FAMILY],
    'On average it is about 8 minutes 20 seconds, as the Sun is about 150 million km away.',
  ],
  [
    'Roughly how many Earths would fit inside the Sun?',
    ['13,000', '130,000', '1.3 million', '13 million'],
    2, U, ['science', 'space', FAMILY],
    'That is by volume. Packed in as solid balls, with gaps between them, fewer than a million fit.',
  ],
  [
    'In which year was Roald Dahl\'s "Charlie and the Chocolate Factory" first published?',
    ['1958', '1961', '1964', '1967'],
    2, U, ['books', FAMILY],
    'At Repton School, Dahl and his classmates were sent new Cadbury chocolates to taste test.',
  ],
  [
    'In Dodie Smith\'s book "The Hundred and One Dalmatians", how many puppies do Pongo and Missis have?',
    ['8', '12', '15', '21'],
    2, U, ['books', 'numbers', FAMILY],
    'In the 1961 Disney film, Missis and the book\'s Perdita became a single character.',
  ],
  [
    'In which year was the first "Toy Story" film released?',
    ['1993', '1995', '1997', '1999'],
    1, U, ['film', FAMILY],
    'It was the first feature film made entirely with computer animation.',
  ],
  [
    'In which year was the first episode of "Mr. Bean" shown on television?',
    ['1987', '1990', '1993', '1996'],
    1, U, ['tv', FAMILY],
    'It aired on New Year\'s Day, and more than 13 million people watched.',
  ],
  [
    'In which year did Ernő Rubik invent his famous cube?',
    ['1970', '1974', '1978', '1982'],
    1, U, ['games', 'history', FAMILY],
    'It can be scrambled into about 43 quintillion different arrangements.',
  ],
  [
    'Roughly how long is Loch Ness?',
    ['13 miles', '23 miles', '33 miles', '43 miles'],
    1, U, ['britain', 'numbers', FAMILY],
    'It holds more fresh water than all the lakes in England and Wales put together.',
  ],
  [
    'In which year did Tower Bridge open?',
    ['1868', '1886', '1894', '1903'],
    2, U, ['london', 'history', FAMILY],
    'In 1952 a London bus jumped the gap when the bridge began to open beneath it.',
  ],
  [
    'How tall is the Angel of the North, Antony Gormley\'s sculpture near Gateshead?',
    ['15 m', '20 m', '25 m', '30 m'],
    1, U, ['britain', 'numbers', FAMILY],
    'Its wings span 54 metres, far wider than the statue is tall.',
  ],
  // ---- Estimation (options spaced so a team can reason between them) ----
  [
    'Roughly how heavy is the heart of a blue whale?',
    ['20 kg', '50 kg', '180 kg', '700 kg'],
    2, U, ['nature', 'numbers', FAMILY],
    'The one preserved at the Royal Ontario Museum came from a whale found in Newfoundland in 2014.',
  ],
  [
    'Roughly how fast can a cheetah sprint at full speed?',
    ['30 mph', '45 mph', '70 mph', '110 mph'],
    2, U, ['nature', 'numbers', FAMILY],
    'It can only keep up that speed for a few hundred metres before it has to stop.',
  ],
  [
    'Roughly how many hours a day does a koala spend asleep?',
    ['6 hours', '10 hours', '14 hours', '20 hours'],
    3, U, ['nature', 'numbers', FAMILY],
    'Its diet of eucalyptus leaves gives it very little energy, so it sleeps 18 to 22 hours a day.',
  ],
  [
    'Roughly how far away is the Moon from the Earth?',
    ['24,000 miles', '240,000 miles', '2.4 million miles', '24 million miles'],
    1, K, ['science', 'space', 'numbers', FAMILY],
    'The Moon is slowly drifting away from us, by about 4 cm a year.',
  ],
  [
    'Roughly how much blood is there in an adult human body?',
    ['1 litre', '2.5 litres', '5 litres', '10 litres'],
    2, K, ['science', 'body', 'numbers', FAMILY],
    'Larger people have more blood, so women usually have a little less than men.',
  ],
  [
    'Roughly how many hairs are there on a human head?',
    ['5,000', '20,000', '100,000', '1 million'],
    2, U, ['science', 'body', 'numbers', FAMILY],
    'Losing somewhere between 50 and 100 hairs a day is perfectly normal.',
  ],
  [
    'Roughly how long is a giraffe\'s tongue?',
    ['10 cm', '20 cm', '50 cm', '1 metre'],
    2, U, ['nature', 'numbers', FAMILY],
    'Giraffes wrap their long, dark tongues around branches to strip off the leaves.',
  ],
  [
    'Roughly how many offshore islands does Scotland have?',
    ['80', '250', '800', '2,500'],
    2, U, ['britain', 'numbers', FAMILY],
    'Fewer than a hundred of them have anyone living on them.',
  ],
  [
    'Roughly what percentage of an adult human body is water?',
    ['30%', '45%', '60%', '85%'],
    2, K, ['science', 'body', 'numbers', FAMILY],
    'Newborn babies are even wetter, at about 75% water.',
  ],
  [
    'Roughly how many sheep are there in Wales?',
    ['1 million', '3 million', '9 million', '30 million'],
    2, U, ['britain', 'nature', 'numbers', FAMILY],
    'That is almost three sheep for every person living in Wales.',
  ],
  [
    'Roughly how many cups of tea do people in the UK drink each day?',
    ['10 million', '35 million', '100 million', '300 million'],
    2, U, ['britain', 'food', 'numbers', FAMILY],
    'That adds up to about 36 billion cups of tea a year.',
  ],
  [
    'Roughly how deep is the deepest point in the ocean?',
    ['1 km', '4 km', '11 km', '25 km'],
    2, U, ['science', 'nature', 'numbers', FAMILY],
    'Mount Everest would fit inside the Challenger Deep with about 2 km of water to spare above it.',
  ],
  [
    'Roughly how many turkeys are eaten in the UK each Christmas?',
    ['2 million', '4 million', '9 million', '25 million'],
    2, U, [XMAS, 'food', 'numbers', FAMILY],
    'About nine in every ten of them are reared in Britain.',
  ],
  [
    'Roughly how many real Christmas trees are bought in the UK each year?',
    ['600,000', '2 million', '6 million', '20 million'],
    2, U, [XMAS, 'britain', 'numbers', FAMILY],
    'Estimates range from about 5 to 8 million a year, depending on the survey.',
  ],
  [
    'Roughly how many muscles are there in the human body?',
    ['60', '200', '600', '2,000'],
    2, U, ['science', 'body', 'numbers', FAMILY],
    'The smallest, the stapedius, is inside the ear and is only a few millimetres long.',
  ],
  // ---- Which of these is true? ----
  [
    'Which of these animals really has blue blood?',
    ['Octopus', 'Goldfish', 'Penguin', 'Hedgehog'],
    0, K, ['nature', FAMILY],
    'Its blood carries oxygen using copper rather than iron, which turns it blue.',
  ],
  [
    'Which of these really happened?',
    ['A penguin was knighted', 'A horse was elected an MP', 'A parrot read the BBC news', 'A dog captained England'],
    0, U, ['nature', 'history', FAMILY],
    'Sir Nils Olav, a king penguin at Edinburgh Zoo, was knighted by the Norwegian King\'s Guard in 2008.',
  ],
  [
    'Which of these is true, botanically speaking?',
    ['Bananas are berries', 'Strawberries are berries', 'Raspberries are berries', 'Blackberries are berries'],
    0, K, ['nature', 'food', FAMILY],
    'The "seeds" on the outside of a strawberry are really tiny separate fruits.',
  ],
  [
    'Which of these animals really does cube-shaped poo?',
    ['Wombat', 'Koala', 'Kangaroo', 'Platypus'],
    0, U, ['nature', FAMILY],
    'The cubes are thought to stop it rolling off the rocks and logs a wombat uses to mark its patch.',
  ],
  [
    'Which of these is really Scotland\'s national animal?',
    ['Unicorn', 'Red deer', 'Golden eagle', 'Highland cow'],
    0, U, ['britain', 'history', FAMILY],
    'On the UK royal coat of arms, the lion stands for England and the unicorn for Scotland.',
  ],
  [
    'Which of these space facts is true?',
    ['A day on Venus outlasts its year', 'Mercury is the hottest planet', 'Saturn is the only ringed planet', 'Pluto is bigger than our Moon'],
    0, U, ['science', 'space', FAMILY],
    'Venus takes 243 Earth days to spin once, but only 225 to go round the Sun.',
  ],
  [
    'Which of these Christmas facts is true?',
    ['Tinsel was first made of silver', 'Mince pies are illegal at Christmas', 'Crackers were invented in France', 'Rudolph was in the first Santa poem'],
    0, U, [XMAS, 'history', FAMILY],
    'Tinsel was invented in Nuremberg around 1610, from thin strips of real silver.',
  ],
  [
    'Which of these Christmas traditions is real?',
    ['KFC for Christmas dinner in Japan', 'Snow-carved turkeys in Norway', 'Santa arriving by camel in Iceland', 'Carols sung backwards in Wales'],
    0, U, [XMAS, 'food', FAMILY],
    'It began with a "Kentucky for Christmas" advertising campaign in 1974.',
  ],
  [
    'Which of these really happened to a famous British landmark?',
    ['Stonehenge was sold at auction', 'Loch Ness was once drained', 'Buckingham Palace was a hotel', 'Big Ben was moved stone by stone'],
    0, U, ['britain', 'history', FAMILY],
    'Cecil Chubb bought Stonehenge in 1915 for £6,600 and gave it to the nation three years later.',
  ],
  [
    'Which of these is true about the human body?',
    ['You are taller in the morning', 'Hair keeps growing after death', 'We only use 10% of our brains', 'Shaving makes hair grow thicker'],
    0, U, ['science', 'body', FAMILY],
    'Your spinal discs soak up fluid overnight, so you are about 1 cm taller when you wake up.',
  ],
  [
    'Which of these animals really has the biggest eyes?',
    ['Colossal squid', 'Blue whale', 'Ostrich', 'Elephant'],
    0, U, ['nature', FAMILY],
    'Each of its eyes can be more than 27 cm across, bigger than a football.',
  ],
  [
    'Which of these animal facts is true?',
    ['Sea otters hold hands to sleep', 'Goldfish forget in three seconds', 'Bulls are angered by red', 'Ostriches bury their heads'],
    0, K, ['nature', FAMILY],
    'Holding on stops them drifting apart on the water while they doze.',
  ],
  [
    'Which of these birds can really fly backwards?',
    ['Hummingbird', 'Swallow', 'Robin', 'Puffin'],
    0, K, ['nature', FAMILY],
    'Hummingbirds can also hover in one spot, beating their wings dozens of times a second.',
  ],
  [
    'Which of these really happened at Christmas?',
    ['Enemy troops swapped gifts in 1914', 'Queen Victoria banned Christmas trees', 'Charles II banned Christmas', 'Henry VIII banned Christmas pudding'],
    0, K, [XMAS, 'history', FAMILY],
    'In the 1914 Christmas truce, soldiers met in no man\'s land and shared food and cigarettes.',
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
