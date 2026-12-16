// Decision-logic regression tests for the Winter Pack page (winter-core.js).
//
// These lock down what a packer acts on: which ship nights exist, which hours
// count, when a ZIP area or a whole state gets a winter pack, and above all
// that nothing unchecked is ever reported as standard.
// Run by .claude/hooks/check.sh:
//
//   node tests/winter.js
const W = require('../winter-core.js');
const F = W.WINTER_PACK_F;                       // the trigger temperature (32°F)
const M = W.WINTER_PACK_F + W.CHECK_MARGIN_F;    // "clearly warm" for the missing-checkpoint margin

let failed = 0, passed = 0;
const ok = (name, cond, extra = '') => {
  if (cond) passed++; else failed++;
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra && !cond ? '  — ' + extra : ''));
};
const day = (y, m, d) => new Date(y, m - 1, d);
const nights = (plan) => plan.map(n => `${n.shipKey}>${n.delivKey}`).join(' ');

// ---- ship nights ---------------------------------------------------------------
{
  const p = W.shipPlan(day(2026, 10, 15));   // Thursday
  ok('Thu Oct 15: tonight, Friday (Saturday delivery), next Monday — no weekend nights',
     nights(p) === '2026-10-15>2026-10-16 2026-10-16>2026-10-17 2026-10-19>2026-10-20', nights(p));
  ok('  Friday night is marked Saturday-delivery only', p[1].saturdayOnly && !p[0].saturdayOnly && !p[2].saturdayOnly);
  ok('  every night ships Mon-Fri', p.every(n => n.ship.getDay() >= 1 && n.ship.getDay() <= 5));
  ok('  no night delivers on a Sunday', p.every(n => n.deliv.getDay() !== 0));

  const m = W.shipPlan(day(2026, 11, 16));   // Monday
  ok('Mon Nov 16: Mon-Thu next day, Fri to Sat',
     nights(m) === '2026-11-16>2026-11-17 2026-11-17>2026-11-18 2026-11-18>2026-11-19 2026-11-19>2026-11-20 2026-11-20>2026-11-21', nights(m));

  const t = W.shipPlan(day(2026, 11, 23));   // Thanksgiving week
  ok('Thanksgiving week: Wednesday delivers Friday, no Thursday night',
     nights(t) === '2026-11-23>2026-11-24 2026-11-24>2026-11-25 2026-11-25>2026-11-27 2026-11-27>2026-11-28', nights(t));
  ok('  the Wednesday night is a 2-day trip', t[2].transitDays === 2);

  const x = W.shipPlan(day(2026, 12, 23));   // Wed before Christmas
  ok('Christmas: Thu Dec 24 delivers Mon Dec 28, no Friday night',
     nights(x) === '2026-12-23>2026-12-24 2026-12-24>2026-12-28', nights(x));
  ok('  the Christmas Eve night is a 4-day trip', x[1].transitDays === 4);

  const s = W.shipPlan(day(2026, 11, 21));   // Saturday
  ok('opened on a Saturday: the next ship nights whose delivery is in the forecast',
     nights(s) === '2026-11-23>2026-11-24 2026-11-24>2026-11-25', nights(s));

  const ny = W.shipPlan(day(2026, 12, 30));
  ok('New Year: Thu Dec 31 delivers Mon Jan 4; no night on the holiday Friday',
     nights(ny) === '2026-12-30>2026-12-31 2026-12-31>2027-01-04', nights(ny));

  ok('no delivery more than 5 days out (the forecast does not cover it)',
     [day(2026, 10, 15), day(2026, 11, 16), day(2026, 12, 23), day(2027, 1, 4)].every(d =>
       W.shipPlan(d).every(n => W.daysBetween(d, n.deliv) <= W.LAST_DELIVERY_OFFSET)));

  ok('before the 4pm pickup, today is shown first', W.defaultNight(m, day(2026, 11, 16), 15) === 0);
  ok('after the 4pm pickup, tomorrow is shown first', W.defaultNight(m, day(2026, 11, 16), 16) === 1);
  ok('on a weekend the first ship night is shown first', W.defaultNight(s, day(2026, 11, 21), 18) === 0);
}

