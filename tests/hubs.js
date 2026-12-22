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
// x: {desc, wind, vis, temp} for the readings, {text, short} for the written
// forecast, alerts, faa, and owm / nws / alerts: null for "didn't load"
function cellFor(win, x = {}) {
  const { text, short, alerts = [], faa = null, owm, nws, ...rest } = x;
  return R.judge({ owm: owm === null ? null : [1, 4].map(h => reading({ t: win.from + h * H, ...rest })), nws: nws === null ? null : [period(win, { ...(text ? { text } : {}), ...(short ? { short } : {}) })], alerts, faa }, win);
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
    ['heavy intensity rain', {}, 'high'], ['very heavy rain', {}, 'high'], ['extreme rain', {}, 'high'], ['heavy snow', {}, 'high'], ['freezing rain', {}, 'high'], ['sleet', {}, 'high'], ['thunderstorm with heavy rain', {}, 'high'], ['tornado', {}, 'high'],
    ['clear sky', { wind: 18 }, 'low'], ['clear sky', { wind: 19 }, 'borderline'], ['clear sky', { wind: 23 }, 'medium'], ['clear sky', { wind: 36 }, 'high'],
    ['clear sky', { vis: 1200 }, 'low'], ['clear sky', { vis: 1199 }, 'medium'], ['clear sky', { vis: 399 }, 'high'], ['clear sky', { vis: 0 }, 'high'], ['clear sky', { vis: null }, 'low'],
    ['clear sky', { temp: 22 }, 'low'], ['clear sky', { temp: 21 }, 'borderline'], ['clear sky', { temp: null }, 'low'], ['light snow', { temp: 14 }, 'high'], ['light snow', { temp: 15 }, 'borderline'],
    ['snow', { wind: 23 }, 'medium'], ['snow', { wind: 23, vis: 800 }, 'high'],
  ];
  const wrong = cases.filter(([desc, o, want]) => { const top = R.worst(R.readingReasons(reading({ desc, ...o }))); return (top ? top.risk : 'low') !== want; });
  ok(`${cases.length} readings each get the right verdict`, !wrong.length, JSON.stringify(wrong));
  is('the worst reading of the night counts', R.judge({ owm: [reading({ t: night.from + H }), reading({ t: night.from + 4 * H, desc: 'heavy snow' })], nws: [], alerts: [] }, night).risk, 'high');
  is('a storm before 10pm does not', R.judge({ owm: [reading({ t: night.from - H, desc: 'heavy snow' }), reading({ t: night.from + 2 * H })], nws: [], alerts: [] }, night).risk, 'low');
  const c = R.judge({ owm: [48, 41, 44].map((temp, i) => reading({ t: night.from + i * 2 * H, temp, wind: 10 + i * 3 })), nws: [], alerts: [] }, night);
  is('the low is the lowest reading and the wind the strongest', `${c.low} ${c.wind}`, '41 16');
  is('  and wind above 15 mph is mentioned', c.reason, 'Clear, wind 16 mph');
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
  is('light rain is watched', top('Light rain likely.' + END), 'borderline: Light rain');
  is('fog', top('Areas of dense fog after 2am. Otherwise, mostly clear.'), 'medium: Dense fog');
  is('patchy fog', top('Patchy dense fog after 2am. Otherwise, mostly clear.'), 'borderline: Patchy dense fog');
  is('a calm night', top('Mostly cloudy, with a low around 34. Northwest wind 5 to 15 mph, with gusts as high as 25 mph.'), 'nothing');
  const holds = ['Severe thunderstorms.', 'Damaging winds.', 'Large hail.', 'A tornado is possible.', 'Flash flooding.', 'Blizzard conditions.', 'Freezing rain likely.', 'Rain or freezing drizzle.', 'Heavy snow.', 'Periods of heavy rain.', 'Hurricane conditions.', 'Tropical storm conditions.', 'An ice storm.', 'High wind warning.'];
  ok('wording that stops a sort is a hold', holds.every(t => /^high/.test(top(t))), holds.filter(t => !/^high/.test(top(t))).join());
  is('snow totals', R.snowAmount('Snow. New snow accumulation of 5 to 7 inches possible.'), '5 to 7 inches of snow');
  is('  not worth a mention', R.snowAmount('New snow accumulation of less than a half inch possible.'), '');
}

