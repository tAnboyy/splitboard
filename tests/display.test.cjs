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

test('daily pie reflects tracked time and stays out of weekly and empty views', () => {
  const app = display();
  const start = Date.parse('2026-01-05T15:00:00Z');
  const hour = 3600000;
  const pie = app.select('#task-pie');
  const legend = app.select('#dashboard-breakdown');
  assert.equal(pie.hidden, true);

  app.run(`history = [
    { timerId: 'writing', name: 'Writing <draft>', start: ${start}, end: ${start + 2 * hour} },
    { timerId: 'email', name: 'Email', start: ${start + 2 * hour}, end: ${start + 3 * hour} }
  ]`);
  app.tick(start + 3 * hour);
  assert.equal(pie.hidden, false);
  assert.match(pie.style.background, /^conic-gradient\(.*66\.66.*100%\)$/);
  assert.match(legend.innerHTML, /Writing &lt;draft&gt;.*02:00:00.*67%/);
  assert.match(legend.innerHTML, /Email.*01:00:00.*33%/);

  app.run("history.pop(); renderDashboard(true)");
  assert.match(legend.innerHTML, /100%/);
  assert.match(pie.style.background, /^#[0-9a-f]{6}$/);

  app.run("dashboardView = 'week'; renderDashboard(true)");
  assert.equal(pie.hidden, true);
  assert.match(legend.innerHTML, /breakdown-track/);
});