// ---- the 11am-6pm window -------------------------------------------------------
// hourly NWS-style periods for one local date: tempAt(hour) → °F
function periods(key, offset, tempAt, from = 0, to = 23) {
  const out = [];
  for (let h = from; h <= to; h++) {
    const t = tempAt(h);
    out.push({ startTime: `${key}T${String(h).padStart(2, '0')}:00:00${offset}`, temperature: t, temperatureUnit: 'F' });
  }
  return out;
}
{
  const K = '2026-12-08';
  const at = (hours, cold, warm = 50) => (h) => hours.includes(h) ? cold : warm;   // tempAt for a few cold hours
  const spell = (tempAt, offset = '-06:00') => W.coldSpell(periods(K, offset, tempAt), K);
  const cold = (h) => (h < 11 || h > 18) ? 10 : 40;
  ok('only 11am-6pm counts: 10°F before 11am and after 6pm is ignored', spell(cold) === 40);
  // longer than 4 hours: a freeze of 4 hours or less doesn't make a winter pack
  ok('a 1-hour dip to 20°F does not count (5-hour low stays 50°F)', spell(at([14], 20)) === 50);
  ok('a 3-hour stretch at 30°F does not count', spell(at([12, 13, 14], 30)) === 50);
  ok('4 hours in a row at 30°F does not count (the rule is longer than 4 hours)', spell(at([12, 13, 14, 15], 30)) === 50);
  ok('5 hours in a row at 30°F counts (5-hour low 30°F)', spell(at([12, 13, 14, 15, 16], 30)) === 30);
  ok('5 cold hours that are not in a row do not count', spell(at([11, 12, 13, 17, 18], 30)) === 50);
  ok('the 5-hour low is the warmest reading of the coldest 5 hours in a row',
     spell(h => ({ 11: 28, 12: 31, 13: 34, 14: 35, 15: 36, 16: 40, 17: 41, 18: 42 })[h]) === 36);
  ok('freezing from 11am to 3pm, then 37°F, does not count (4 hours)',
     spell(h => ({ 11: 29, 12: 31, 13: 32, 14: 32, 15: 37, 16: 41, 17: 40, 18: 38 })[h]) === 37);
  ok(`${F}°F for exactly 5 hours counts; ${F + 1}°F does not`,
     spell(at([14, 15, 16, 17, 18], F)) <= F && spell(at([14, 15, 16, 17, 18], F + 1)) > F);
  ok(`${F}°F for exactly 4 hours does not count`, spell(at([15, 16, 17, 18], F)) > F && spell(at([11, 12, 13, 14], F)) > F);
  ok('the trigger is actual freezing, 32°F', F === 32);
  ok('33°F for the whole window is not a winter pack', spell(() => 33) > F);
  ok('11am-3pm is the first 5-hour stretch, 2pm-6pm the last',
     spell(at([11, 12, 13, 14, 15], 33)) === 33 && spell(at([14, 15, 16, 17, 18], 33)) === 33);
  ok('cold hours outside the window do not help a stretch inside it (8am-12pm cold → no)', spell(at([8, 9, 10, 11, 12], 30)) === 50);
  ok('a 6pm reading is the last one: cold from 3pm to 7pm is only 4 hours in the window', spell(at([15, 16, 17, 18, 19], 30)) === 50);
  ok('a missing hour makes the window incomplete (null), never a guess',
     W.coldSpell(periods(K, '-06:00', () => 50).filter(p => !p.startTime.includes('T15')), K) === null);
  ok('a window cut off by the end of the forecast is incomplete', W.coldSpell(periods(K, '-10:00', () => 50, 0, 15), K) === null);
  ok('local hours are read from each point\'s own offset (Pacific)', spell(at([11, 12, 13, 14, 15], 30), '-08:00') === 30);
  ok('other dates are ignored', W.coldSpell(periods('2026-12-09', '-06:00', () => 0), K) === null);
  // Nov 1 2026: clocks fall back at 2am; 1am appears twice, the window is untouched
  const dst = periods('2026-11-01', '-05:00', () => 45, 0, 1).concat(periods('2026-11-01', '-06:00', () => 45, 1, 23));
  ok('the fall-back day still has a complete window', W.coldSpell(dst, '2026-11-01') === 45);
  // temperatures in the announced {value, unitCode} form, and junk
  const qv = periods(K, '-06:00', () => 50).map(p => ({ ...p, temperature: { value: /T1[2-6]/.test(p.startTime) ? 0 : 10, unitCode: 'wmoUnit:degC' } }));
  ok('Celsius values are converted (0°C = 32°F)', W.coldSpell(qv, K) === 32);
  ok('a null temperature is missing, not 0°F', W.coldSpell(periods(K, '-06:00', h => h === 14 ? null : 50), K) === null);
  ok('a non-number temperature is missing, not a reading', W.coldSpell(periods(K, '-06:00', h => h === 14 ? 'cold' : 50), K) === null);
  ok('a warmer duplicate hour does not hide a cold stretch',
     W.coldSpell(periods(K, '-06:00', at([12, 13, 14, 15, 16], 30)).concat([{ startTime: K + 'T13:00:00-06:00', temperature: 60, temperatureUnit: 'F' }]), K) === 30);
  // the stretch length is one constant; every window has 4 possible 5-hour stretches
  ok('the rule is longer than 4 hours: 5 hourly readings in a row', W.COLD_HOURS === 5);
  ok('the missing-checkpoint margin is 52°F', M === 52);
  ok('spellTemp takes the stretch length (3 hours here)', W.spellTemp([30, 30, 30, 50], 3) === 30 && W.spellTemp([30, 30, 30, 50], 4) === 50);
  ok('a stretch can never be longer than the window', W.spellTemp([30, 30, 30], 4) === null);
  ok('NaN is missing', W.toF(NaN) === null && W.toF({ value: NaN, unitCode: 'wmoUnit:degF' }) === null);
}

// ---- ZIP areas and states ---------------------------------------------------------
const K = '2026-12-08';
const pt = (state, zip3) => ({ state, zip3 });
const lowsOf = (vals) => vals.map(v => v === undefined ? undefined : v === null ? null : { [K]: v });
const callFor = (states, pts, vals) => W.stateCalls(states, pts, lowsOf(vals), K);
{
  // California: 960 cold at one of its two points; 900 and 921 warm
  const pts = [pt('CA', '960'), pt('CA', '960'), pt('CA', '900'), pt('CA', '900'), pt('CA', '921')];
  const [ca] = callFor(['CA'], pts, [31, 44, 60, 62, 65]);
  ok('one cold checkpoint makes its ZIP area winter pack, not the whole state', ca.call === 'part' && ca.coldZips.join() === '960', JSON.stringify(ca));
  ok('  coldest reading reported', ca.coldest === 31);
  ok(`${F}°F exactly is winter pack`, callFor(['CA'], [pt('CA', '960'), pt('CA', '900')], [F, 60])[0].coldZips.join() === '960');
  ok(`${F + 1}°F is not`, callFor(['CA'], [pt('CA', '960'), pt('CA', '900')], [F + 1, 60])[0].call === 'standard');

  const mn = callFor(['MN'], [pt('MN', '550'), pt('MN', '551'), pt('MN', '556')], [20, 30, 33])[0];
  ok('every ZIP area cold: whole state', mn.call === 'whole');
  const tx = callFor(['TX'], [pt('TX', '790'), pt('TX', '791'), pt('TX', '770')], [30, 31, 60])[0];
  ok('more than half the ZIP areas cold: whole state', tx.call === 'whole');
  const half = callFor(['TX'], [pt('TX', '790'), pt('TX', '791'), pt('TX', '770'), pt('TX', '787')], [30, 31, 60, 61])[0];
  ok('exactly half: only those ZIP areas', half.call === 'part' && half.coldZips.join() === '790,791');

  // missing checkpoints
  const warmGap = callFor(['FL'], [pt('FL', '331'), pt('FL', '331')], [null, 72])[0];
  ok(`a missing checkpoint in a warm area (all others above ${M}°F) is still checked`, warmGap.call === 'standard');
  const coolGap = callFor(['GA'], [pt('GA', '305'), pt('GA', '305')], [null, 45])[0];
  ok(`a missing checkpoint where the others are ${M}°F or below: NOT CHECKED`, coolGap.call === 'unchecked' && coolGap.uncheckedZips.join() === '305');
  ok(`  ${M}°F exactly is not enough margin`, callFor(['GA'], [pt('GA', '305'), pt('GA', '305')], [null, M])[0].call === 'unchecked');
  ok(`  ${M + 1}°F is`, callFor(['GA'], [pt('GA', '305'), pt('GA', '305')], [null, M + 1])[0].call === 'standard');
  const allGone = callFor(['ND'], [pt('ND', '580'), pt('ND', '581')], [null, null])[0];
  ok('nothing answered: NOT CHECKED, the whole state', allGone.call === 'unchecked' && allGone.allUnchecked && allGone.coldest === null);
  const coldGap = callFor(['MT'], [pt('MT', '590'), pt('MT', '590'), pt('MT', '591')], [null, 30, 60])[0];
  ok('a missing checkpoint cannot undo a cold one in the same area', coldGap.coldZips.join() === '590');
  const incompleteDay = W.stateCalls(['WA'], [pt('WA', '988'), pt('WA', '988')], [{ [K]: null }, { [K]: 40 }], K)[0];
  ok('an incomplete window counts as missing, not as warm', incompleteDay.call === 'unchecked');

  // still loading
  const loading = callFor(['WI'], [pt('WI', '530'), pt('WI', '545')], [60, undefined])[0];
  ok('a state with a checkpoint not fetched yet is pending, not standard', loading.call === 'pending');
  const earlyWhole = callFor(['WI'], [pt('WI', '530'), pt('WI', '531'), pt('WI', '545')], [20, 22, undefined])[0];
  ok('already more than half cold while loading: whole state straight away', earlyWhole.call === 'whole');

  // the page's own path: NWS periods → coldSpells (one 5-hour low per delivery day) → stateCalls
  const K2 = '2026-12-09', K3 = '2026-12-10';
  const two = periods(K, '-06:00', h => h >= 12 && h <= 15 ? 20 : 50).concat(periods(K2, '-06:00', h => h >= 12 && h <= 16 ? 30 : 50));
  const spells = W.coldSpells(two, [K, K2, K3]);
  ok('coldSpells gives each delivery day its 5-hour low (null for a day with no forecast)', JSON.stringify(spells) === '[50,30,null]', JSON.stringify(spells));
  ok('page path: 4 hours at 20°F is standard, 5 hours at 30°F is a winter pack',
     W.stateCalls(['CA'], [pt('CA', '960')], [spells], 0)[0].call === 'standard' && W.stateCalls(['CA'], [pt('CA', '960')], [spells], 1)[0].call === 'whole');
}

