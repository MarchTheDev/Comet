import { settleDuplicates } from '../../shared/ts/duplicates.ts';

let failures = 0;
function check(name, ok) { if (ok) console.log(`  ok   ${name}`); else { failures += 1; console.log(`  FAIL ${name}`); } }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Runs a batch, giving these answers in turn; says the places and what was asked. */
async function run(here, coming, answers, also) {
  const asked = [], places = [];
  const settle = settleDuplicates(here, coming, async (question) => { asked.push(question); return answers[asked.length - 1]; }, also);
  for (let index = 0; index < coming.length; index += 1) places.push(await settle(index));
  return { asked, places };
}
const once = (choice) => ({ choice, all: false }), always = (choice) => ({ choice, all: true });
const here = [{ name: 'a.png' }, { name: 'a 2.png' }, { name: 'b.png' }, { name: 'Trips', dir: true }];

console.log('\nfiles whose name is taken');
let got = await run(here, [{ name: 'new.png' }], []);
check('a free name asks nothing', !got.asked.length && same(got.places, [{ name: 'new.png', replaces: null }]));
got = await run(here, [{ name: 'A.png' }], [once('number')]);
check('capitals do not make another name, and the number is a free one', got.asked[0].numbered === 'A 3.png' && got.places[0].name === 'A 3.png');
got = await run(here, [{ name: 'A.png' }], [once('replace')]);
check('replacing names the file that makes room', same(got.places[0], { name: 'A.png', replaces: 'a.png' }));
got = await run(here, [{ name: 'a.png' }], [once('skip')]);
check('not adding gives no place', got.places[0] === null);
got = await run(here, [{ name: 'a.png' }, { name: 'new.png' }, { name: 'b.png' }], [once('skip'), once('number')]);
check('each is asked, and told how many are left', got.asked.length === 2 && got.asked[0].rest === 1 && got.asked[1].rest === 0);
got = await run(here, [{ name: 'a.png' }, { name: 'b.png' }], [always('replace')]);
check('one answer can do for all', got.asked.length === 1 && got.places.every((place) => place.replaces));
got = await run(here, [{ name: 'a.png' }, { name: 'a.png' }], [always('replace')]);
check('what was just added is never replaced by the next', got.asked.length === 1 && same(got.places[1], { name: 'a 3.png', replaces: null }));
got = await run(here, [{ name: 'a.png' }, { name: 'Trips', dir: true }], [always('replace'), once('replace')]);
check('a folder is never replaced, also not by an answer for all', got.asked[1].canReplace === false && same(got.places[1], { name: 'Trips 2', replaces: null }));
got = await run(here, [{ name: 'a.png', keep: true }], [once('number')]);
check('a file is not offered to replace itself', got.asked[0].canReplace === false);
got = await run(here, [{ name: 'b.png' }], [once('number')], ['b.png', 'b 2.png']);
check('a moved file gets a number that is free in both folders', got.places[0].name === 'b 3.png');

if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
