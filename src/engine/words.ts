/**
 * Words, for matching a typed question to a figure. Nothing here understands language: it
 * drops the small words, and cuts the rest back so that "absences", "absence" and "absent"
 * are the same word. It imports nothing, so the template checks can use it too.
 */

export interface Word {
  /** The word as written, in lower case. */
  text: string;
  /** The word cut back to what its other forms share. */
  stem: string;
}

/**
 * Words that say nothing about which figure is meant. Besides the small words of English,
 * this holds the words every question about a report uses: the names of periods ("month",
 * "year"), the words for moving ("up", "fell", "more"), and hours and minutes, so that
 * "median time to resolve" finds "Median hours to resolve". "no", "not", "on" and "within"
 * are kept, because they change what a figure is: "no absences", "on time".
 */
const SMALL_WORDS = new Set(
  `a an the of in at to for from by with and or but as than then so if into about
  is are was were be been being am do does did done has have had having will would can could should may might must shall
  i we you they he she it our your their its us them my me this that these those there here
  what which who whom whose when where why how many much
  any some all each every both more most less fewer least very just also only still yet ever
  go goes going went gone get gets got getting come comes came coming see seen show shows shown tell
  up down rise rises rose risen fall falls fell fallen increase increased increases decrease decreased decreases
  drop dropped drops grow grew grown change changed changes move moved improve improved improving worse better higher lower
  last previous prior past current currently now today compared compare compares versus vs since before after during per
  total totals number numbers count counts figure figures
  month months monthly quarter quarters quarterly year years yearly annual annually week weeks weekly period periods term end
  hour hours minute minutes`
    .split(/\s+/)
    .filter(Boolean),
);

/** Endings taken off a word, longest first. The second of each pair is put in its place. */
const ENDINGS: [string, string][] = [
  ['iness', 'y'],
  ['ences', ''],
  ['ances', ''],
  ['ally', ''],
  ['ness', ''],
  ['ence', ''],
  ['ance', ''],
  ['ment', ''],
  ['ied', 'y'],
  ['ent', ''],
  ['ant', ''],
  ['ing', ''],
  ['ed', ''],
];

/** Cuts a lower-case word back: "absences" and "absent" to "abs", "resolved" and "resolving" to "resolv". */
export function stem(word: string): string {
  let w = word;
  if (w.length > 4 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`;
  else if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
  for (const [ending, instead] of ENDINGS) {
    // What is left must still be a word's worth: "spent" is not "sp".
    if (w.endsWith(ending) && w.length - ending.length + instead.length >= 3) {
      w = w.slice(0, w.length - ending.length) + instead;
      break;
    }
  }
  // "logged" leaves "logg"; "missed" and "called" keep their double letter.
  if (w.length > 3 && /([b-df-hj-np-tv-z])\1$/.test(w) && !/(ll|ss|ff|zz)$/.test(w)) w = w.slice(0, -1);
  if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}

/** The words of a piece of text that could name a figure, in order. */
export function words(text: string): Word[] {
  return text
    .toLowerCase()
    .replace(/[’']s\b/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter((word) => word !== '' && !SMALL_WORDS.has(word))
    .map((word) => ({ text: word, stem: stem(word) }));
}

/**
 * A phrase as the matcher reads it: its words without the small ones, in a fixed order. Two
 * figures that listed the same phrase could not be told apart. Empty when the phrase is all
 * small words. It keeps the words as written, because "open tickets" and "tickets opened"
 * are told apart by exactly that.
 */
export function phraseKey(text: string): string {
  return [...new Set(words(text).map((word) => word.text))].sort().join(' ');
}

/** Words that turn a figure into its opposite: "no absences", "never absent", "without a reply". */
const NEGATIONS = new Set(['no', 'not', 'never', 'without', 'zero', 'none', 'nobody']);

/** True for a word that turns a figure into its opposite. */
export function negates(word: Word): boolean {
  return NEGATIONS.has(word.text);
}

/** True when a piece of text has such a word in it, "didn't" and "isn't" included. */
export function isNegated(text: string): boolean {
  return /n['’]t\b/i.test(text) || words(text).some(negates);
}