// ---- a state that could still turn out "whole state" ----------------------------------
{
  const nine = ['050', '051', '052', '053', '054', '055', '056', '057', '058'].map(z => pt('VT', z));
  // 3 cold, 3 not checked, 3 warm: if the 3 gaps are cold too, it's 6 of 9 → whole state
  const [vt] = callFor(['VT'], nine, [25, 26, 27, null, null, null, 40, 41, 42]);
  ok('gaps that could tip a state to "whole state": nothing in it is standard yet',
     vt.call === 'part' && vt.uncheckedZips.join() === '053,054,055,056,057,058' && vt.couldBeWhole && vt.restUnchecked, JSON.stringify(vt));
  ok('  a warm ZIP there reads "ask a pharmacist", not standard', W.zipVerdict(vt, '056', 40).verdict === 'ask');
  const [mid] = callFor(['VT'], nine, [25, 26, 27, undefined, undefined, undefined, 40, 41, 42]);
  ok('the same while loading: the state is still checking', mid.call === 'pending');
  ok('  and a warm ZIP there says wait', W.zipVerdict(mid, '056', 40).verdict === 'wait');
  const [cant] = callFor(['VT'], nine, [25, null, 40, 41, 42, 43, 44, 45, 46]);
  ok('gaps that cannot tip it: the warm areas stay standard', cant.call === 'part' && W.zipVerdict(cant, '058', 46).verdict === 'standard' && !cant.couldBeWhole);
}

// ---- the missing-checkpoint margin and elevation ------------------------------------------
{
  const mammoth = { state: 'CA', zip3: '935', elev: 8300 }, bishop = { state: 'CA', zip3: '935', elev: 4140 };
  const [ca] = callFor(['CA'], [mammoth, bishop], [null, 65]);
  ok('a missing mountain checkpoint is never covered by a warm valley one', ca.call === 'unchecked', JSON.stringify(ca));
  const near = { state: 'CA', zip3: '935', elev: 4900 };
  ok('  a missing one within 1,000 ft of the highest answer is', callFor(['CA'], [near, bishop], [null, 65])[0].call === 'standard');
}

// ---- carrier holidays don't run out -----------------------------------------------------------
{
  const last = W.NO_SERVICE_DATES[W.NO_SERVICE_DATES.length - 1];
  const soon = W.dateKey(W.addDays(new Date(), 60));
  ok(`carrier holiday list runs at least 60 days ahead (last: ${last}) — add next year's UPS holidays`, last >= soon);
  ok('every carrier holiday has a name for the ship-night note', W.NO_SERVICE_DATES.every(d => W.HOLIDAY_NAMES[d]));
}

// ---- the answer for the day ------------------------------------------------------------
{
  const states = ['CA', 'MN', 'TX', 'ND'];
  const pts = [pt('CA', '960'), pt('CA', '900'), pt('MN', '550'), pt('TX', '770'), pt('ND', '580')];
  const sum = (vals, loading) => W.summarize(W.stateCalls(states, pts, lowsOf(vals), K), { loading });

  const loading = sum([31, 60, 20, undefined, undefined], true);
  ok('while loading the status is loading, whatever has arrived', loading.status === 'loading' && loading.done === 2 && loading.total === 4, JSON.stringify(loading.status));
  ok('  the pack calls found so far are kept', loading.whole.length === 1 && loading.part.length === 1);
  ok('no answers at all after loading: weather service down', sum([null, null, null, null, null], false).status === 'down');
  ok('no answers yet while loading: still loading, not down', sum([undefined, undefined, undefined, undefined, undefined], true).status === 'loading');
  const gap = sum([60, 61, 62, 63, null], false);
  ok('one state not checked: incomplete, never complete', gap.status === 'incomplete' && gap.unchecked.map(c => c.state).join() === 'ND');
  ok('  and nothing is called winter pack', gap.packCount === 0);
  const done = sum([31, 60, 20, 63, 64], false);
  ok('everything answered: complete', done.status === 'complete' && done.whole.map(c => c.state).join() === 'MN' && done.part.map(c => c.state).join() === 'CA');
  const allClear = sum([60, 61, 62, 63, 64], false);
  ok('all warm and all answered: complete with no packs', allClear.status === 'complete' && allClear.packCount === 0);
  ok('a whole-state winter pack is not also listed as not checked',
     W.summarize(W.stateCalls(['MN'], [pt('MN', '550'), pt('MN', '551'), pt('MN', '556')], lowsOf([20, 21, null]), K), {}).unchecked.length === 0);
}

