// Decision-logic regression tests for the Hub Forecasts tab.
//
// These lock down what the shipping team acts on: which night a box goes out
// and when it arrives, when a night is a hold, and above all that nothing
// unchecked is ever reported as clear and that the messages say what the
// headline says. The rules live inside index.html (so a cached page can't run
// on someone else's rules); this file cuts them out and runs them as they ship.
// Run by .claude/hooks/check.sh:
//
//   node tests/hubs.js
const fs = require('fs'), path = require('path');
const W = require('../winter-core.js');
const PAGE = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const block = PAGE.slice(PAGE.indexOf('// ==== hub rules ='), PAGE.indexOf('// ==== end hub rules ='));
const R = new Function('WinterCore', block + '\nreturn HubRules;')(W);

let failed = 0, passed = 0;
const ok = (name, cond, extra = '') => {
  if (cond) passed++; else failed++;
  if (!cond || !/^ {2}/.test(name)) console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra && !cond ? '  — ' + extra : ''));
};
const is = (name, got, want) => ok(name, got === want, `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

ok('index.html loads the winter-core.js version it was written for', PAGE.includes(`<script src="winter-core.js?v=${W.VERSION}"></script>`));
ok('the rules are in the page, once', block.length > 1000 && PAGE.split('// ==== hub rules =').length === 2);

// ---- a page's worth of weather ---------------------------------------------------
const at = (s) => Date.parse(s), H = 3600000;
const CT = 'America/Chicago', ET = 'America/New_York';
const HUBS = [{ city: 'Houston', origin: true, tz: CT }, { city: 'Memphis', carrier: 'FedEx', tz: CT }, { city: 'Louisville', carrier: 'UPS', tz: 'America/Kentucky/Louisville' }, { city: 'Indianapolis', carrier: 'FedEx', tz: 'America/Indiana/Indianapolis' }];
const reading = (o) => ({ t: 0, desc: 'clear sky', wind: 5, vis: 10000, temp: 50, ...o });
const period = (win, o) => ({ name: 'Tonight', night: true, from: win.from - 4 * H, to: win.to + 2 * H, short: 'Clear', text: 'Clear, with a low around 45. South wind around 5 mph. Chance of precipitation is 10%.', wind: '5 mph', ...o });
// one airport and night: calm, with everything loaded, except for what `x` says.
// x: {desc, wind, vis, temp} for the readings, {text, short, windText} for the
// written forecast, alerts, faa, and owm / nws / alerts: null for "didn't load"
function cellFor(win, x = {}) {
  const { text, short, windText, alerts = [], faa = null, owm, nws, ...rest } = x;
  return R.judge({ owm: owm === null ? null : [1, 4].map(h => reading({ t: win.from + h * H, ...rest })), nws: nws === null ? null : [period(win, { ...(text ? { text } : {}), ...(short ? { short } : {}), ...(windText ? { wind: windText } : {}) })], alerts, faa }, win);
}
// the whole page at `now`; weather(city, night 0-2) gives each airport's `x`
const saved = {}, once = (key, make) => key in saved ? saved[key] : (saved[key] = make());   // 15,000 pages below, few different cells
function page(now, weather = () => ({})) {
  const nights = once(now, () => R.shipNights(at(now)));
  const hubs = HUBS.map(h => ({ ...h, cells: nights.map((n, i) => { const x = weather(h.city, i) || {}; return once(now + h.city + i + JSON.stringify(x), () => cellFor(R.sortWindow(n.ship, h.tz), x)); }) }));
  const c = R.callFor(nights, hubs, R.idleToday(at(now)));
  return { nights, hubs, c, text: [c.title, ...c.why, ...c.todo].join(' '), team: R.teamMessage(c), email: R.emailDraft(c) };
}
const only = (city, night, x) => (c, i) => c === city && i === night ? x : {};
const tonight = (byCity) => (c, i) => i ? {} : byCity[c] || {};       // {Memphis: x, Houston: y}, then two fine nights
// what the table shows for each airport on one night
const table = (p, i = 0) => p.hubs.map(h => R.shown(h.cells[i], p.hubs[0].cells[i])).map(c => `${c.risk} ${c.reason}`).join(', ');
const GONE = { owm: null, nws: null };
// warnings as the Weather Service lists them: (event, from, to, anything else)
const listed = (event, from, to, more) => R.readAlerts([{ properties: { event, onset: from, ends: to, status: 'Actual', messageType: 'Update', urgency: 'Expected', ...more } }]);
const alert = (...a) => listed(...a)[0];
const TUE = '2027-01-12T15:00:00Z';                     // an ordinary Tuesday, 9 AM Central
const night = R.sortWindow(new Date(2027, 0, 12), CT);  // that night in Houston and Memphis
const risk = (x) => cellFor(night, x).risk;
const SNOW = { desc: 'heavy snow' }, RAIN = { desc: 'moderate rain' };

// ---- nights and dates --------------------------------------------------------------
{
  const plan = (now) => R.shipNights(at(now)).map(n => `${W.dateKey(n.ship).slice(5)}>${W.dateKey(n.deliv).slice(5)}${n.gap ? ' ' + n.gap.holiday : ''}`).join(', ');
  is('Tuesday: tonight and the next two nights', plan(TUE), '01-12>01-13, 01-13>01-14, 01-14>01-15');
  is('Friday ships for Saturday, then Monday: never Saturday for Sunday', plan('2027-01-15T15:00:00Z'), '01-15>01-16, 01-18>01-19, 01-19>01-20');
  is('Christmas week: Thursday arrives Monday, and Friday has no pickup', plan('2026-12-23T15:00:00Z'), '12-23>12-24, 12-24>12-28 Christmas, 12-28>12-29');
  is('Thanksgiving: Wednesday arrives Friday', plan('2026-11-25T15:00:00Z'), '11-25>11-27 Thanksgiving, 11-27>11-28, 11-30>12-01');
  is('11:30 PM in Houston is still today, though it is tomorrow in UTC', plan('2027-01-13T05:30:00Z'), plan(TUE));
  is('half past midnight is the next day', plan('2027-01-13T06:30:00Z').slice(0, 11), '01-13>01-14');
  is('night names', R.shipNights(at('2027-01-16T15:00:00Z')).map(n => n.name).join(', '), 'Monday night, Tuesday night, Wednesday night');
  is('a weekend says so', R.idleToday(at('2027-01-16T15:00:00Z')), 'weekend');
  is('a holiday says so', R.idleToday(at('2026-12-25T15:00:00Z')), 'Christmas');
  is('a ship day has no excuse', R.idleToday(at(TUE)), '');
  const w = R.sortWindow(new Date(2027, 0, 12), CT), e = R.sortWindow(new Date(2027, 0, 12), 'America/Indiana/Indianapolis'), s = R.sortWindow(new Date(2026, 6, 14), CT);
  is('10pm-4am in Memphis', [w.from, w.to].map(t => new Date(t).toISOString()).join(' '), '2027-01-13T04:00:00.000Z 2027-01-13T10:00:00.000Z');
  is('10pm-4am in Indianapolis is an hour earlier', e.from, w.from - H);
  is('and in summer', new Date(s.from).toISOString(), '2026-07-15T03:00:00.000Z');
}

// ---- one 3-hour reading ---------------------------------------------------------------
{
  const cases = [
    ['clear sky', {}, 'low'], ['few clouds', {}, 'low'], ['overcast clouds', {}, 'low'], ['overcast clouds', { temp: 24 }, 'low'],
    ['light rain', {}, 'borderline'], ['light intensity drizzle', {}, 'borderline'], ['light snow', {}, 'borderline'],
    ['moderate rain', {}, 'medium'], ['shower rain', {}, 'medium'], ['snow', {}, 'medium'], ['mist', {}, 'medium'], ['fog', {}, 'medium'], ['thunderstorm', {}, 'medium'], ['thunderstorm with light rain', {}, 'medium'],
    ['heavy intensity rain', {}, 'high'], ['very heavy rain', {}, 'high'], ['extreme rain', {}, 'high'], ['heavy snow', {}, 'high'], ['freezing rain', {}, 'high'], ['sleet', {}, 'high'], ['thunderstorm with heavy rain', {}, 'high'], ['tornado', {}, 'high'], ['squalls', {}, 'medium'],
    ['clear sky', { wind: 18 }, 'low'], ['clear sky', { wind: 19 }, 'borderline'], ['clear sky', { wind: 23 }, 'medium'], ['clear sky', { wind: 36 }, 'high'],
    ['clear sky', { vis: 1200 }, 'low'], ['clear sky', { vis: 1199 }, 'medium'], ['clear sky', { vis: 399 }, 'high'], ['clear sky', { vis: 0 }, 'high'], ['clear sky', { vis: null }, 'low'],
    ['clear sky', { temp: 22 }, 'low'], ['clear sky', { temp: 21 }, 'borderline'], ['clear sky', { temp: null }, 'low'], ['light snow', { temp: 14 }, 'high'], ['light snow', { temp: 15 }, 'borderline'],
    ['snow', { wind: 23 }, 'medium'], ['snow', { wind: 23, vis: 800 }, 'high'],
  ];
  const wrong = cases.filter(([desc, o, want]) => { const top = R.worst(R.readingReasons(reading({ desc, ...o }))); return (top ? top.risk : 'low') !== want; });
  ok(`${cases.length} readings each get the right verdict`, !wrong.length, JSON.stringify(wrong));
  is('the worst reading of the night counts', R.judge({ owm: [reading({ t: night.from + H }), reading({ t: night.from + 4 * H, desc: 'heavy snow' })], nws: [], alerts: [] }, night).risk, 'high');
  is('  the 3 AM one too', R.judge({ owm: [reading({ t: night.from + 2 * H }), reading({ t: night.from + 5 * H, desc: 'heavy snow' })], nws: [], alerts: [] }, night).risk, 'high');
  is('  and the one at 4 AM, but not at 7', [6, 9].map(h => R.judge({ owm: [reading({ t: night.from + H }), reading({ t: night.from + h * H, desc: 'heavy snow' })], nws: [], alerts: [] }, night).risk).join(), 'high,low');
  is('a storm before 10pm does not', R.judge({ owm: [reading({ t: night.from - H, desc: 'heavy snow' }), reading({ t: night.from + 2 * H })], nws: [], alerts: [] }, night).risk, 'low');
  const c = R.judge({ owm: [48, 41, 44].map((temp, i) => reading({ t: night.from + i * 2 * H, temp, wind: 10 + i * 3 })), nws: [], alerts: [] }, night);
  is('the low is the lowest reading and the wind the strongest', `${c.low} ${c.wind}`, '41 16');
  is('  and wind above 15 mph is mentioned', c.reason, 'Clear sky, wind 16 mph');
}

// ---- the written forecast ----------------------------------------------------------------
{
  const top = (t) => { const w = R.worst(R.writtenReasons(t)); return w ? `${w.risk}: ${w.label}` : 'nothing'; };
  const END = ' Low around 30. North wind 5 to 10 mph. Chance of precipitation is 80%. New snow accumulation of 1 to 2 inches possible.';
  is('"Chance of precipitation is 80%" does not turn likely snow into a chance', top('Snow likely.' + END), 'medium: Snow likely');
  is('rain that is certain counts without the word "likely"', top('Rain. Low around 50. Chance of precipitation is 100%.'), 'medium: Rain');
  is('a chance of rain is not a caution', top('A chance of rain before 1am. Mostly cloudy.' + END), 'low: Chance of rain');
  is('certain rain with a small chance of storms', top('Rain and a slight chance of thunderstorms.' + END), 'medium: Rain');
  is('a chance, then the real thing', top('A chance of rain before 11pm, then showers and thunderstorms.' + END), 'medium: Thunderstorms');
  is('a chance of storms is a caution', top('A chance of showers and thunderstorms before midnight.' + END), 'medium: Chance of thunderstorms');
  is('storms that could be severe are a caution; the warning makes it a hold', top('Showers and thunderstorms. Some of the storms could be severe.'), 'medium: Chance of severe storms');
  is('rain that could be heavy', top('Showers likely. The rain could be heavy at times.'), 'medium: Chance of heavy rain');
  is('gusty wind', top('Clear. Gusty winds after midnight.'), 'medium: Gusty wind');
  is('light rain is watched', top('Light rain likely.' + END), 'borderline: Light rain');
  is('fog', top('Areas of dense fog after 2am. Otherwise, mostly clear.'), 'medium: Dense fog');
  is('patchy fog', top('Patchy dense fog after 2am. Otherwise, mostly clear.'), 'borderline: Patchy dense fog');
  is('  by its own name', top('Patchy freezing fog before 9am. Partly sunny.'), 'borderline: Patchy freezing fog');
  is('  the worst of them counts, wherever it stands', ['Fog, with dense fog after 3am.', 'Areas of fog and freezing fog after midnight.', 'Patchy fog with areas of dense fog after 2am.', 'Areas of blowing snow and dense fog.'].map(top).join(' | '), 'medium: Dense fog | medium: Freezing fog | medium: Dense fog | medium: Dense fog');
  is('ordinary fog is named, and still clear', top('Patchy fog between 1am and 5am. Mostly cloudy, with a low around 5.'), 'low: Patchy fog');
  is('"little or no snow accumulation" is not snow', top('A slight chance of snow before midnight. Mostly cloudy, with a low around 20. Chance of precipitation is 20%. Little or no snow accumulation expected.'), 'low: Slight chance of snow');
  is('  nor what the night is called for', top('Rain before 4am, then a chance of snow. Mostly cloudy, with a low around 28. Chance of precipitation is 100%. Little or no snow accumulation expected.'), 'medium: Rain');
  is('  but snow with an amount is', top('Snow, with an accumulation of 3 to 5 inches. Low around 20.'), 'medium: Snow');
  is('strong gusts are named; the wind advisory makes them a caution', top('Mostly clear. West wind 15 to 20 mph, with gusts as high as 45 mph.'), 'low: Gusts to 45 mph');
  is('a calm night', top('Mostly cloudy, with a low around 34. Northwest wind 5 to 15 mph, with gusts as high as 25 mph.'), 'nothing');
  const holds = ['Severe thunderstorms.', 'Damaging winds.', 'Large hail.', 'A tornado is possible.', 'Flash flooding.', 'Blizzard conditions.', 'Freezing rain likely.', 'Rain or freezing drizzle.', 'Heavy snow.', 'Periods of heavy rain.', 'Hurricane conditions.', 'Tropical storm conditions.', 'An ice storm.', 'High wind warning.'];
  ok('wording that stops a sort is a hold', holds.every(t => /^high/.test(top(t))), holds.filter(t => !/^high/.test(top(t))).join());
  is('snow totals', R.snowAmount('Snow. New snow accumulation of 5 to 7 inches possible.'), '5 to 7 inches of snow');
  is('  not worth a mention', R.snowAmount('New snow accumulation of less than a half inch possible.'), '');
}

// ---- warnings --------------------------------------------------------------------------------
{
  const during = (event) => ({ alerts: [alert(event, '2027-01-12T18:00:00Z', '2027-01-13T18:00:00Z')] });
  const HOLD = ['Tornado Warning', 'Tornado Watch', 'Severe Thunderstorm Warning', 'Flash Flood Warning', 'Winter Storm Warning', 'Blizzard Warning', 'Ice Storm Warning', 'Snow Squall Warning',
    'Lake Effect Snow Warning', 'High Wind Warning', 'Extreme Wind Warning', 'Hurricane Warning', 'Tropical Storm Warning', 'Storm Surge Warning'];
  const CAUTION = ['Severe Thunderstorm Watch', 'Flash Flood Watch', 'Flood Watch', 'Flood Warning', 'Winter Storm Watch', 'Winter Weather Advisory', 'Dense Fog Advisory', 'Freezing Fog Advisory', 'Dense Smoke Advisory',
    'Dust Storm Warning', 'Blowing Dust Warning', 'Wind Advisory', 'High Wind Watch', 'Extreme Cold Warning', 'Hurricane Watch', 'Tropical Storm Watch', 'Storm Surge Watch', 'Special Weather Statement'];
  for (const [names, want, all] of [[HOLD, 'high', R.HOLD_ALERTS], [CAUTION, 'medium', R.CAUTION_ALERTS]]) is(`${names.length} kinds of warning are a ${want === 'high' ? 'hold' : 'caution'}, and no others`, names.filter(e => risk(during(e)) !== want).join() + all.filter(e => !names.includes(e)).join(), '');
  for (const e of ['Frost Advisory', 'Freeze Warning', 'Coastal Flood Warning', 'Air Quality Alert']) is(`${e}: doesn't count`, risk(during(e)), 'low');
  is('  but is listed', cellFor(night, during('Frost Advisory')).alerts.length, 1);

  // one that runs from Wednesday 6 PM to Thursday noon, Central
  const later = { alerts: [alert('Winter Storm Warning', '2027-01-14T00:00:00Z', '2027-01-14T18:00:00Z')] };
  const p = page(TUE, (c) => c === 'Indianapolis' ? later : {});
  is("tomorrow's warning leaves tonight clear", p.c.title, 'Clear to ship tonight');
  is('  and holds tomorrow night', p.hubs[3].cells.map(c => c.risk).join(), 'low,high,low');
  is('  with a heads-up on the card', R.aheadTitle(p.c.ahead[0]) + ' ' + R.aheadText(p.c.ahead[0], at(TUE)), 'Tomorrow night is a hold at Indianapolis. Winter Storm Warning from Wed 6 PM to Thu noon (Central).');
  ok('  and in both messages', [p.team, p.email.body].every(t => t.includes('Heads up: tomorrow night is a hold at Indianapolis (Winter Storm Warning).')), p.team);
  is("a third night keeps its capital: Thursday, not thursday", R.teamMessage(page(TUE, only('Memphis', 2, SNOW)).c).split('\n\n')[2], 'Heads up: Thursday night is a hold at Memphis (heavy snow).');
  is('one that ends before 10pm leaves the night alone', risk({ alerts: [alert('Winter Storm Warning', '2027-01-12T12:00:00Z', '2027-01-13T04:00:00Z')] }), 'low');
  is('until', R.alertWhen(alert('x', '2027-01-12T12:00:00Z', '2027-01-13T12:00:00Z'), at(TUE)), 'until Wed 6 AM');
  const open = alert('Flood Warning', '2027-01-10T12:00:00Z', null, { expires: '2027-01-12T18:00:00Z', parameters: { VTEC: ['/O.NEW/'] } });
  is('a flood warning with no end is until further notice', R.alertWhen(open, at(TUE)), 'until further notice');
  is('  so it counts tonight', risk({ alerts: [open] }), 'medium');
  // as listed on Dec 22, 2026: "The Coastal Flood Watch has been replaced", still there with two days to run
  const night1 = ['Winter Storm Warning', '2027-01-12T18:00:00Z', '2027-01-13T18:00:00Z'];
  for (const [what, more] of [['cancelled or replaced, but still listed', { messageType: 'Alert', urgency: 'Past' }], ['a cancellation notice', { messageType: 'Cancel' }], ['a test', { status: 'Test' }], ['a drill', { status: 'Exercise' }]])
    is(`${what}: no warning at all`, listed(...night1, more).length, 0);
  is('  a new one, or one without those marks, counts', [listed(...night1, { messageType: 'Alert' }), listed(...night1, { status: undefined, messageType: undefined, urgency: undefined })].map(a => risk({ alerts: a })).join(), 'high,high');
  is('a statement with no end lasts until it expires', risk({ alerts: [alert('Special Weather Statement', '2027-01-12T12:00:00Z', null, { expires: '2027-01-12T18:00:00Z' })] }), 'low');
}

