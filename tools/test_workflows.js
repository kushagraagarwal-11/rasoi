// Workflow tests: run the real docs/app.js in a stubbed browser and read what each screen shows.
// Run:  node tools/test_workflows.js
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'docs');
const src = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const realNow = Date.now;
const SEED = { stock: [{ id: 'seed', protein: 'breast', where: 'freezer', portions: 8, added: '2026-12-04' }], days: {}, ticks: {}, holidays: {} };

// dayTime = 'D HH:MM' in India time, December 2026
async function show(dayTime, state, hash) {
  const [d, hm] = dayTime.split(' '), app = { innerHTML: '', addEventListener() {} }, mem = { rasoi_state: JSON.stringify(state) };
  global.document = { getElementById: () => app, querySelectorAll: () => [], querySelector: () => null };
  global.window = { addEventListener() {}, scrollTo() {} };
  global.location = { hash: hash || '' };
  global.localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = v; } };
  global.Audio = class { pause() {} play() { return Promise.resolve(); } };
  // the planner is tested against a fixed copy of the menu (tools/test_menu.json), so editing the real menu does not break these tests
  global.fetch = u => Promise.resolve({ json: () => Promise.resolve(JSON.parse(fs.readFileSync(u.indexOf('menu.json') >= 0 ? path.join(__dirname, 'test_menu.json') : path.join(root, u), 'utf8'))) });
  Date.now = () => Date.parse(`2026-12-${d.padStart(2, '0')}T${hm}:00+05:30`);
  new Function(src)();
  await new Promise(r => setTimeout(r, 20));
  Date.now = realNow;
  return app.innerHTML.replace(/<h[123]>/g, '\n## ').replace(/<div class="(?:step prep|empty|pack[^"]*|orow)">/g, '\n * ')
    .replace(/<a class="dish"[^>]*>.*?<b>(.*?)<\/b>.*?<\/a>/g, '\n [$1]').replace(/<[^>]+>/g, ' ').replace(/🔊|✓/g, '').replace(/[ \t]+/g, ' ');
}
const clone = o => JSON.parse(JSON.stringify(o));
let fails = 0;
function check(name, text, must, mustNot) {
  const bad = (must || []).filter(m => !text.includes(m)).map(m => 'missing: ' + m).concat((mustNot || []).filter(m => text.includes(m)).map(m => 'should not show: ' + m));
  console.log((bad.length ? 'FAIL ' : 'ok   ') + name + (bad.length ? '\n     ' + bad.join('\n     ') : ''));
  if (bad.length) { fails++; console.log(text); }
}

