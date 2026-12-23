const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
function display() {
  let now = 1000;
  const callbacks = [];
  const time = { textContent: '' };
  const card = { dataset: { id: 'running' }, querySelector: () => time };
  const element = { dataset: {}, append() {}, replaceChildren() {}, addEventListener() {}, setAttribute() {}, innerHTML: '', textContent: '' };
  const elements = new Map();
  function select(selector) {
    if (!elements.has(selector)) elements.set(selector, { ...element, style: {}, classList: { toggle() {} } });
    return elements.get(selector);
  }
  const context = vm.createContext({
    document: { createElement: () => ({ ...element, dataset: {} }), querySelector: select, querySelectorAll: selector => selector === '.timer-card' ? [card] : [], getElementById: () => element, addEventListener() {} },
    window: { addEventListener() {} }, Date: class extends Date { static now() { return now; } },
    fetch: () => new Promise(() => {}), setInterval: (callback, delay) => callbacks.push({ callback, delay })
  });
  vm.runInContext(fs.readFileSync('reporting.js','utf8'), context);
  vm.runInContext(fs.readFileSync('app.js','utf8'), context);
  return { select, run: code => vm.runInContext(code, context), tick: value => { now = value; callbacks.find(c => c.delay === 50).callback(); return time.textContent; } };
}
test('visible running stopwatch advances between sync responses', () => {
  const app = display();
  app.run("timers = [{ id: 'running', running: true, elapsed: 0, startedAt: 1000 }]");
  assert.equal(app.tick(1000), '00:00.00');
  assert.equal(app.tick(2250), '00:01.25');
  assert.equal(app.tick(3601000), '01:00:00.00');
});
test('stopped stopwatch display stays fixed', () => {
  const app = display();
  app.run("timers = [{ id: 'running', running: false, elapsed: 12345, startedAt: null }]");
  assert.equal(app.tick(2000), '00:12.34');
  assert.equal(app.tick(90000), '00:12.34');
});
test('time format rolls minutes into hours without wrapping after 24 hours', () => {
  const app = display();
  for (const [ms, expected] of [[0,'00:00.00'],[3599999,'59:59.99'],[3600000,'01:00:00.00'],[3661230,'01:01:01.23'],[90000000,'25:00:00.00']]) {
    assert.equal(app.run(`formatTime(${ms})`), expected);
  }
});


test('daily plan pie groups filled hourly cells for the selected date', () => {
  const app = display();
  const pie = app.select('#task-pie');
  const legend = app.select('#plan-chart-legend');
  assert.equal(pie.hidden, true);

  app.run(`plans = {
    '2026-01-05': {6:'Writing <draft>', 7:'writing <draft>', 8:'Email', 9:'  '},
    '2026-01-06': {6:'Review'}
  };
  planDate.value = '2026-01-05';
  renderPlanner();`);
  assert.equal(pie.hidden, false);
  assert.match(pie.style.background, /^conic-gradient/);
  assert.match(pie.innerHTML, /title="Writing &lt;draft&gt;">Writing &lt;draft&gt;/);
  assert.match(pie.innerHTML, /title="Email">Email/);
  assert.match(legend.innerHTML, /Writing &lt;draft&gt;.*2h.*67%/);
  assert.match(legend.innerHTML, /Email.*1h.*33%/);
  assert.doesNotMatch(legend.innerHTML, /Review/);

  app.run("delete plans['2026-01-05'][8]; renderPlanner()");
  assert.match(legend.innerHTML, /2h.*100%/);
  assert.match(pie.style.background, /^#[0-9a-f]{6}$/);
  assert.match(pie.innerHTML, /left:50%;top:50%/);

  app.run("planDate.value = '2026-01-06'; renderPlanner()");
  assert.match(legend.innerHTML, /Review.*1h.*100%/);
  app.run("planDate.value = '2026-01-07'; renderPlanner()");
  assert.equal(pie.hidden, true);
  assert.equal(legend.hidden, true);
  assert.equal(app.select('#plan-chart-empty').hidden, false);
});


test('weekly plan chart totals Monday through Sunday and follows the selected date', () => {
  const app = display();
  app.run(`plans = {
    '2025-12-28': {6:'Outside'},
    '2025-12-29': {6:'Study <topic>', 7:'  '},
    '2026-01-01': {6:' study <topic> ', 7:'Email'},
    '2026-01-04': {6:'Email'},
    '2026-01-05': {6:'Next week'}
  }; planDate.value = '2026-01-04'; renderPlanner();`);
  const legend = app.select('#week-chart-legend');
  assert.match(legend.innerHTML, /Study &lt;topic&gt;.*2h.*50%/);
  assert.match(legend.innerHTML, /Email.*2h.*50%/);
  assert.doesNotMatch(legend.innerHTML, /Outside|Next week/);
  assert.match(app.select('#week-chart-range').textContent, /2025-12-29 – 2026-01-04/);
  assert.match(app.select('#plan-chart-legend').innerHTML, /Email.*1h.*100%/);
  app.run("plans['2026-01-01'][8] = 'Email'; renderPlanner()");
  assert.match(legend.innerHTML, /Email.*3h.*60%/);
  app.run("planDate.value = '2026-01-05'; renderPlanner()");
  assert.match(legend.innerHTML, /Next week.*1h.*100%/);
  app.run("planDate.value = '2026-02-01'; renderPlanner()");
  assert.equal(app.select('#week-task-pie').hidden, true);
  assert.equal(legend.hidden, true);
  assert.equal(app.select('#week-chart-empty').hidden, false);
  app.run("planDate.value = ''; renderPlanner()");
  assert.match(app.select('#week-chart-range').textContent, /Select a date/);
});