// ---- what didn't load ---------------------------------------------------------------------------
{
  const gone = page(TUE, only('Memphis', 0, { owm: null, nws: null }));
  is('an airport with no forecast is never clear', gone.c.title, 'Can’t clear tonight yet');
  ok('  it is named', gone.text.includes('The forecast didn’t load for Memphis. What did load looks fine.'), gone.text);
  ok('  and there is no message to send', gone.team === null && gone.email === null);
  is('neither is one with no warnings', page(TUE, only('Louisville', 0, { alerts: null })).c.why.join(' '), 'Storm warnings didn’t load for Louisville. What did load looks fine.');
  is('nothing at all', page(TUE, () => ({ owm: null, nws: null, alerts: null })).c.why.join(' '), 'The forecast didn’t load.');
  is('one forecast of the two is enough', page(TUE, () => ({ owm: null })).c.title, 'Clear to ship tonight');
  is('  either one', page(TUE, () => ({ nws: null })).c.title, 'Clear to ship tonight');
  is('  and its wind still counts', R.judge({ owm: null, nws: [period(night, { wind: '15 to 25 mph' })], alerts: [] }, night).risk, 'medium');
  is('with both, the stronger wind counts once it’s a caution', ['20 mph', '15 to 25 mph', '25 to 40 mph'].map(windText => risk({ windText })).join(), 'low,medium,high');
  is('  and is the one named', [{}, RAIN].map(x => cellFor(night, { wind: 14, windText: '25 to 35 mph', ...x }).reason).join(' | '), 'Wind 35 mph | Rain, wind 35 mph');
  const blind = page(TUE, only('Memphis', 0, { ...RAIN, alerts: null }));
  ok('a caution without its warnings is still a caution, and says so', blind.c.status === 'medium' && blind.text.includes('Storm warnings didn’t load for Memphis. Check weather.gov too.'), blind.text);
  ok('  and so do both messages', [blind.team, blind.email.body].every(t => t.includes('Storm warnings didn’t load for Memphis. This could still change.')), blind.team + blind.email.body);
  for (const [what, now, city] of [['Houston', TUE, 'Houston'], ['one other airport', TUE, 'Louisville'], ['one other airport, on Christmas Eve', '2026-12-24T15:00:00Z', 'Louisville']]) {
    const p = page(now, tonight({ Memphis: SNOW, [city]: { ...RAIN, alerts: null } })), gone = `Storm warnings didn’t load for ${city}. `;
    ok(`the same beside a hold: ${what}`, p.text.includes(gone + 'Check weather.gov too.') && [p.team, p.email.body].every(t => t.includes(gone + 'This could still change.')), [p.text, p.team, p.email.body].join(' // '));
  }
  // the warnings are a feed of their own, so one can be known when no forecast is
  const known = (event) => ({ ...GONE, alerts: [alert(event, '2027-01-12T18:00:00Z', '2027-01-13T18:00:00Z')] });
  const iced = page(TUE, tonight({ Memphis: known('Ice Storm Warning') }));
  is('a storm warning is a hold even when the forecast didn’t load', `${iced.c.title} / ${iced.c.why.join(' ')}`, 'Hold next-day air through Memphis tonight / Ice Storm Warning at Memphis overnight.');
  is('  in the table too', table(iced), 'low Clear sky, high Ice Storm Warning, low Clear sky, low Clear sky');
  is('  and so is a closed airport', page(TUE, tonight({ Memphis: { ...GONE, faa: { airportClosure: { startTime: '2027-01-12T06:00:00Z', endTime: '2027-01-15T14:15:00Z' } } } })).c.why.join(' '), 'Airport closed at Memphis overnight.');
  is('an advisory can’t stand in for the forecast, but it is named', page(TUE, tonight({ Memphis: known('Winter Weather Advisory'), Houston: RAIN })).c.why.join(' '), 'The forecast didn’t load for Memphis. Winter Weather Advisory at Memphis, and rain at Houston overnight.');
  const both = page(TUE, (c, i) => i ? {} : c === 'Memphis' ? SNOW : c === 'Louisville' ? { owm: null, nws: null } : {});
  is('a hold plus an airport that didn’t load', both.c.todo.slice(1).join(' '), 'Indianapolis (FedEx) is clear to ship. Don’t ship through Louisville (UPS) until its forecast is checked.');
  // every box starts in Houston, so until it's checked nothing else can go
  for (const [what, now, others] of [['', TUE, {}], [', with a caution elsewhere', TUE, { Louisville: RAIN }], [', on Christmas Eve', '2026-12-24T15:00:00Z', {}]])
    is(`a hold, and Houston didn’t load${what}`, page(now, tonight({ Houston: GONE, Memphis: SNOW, ...others })).c.todo.slice(1).join(' '), 'Hold everything else until Houston’s forecast is checked.');
  is('  the table doesn’t call the others clear', table(page(TUE, tonight({ Houston: GONE, Memphis: SNOW, Louisville: RAIN }))), 'unknown Didn’t load, high Heavy snow, unknown Houston’s forecast didn’t load, unknown Houston’s forecast didn’t load');
  is('  nor without its warnings', table(page(TUE, tonight({ Houston: { alerts: null } }))), 'unknown Storm warnings didn’t load' + ', unknown Houston’s storm warnings didn’t load'.repeat(3));
  const wait = R.shown(cellFor(night), { risk: 'loading' });
  is('  nor while it’s still loading', `${wait.risk}: ${wait.reason}`, 'loading: Houston’s forecast is still loading');
  is('Details say what an airport’s own weather is missing, beside a hold in Houston too', [GONE, { alerts: null }, {}, { ...RAIN, alerts: null }].map(x => R.shown(cellFor(night, x), cellFor(night, SNOW)).lacks + '/' + cellFor(night, x).lacks).join(' | '), 'The forecast didn’t load/The forecast didn’t load | Storm warnings didn’t load/Storm warnings didn’t load | / | Storm warnings didn’t load/Storm warnings didn’t load');
  is('a forecast with no words in it is no forecast', [{ owm: null, nws: [period(night, { text: '', short: '' })] }, { owm: [reading({ t: night.from + H, desc: '' })], nws: null }].map(x => R.judge({ ...x, alerts: [] }, night).risk).join(), 'unknown,unknown');
  const w = R.sortWindow(new Date(2027, 0, 20), CT);
  is('a night past the end of the forecast is not "clear" either', R.judge({ owm: [reading({ t: night.from })], nws: [], alerts: [] }, w).missing, 'range');
}