(async () => {
  let s, t;

  // Stock lines on her page show what is left AFTER today's packet (the owner page shows the same number).
  // 1. Normal day. Morning shows only the morning visit, with tonight's prep first.
  t = await show('4 10:00', clone(SEED));
  check('morning shows morning only, with prep for tonight', t,
    ['Subah ka kaam', 'Shaam ke chicken ka packet fridge mein hona chahiye', '1/2 cup dahi patle saaf kapde', 'Cheese Mushroom Omelette', '[Chicken Rice Paper Rolls]', 'Banane ke baad'],
    ['[Chicken Tikka (tave wala)]', 'Jaane se pehle']);
  t = await show('4 18:00', clone(SEED));
  check('evening shows dinner and tomorrow prep', t,
    ['Shaam ka kaam', '[Chicken Tikka (tave wala)]', 'Jaane se pehle', 'Kal ke liye chicken ka 1 packet freezer se', 'Kal ka saaman dekh lo', 'freezer mein 6 packet'],
    ['Cheese Mushroom Omelette']);

  // 2. "Nothing was cooked" on the 5th: same dish moves to the 6th, the thawed packet is reused, no second thaw.
  s = clone(SEED); s.days['2026-12-05'] = { skip: true, thawed: true };
  t = await show('5 18:00', s);
  check('not cooked: evening of that day asks for no new thaw', t, ['khana nahi banana'], ['Kal ke liye chicken ka 1 packet freezer se', '[Katsu Curry (air fryer)]']);
  t = await show('6 18:00', s);
  check('not cooked: dish and packet carry to next day', t, ['[Katsu Curry (air fryer)]', 'freezer mein 5 packet'], ['fridge mein 1 packet']);

  // 3. Last-minute swap of dinner to a vegetarian dish on the 5th: packet waits, katsu comes on the 6th.
  s = clone(SEED); s.days['2026-12-05'] = { meals: { dinner: ['aloo_matar', 'roti'] }, thawed: true };
  t = await show('5 18:00', s);
  check('swap to veg: shows new dish, no new thaw', t, ['[Aloo Matar]'], ['[Katsu Curry (air fryer)]', 'Kal ke liye chicken ka 1 packet freezer se']);
  t = await show('6 18:00', s);
  check('swap to veg: planned dish comes next day', t, ['[Katsu Curry (air fryer)]']);

  // 4. Dinner ordered from outside on the 5th.
  s = clone(SEED); s.days['2026-12-05'] = { meals: { dinner: [] }, thawed: true };
  t = await show('5 18:00', s);
  check('meal ordered in: nothing to cook that visit', t, ['Is time khana nahi banana hai'], ['[Katsu Curry (air fryer)]']);

  // 5. Fresh keema from a delivery app lands in the fridge on the 5th: used first, no thaw, then the breast pack resumes.
  s = clone(SEED); s.stock.push({ id: 'b1', protein: 'keema', where: 'fridge', portions: 1, added: '2026-12-05' });
  t = await show('5 10:00', s);
  check('fridge keema: tonight becomes a keema dish, morning check says keema', t, ['Shaam ke keema ka packet fridge mein'], ['Shaam ke chicken ka packet']);
  t = await show('5 18:00', s);
  check('fridge keema: dinner is keema; thaw chicken for tomorrow', t, ['[Chicken Keema]', 'Kal ke liye chicken ka 1 packet freezer se']);
  t = await show('6 18:00', s);
  check('fridge keema: breast rotation resumes where it left off', t, ['[Katsu Curry (air fryer)]']);

  // 6. Cook on leave on the 5th (marked in advance): nothing shown, nothing thawed for it, rotation continues on the 6th.
  s = clone(SEED); s.holidays['2026-12-05'] = { k: 'full', thawed: false };
  t = await show('4 18:00', s);
  check('leave tomorrow: no thaw tonight', t, ['[Chicken Tikka (tave wala)]'], ['Kal ke liye chicken ka 1 packet freezer se']);
  t = await show('5 10:00', s);
  check('leave: her screen says chhutti', t, ['Is time aapki chhutti hai'], ['Dosa']);
  t = await show('6 10:00', s);
  check('back from leave: morning check covers the packet not thawed last night', t, ['Agar abhi freezer mein hai, to abhi nikal kar fridge mein rakh do']);
  t = await show('6 18:00', s);
  check('back from leave: rotation continues', t, ['[Katsu Curry (air fryer)]', 'freezer mein 5 packet']);

  // 7. Half-day leave (evening of the 5th): morning works, dinner is not cooked.
  s = clone(SEED); s.holidays['2026-12-05'] = { k: 'shaam', thawed: false };
  t = await show('5 10:00', s);
  check('evening leave: morning still cooks, no prep for a dinner that will not happen', t, ['Sushi Roll'], ['Shaam ke chicken ka packet']);

  // 8. Owner page: warning when soaking falls in a visit she is away for (rajma lunch on the 10th, leave on the evening of the 9th).
  s = clone(SEED); s.holidays['2026-12-09'] = { k: 'shaam', thawed: false };
  t = await show('9 10:00', s, '#/malik');
  check('owner warned about prep that cannot happen', t, ['the cook is on leave, so this prep will not happen', 'Rajma bhigo do'], []);
  check('owner page shows plan, stock, leave tracker', t, ['Today', 'Tomorrow', 'Add a delivery', 'In stock (after', "Cook's leave", 'This month: 0.5 days']);

  // 9. Ticks show on the owner page.
  s = clone(SEED); s.ticks['2026-12-04'] = { 'subah|d:besan_chilla': 1 };
  t = await show('4 12:00', s, '#/malik');
  check('without the shared backend, her ticks are not shown as missing (they cannot reach this phone)', t, ['How was it?'], ['✅', '⬜', 'not ticked yet']);

  // 10. Pantry: with garlic and panko marked out, katsu (tomorrow) is flagged and "order garlic" lists what it unlocks.
  s = clone(SEED); s.out = { lehsun: 1, panko: 1 };
  t = await show('4 12:00', s, '#/malik');
  check('pantry: plan gap, can-cook count and one-order-away', t,
    ['Tomorrow: Katsu Curry (air fryer) needs Panko', 'Can cook now:', 'Order Lehsun', 'and you can also make:', 'Lehsun ✕'], []);
  s = clone(SEED);
  t = await show('4 12:00', s, '#/malik');
  check('pantry: nothing marked, keema and prawn dishes still need stock', t, ['Nothing marked.', 'Order Chicken Keema (mince)', 'Order Prawn (jhinga)'], ['Tomorrow: Katsu']);

  // 11. Soaked oats for breakfast on the 10th: she soaks them the evening before, and only stirs and serves in the morning.
  t = await show('9 18:00', clone(SEED));
  check('oats: soaking is an evening task the day before', t, ['Jaane se pehle', '1 cup oats, 2 tablespoon chia seeds', 'fridge mein rakh do']);
  t = await show('10 10:00', clone(SEED));
  check('oats: breakfast next morning', t, ['Bheege Oats (raat bhar)']);

  // 12. Pantry picker: basics (spices, oils, rice, atta, onion, tomato, garlic) are not offered; other items are.
  s = clone(SEED);
  const mem2 = await show('4 12:00', s, '#/malik');
  check('pantry summary still works with basics hidden', mem2, ['Nothing marked.', 'Can cook now:']);

  // 13. Guests: 4 people on the 5th -> two packets thawed the evening before, her page says double.
  s = clone(SEED); s.days['2026-12-05'] = { n: 4 };
  t = await show('4 18:00', s);
  check('4 people tomorrow: thaw 2 packets', t, ['Kal ke liye chicken ke 2 packet freezer se']);
  t = await show('5 18:00', s);
  check('4 people today: banner and 2 packets used', t, ['4 log ke liye banana hai', 'chicken 2 packet', 'freezer mein 4 packet']);

  // 14. Thawed packet waiting a second day: owner is told to cook it today.
  s = clone(SEED); s.days['2026-12-05'] = { skip: true, thawed: true }; s.days['2026-12-06'] = { skip: true, thawed: true };
  t = await show('6 12:00', s, '#/malik');
  check('owner warned about a thawed packet that has waited', t, ['thawed for Sat, 5 Dec is still in the fridge']);

  // 15. A delivery that arrives later today is not planned for tonight.
  s = clone(SEED); s.stock = [{ id: 'k1', protein: 'keema', where: 'fridge', portions: 1, added: '2026-12-06' }].concat(s.stock);
  t = await show('5 18:00', s);
  check('delivery arriving later: tonight unchanged', t, ['[Katsu Curry (air fryer)]'], ['[Chicken Keema]']);

  // 16. Slow dish first and the lunch box line in the morning.
  t = await show('10 10:00', clone(SEED));
  check('morning: start the slow dish first; pack the lunch box', t, ['Sabse pehle Rajma shuru karo', 'Banane ke baad']);

  // 17. Owner: week shopping list and WhatsApp hint.
  t = await show('4 12:00', clone(SEED), '#/malik');
  check('owner: week shopping and next days', t, ['Shopping for the week', 'Next 5 days', 'Blinkit', 'tell the cook on WhatsApp']);

  // 18. Chicken at lunch: wrap lunch + karaage dinner on the 9th -> one card for 2 packets the evening before.
  t = await show('8 18:00', clone(SEED));
  check('chicken lunch and dinner tomorrow: thaw 2 packets on one card', t, ['Kal ke liye chicken ke 2 packet freezer se'], ['Kal ke liye chicken ka 1 packet']);
  t = await show('9 10:00', clone(SEED));
  check('chicken lunch today', t, ['[Chicken Wrap]']);

  // 19. Planned keema lunch but no keema in the house: the fallback veg lunch is cooked instead.
  t = await show('11 10:00', clone(SEED));
  check('no keema: soboro don swapped for a veg lunch', t, ['[Egg Fried Rice]'], ['Soboro']);

  // 20. A dish written for 500 g (packets: 2): owner picks it for the 6th -> 2 keema packets thawed the evening before, 2 used.
  s = clone(SEED); s.stock.push({ id: 'k8', protein: 'keema', where: 'freezer', portions: 8, added: '2026-12-04' });
  s.days['2026-12-06'] = { meals: { dinner: ['thai_meatball_curry'] } };
  t = await show('5 18:00', s);
  check('500 g dish tomorrow: thaw 2 keema packets', t, ['Kal ke liye keema ke 2 packet freezer se']);
  t = await show('6 18:00', s);
  check('500 g dish today: 2 keema packets used', t, ['[Red Thai Chicken Meatballs (curry wale)]', 'Chicken keema: freezer mein 6 packet']);

  // 21. A dish fixed for a date in the menu (handvo dinner on the 7th): no chicken thawed the evening before, handvo on the day.
  t = await show('6 18:00', clone(SEED));
  check('date-fixed veg dinner tomorrow: no chicken thaw', t, [], ['Kal ke liye chicken ka 1 packet']);
  t = await show('7 18:00', clone(SEED));
  check('date-fixed dinner shows on the day', t, ['[Crispy Paneer Handvo]', '[Nariyal Chutney]']);

  console.log(fails ? `\n${fails} FAILED` : '\nall workflow tests passed');
  process.exit(fails ? 1 : 0);
})();
