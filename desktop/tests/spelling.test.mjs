import { readSpellLanguages, readSpellWords, spellWords, systemLanguages, wordAt } from '../src/utils/spelling.ts';

let failures = 0;
function check(name, ok) {
  if (ok) console.log(`  ok   ${name}`);
  else { failures += 1; console.log(`  FAIL ${name}`); }
}
const words = (text) => spellWords(text).map(({ word }) => word).join(' ');

console.log('\nwhich words are checked');
check('words with accents and apostrophes stay whole', words('Perché l’amico, "don\'t" (well-known)…') === "Perché l’amico don't well known");
check('addresses, files, tags and code are left alone', words('see https://a.example/teh me@teh.com src/teh.ts #teh snake_case mp3 end') === 'see end');
check('capitals inside a word and single letters are names, not mistakes', words('I use NATO iPhone GitHub x') === 'use');
check('other scripts are not judged', words('ciao Привет 你好') === 'ciao');
check('a sentence without a space after its stop still counts', words('one.A two') === 'one two');
check('the number of a footnote is not a part of its word', words('recieve[^1] the mail[^12].') === 'recieve the mail' && wordAt('teh[^1]', 3)?.word === 'teh');
const text = 'I recieve mail';
check('each word knows its place', spellWords(text).every(({ word, start, end }) => text.slice(start, end) === word));
check('a place at either end of a word finds it', wordAt(text, 2)?.word === 'recieve' && wordAt(text, 9)?.word === 'recieve');
check('and none is found where there is none', wordAt('a  b', 2) === null);

console.log('\nthe languages');
check('they start as the ones of the computer, and English', systemLanguages(['it-IT', 'ja']).join() === 'it,en' && systemLanguages(['en-GB']).join() === 'en-gb');
check('unknown ones are dropped, and none at all is a choice', readSpellLanguages(['it', 'xx', 'it', 3, 'toString']).join() === 'it' && readSpellLanguages([]).length === 0);
check('words that are not words are dropped', readSpellWords(['Comet', 'Comet', 5, '']).join() === 'Comet' && readSpellWords(null).length === 0);

globalThis.__cometFailures = (globalThis.__cometFailures ?? 0) + failures;