// ---- holds ------------------------------------------------------------------------------------------
{
  const hou = page(TUE, only('Houston', 0, SNOW));
  is('Houston on hold holds everything', hou.c.title, 'Hold all next-day air tonight');
  ok('  no airport is called clear', !/clear to ship/.test(hou.text + hou.team + hou.email.body), hou.text);
  is('  in the table either', hou.hubs.map(h => R.shown(h.cells[0], hou.hubs[0].cells[0])).map(c => `${c.risk} ${c.reason}`).join(', '), 'high Heavy snow, high Houston is on hold, high Houston is on hold, high Houston is on hold');
  is('  the other nights are untouched', R.shown(hou.hubs[1].cells[1], hou.hubs[0].cells[1]).risk, 'low');

  const mem = page(TUE, only('Memphis', 0, SNOW));
  is('Memphis on hold', mem.c.title, 'Hold next-day air through Memphis tonight');
  is('  what to do', mem.c.todo.join(' '), 'Ship those boxes tomorrow (Wednesday) for delivery Thursday. Patients should expect a 1-day delay. Louisville (UPS) and Indianapolis (FedEx) are clear to ship.');
  ok('  the message says the same', mem.team.includes('holding next-day air shipments through Memphis (FedEx) today') && mem.team.includes('ship tomorrow (Wednesday) for delivery Thursday') && mem.team.includes('Louisville (UPS) and Indianapolis (FedEx) are clear to ship.'), mem.team);
  ok('  and so does the email', mem.email.body.includes('Louisville (UPS) and Indianapolis (FedEx) are clear to ship.'), mem.email.body);
  const mixed = page(TUE, tonight({ Memphis: SNOW, Louisville: RAIN, Indianapolis: GONE }));
  is('  the others can each be different', mixed.c.todo.slice(1).join(' '), 'Through Louisville (UPS), ship time-sensitive shipments only and notify patients proactively. Don’t ship through Indianapolis (FedEx) until its forecast is checked.');
  ok('    in both messages too', [mixed.team, mixed.email.body].every(t => t.includes(mixed.c.todo.slice(1).join(' '))), mixed.team + mixed.email.body);
  is('  with rain in Houston, the others are a caution', page(TUE, (c, i) => i ? {} : c === 'Memphis' ? SNOW : c === 'Houston' ? RAIN : {}).c.todo[1], 'Through Louisville (UPS) and Indianapolis (FedEx), ship time-sensitive shipments only and notify patients proactively.');

  const next = (now, weather) => page(now, weather).c.todo.join(' ');
  is('all three nights blocked', next(TUE, () => SNOW), 'No good night in the forecast yet. Consider 2-day or ground for clinically appropriate shipments.');
  is('  even if some warnings didn’t load', next(TUE, (c, i) => i ? { ...SNOW, alerts: null } : SNOW), 'No good night in the forecast yet. Consider 2-day or ground for clinically appropriate shipments.');
  is('two nights blocked', next(TUE, (c, i) => i < 2 ? SNOW : {}), 'Ship Thursday for delivery Friday instead. Patients should expect a 2-day delay.');
  is('a clear night beats an earlier caution', next(TUE, (c, i) => [SNOW, RAIN, {}][i]), 'Ship Thursday for delivery Friday instead. Patients should expect a 2-day delay.');
  is('only a caution left', next(TUE, (c, i) => [SNOW, RAIN, SNOW][i]), 'Ship tomorrow (Wednesday) for delivery Thursday instead. Patients should expect a 1-day delay. Tomorrow night is a caution too, so ship time-sensitive shipments only.');
  const risky = page(TUE, (c, i) => [SNOW, RAIN, SNOW][i]);
  ok('  the messages say so too', [risky.team, risky.email.body].every(t => t.includes('Tomorrow night is a caution too, so ship time-sensitive shipments only.')), risky.team + risky.email.body);
  is('a night that didn’t load is never the next good one', next(TUE, (c, i) => [SNOW, { alerts: null }, {}][i]), 'Ship Thursday for delivery Friday instead. Patients should expect a 2-day delay.');
  // the warnings are down, so no later night can be called good, or bad
  const unsure = page(TUE, (c, i) => ({ alerts: null, ...(c === 'Memphis' && !i ? SNOW : {}) }));
  is('no new date while the later nights aren’t checked', unsure.c.todo.join(' '), 'The later nights didn’t fully load, so refresh before you pick a new ship date. Hold everything else until Houston’s forecast is checked.');
  ok('  nor in the messages', [unsure.team, unsure.email.body].every(t => t.includes('We will share a new ship date as soon as there is one.') && !/no good night|several days/.test(t)), unsure.team + unsure.email.body);
  is('  nor just a caution that isn’t fully checked', next(TUE, (c, i) => i ? { ...RAIN, alerts: null } : SNOW), 'The later nights didn’t fully load, so refresh before you pick a new ship date.');
  is('Friday on hold: Monday, never Saturday', next('2027-01-15T15:00:00Z', (c, i) => i ? {} : SNOW), 'Ship Monday for delivery Tuesday instead. Patients should expect a 3-day delay.');
  is('Thursday on hold: Friday is for Saturday delivery', next('2027-01-14T15:00:00Z', (c, i) => i ? {} : SNOW), 'Ship tomorrow (Friday) with Saturday delivery, or Monday for delivery Tuesday instead. Patients should expect at least a 1-day delay.');
  const FRI = 'Ship tomorrow (Friday) with Saturday delivery', THU = '2027-01-14T15:00:00Z', wet = 'so ship time-sensitive shipments only.';
  is('  even as a caution, when nothing is better', next(THU, (c, i) => [SNOW, RAIN, SNOW][i]), `${FRI} instead. Patients should expect a 1-day delay. Tomorrow night is a caution too, ${wet}`);
  is('  beside a Monday that’s no better', next(THU, (c, i) => i ? RAIN : SNOW), `${FRI}, or Monday for delivery Tuesday instead. Patients should expect at least a 1-day delay. Tomorrow night and Monday night are cautions too, ${wet}`);
  is('  but not when Monday is fine', next(THU, (c, i) => [SNOW, RAIN, {}][i]), 'Ship Monday for delivery Tuesday instead. Patients should expect a 4-day delay.');
  is('Wednesday before Christmas on hold: the next box out arrives Tuesday', next('2026-12-23T15:00:00Z', (c, i) => i ? {} : SNOW), 'Ship Monday for delivery Tuesday instead. Patients should expect a 5-day delay.');
}