// Random loads: whatever arrives, fails or is still pending, "complete" is only
// said when the checkpoints still loading can't change any call, a checkpoint at or below the trigger always makes a winter
// pack, and losing an answer never turns a winter pack into standard.
// Temperatures are realistic: checkpoints in one ZIP area sit within ±9°F of
// each other (the 20°F margin rule assumes no more than that).
{
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const states = ['AA', 'BB', 'CC'];
  let badComplete = 0, flipped = 0, standardWithCold = 0;
  for (let run = 0; run < 3000; run++) {
    const pts = [], vals = [], base = {};
    for (let i = 0; i < 12; i++) {
      const p = pt(states[i % 3], String(100 + Math.floor(rnd() * 4)));
      const key = p.state + p.zip3;
      if (base[key] === undefined) base[key] = 15 + rnd() * 60;
      pts.push(p);
      const r = rnd();
      vals.push(r < 0.1 ? undefined : r < 0.2 ? null : Math.round(base[key] + (rnd() * 18 - 9)));
    }
    const calls = W.stateCalls(states, pts, lowsOf(vals), K);
    const s = W.summarize(calls, { loading: vals.includes(undefined) });
    // "complete" must be final: however the checkpoints still loading turn out
    // (all 0°F or all 90°F), no state's call may change
    if (s.status === 'complete' && vals.includes(undefined)) {
      [0, 90].forEach(f => {
        const filled = W.stateCalls(states, pts, lowsOf(vals.map(v => v === undefined ? f : v)), K);
        if (filled.some((c, k) => c.call !== calls[k].call || (c.call === 'part' && c.coldZips.join() !== calls[k].coldZips.join()))) badComplete++;
      });
    }
    calls.forEach(c => {
      if (c.call === 'standard' && pts.some((p, i) => p.state === c.state && typeof vals[i] === 'number' && vals[i] <= F)) standardWithCold++;
    });
    // knock out one more answer: no state may go from a pack to standard
    const j = Math.floor(rnd() * vals.length);
    const less = vals.slice(); less[j] = null;
    const after = W.stateCalls(states, pts, lowsOf(less), K);
    calls.forEach((c, k) => { if ((c.call === 'whole' || c.call === 'part') && after[k].call === 'standard') flipped++; });
  }
  // the ZIP box: a ZIP area called standard must still be standard once every
  // checkpoint's real temperature is known
  {
    let seed2 = 11, wrong = 0;
    const r2 = () => (seed2 = (seed2 * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let run = 0; run < 3000; run++) {
      const pts = [], truth = [], seen = [], base = {};
      for (let i = 0; i < 14; i++) {
        const p = pt(states[i % 3], String(100 + Math.floor(r2() * 5)));
        const key = p.state + p.zip3;
        if (base[key] === undefined) base[key] = 15 + r2() * 60;
        const t = Math.round(base[key] + (r2() * 18 - 9));
        pts.push(p); truth.push(t);
        const r = r2();
        seen.push(r < 0.12 ? undefined : r < 0.25 ? null : t);
      }
      const before = W.stateCalls(states, pts, lowsOf(seen), K), after = W.stateCalls(states, pts, lowsOf(truth), K);
      before.forEach((c, k) => c.areas.forEach(a => {
        if (W.zipVerdict(c, a.zip3, null).verdict === 'standard' && W.zipVerdict(after[k], a.zip3, null).verdict !== 'standard') wrong++;
      }));
    }
    ok('3000 random loads: a ZIP called standard is still standard once every checkpoint is known', wrong === 0, String(wrong));
  }
  ok('3000 random loads: "complete" is final — the checkpoints still loading cannot change it', badComplete === 0, String(badComplete));
  ok(`3000 random loads: a state with a checkpoint at ${F}°F or below is never standard`, standardWithCold === 0, String(standardWithCold));
  ok('3000 random loads: losing an answer never turns a winter pack into standard', flipped === 0, String(flipped));
}

// ---- ZIP lists and the ZIP box ------------------------------------------------------
{
  ok('ZIP ranges are joined', W.zipRanges(['794', '790', '791', '792']) === '790–792, 794');
  ok('  leading zeros kept', W.zipRanges(['010', '011', '014']) === '010–011, 014');
  ok('  a single area', W.zipRanges(['961']) === '961');

  const pts = [pt('CA', '960'), pt('CA', '900'), pt('CA', '921'), pt('CA', '940')];
  const [ca] = callFor(['CA'], pts, [31, 60, 61, 62]);
  ok('ZIP in a cold area: winter pack', W.zipVerdict(ca, '960', 45).verdict === 'pack');
  ok('ZIP in a warm area: standard', W.zipVerdict(ca, '900', 58).verdict === 'standard');
  ok(`ZIP in a warm area that reads ${F}°F itself: winter pack (the box can add a pack)`, W.zipVerdict(ca, '900', F).verdict === 'pack');
  ok('ZIP in a cold area that reads warm itself: still winter pack (the box never overrules the list)', W.zipVerdict(ca, '960', 50).verdict === 'pack');
  const [mn] = callFor(['MN'], [pt('MN', '550'), pt('MN', '551'), pt('MN', '556')], [20, 30, 50]);
  ok('ZIP in a whole-state winter pack: winter pack even if its own area is warm', W.zipVerdict(mn, '556', 50).verdict === 'pack');
  const [gap] = callFor(['GA'], [pt('GA', '305'), pt('GA', '305'), pt('GA', '300')], [null, 45, 70]);
  ok('ZIP in a not-checked area: ask a pharmacist', W.zipVerdict(gap, '305', 44).verdict === 'ask');
  ok('  unless it reads cold itself', W.zipVerdict(gap, '305', 30).verdict === 'pack');
  const [wait] = callFor(['GA'], [pt('GA', '305'), pt('GA', '300')], [undefined, 70]);
  ok('ZIP in an area still loading: wait', W.zipVerdict(wait, '305', 60).verdict === 'wait');
  ok('ZIP area we have no checkpoint for: ask', W.zipVerdict(ca, '999', null).verdict === 'ask');
  ok('no state at all (outside the 50 states): ask, or pack if it reads cold', W.zipVerdict(null, '006', null).verdict === 'ask' && W.zipVerdict(null, '006', 20).verdict === 'pack');

}

// ---- every ZIP's own reading (the hourly forecast file) ----------------------------------
{
  // 935: a cold pass among warm valley towns; 961: mostly cold; 900: warm but for one ZIP
  const pts = [pt('CA', '935'), pt('CA', '935'), pt('CA', '961'), pt('CA', '900')];
  const lows = lowsOf([18, 54, 30, 60]);
  const zl = { '93501': 50, '93510': 54, '93529': 11, '93546': 21, '93534': 54, '96161': 31, '96145': 30, '96150': 33, '90001': 60, '90002': F };
  const [old] = W.stateCalls(['CA'], pts, lows, K);
  const [ca] = W.stateCalls(['CA'], pts, lows, K, zl);
  ok('checkpoints alone: one cold checkpoint puts its whole 3-digit area on winter pack', old.coldZips.join() === '935,961' && old.zips.length === 0);
  ok('with every ZIP: an area where at most half the ZIPs freeze lists only those ZIPs', ca.coldZips.join() === '961' && ca.zips.join() === '90002,93529,93546', JSON.stringify(ca.zips));
  ok('  a valley ZIP next to the cold pass is standard', W.zipVerdict(ca, '935', 54, '93534').verdict === 'standard');
  ok('  a listed ZIP is a winter pack in the ZIP box too', W.zipVerdict(ca, '935', 11, '93529').verdict === 'pack');
  ok('  more than half of an area cold: every ZIP in it, the warm one too', W.zipVerdict(ca, '961', 33, '96150').verdict === 'pack');
  ok(`  a ZIP at ${F}°F in an otherwise warm area is listed`, W.zipVerdict(ca, '900', F, '90002').verdict === 'pack');
  ok('  the state is "parts of", and its coldest spot counts the ZIP readings', ca.call === 'part' && ca.coldest === 11);
  ok('  exactly half cold is not more than half: only the cold ZIP', W.stateCalls(['CA'], [pt('CA', '935')], lowsOf([20]), K, { '93501': 30, '93502': 40 })[0].zips.join() === '93501');
  const pass = W.stateCalls(['CA'], [pt('CA', '935')], lowsOf([18]), K, { '93501': 40, '93502': 44 })[0];
  ok('  a cold checkpoint but no cold ZIP: standard (the ZIPs decide)', pass.call === 'standard');
  ok('  a ZIP we have no reading for, where neighbours freeze: ask a pharmacist', W.zipVerdict(ca, '935', null, '93599').verdict === 'ask');
  ok('  ... where none do: standard', W.zipVerdict(pass, '935', null, '93599').verdict === 'standard');
  ok('  an area with no ZIP readings still goes by its checkpoints',
     W.stateCalls(['CA'], pts, lows, K, { '93501': 50, '93529': 11, '93546': 21, '93534': 54, '93510': 54 })[0].coldZips.join() === '961');
  ok('  readings that are not numbers are ignored', W.stateCalls(['CA'], [pt('CA', '935')], lowsOf([18]), K, { '93501': null, '93502': 'x' })[0].coldZips.join() === '935');
  // checkpoints that didn't load don't matter where every ZIP has a reading
  ok('  a missing checkpoint in an area with ZIP readings: checked, not "ask"', W.stateCalls(['GA'], [pt('GA', '305'), pt('GA', '305')], lowsOf([null, 45]), K, { '30501': 44 })[0].call === 'standard');
  ok('  one still loading there: no wait', W.stateCalls(['GA'], [pt('GA', '305')], lowsOf([undefined]), K, { '30501': 44 })[0].call === 'standard');
  // the whole state counts whole areas, not areas with one cold ZIP
  const txPts = [pt('TX', '790'), pt('TX', '791'), pt('TX', '770')], txLows = lowsOf([30, 31, 60]);
  const txZips = { '79001': 20, '79002': 25, '79101': 30, '79102': 40, '79103': 41, '77001': 60 };
  ok('checkpoints alone: two of three areas cold, so the whole state', W.stateCalls(['TX'], txPts, txLows, K)[0].call === 'whole');
  const tx = W.stateCalls(['TX'], txPts, txLows, K, txZips)[0];
  ok('with every ZIP: one whole area and one ZIP is not more than half the state', tx.call === 'part' && tx.coldZips.join() === '790' && tx.zips.join() === '79101', JSON.stringify(tx));
  ok('  more than half the areas mostly cold: the whole state, and no single ZIPs listed',
     W.stateCalls(['TX'], txPts, txLows, K, { ...txZips, '79102': 30 })[0].call === 'whole' && W.stateCalls(['TX'], txPts, txLows, K, { ...txZips, '79102': 30 })[0].zips.length === 0);
  // a state that could still tip to whole: its ZIP-decided warm areas aren't standard yet
  const nine = ['050', '051', '052', '053', '054', '055', '056', '057', '058'].map(z => pt('VT', z));
  const vtZips = { '05001': 20, '05101': 21, '05201': 22, '05601': 40, '05701': 41, '05801': 30, '05802': 42, '05803': 43 };
  const [vt] = W.stateCalls(['VT'], nine, lowsOf([25, 26, 27, null, null, null, 40, 41, 42]), K, vtZips);
  ok('3 areas cold by their ZIPs, 3 not checked: the warm ones say "ask", the cold ZIP is still listed',
     vt.couldBeWhole && W.zipVerdict(vt, '056', 40, '05601').verdict === 'ask' && vt.zips.join() === '05801' && W.zipVerdict(vt, '058', 30, '05801').verdict === 'pack', JSON.stringify(vt));
  const sm = W.summarize([W.stateCalls(['NV'], [pt('NV', '894'), pt('NV', '891')], lowsOf([28, 60]), K, { '89401': 50, '89402': 30, '89403': 52, '89101': 64 })[0]]);
  ok('a state whose only winter packs are single ZIPs counts as "parts of" one', sm.packCount === 1 && sm.part.length === 1 && sm.part[0].zips.join() === '89402');
}

// Random states and ZIPs, every ZIP with a reading: a freezing ZIP is always a
// winter pack, a warm one only when most of its area (or most of its state's
// areas) freeze, and a state goes whole exactly when more than half its areas do.
{
  let seed = 23;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  let coldMissed = 0, warmPacked = 0, wrongWhole = 0;
  for (let run = 0; run < 3000; run++) {
    const states = ['AA', 'BB'], pts = [], vals = [], zl = {}, byArea = {};
    states.forEach((st, si) => {
      const n = 1 + Math.floor(rnd() * 5);
      for (let a = 0; a < n; a++) {
        const z3 = String(100 + 50 * si + a), base = 10 + rnd() * 45;
        pts.push(pt(st, z3)); vals.push(rnd() < 0.2 ? null : rnd() < 0.1 ? undefined : Math.round(base + rnd() * 10 - 5));
        const k = 1 + Math.floor(rnd() * 6);
        for (let i = 0; i < k; i++) { const z = z3 + String(10 + i); zl[z] = Math.round(base + rnd() * 20 - 10); (byArea[z3] || (byArea[z3] = [])).push(zl[z]); }
      }
    });
    const calls = W.stateCalls(states, pts, lowsOf(vals), K, zl);
    const mostly = z3 => byArea[z3].filter(v => v <= F).length > byArea[z3].length / 2;
    calls.forEach(c => {
      const whole = c.areas.filter(a => mostly(a.zip3)).length > c.areas.length / 2;
      if ((c.call === 'whole') !== whole) wrongWhole++;
      c.areas.forEach(a => Object.keys(zl).filter(z => z.startsWith(a.zip3)).forEach(z => {
        const v = W.zipVerdict(c, a.zip3, zl[z], z).verdict;
        if (zl[z] <= F && v !== 'pack') coldMissed++;
        if (zl[z] > F && v === 'pack' && !whole && !mostly(a.zip3)) warmPacked++;
      }));
    });
  }
  ok('3000 random days with every ZIP read: a ZIP at or below freezing is always a winter pack', coldMissed === 0, String(coldMissed));
  ok('  a warm ZIP is a winter pack only when most of its area or state is', warmPacked === 0, String(warmPacked));
  ok('  a state goes whole exactly when more than half of its areas are mostly cold', wrongWhole === 0, String(wrongWhole));
}

// ---- the files the page loads ------------------------------------------------------
{
  const fs = require('fs'), path = require('path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'winter-pack.html'), 'utf8');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  const v = (html.match(/<script src="winter-core\.js\?v=(\d+)"><\/script>/) || [])[1];
  const pv = (html.match(/const PAGE_VERSION = (\d+);/) || [])[1];
  ok('page, core and service worker agree on one version (core ?v=, PAGE_VERSION, VERSION, SHELL)',
     !!v && v === pv && +v === W.VERSION && sw.includes(`'./winter-core.js?v=${v}'`) && sw.includes(`'./data/us-states.json?v=${v}'`),
     `script ?v=${v}, PAGE_VERSION ${pv}, core ${W.VERSION}`);
  ok('the service worker installs from the network, not the 10-minute HTTP cache', /new Request\(u, \{ cache: 'reload' \}\)/.test(sw));
  const shell = JSON.parse((sw.match(/const SHELL = (\[[^\]]*\])/) || [])[1].replace(/'/g, '"'));
  const notThere = shell.filter(u => u !== './').map(u => u.replace(/^\.\//, '').replace(/\?.*$/, '')).filter(f => !fs.existsSync(path.join(__dirname, '..', f)));
  ok('every file the service worker saves for offline exists', shell.length > 10 && notThere.length === 0, notThere.join());
  ok('the saved forecast is kept per core version', html.includes("const CACHE_KEY = 'winter-pack-v' + PAGE_VERSION;"));
  // the hourly forecast file (scripts/build-winter-forecast.py): built at deploy, read first, live as the fallback
  const wfPath = f => path.join(__dirname, '..', '.github', 'workflows', f);
  const dep = fs.readFileSync(wfPath('deploy-pages.yml'), 'utf8'), fc = fs.readFileSync(wfPath('winter-forecast.yml'), 'utf8');
  ok('the forecast is built hourly in a workflow of its own, which then starts the deploy',
     /cron: '\d+ \* \* \* \*'/.test(fc) && fc.includes('python scripts/build-winter-forecast.py --out data/winter-forecast.json')
     && fc.includes('gh workflow run deploy-pages.yml') && /group: winter-forecast\n\s+cancel-in-progress: false/.test(fc));
  ok('  a deploy never builds it or waits on the weather service, and a missing one never blocks a deploy',
     !dep.includes('build-winter-forecast') && !dep.includes('setup-python') && !/schedule:/.test(dep)
     && /Pick up the newest Winter Pack forecast\n\s+continue-on-error: true/.test(dep) && dep.includes('restore-keys: winter-forecast-'));
  ok('  the deploy picks up what the build saves', /key: winter-forecast-\$\{\{ github\.run_id \}\}/.test(fc)
     && (fc.match(/path: data\/winter-forecast\.json/g) || []).length === 1 && (dep.match(/path: data\/winter-forecast\.json/g) || []).length === 1);
  ok('the page reads the forecast file first (giving up after 10 s), uses it for up to 12 hours (GitHub runs schedules late), and loads live when it is older or missing',
     html.includes("const FORECAST_FILE = 'data/winter-forecast.json';") && html.includes('const got = await loadFile();') && /FILE_FRESH_MS = 12 \* 60 \* 60 \* 1000/.test(html)
     && /FILE_TIMEOUT_MS = 10 \* 1000/.test(html) && html.includes('setTimeout(() => ctl.abort(), FILE_TIMEOUT_MS)'));
  ok('  the ZIP box takes the file\'s reading (and the hours behind it) before an older live one',
     /const zl = zipLowsFor\(day\), zh = zipHoursFor\(day\);\n\s+if \(zl && typeof zl\[zip\] === 'number'\) ex = \{ value: zl\[zip\] \};.*\n\s+if \(ex && zh && Array\.isArray\(zh\[zip\]\)\) d = \{ hours: zh\[zip\] \};/.test(html));
  // Privacy: where each ZIP's residents live is worked out on the build server and never
  // published (those points sit on towns, like the checkpoints, so they'd let the
  // checkpoints be matched to ZIPs); the page only ever loads the geographic ZIP list.
  ok('ZIP points where residents live: built on the server, ignored by git, never loaded by the page',
     fs.readFileSync(path.join(__dirname, '..', '.gitignore'), 'utf8').includes('data/zip-points.txt') && !html.includes('zip-points') && html.includes("fetch('data/zip-centroids.txt')"));
  ok('  the forecast build works them out (cached) before building', /build-zip-points\.py/.test(fc) && /path: data\/zip-points\.txt/.test(fc)
     && fc.indexOf('build-zip-points.py') < fc.indexOf('python scripts/build-winter-forecast.py'));
  ok('  and shows the ZIP\'s own 5-hour low and its 11am–6pm hours, not just the verdict',
     html.includes('${C.COLD_HOURS}-hour low <strong>${m.low}°F</strong>') && html.includes('C.windowTemps(r.body.properties.periods, day)') && html.includes('class="zip-hours"'));
  ok('single ZIPs: one line per state naming their 3-digit groups, folded on screen when long, all on paper',
     html.includes('function zipStateLine(c)') && /const FOLD_OVER = \d+;/.test(html) && /@media print[\s\S]*\.zs-body \{ display: block !important;/.test(html));
  ok('  a print button for the fridge copy', html.includes('id="print-btn" onclick="window.print()"'));
  // The owner asked for the state names to stand out from the red ZIPs, and the
  // printed list is what the packer reads off the fridge.
  const printCss = (html.match(/@media print \{[\s\S]*?\n {4}\}\n/) || [''])[0];
  ok('  on screen each state name stands out: page text colour, bigger than the list, a line between states',
     /\.zs-name \{[^}]*font-size: 17px; color: var\(--text\);/.test(html) && /\.zip-state \+ \.zip-state \{ border-top: 1px solid/.test(html));
  ok('  on paper: black ZIPs a size up, black state headings with a rule, the "starting with" summary left off',
     /\.zips-row > div:last-child \{ columns: 3;[^}]*font-size: 13px;/.test(printCss) && /\.zips-row \.zips \{ color: #000;/.test(printCss)
     && /\.zs-name \{ font-size: 15\.5px; color: #000; \}/.test(printCss) && /\.zs-head \{[^}]*border-bottom: 1\.5px solid #000;/.test(printCss)
     && /, \.zs-sum \{ display: none; \}/.test(printCss) && html.includes('<span class="zs-sum">· '));
  ok('  a shorter state is never split between printed columns',
     /const KEEP_TOGETHER = \d+;/.test(html) && html.includes("n + alls.length <= KEEP_TOGETHER ? ' keep' : ''") && /\.zip-state\.keep \{ break-inside: avoid; \}/.test(printCss));
  // One list (the owner's ask): everything for a state under its name, its lines by the first 3 digits.
  const linesSrc = ['byGroup', 'stateLines'].map(f => (html.match(new RegExp('function ' + f + '\\([\\s\\S]*?\\n\\}\\n')) || [''])[0]).join('\n');
  const lbox = {};
  require('vm').runInNewContext(linesSrc + '\nthis.stateLines = stateLines;', lbox);
  const SL = lbox.stateLines;
  const maine = SL ? SL({ call: 'part', coldZips: ['047'], zips: ['04925', '04216', '04406', '04261'] }) : [];
  ok('one winter-pack list: whole states, whole 3-digit groups and single ZIPs together, a block per state in name order',
     html.includes('const packStates = [...s.whole, ...s.part].sort(byName);') && html.includes('${packStates.map(zipStateLine).join(\'\')}')
     && !html.includes('inter pack, whole state</div>') && !html.includes('inter pack, all ZIPs starting with</div>') && !html.includes('inter pack, only these ZIPs'));
  ok('  a state\'s lines go by the first 3 digits, a whole group as "ALL ZIPs" in its place',
     JSON.stringify(maine) === JSON.stringify([['042', '04216, 04261', false], ['044', '04406', false], ['047', 'ALL ZIPs', true], ['049', '04925', false]]), JSON.stringify(maine));
  ok('  a whole state is one "EVERY ZIP" line, and says "whole state" on screen and paper',
     !!SL && JSON.stringify(SL({ call: 'whole', coldZips: ['550', '551'], zips: [] })) === JSON.stringify([['', 'EVERY ZIP', true]])
     && html.includes('<span class="zs-whole">· whole state</span>') && /\.zs-whole \{ font-size: 11px;/.test(printCss) && !/\.zs-whole[^{]*\{ display: none/.test(html));
  ok('  the copy note lists the same blocks in the same order',
     html.includes("stateLines(c).map(([g, what, whole]) => !whole ? what : g ? `all ZIPs starting with ${g}` : 'every ZIP')") && html.includes('${packStates.map(c => `  ${nm(c)}: `'));
  ok('  with a single-ZIP list the printed map is the smaller one when it shares a page, full width on its own page',
     html.includes("document.body.classList.toggle('long-lists', listed && paper.map && (!!zr || rows.textContent.length > 1200));")
     && html.includes("document.body.classList.toggle('map-own-page', listed && !paper.map);") && /\.map-own-page \.map-wrap svg \{ max-height: 6in; \}/.test(html));
  // Two printed pages at most (the owner's ask): the page's own paperPlan(), run here.
  const planSrc = (html.match(/const PAPER_SIZES = [\s\S]*?\nfunction paperPlan\([\s\S]*?\n\}\n/) || [''])[0];
  const pbox = {};
  if (planSrc) require('vm').runInNewContext(planSrc + '\nthis.paperPlan = paperPlan;', pbox);
  const PP = pbox.paperPlan;
  const stateOf = (zips, groups) => Array.from({ length: groups }, (_, i) => Math.floor(zips / groups) + (i < zips % groups ? 1 : 0));
  const listOf = (states, zips, groups) => Array.from({ length: states }, () => stateOf(zips, groups));
  const sizes = [...html.matchAll(/body\[data-paper="([\d.]+)"\]/g)].map(m => +m[1]);
  ok('  paper plan: in the page, set on every render, with CSS for each smaller size it can pick',
     !!PP && html.includes('document.body.dataset.paper = paper.size;')
     && !/section\[aria-label="Map"\] \{[^}]*display: none/.test(html)   // the map is always printed (page 3 after a two-page list)
     && [12, 10.5].every(s => sizes.includes(s)) && /const PAPER_SIZES = \[\[13, 4\], \[12, 4\], \[10\.5, 5\]\];/.test(planSrc));
  if (PP) {
    const p0 = PP(671, []), pSmall = PP(671, listOf(3, 8, 2)), pToday = PP(671, listOf(22, 25, 4)), pHeavy = PP(671, listOf(24, 26, 4)), pHuge = PP(925, listOf(30, 30, 4));
    ok('  no single ZIPs, or a few: the list at 13px and the map', p0.size === 13 && p0.map && pSmall.size === 13 && pSmall.map, JSON.stringify([p0, pSmall]));
    ok('  a day like Dec 16 (22 states, ~550 single ZIPs): 13px, the map on a page of its own', pToday.size === 13 && !pToday.map, JSON.stringify(pToday));
    ok('  heavier days a size smaller, the heaviest 10.5px (the old print size), the map on its own page',
       pHeavy.size === 12 && !pHeavy.map && pHuge.size === 10.5 && !pHuge.map, JSON.stringify([pHeavy, pHuge]));
    let prev = { size: 13, map: true }, mono = true;
    for (let n = 0; n <= 40; n++) {
      const p = PP(800, listOf(n, 24, 4));
      if (p.size > prev.size || (p.map && !prev.map)) mono = false;
      prev = p;
    }
    ok('  a longer list never prints bigger, and never brings the map back beside it', mono);
  }
  ok('the built forecast is never committed', fs.readFileSync(path.join(__dirname, '..', '.gitignore'), 'utf8').includes('data/winter-forecast.json'));
  ok('the page decides with every ZIP\'s own reading while the file is fresh, and keeps them through a live Refresh',
     html.includes('C.stateCalls(STATES, POINTS, lows, dayKeys.indexOf(day), zipLowsFor(day))')
     && /function zipLowsFor\(day\) \{[\s\S]{0,120}Date\.now\(\) - zipBuilt < FILE_FRESH_MS/.test(html) && !/^\s+zipLows = \{\};/m.test(html));
  ok('  every call on the page goes through that one place (list, map, ZIP box, retry)', (html.match(/C\.stateCalls\(/g) || []).length === 1);
  ok('reloads to fetch a fixed core are capped per tab', html.includes('if (n < 3) { history.replaceState({ coreRefetch: n + 1 }'));
  // the core's in-page version check: a page that asked for this version gets the rules; any other page
  // gets none and one reload
  const vm = require('vm'), coreSrc = fs.readFileSync(path.join(__dirname, '..', 'winter-core.js'), 'utf8');
  const inPage = (src) => {
    const store = {}, box = { reloads: 0 };
    box.window = box;
    box.document = { currentScript: { src }, addEventListener() {}, getElementById() { return null; } };
    box.sessionStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; } };
    box.location = { reload() { box.reloads++; } };
    vm.runInNewContext(coreSrc, box);
    return box;
  };
  const right = inPage(`https://x/winter-core.js?v=${W.VERSION}`), wrong = inPage('https://x/winter-core.js');
  ok('in a page: the matching version gets the rules; another page gets none and reloads once',
     !!right.WinterCore && right.reloads === 0 && !wrong.WinterCore && wrong.reloads === 1);
  const pl = html.match(/const PRINT_LABEL = ([\d.]+), PRINT_DOT = ([\d.]+);/) || [];
  ok('paper label layout uses the print sizes', !!pl[1] && html.includes(`font-size: ${pl[1]}px; stroke-width: 3px; transform: translate(var(--pdx`) && html.includes(`.dot { r: ${pl[2]}px;`));
  ok('ZIP lists use markup, not invisible characters, to stay in one piece', !html.includes('\\u2060') && html.includes('class="nw"'));
  ok('the page stops on a missing or mismatched core, and loads the map file by version',
     html.includes('if (!C || C.VERSION !== PAGE_VERSION)') && html.includes("fetch('data/us-states.json?v=' + PAGE_VERSION)"));
  // the page's fixed wording matches the constants it describes
  const hourWords = [...html.matchAll(/(\d+)-hour low/g)].map(m => +m[1]);
  ok(`every "N-hour low" on the page says ${W.COLD_HOURS}`, hourWords.length > 0 && hourWords.every(n => n === W.COLD_HOURS), hourWords.join());
  ok('the How text starts from the right numbers before the script fills them',
     html.includes(`<span class="v-pack">${W.WINTER_PACK_F}</span>`) && html.includes(`<span class="v-hours">${W.COLD_HOURS}</span>`)
     && html.includes(`<span class="v-dip">${W.COLD_HOURS - 1}</span>`) && html.includes(`<span class="v-margin">${M}</span>`));
  ok('"freezing" is only said while the trigger is 32°F', W.WINTER_PACK_F === 32 || !/\(freezing\)|dip to freezing/.test(html));

  const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'winter-checkpoints.json'), 'utf8'));
  const cols = d.columns.join();
  ok('checkpoint file columns are what the page reads', cols === 'state,zip3,lat,lon,elev_ft,gridpoint,x,y', cols);
  ok('checkpoint file has a version for the saved-forecast check', /^[0-9a-f]{12}$/.test(d.version || ''));
  const areaState = {};
  let split = 0;
  d.points.forEach(r => { if (areaState[r[1]] && areaState[r[1]] !== r[0]) split++; areaState[r[1]] = r[0]; });
  ok('every ZIP area is filed under exactly one state', split === 0, String(split));
  const codes = new Set(d.points.map(r => r[0]));
  ok('all 50 states and DC have checkpoints', d.states.length === 51 && d.states.every(([c]) => codes.has(c)));
  ok('every checkpoint has a 3-digit ZIP area and an NWS gridpoint', d.points.every(r => /^\d{3}$/.test(r[1]) && /^[A-Z]{3}\/\d+,\d+$/.test(r[5])));
  const zips = new Set(fs.readFileSync(path.join(__dirname, '..', 'data', 'zip-centroids.txt'), 'utf8').split('\n').filter(Boolean).map(l => l.slice(0, 3)));
  const missing = [...zips].filter(z => !(z in areaState));
  ok('every ZIP area in the ZIP list has a checkpoint', missing.length === 0, missing.join(','));
  // the label check's city names (GeoNames, CC BY 4.0): one per ZIP, plain text, every ZIP we read named
  const nameLines = fs.readFileSync(path.join(__dirname, '..', 'data', 'zip-names.txt'), 'utf8').split('\n').filter(Boolean);
  const named = new Set(nameLines.map(l => l.slice(0, 5)));
  const ourZips = fs.readFileSync(path.join(__dirname, '..', 'data', 'zip-centroids.txt'), 'utf8').split('\n').filter(Boolean).map(l => l.slice(0, 5));
  ok('every ZIP name line is ZIP,city,ST with no markup characters', nameLines.length > 30000 && nameLines.every(l => /^\d{5},[^,<>"&]+,[A-Z]{2}$/.test(l)));
  ok('  and every ZIP we read has a name', ourZips.every(z => named.has(z)), ourZips.filter(z => !named.has(z)).slice(0, 5).join());
  ok('  the page shows it escaped, loads it only for the label check, and credits GeoNames',
     html.includes("fetch('data/zip-names.txt')") && html.includes('<div class="zip-place">${esc(place)}</div>') && html.includes('https://www.geonames.org/') && html.includes('CC BY 4.0'));
  // Privacy: checkpoints sit on town centres, never on ZIP centres, so the
  // published file can't be joined with the public ZIP list to recover where
  // we ship. Allow chance coincidences only (a 0.05° shift of the same points
  // lands near a ZIP centre about 2% of the time).
  const zc = {};
  fs.readFileSync(path.join(__dirname, '..', 'data', 'zip-centroids.txt'), 'utf8').split('\n').filter(Boolean).forEach(l => {
    const [, a, b] = l.split(',').map(Number); const k = Math.round(a * 10) + ',' + Math.round(b * 10); (zc[k] ||= []).push([a, b]);
  });
  const onZip = (la, lo) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [a, b] of zc[(Math.round(la * 10) + i) + ',' + (Math.round(lo * 10) + j)] || []) if (Math.abs(a - la) <= 0.0071 && Math.abs(b - lo) <= 0.0071) return true; return false; };
  // the Atlantic labels (13 map units on paper) sit clear of every checkpoint, so none covers a cold spot
  const shapes = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'us-states.json'), 'utf8'));
  const callouts = shapes.filter(s => s[3]);
  const crowded = callouts.filter(([code, , [lx, ly]]) => d.points.some(r => r[6] !== null && r[6] > lx - 6 && r[6] < lx + 26 && Math.abs(r[7] - ly) < 11)).map(s => s[0]);
  ok('the 7 Atlantic labels sit clear of every checkpoint', callouts.length === 7 && crowded.length === 0, crowded.join());
  // and their lines pass no other state's checkpoint (where a dot can sit), except where no route can
  const segDist = (px, py, [x1, y1], [x2, y2]) => { const dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy))); return Math.hypot(px - x1 - t * dx, py - y1 - t * dy); };
  // no route out of CT misses Block Island; DC's line has to cross Maryland past Arlington (see the build script)
  const UNAVOIDABLE = { CT: ['BOX/64,44'] };
  const linesNear = callouts.filter(([code]) => code !== 'DC').filter(([code, , [lx, ly], from]) => d.points.some(r => r[6] !== null && r[0] !== code
    && !(UNAVOIDABLE[code] || []).includes(r[5]) && segDist(r[6], r[7], from, [lx - 3, ly]) < 4.2)).map(s => s[0]);
  ok('the Atlantic labels\' lines pass no other state\'s checkpoint', linesNear.length === 0, linesNear.join());
  const share = d.points.filter(r => onZip(r[2], r[3])).length / d.points.length;
  ok(`checkpoints don't sit on ZIP centres (${(100 * share).toFixed(1)}% near one; chance is ~2%)`, share < 0.04);
}

console.log(failed ? `\n${failed} WINTER TEST(S) FAILED, ${passed} passed` : `\nAll ${passed} winter tests passed.`);
process.exit(failed ? 1 : 0);