// ---- warnings --------------------------------------------------------------------------------
{
  const alert = (event, from, to, more) => R.readAlert({ event, onset: from, ends: to, ...more });
  const during = (event) => ({ alerts: [alert(event, '2027-01-12T18:00:00Z', '2027-01-13T18:00:00Z')] });
  for (const e of ['Winter Storm Warning', 'Snow Squall Warning', 'Tornado Watch', 'Ice Storm Warning', 'High Wind Warning', 'Lake Effect Snow Warning']) is(`${e}: hold`, risk(during(e)), 'high');
  for (const e of ['Winter Storm Watch', 'Winter Weather Advisory', 'Flood Watch', 'High Wind Watch', 'Freezing Fog Advisory', 'Extreme Cold Warning', 'Severe Thunderstorm Watch', 'Special Weather Statement']) is(`${e}: caution`, risk(during(e)), 'medium');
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
  const blind = page(TUE, only('Memphis', 0, { ...RAIN, alerts: null }));
  ok('a caution without its warnings is still a caution, and says so', blind.c.status === 'medium' && blind.text.includes('Storm warnings didn’t load for Memphis. Check weather.gov too.'), blind.text);
  const both = page(TUE, (c, i) => i ? {} : c === 'Memphis' ? SNOW : c === 'Louisville' ? { owm: null, nws: null } : {});
  is('a hold plus an airport that didn’t load', both.c.todo.slice(1).join(' '), 'Indianapolis (FedEx) is clear to ship. Don’t ship through Louisville (UPS) until its forecast is checked.');
  const start = page(TUE, (c, i) => i ? {} : c === 'Memphis' ? SNOW : c === 'Houston' ? { owm: null, nws: null } : {});
  is('a hold, and Houston didn’t load', start.c.todo.slice(1).join(' '), 'Hold everything else until Houston’s forecast is checked.');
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
  is('  with rain in Houston, the others are a caution', page(TUE, (c, i) => i ? {} : c === 'Memphis' ? SNOW : c === 'Houston' ? RAIN : {}).c.todo[1], 'Through Louisville (UPS) and Indianapolis (FedEx), ship time-sensitive shipments only and notify patients proactively.');

  const next = (now, weather) => page(now, weather).c.todo[0];
  is('all three nights blocked', next(TUE, () => SNOW), 'No good night in the forecast yet. Consider 2-day or ground for clinically appropriate shipments.');
  is('two nights blocked', next(TUE, (c, i) => i < 2 ? SNOW : {}), 'Ship Thursday for delivery Friday instead. Patients should expect a 2-day delay.');
  is('a clear night beats an earlier caution', next(TUE, (c, i) => [SNOW, RAIN, {}][i]), 'Ship Thursday for delivery Friday instead. Patients should expect a 2-day delay.');
  is('only a caution left', next(TUE, (c, i) => [SNOW, RAIN, SNOW][i]), 'Ship tomorrow (Wednesday) for delivery Thursday instead. Patients should expect a 1-day delay. Tomorrow night is a caution too, so ship time-sensitive shipments only.');
  is('a night that didn’t load is never the next good one', next(TUE, (c, i) => [SNOW, { alerts: null }, {}][i]), 'Ship Thursday for delivery Friday instead. Patients should expect a 2-day delay.');
  is('Friday on hold: Monday, never Saturday', next('2027-01-15T15:00:00Z', (c, i) => i ? {} : SNOW), 'Ship Monday for delivery Tuesday instead. Patients should expect a 3-day delay.');
  is('Thursday on hold: Friday is for Saturday delivery', next('2027-01-14T15:00:00Z', (c, i) => i ? {} : SNOW), 'Ship tomorrow (Friday) with Saturday delivery, or Monday for delivery Tuesday instead. Patients should expect at least a 1-day delay.');
  is('Wednesday before Christmas on hold: the next box out arrives Tuesday', next('2026-12-23T15:00:00Z', (c, i) => i ? {} : SNOW), 'Ship Monday for delivery Tuesday instead. Patients should expect a 5-day delay.');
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
  is('one reason everywhere', page(TUE, (c, i) => i ? {} : RAIN).c.why.join(' '), 'Rain at all four airports overnight. Delays are possible.');
  is('two reasons, the worse one first', page(TUE, (c, i) => i ? {} : c === 'Memphis' ? { desc: 'thunderstorm' } : RAIN).c.why.join(' '), 'Thunderstorms at Memphis, and rain at Houston, Louisville and Indianapolis overnight. Delays are possible.');
  is('a warning keeps its capitals', page(TUE, (c, i) => i ? {} : c === 'Memphis' ? RAIN : c === 'Louisville' ? { alerts: [R.readAlert({ event: 'Wind Advisory', onset: '2027-01-12T12:00:00Z', ends: '2027-01-14T12:00:00Z' })] } : {}).team.split('\n\n')[1], 'Please use caution with next-day air tonight: Wind Advisory at Louisville, and rain at Memphis. Delays are possible.');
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
  is('no storms', R.tropicalLine({ storms: [], outlooks: [{ basin: 'Atlantic', areas: [] }] }), 'None expected in the next 7 days.');
  is('a storm and an area to watch', R.tropicalLine({ storms: [{ classification: 'Hurricane', name: 'Ida', basin: 'Atlantic', windMph: 110 }], outlooks: [{ basin: 'Atlantic', areas: [{ chance7day: 40 }, { chance7day: 70 }] }] }), 'Hurricane Ida, Atlantic (110 mph). Atlantic: two areas being watched, up to 70% likely to form in 7 days.');
}