// ---- cautions -------------------------------------------------------------------------------------------
{
  const ALL = 'Ship time-sensitive shipments only and notify patients proactively.';
  const mem = page(TUE, only('Memphis', 0, RAIN)), hou = page(TUE, only('Houston', 0, RAIN));
  is('rain at Memphis is a caution for the boxes that go through it', mem.c.todo.join(' '), 'Through Memphis (FedEx), ship time-sensitive shipments only and notify patients proactively. Louisville (UPS) and Indianapolis (FedEx) are clear to ship.');
  is('  the message', mem.team.split('\n\n').slice(1, 3).join(' | '), 'Please use caution with next-day air tonight: rain at Memphis. Delays are possible. | ' + mem.c.todo.join(' '));
  is('  the email', mem.email.body.split('\n\n')[1], 'Through Memphis (FedEx), only time-sensitive shipments are going out, and they may run behind. Louisville (UPS) and Indianapolis (FedEx) are clear to ship. We\'re monitoring and will adjust if conditions worsen.');
  is('rain in Houston is one for every box', hou.c.todo.join(' '), ALL);
  is('  in the table too', table(hou), 'medium Rain, medium Houston is a caution, medium Houston is a caution, medium Houston is a caution');
  const mix = page(TUE, tonight({ Memphis: RAIN, Louisville: { desc: 'light rain' } }));
  is('an airport the table says to monitor isn’t called clear', mix.c.todo.slice(1).join(' '), 'Indianapolis (FedEx) is clear to ship. Through Louisville (UPS), ship as planned and watch for changes.');
  ok('  in both messages', [mix.team, mix.email.body].every(t => t.includes(mix.c.todo.slice(1).join(' '))), mix.team + mix.email.body);
  is('  the email', hou.email.body.split('\n\n')[1], 'Time-sensitive shipments are going out, but some packages may run behind. We\'re monitoring and will adjust if conditions worsen.');
  const ahead = page(TUE, (c, i) => c === 'Memphis' ? [RAIN, {}, SNOW][i] : {});
  ok('a caution with a hold to come: both messages say so', [ahead.team, ahead.email.body].every(t => t.includes('Heads up: Thursday night is a hold at Memphis (heavy snow).')), ahead.team + ahead.email.body);
  is('light rain in Houston doesn’t change the others', table(page(TUE, only('Houston', 0, { desc: 'light rain' }))), 'borderline Light rain, low Clear sky, low Clear sky, low Clear sky');
  const subject = (weather, now = TUE) => page(now, weather).email.subject;
  is('each answer has its own email subject', [subject(only('Houston', 0, SNOW)), subject(only('Memphis', 0, SNOW)), subject(only('Memphis', 0, RAIN)), subject(only('Memphis', 0, { desc: 'light rain' })), subject(), subject(() => ({}), '2026-12-24T15:00:00Z')].join(' | '),
    'Heads up: holding all next-day air tonight | Heads up: holding next-day air through Memphis tonight | Heads up: weather advisory tonight at Memphis | Update: clear to ship tonight, Tuesday, Jan 12 | Update: clear to ship tonight, Tuesday, Jan 12 | Heads up: no Friday delivery (Christmas)');
}

