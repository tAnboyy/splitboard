let plans = {};
let taskCategories = [];
let timers = [];
let oneAtATime = false;
let history = [];
let savedSessions = [];
let selectedSessionId = null;
let undatedElapsed = 0;
let dashboardView = 'day';
let dashboardAnchor = null;
let version = -1;
let clockOffset = 0;
let pending = 0;
let connected = false;
let queue = Promise.resolve();
const grid = document.querySelector('#timer-grid');
const status = document.querySelector('#sync-status');
function currentElapsed(timer) {
  return timer.elapsed + (timer.running ? Math.max(0, Date.now() + clockOffset - timer.startedAt) : 0);
}
function connection(ok, message) {
  connected = ok;
  renderDashboard(true);
  document.querySelectorAll('.planner input:not(#plan-date), .planner button').forEach(el => { el.disabled = !ok; });
  document.querySelector('#plan-status').textContent = ok ? (pending > 1 ? 'Saving…' : 'Saved · synced') : 'Offline · editing unavailable';
  status.textContent = message || (ok ? 'Synced across devices' : 'Reconnecting… Controls unavailable');
  document.querySelectorAll('.control-bar button:not(#export-data), #one-at-a-time, .timer-card button, .timer-card input').forEach(el => {
    el.disabled = !ok || (el.classList.contains('lap') && !timers.find(t => t.id === el.closest('.timer-card').dataset.id)?.running);
  });
}
function accept(data, started) {
  clockOffset = data.serverTime - (started + Date.now()) / 2;
  if (data.version > version) {
    plans = data.plans || {}; taskCategories = data.taskCategories || [];
    renderPlanner();
    timers = data.timers; oneAtATime = data.oneAtATime; version = data.version;
    history = data.history || [];
    if ((data.savedSessions || []).length > savedSessions.length) selectedSessionId = data.savedSessions[data.savedSessions.length - 1].id;
    savedSessions = data.savedSessions || [];
    undatedElapsed = data.undatedElapsed ?? timers.reduce((sum, timer) => sum + timer.elapsed, 0);
    render();
  }
  connection(true);
}
async function refresh() {
  if (pending) return;
  const started = Date.now();
  try {
    const response = await fetch('/api/session', { cache: 'no-store' });
    if (!response.ok) throw Error();
    const data = await response.json();
    if (!pending) accept(data, started);
  } catch { if (!pending) connection(false); }
}
function dispatch(command) {
  if (!connected) return;
  pending++;
  queue = queue.then(async () => {
    const started = Date.now();
    try {
      const response = await fetch('/api/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command) });
      if (!response.ok) throw Error();
      accept(await response.json(), started);
    } catch { connection(false, 'Change could not be confirmed. Reconnecting… Check before retrying.'); }
    finally { pending--; }
  });
}
function dashboardTime(ms) {
  const seconds = Math.floor(ms / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(value => String(value).padStart(2, '0')).join(':');
}
let dashboardSignature = '';
let dashboardSecond = -1;
function renderDashboard(force = false) {
  const now = Date.now() + clockOffset;
  const second = Math.floor(now / 1000);
  if (!force && second === dashboardSecond) return;
  dashboardSecond = second;
  const summary = SplitboardReporting.summarize({timers, history, undatedElapsed}, now, dashboardView, dashboardAnchor ?? now);
  // Update dashboard once per displayed second, without rebuilding its contents every frame.
  const signature = JSON.stringify([dashboardView, summary.days.map(day => [day.key, Math.floor(day.time / 1000)]), summary.rows.map(row => [row.id,timers.find(timer => timer.id === row.id)?.name || row.name,Math.floor(row.time/1000)]), summary.active, undatedElapsed, connected]);
  if (signature === dashboardSignature) return;
  dashboardSignature = signature;
  document.querySelector('#dashboard-total').textContent = dashboardTime(summary.total);
  document.querySelector('#dashboard-active').textContent = `${summary.active} stopwatch${summary.active === 1 ? '' : 's'} running`;
  for (const view of ['day','week']) document.querySelector('#view-' + view).setAttribute('aria-pressed', String(view === dashboardView));
  const dateLabel = key => new Intl.DateTimeFormat('en-US', { timeZone: SplitboardReporting.zone, month:'short', day:'numeric', year:'numeric' }).format(new Date(SplitboardReporting.midnight(key)));
  document.querySelector('#period-label').textContent = dashboardView === 'day' ? dateLabel(summary.days[0].key) : `${dateLabel(summary.days[0].key)} – ${dateLabel(summary.days[6].key)}`;
  document.querySelector('#current-period').textContent = dashboardView === 'day' ? 'Today' : 'This week';
  const chart = document.querySelector('#week-chart');
  chart.hidden = dashboardView !== 'week';
  const max = Math.max(1, ...summary.days.map(day => day.time));
  chart.innerHTML = dashboardView === 'week' ? summary.days.map(day => {
    const label = new Intl.DateTimeFormat('en-US',{timeZone: SplitboardReporting.zone,weekday:'short'}).format(new Date(day.start));
    return `<div class="day-column"><span class="day-value">${dashboardTime(day.time)}</span><div class="day-track"><span style="height:${day.time / max * 100}%"></span></div><span>${label}</span></div>`;
  }).join('') : '';
  const maximum = Math.max(1, ...summary.rows.map(row => row.time));
  document.querySelector('#dashboard-breakdown').innerHTML = summary.rows.length ? summary.rows.map(row => `<div class="breakdown-row"><div><span>${escapeHtml(timers.find(timer => timer.id === row.id)?.name || row.name || 'Untitled stopwatch')}</span><strong>${dashboardTime(row.time)}</strong></div><div class="breakdown-track"><span style="width:${row.time / maximum * 100}%"></span></div></div>`).join('') : '<p class="dashboard-empty">No time logged in this period. Start a stopwatch below to begin.</p>';
  const undated = document.querySelector('#undated-time');
  undated.hidden = !summary.undated;
  undated.textContent = `${dashboardTime(summary.undated)} from earlier stopwatch use has no date history and is excluded from day and week totals.`;
}

function formatTime(ms) {
  const centiseconds = Math.floor(ms / 10) % 100;
  const seconds = Math.floor(ms / 1000) % 60;
  const totalMinutes = Math.floor(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const time = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(centiseconds).padStart(2, "0")}`;
  return hours ? `${String(hours).padStart(2, "0")}:${time}` : time;
}

function render() {
  const focused = document.activeElement;
  const cardId = focused?.closest?.('.timer-card')?.dataset.id;
  const lapId = focused?.closest?.('.lap-row')?.dataset.lap;
  const fieldClass = focused?.matches?.('.name-input') ? '.name-input' : focused?.matches?.('.note-input') ? '.note-input' : null;
  const selection = fieldClass ? [focused.selectionStart, focused.selectionEnd] : null;
  const draft = fieldClass ? focused.value : null;
  renderDashboard(true);
  renderSavedSessions();
  document.querySelector("#timer-count").textContent = timers.length;
  grid.innerHTML = "";
  if (!timers.length) {
    grid.innerHTML = `<div class="empty-state">No stopwatches yet. Add one to start tracking.</div>`;
    return;
  }
  timers.forEach((timer) => {
    const card = document.createElement("article");
    card.className = `timer-card${timer.running ? " is-running" : ""}`;
    card.dataset.id = timer.id;
    card.innerHTML = `
      <div class="timer-head">
        <input class="name-input" value="${escapeHtml(timer.name)}" aria-label="Stopwatch name" />
        <button class="remove-button" title="Remove stopwatch" aria-label="Remove stopwatch">×</button>
      </div>
      <div class="time">${formatTime(currentElapsed(timer))}</div>
      <div class="timer-buttons">
        <button class="small-button start">${timer.running ? "Stop" : "Start"}</button>
        <button class="small-button lap" ${timer.running ? "" : "disabled"}>Lap</button>
        <button class="small-button reset">Reset</button>
      </div>
      ${timer.laps.length ? `<div class="laps"><div class="laps-title">Lap notes</div>${timer.laps.map((lap, index) => `
        <div class="lap-row" data-lap="${escapeHtml(lap.id)}">
          <span class="lap-index">Lap ${index + 1}</span>
          <span class="lap-time">${formatTime(lap.time)}</span>
          <input class="note-input" value="${escapeHtml(lap.note || "")}" placeholder="Add a note..." aria-label="Note for lap ${index + 1}" />
          <button class="delete-lap" title="Delete lap" aria-label="Delete lap">×</button>
        </div>`).join("")}</div>` : ""}`;
    grid.appendChild(card);
  });
  document.querySelector('#one-at-a-time').checked = oneAtATime;
  if (cardId && fieldClass) {
    const card = Array.from(grid.children).find(el => el.dataset.id === cardId);
    const parent = lapId ? Array.from(card?.querySelectorAll('.lap-row') || []).find(el => el.dataset.lap === lapId) : card;
    const input = parent?.querySelector(fieldClass);
    if (input) { input.value = draft; input.focus({ preventScroll: true }); input.setSelectionRange(...selection); }
  }
}

function renderSavedSessions() {
  const select = document.querySelector('#saved-session');
  const list = document.querySelector('#saved-session-list');
  const sessions = [...savedSessions].reverse();
  if (!sessions.some(session => session.id === selectedSessionId)) selectedSessionId = sessions[0]?.id || null;
  const dateLabel = timestamp => new Intl.DateTimeFormat('en-US', { timeZone: SplitboardReporting.zone, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(new Date(timestamp));
  select.innerHTML = sessions.length ? sessions.map(session => `<option value="${escapeHtml(session.id)}">${dateLabel(session.savedAt)} ET</option>`).join('') : '<option>No saved sessions yet</option>';
  select.disabled = !sessions.length;
  if (selectedSessionId) select.value = selectedSessionId;
  const session = sessions.find(item => item.id === selectedSessionId);
  if (!session) { list.innerHTML = '<p class="dashboard-empty">Click Reset all to save your stopwatch times, laps, and notes here before starting fresh.</p>'; return; }
  const maximum = Math.max(1, ...session.timers.map(timer => timer.elapsed));
  const open = new Set(Array.from(list.querySelectorAll?.('details[open]') || []).map(el => el.dataset.id));
  list.innerHTML = session.timers.map(timer => `<details class="saved-timer" data-id="${escapeHtml(timer.id)}" ${open.has(timer.id) ? 'open' : ''}>
    <summary><div class="breakdown-row"><div><span>${escapeHtml(timer.name || 'Untitled stopwatch')}</span><strong>${dashboardTime(timer.elapsed)}</strong></div><div class="breakdown-track"><span style="width:${timer.elapsed / maximum * 100}%"></span></div></div><span class="saved-lap-hint">${timer.laps.length} lap${timer.laps.length === 1 ? '' : 's'} · View notes</span></summary>
    <p class="saved-state">${timer.running ? 'Was running when saved' : 'Was stopped when saved'}</p>
    ${timer.laps.length ? `<ol class="saved-laps">${timer.laps.map(lap => `<li><span>${formatTime(lap.time)}</span><p>${escapeHtml(lap.note || 'No note')}</p></li>`).join('')}</ol>` : '<p class="saved-state">No laps recorded.</p>'}
    </details>`).join('');
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]);
}

grid.addEventListener('click', event => {
  const card = event.target.closest('.timer-card');
  const button = event.target.closest('button');
  if (!card || !button || button.disabled) return;
  const id = card.dataset.id;
  const timer = timers.find(t => t.id === id);
  if (!timer) return;
  if (button.matches('.start')) dispatch({ type: timer.running ? 'stop' : 'start', id });
  if (button.matches('.reset')) dispatch({ type: 'reset', id });
  if (button.matches('.remove-button')) dispatch({ type: 'remove', id });
  if (button.matches('.lap')) dispatch({ type: 'lap', id, lapId: crypto.randomUUID() });
  if (button.matches('.delete-lap')) dispatch({ type: 'delete-lap', id, lapId: button.closest('.lap-row').dataset.lap });
});
grid.addEventListener('input', event => {
  const card = event.target.closest('.timer-card');
  if (!card) return;
  if (event.target.matches('.name-input')) dispatch({ type: 'name', id: card.dataset.id, value: event.target.value });
  if (event.target.matches('.note-input')) dispatch({ type: 'note', id: card.dataset.id, lapId: event.target.closest('.lap-row').dataset.lap, value: event.target.value });
});
for (const type of ['start-all', 'stop-all']) document.getElementById(type).addEventListener('click', () => dispatch({ type }));
document.querySelector('#reset-all').addEventListener('click', () => dispatch({ type: 'reset-all', snapshotId: crypto.randomUUID() }));
document.querySelector('#saved-session').addEventListener('change', event => { selectedSessionId = event.target.value; renderSavedSessions(); });
document.querySelector('#add-timer').addEventListener('click', () => dispatch({ type: 'add', timerId: crypto.randomUUID() }));
document.querySelector('#one-at-a-time').addEventListener('change', event => dispatch({ type: 'exclusive', value: event.target.checked }));
document.querySelector("#export-data").addEventListener("click", () => {
  const data = timers.map((timer) => ({ name: timer.name, time: formatTime(currentElapsed(timer)), laps: timer.laps.map((lap, i) => ({ lap: i + 1, time: formatTime(lap.time), note: lap.note })) }));
  const blob = new Blob([JSON.stringify({ timers: data, history, savedSessions, timezone: SplitboardReporting.zone }, null, 2)], { type: "application/json" });
  const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = "splitboard-session.json"; link.click(); URL.revokeObjectURL(link.href);
});
document.querySelector("#theme-toggle").addEventListener("click", () => document.body.classList.toggle("light-mode"));

setInterval(() => {
  renderDashboard();
  document.querySelectorAll(".timer-card").forEach((card) => {
    const timer = timers.find(timer => timer.id === card.dataset.id);
    const time = card.querySelector(".time");
    if (timer && time) time.textContent = formatTime(currentElapsed(timer));
  });
}, 50);

for (const view of ['day', 'week']) document.querySelector('#view-' + view).addEventListener('click', () => {
  dashboardView = view; renderDashboard(true);
});
for (const [id, direction] of [['previous-period', -1], ['next-period', 1]]) document.querySelector('#' + id).addEventListener('click', () => {
  const key = SplitboardReporting.dateKey(dashboardAnchor ?? Date.now() + clockOffset);
  dashboardAnchor = SplitboardReporting.midnight(SplitboardReporting.shift(key, direction * (dashboardView === 'week' ? 7 : 1))) + 12 * 3600000;
  renderDashboard(true);
});
document.querySelector('#current-period').addEventListener('click', () => { dashboardAnchor = null; renderDashboard(true); });
render();
connection(false, "Connecting to shared session…");
refresh();
setInterval(refresh, 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
window.addEventListener("online", refresh);

const planDate = document.querySelector('#plan-date');
planDate.value = SplitboardReporting.dateKey(Date.now());
const hourLabel = hour => `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`;
for (let hour = 6; hour < 24; hour++) {
  const heading = document.createElement('th');
  heading.scope = 'col'; heading.textContent = hourLabel(hour);
  heading.title = `${hourLabel(hour)}–${hour === 23 ? '12am' : hourLabel(hour + 1)}`;
  document.querySelector('#plan-times').append(heading);
  const cell = document.createElement('td');
  const input = document.createElement('input');
  input.dataset.hour = hour; input.maxLength = 200; input.setAttribute('list', 'task-categories');
  input.setAttribute('aria-label', `Task from ${hourLabel(hour)} to ${hour === 23 ? '12am' : hourLabel(hour + 1)}`);
  input.placeholder = 'Add task'; input.disabled = true;
  input.addEventListener('input', () => { input.title = input.value; });
  input.addEventListener('change', () => {
    document.querySelector('#plan-status').textContent = 'Saving…';
    dispatch({type: 'plan-task', date: planDate.value, hour, value: input.value});
  });
  cell.append(input); document.querySelector('#plan-tasks').append(cell);
}
function renderPlanChart(day, prefix = 'plan') {
  const tasks = new Map();
  for (const entry of Object.values(day)) {
    const name = entry.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    const task = tasks.get(key);
    if (task) task.hours++;
    else tasks.set(key, {name, hours: 1});
  }

  const slices = [...tasks.values()].sort((a, b) => b.hours - a.hours || a.name.localeCompare(b.name));
  const total = slices.reduce((sum, task) => sum + task.hours, 0);
  const pie = document.querySelector(prefix === 'plan' ? '#task-pie' : '#week-task-pie');
  const legend = document.querySelector(`#${prefix}-chart-legend`);
  const empty = document.querySelector(`#${prefix}-chart-empty`);
  pie.hidden = total === 0;
  legend.hidden = total === 0;
  empty.hidden = total > 0;

  const palette = ['#58d69c', '#75b9ff', '#f7b969', '#be9dff', '#ff8796', '#62d6dc', '#e4d477', '#f1a1da'];
  const stops = [];
  const labels = [];
  let elapsed = 0;
  legend.innerHTML = slices.map(({name, hours}, index) => {
    const color = palette[index % palette.length];
    const start = elapsed / total;
    const fraction = hours / total;
    elapsed += hours;
    stops.push(`${color} ${start * 100}% ${elapsed / total * 100}%`);

    const angle = (start + fraction / 2) * 2 * Math.PI - Math.PI / 2;
    const radius = slices.length === 1 ? 0 : fraction < 0.12 ? 38 : 29;
    const x = 50 + radius * Math.cos(angle);
    const y = 50 + radius * Math.sin(angle);
    const width = slices.length === 1 ? 78 : Math.min(38, radius * Math.sin(Math.PI * fraction) * 2, 2 * Math.min(x, 100 - x) - 4);
    const task = escapeHtml(name);
    labels.push(`<span class="task-pie-label" style="left:${x}%;top:${y}%;max-width:${width}%" title="${task}">${task}</span>`);

    const share = Math.round(fraction * 100);
    return `<div class="task-legend-row"><span class="task-swatch" style="background:${color}" aria-hidden="true"></span><span class="task-name">${task}</span><strong>${hours}h</strong><span class="task-share">${share}%</span></div>`;
  }).join('');
  pie.innerHTML = labels.join('');
  pie.style.background = total === 0 ? '' : slices.length === 1 ? palette[0] : `conic-gradient(${stops.join(', ')})`;
}

function renderPlanner() {
  const day = plans[planDate.value] || {};
  renderPlanChart(day);
  const selected = planDate.value;
  if (selected && !Number.isNaN(Date.parse(selected + 'T12:00:00Z'))) {
    const weekday = new Date(selected + 'T12:00:00Z').getUTCDay();
    const first = SplitboardReporting.shift(selected, -((weekday + 6) % 7));
    const last = SplitboardReporting.shift(first, 6);
    const entries = Array.from({length: 7}, (_, index) =>
      Object.values(plans[SplitboardReporting.shift(first, index)] || {})
    ).flat();
    renderPlanChart(entries, 'week');
    document.querySelector('#week-chart-range').textContent = `${first} – ${last} · Monday–Sunday`;
  } else {
    renderPlanChart([], 'week');
    document.querySelector('#week-chart-range').textContent = 'Select a date to choose a week.';
  }
  document.querySelectorAll('#plan-tasks input').forEach(input => {
    if (document.activeElement !== input) input.value = day[input.dataset.hour] || '';
    input.title = input.value;
  });
  document.querySelector('#task-categories').replaceChildren(...taskCategories.map(value => {
    const option = document.createElement('option'); option.value = value; return option;
  }));
  const list = document.querySelector('#category-list');
  list.replaceChildren(...taskCategories.map(value => {
    const chip = document.createElement('span'); chip.className = 'category-chip'; chip.textContent = value;
    const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '×';
    remove.setAttribute('aria-label', `Remove category ${value}`);
    remove.addEventListener('click', () => dispatch({type: 'category-remove', value}));
    chip.append(remove); return chip;
  }));
}
planDate.addEventListener('change', renderPlanner);
renderPlanner();
document.querySelector('#category-form').addEventListener('submit', event => {
  event.preventDefault();
  const input = document.querySelector('#category-name');
  if (!input.value.trim()) return;
  dispatch({type: 'category-add', value: input.value}); input.value = '';
});