// ---- every combination -------------------------------------------------------------------------------------------
// Six kinds of weather at each of four airports, on an ordinary day, a Friday,
// a weekend and Christmas Eve, with three kinds of days to follow.
{
  const KINDS = [{}, { desc: 'light rain' }, RAIN, SNOW, { owm: null, nws: null }, { alerts: null }];
  const LATER = [{}, RAIN, SNOW];
  const bad = {}, note = (k, p) => { (bad[k] = bad[k] || []).push(p.c.title + ' / ' + p.text); };
  let n = 0;
  for (const now of [TUE, '2027-01-15T15:00:00Z', '2027-01-16T15:00:00Z', '2026-12-24T15:00:00Z']) for (const later of LATER) for (let k = 0; k < 6 ** 4; k++) {
    const kind = (i) => Math.floor(k / 6 ** i) % 6;
    const p = page(now, (c, i) => i ? later : KINDS[kind(HUBS.findIndex(h => h.city === c))]), c = p.c, kinds = [0, 1, 2, 3].map(kind), text = p.text + (p.team || '') + (p.email ? p.email.subject + p.email.body : '') + c.ahead.map(a => R.aheadTitle(a) + R.aheadText(a, at(now))).join('');
    n++;
    const held = kinds.includes(3), missing = kinds.some(x => x > 3), gap = !!p.nights[0].gap;
    if (/undefined|null|NaN|\[object| {2}|\.\.| \.|\(\)/.test(text)) note('broken wording', p);
    if (/^Clear|with monitoring/.test(c.title) && (held || missing || gap || kinds.includes(2))) note('clear when it isn’t', p);
    if (held !== (c.status === 'high')) note('hold missed or invented', p);
    if (!held && missing && (c.status !== 'unknown' || p.team || p.email)) note('unchecked, but called', p);
    if (kinds[0] === 3 && !/^Hold all/.test(c.title)) note('Houston on hold, but not everything', p);
    if ((c.status !== 'unknown') !== (p.team !== null && p.email !== null)) note('message missing', p);
    if (p.team) {   // the message says what the headline says
      const says = /holding/.test(p.team) ? 'high' : /no Friday delivery/i.test(p.team) ? 'gap' : /use caution/.test(p.team) ? 'medium' : /No shipping concerns/.test(p.team) ? 'fine' : '?';
      const is = c.status === 'high' ? 'high' : gap ? 'gap' : c.status === 'medium' ? 'medium' : 'fine';
      if (says !== is) note('message and headline disagree', p);
      HUBS.forEach((h, i) => { if (kinds[i] === 3 && !p.team.includes(h.city)) note('a held airport the message leaves out', p); });
    }
    const go = c.todo.find(t => / clear to ship\.$/.test(t)) || '';
    HUBS.forEach((h, i) => { if (go.includes(h.city) && (kinds[i] > 1 || kinds[0] > 1 || gap)) note('an airport called clear that isn’t', p); });
  }
  ok(`${n.toLocaleString('en-US')} combinations: the headline, the advice and the messages agree, and nothing unchecked is clear`, !Object.keys(bad).length, Object.entries(bad).map(([k, v]) => `${k} x${v.length}: ${v[0]}`).join(' ;; '));
}

console.log(failed ? `\n${failed} HUB TEST(S) FAILED, ${passed} passed` : `\nAll ${passed} hub tests passed.`);
process.exit(failed ? 1 : 0);