// ---- holidays ------------------------------------------------------------------------------------------
{
  const eve = page('2026-12-24T15:00:00Z');
  is('Christmas Eve is not "clear to ship"', eve.c.title, 'No Friday delivery (Christmas)');
  ok('  the message says when the box would arrive', eve.team.includes('There is no Friday delivery (Christmas). A next-day air box shipped tonight would arrive Monday, Dec 28'), eve.team);
  const note = (weather) => { const p = page('2026-12-22T15:00:00Z', weather); return Object.values(R.gapNote(p.nights[2], p.hubs, 2)).join(' | '); };
  is('  the grey box two days before', note(), 'No Friday delivery (Christmas) | Monday, Dec 28 | The weather itself looks clear.');
  is('  with a storm that night', note(only('Memphis', 2, SNOW)), 'No Friday delivery (Christmas) | Monday, Dec 28 | Heavy snow at Memphis.');
  ok('  a storm on the holiday night is no "heads up": nothing ships anyway', !page('2026-12-22T15:00:00Z', only('Memphis', 2, SNOW)).c.ahead.length);
  const stormy = page('2026-12-24T15:00:00Z', only('Memphis', 0, SNOW));
  is('Christmas Eve with a hold at Memphis: no airport is clear', stormy.c.todo.join(' '), 'Ship those boxes Monday for delivery Tuesday. Patients should expect a 1-day delay. Through the other airports, hold next-day air unless the box can wait until Monday, Dec 28.');
  ok('  both messages say there is no Friday delivery', [stormy.team, stormy.email.body].every(t => t.includes('There is also no Friday delivery (Christmas)')), stormy.team + stormy.email.body);
  ok('a Saturday looks ahead to Monday', page('2027-01-16T15:00:00Z').text.startsWith('Clear to ship Monday night Nothing ships today (weekend).'));
  ok('Fridays say who they are for', page('2027-01-15T15:00:00Z').text.includes('Friday is for Saturday-delivery boxes only.'));
}

// ---- wording -----------------------------------------------------------------------------------------------
{
  is('clear', page(TUE).c.why.join(' '), 'No rain, snow, fog or strong wind expected at any of the four airports overnight.');
  is('clear, with a chance of rain somewhere', page(TUE, only('Memphis', 0, { text: 'A slight chance of rain.' })).c.why.join(' '), 'No weather delays expected at any of the four airports overnight.');
  is('never "no fog" when the forecast mentions some', page(TUE, only('Memphis', 0, { text: 'Patchy fog between 1am and 5am. Mostly clear, with a low around 45.' })).c.why.join(' '), 'No weather delays expected at any of the four airports overnight.');
  is('  or "no strong wind" when it mentions gusts', page(TUE, only('Memphis', 0, { text: 'Clear. West wind 15 to 20 mph, with gusts as high as 40 mph.' })).c.why.join(' '), 'No weather delays expected at any of the four airports overnight.');
  is('one reason everywhere', page(TUE, (c, i) => i ? {} : RAIN).c.why.join(' '), 'Rain at all four airports overnight. Delays are possible.');
  is('two reasons, the worse one first', page(TUE, (c, i) => i ? {} : c === 'Memphis' ? { desc: 'thunderstorm' } : RAIN).c.why.join(' '), 'Thunderstorms at Memphis, and rain at Houston, Louisville and Indianapolis overnight. Delays are possible.');
  is('a warning keeps its capitals', page(TUE, (c, i) => i ? {} : c === 'Memphis' ? RAIN : c === 'Louisville' ? { alerts: R.readAlerts([{ properties: { event: 'Wind Advisory', onset: '2027-01-12T12:00:00Z', ends: '2027-01-14T12:00:00Z' } }]) } : {}).team.split('\n\n')[1], 'Please use caution with next-day air tonight: Wind Advisory at Louisville, and rain at Memphis. Delays are possible.');
  is('noon', R.clock(at('2027-01-12T18:00:00Z')), 'noon');
  is('a time on another day carries the day', R.stamp(at('2027-01-11T20:05:00Z'), at(TUE)), 'Mon 2:05 PM');
}

// ---- FAA notices ----------------------------------------------------------------------------------------------
{
  const stop = (from, to) => ({ groundStop: { impactingCondition: 'thunderstorms', startTime: from, endTime: to } });
  is('a ground stop that ran out this morning is gone', R.faaLines(stop('2027-01-12T10:00:00Z', '2027-01-12T14:00:00Z'), at(TUE)).length, 0);
  is('  one still on, in Central time', R.faaLines(stop('2027-01-12T10:00:00Z', '2027-01-12T22:30:00Z'), at(TUE)).join(), 'ground stop, no flights in until Tue 4:30 PM (thunderstorms)');
  is('  it doesn’t touch tonight', risk({ faa: stop('2027-01-12T10:00:00Z', '2027-01-12T22:30:00Z') }), 'low');
  is('  one that runs into the night does', risk({ faa: stop('2027-01-13T02:00:00Z', '2027-01-13T06:00:00Z') }), 'medium');
  const nights = (faa) => [0, 1, 2].map(i => R.judge({ owm: [reading({ t: night.from + (24 * i + 1) * H })], nws: null, alerts: [], faa, now: at(TUE) }, R.sortWindow(new Date(2027, 0, 12 + i), CT)).risk).join();
  is('  one with no end counts tonight, but not for days', nights(stop('2027-01-12T20:00:00Z', null)), 'medium,low,low');
  is('  even if it began last night, or doesn’t say when', [nights(stop('2027-01-12T03:00:00Z', null)), nights(stop(null, null))].join(' '), 'medium,low,low medium,low,low');
  const closed = (text) => ({ airportClosure: { startTime: '2027-01-12T06:00:00Z', endTime: '2027-01-15T14:15:00Z', text } });
  is('a closed airport is a hold', risk({ faa: closed('') }), 'high');
  is('  closed 1 to 8:15 AM every day', risk({ faa: closed('DLY 0700-1415') }), 'high');
  is('  closed every afternoon: tonight is fine', risk({ faa: closed('DLY 1800-2300') }), 'low');
  is('  closed across midnight UTC', risk({ faa: closed('DLY 2300-0500') }), 'high');
  is('  closed to private planes only', risk({ faa: closed('TO NON SKED GA ACFT') }), 'low');
  ok('  and that one isn’t listed', !R.faaLines(closed('TO NON SKED GA ACFT'), at(TUE)).length);
  is('  other days are read as every day', risk({ faa: closed('MON-FRI 0500-1100') }), 'high');
  is('  listed with its own times', R.faaLines(closed('DLY 0700-1415'), at(TUE)).join(), 'airport closed until Fri 8:15 AM (FAA notice: “DLY 0700-1415”, UTC)');
  is('  one that hasn’t started says when it does', R.faaLines(closed('DLY 0700-1415'), at('2027-01-11T15:00:00Z')).join(), 'airport closed from Tue 12 AM to Fri 8:15 AM (FAA notice: “DLY 0700-1415”, UTC)');
  is('departure delays were true at the last check', R.faaLines({ departureDelay: { reason: 'WX:Snow/Ice', averageDelay: 75 } }, at(TUE)).join(), 'departures were about 1 h 15 min late (snow/ice)');
  is('  as the feed really writes them', R.faaLines({ arrivalDelay: { reason: 'MEM / WX:Low Visibility', averageDelay: '15' }, departureDelay: { reason: 'TM Initiatives:MIT:VOL', averageDelay: '30' } }, at(TUE)).join('; '), 'arrivals were about 15 min late (low visibility); departures were about 30 min late');
  const quiet = { basin: 'East Pacific', areas: [] };
  is('no storms', R.tropicalLine({ storms: [], outlooks: [{ basin: 'Atlantic', areas: [] }, quiet] }), 'None expected in the next 7 days.');
  is('  an outlook that didn’t load isn’t "none expected"', R.tropicalLine({ storms: [], outlooks: [quiet] }), 'The Atlantic outlook didn’t load. Look at the hurricane center’s page.');
  is('a storm and an area to watch', R.tropicalLine({ storms: [{ classification: 'Hurricane', name: 'Ida', basin: 'Atlantic', windMph: 110 }], outlooks: [{ basin: 'Atlantic', areas: [{ chance7day: 40 }, { chance7day: 70 }] }, quiet] }), 'Hurricane Ida, Atlantic (110 mph). Atlantic: two areas being watched, up to 70% likely to form in 7 days.');
}

// ---- how old is too old -------------------------------------------------------------------------------------------
{
  const minutes = (name) => JSON.stringify(new Function('MIN', `return ${(new RegExp(`\\b${name} = ([^;]+?)(?:, [A-Z_]+ = |;)`).exec(PAGE) || [])[1]}`)(1));
  is('an open page updates every 15 minutes, or 3 after a failed load', [minutes('REFRESH_MS'), minutes('RETRY_MS')].join(), '15,3');
  is('after a failed load, forecasts stand in for 3 hours and warnings for 1', minutes('MAX_AGE'), '{"owm":180,"nws":180,"alerts":60}');
  is('an airport check gets its warning after 90 minutes', minutes('FAA_OLD_MS'), '90');
}

// ---- every combination -------------------------------------------------------------------------------------------
// Eight kinds of weather at each of four airports, on an ordinary day, a Friday,
// a weekend and Christmas Eve, with four kinds of days to follow.
{
  const KINDS = [{}, { desc: 'light rain' }, RAIN, SNOW, GONE, { alerts: null }, { ...RAIN, alerts: null }, { ...GONE, alerts: [alert('Ice Storm Warning', '2026-12-01T00:00:00Z', null, { parameters: { VTEC: ['/O.NEW/'] } })] }];
  const LATER = [{}, RAIN, SNOW, { alerts: null }];
  const bad = {}, note = (k, p) => { (bad[k] = bad[k] || []).push(p.c.title + ' / ' + p.text); };
  let n = 0;
  for (const now of [TUE, '2027-01-15T15:00:00Z', '2027-01-16T15:00:00Z', '2026-12-24T15:00:00Z']) for (const later of LATER) for (let k = 0; k < 8 ** 4; k++) {
    const kind = (i) => Math.floor(k / 8 ** i) % 8;
    const p = page(now, (c, i) => i ? later : KINDS[kind(HUBS.findIndex(h => h.city === c))]), c = p.c, kinds = [0, 1, 2, 3].map(kind), text = p.text + (p.team || '') + (p.email ? p.email.subject + p.email.body : '') + c.ahead.map(a => R.aheadTitle(a) + R.aheadText(a, at(now))).join('');
    n++;
    const isHeld = (k) => k === 3 || k === 7, held = kinds.some(isHeld), missing = kinds.some(x => x === 4 || x === 5), rain = kinds.some(x => x === 2 || x === 6), gap = !!p.nights[0].gap;
    if (/undefined|null|NaN|\[object| {2}|\.\.| \.|\(\)/.test(text)) note('broken wording', p);
    if (/^Clear|with monitoring/.test(c.title) && (held || missing || gap || rain)) note('clear when it isn’t', p);
    if (held !== (c.status === 'high')) note('hold missed or invented', p);
    if (!held && missing && (c.status !== 'unknown' || p.team || p.email)) note('unchecked, but called', p);
    if (isHeld(kinds[0]) && !/^Hold all/.test(c.title)) note('Houston on hold, but not everything', p);
    if ((c.status !== 'unknown') !== (p.team !== null && p.email !== null)) note('message missing', p);
    if (p.team) {   // the message says what the headline says
      const says = /holding/.test(p.team) ? 'high' : /no Friday delivery/i.test(p.team) ? 'gap' : /use caution/.test(p.team) ? 'medium' : /No shipping concerns/.test(p.team) ? 'fine' : '?';
      const is = c.status === 'high' ? 'high' : gap ? 'gap' : c.status === 'medium' ? 'medium' : 'fine';
      if (says !== is) note('message and headline disagree', p);
      HUBS.forEach((h, i) => { if (isHeld(kinds[i]) && !p.team.includes(h.city)) note('a held airport the message leaves out', p); });
    }
    // each airport's advice is what its own weather and Houston's allow, in the
    // table, on the card and in both messages. [clear, caution, unchecked, hold]
    const step = (k) => [0, 0, 1, 3, 2, 2, 1, 3][k], state = [1, 2, 3].map(i => Math.max(step(kinds[0]), step(kinds[i])));
    if (table(p).split(', ').slice(1).some((t, i) => t.split(' ')[0].replace('borderline', 'low') !== ['low', 'medium', 'unknown', 'high'][state[i]])) note('the table disagrees with the weather', p);
    const said = (re) => c.todo.filter(t => re.test(t)).join(' '), all = isHeld(kinds[0]);
    const clear = said(/ clear to ship\.$/), watch = said(/ship as planned and watch/), care = said(/time-sensitive shipments only and notify/), wait = said(/^Don’t ship through/), stop = said(/^Hold everything else/);
    [1, 2, 3].forEach(i => {
      const s = state[i - 1], in_ = (t) => t.includes(HUBS[i].city);
      const goes = s === 0 && !gap && (c.status === 'high' || c.status === 'medium');
      if (in_(clear) !== (goes && kinds[i] !== 1) || in_(watch) !== (goes && kinds[i] === 1)) note('clear airports named wrongly', p);
      if (c.status === 'high' && !all && step(kinds[0]) !== 2 && (in_(care) !== (s === 1 && !gap) || in_(wait) !== (s === 2))) note('caution or unchecked airports named wrongly', p);
      if (c.status === 'medium' && !gap && in_(care) !== (s === 1 && state.includes(0))) note('caution airports named wrongly', p);
    });
    if (!!stop !== (c.status === 'high' && step(kinds[0]) === 2 && !all) || (stop && (clear || watch || care || wait))) note('shipping before Houston is checked', p);
    const told = c.status === 'high' ? c.todo.slice(1) : [];
    if (p.team && [p.team, p.email.body].some(t => !told.every(x => t.includes(x)))) note('advice missing from a message', p);
    if (p.team && c.status === 'medium' && !gap && !(p.team.includes(c.todo.join(' ')) && p.email.body.includes(c.todo.slice(1).join(' ')))) note('caution advice missing from a message', p);
    // a caution whose warnings didn't load could still be a hold; both messages say so
    const open = HUBS.filter((h, i) => kinds[i] === 6).map(h => h.city), named = open.length && !all && !stop ? `Storm warnings didn’t load${open.length === 4 ? '' : ` for ${R.list(open)}`}. This could still change.` : '';
    if (p.team && [p.team, p.email.body].some(t => named ? !t.includes(named) : /This could still change/.test(t))) note('a message leaves out that warnings didn’t load', p);
    if (p.email) {
      const kind = [/^Heads up: holding /, /^Heads up: no Friday delivery/, /^Heads up: weather advisory /, /^Update: clear to ship /].findIndex(re => re.test(p.email.subject));
      if (kind !== (c.status === 'high' ? 0 : gap ? 1 : c.status === 'medium' ? 2 : 3)) note('the email subject disagrees', p);
    }
  }
  ok(`${n.toLocaleString('en-US')} combinations: the headline, the advice and the messages agree, and nothing unchecked is clear`, !Object.keys(bad).length, Object.entries(bad).map(([k, v]) => `${k} x${v.length}: ${v[0]}`).join(' ;; '));
}

console.log(failed ? `\n${failed} HUB TEST(S) FAILED, ${passed} passed` : `\nAll ${passed} hub tests passed.`);
process.exit(failed ? 1 : 0);
