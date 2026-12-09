// Training history and the Statistics screen (Settings -> Data -> Statistics).
// Only training time is kept: seconds per day, { "2026-12-06": 1830, ... } in nova3_history.
// Weeks start on Monday. "Reset statistics" and "Factory reset" clear the history.
import { KEYS } from './constants.js';

const KEEP_DAYS = 400;     // older days are dropped (the screen looks back at most ~12 weeks / 2 months)
const DAY_MS = 86400000;

function dayKey(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
function mondayOf(d) { const s = startOfDay(d); return addDays(s, -((s.getDay() + 6) % 7)); }

function loadHistory() {
    try {
        const h = JSON.parse(localStorage.getItem(KEYS.history));
        return (h && typeof h === 'object' && !Array.isArray(h)) ? h : {};
    } catch (e) { return {}; }
}

// Called by the runner whenever running drill time is booked (pause, stop, end of drill)
export function addTrainingSeconds(seconds, when = new Date()) {
    if (!(seconds > 0)) return;
    const h = loadHistory();
    const key = dayKey(when);
    h[key] = Math.round(((h[key] || 0) + seconds) * 10) / 10;
    const oldest = dayKey(addDays(startOfDay(when), -KEEP_DAYS));
    Object.keys(h).forEach(k => { if (k < oldest) delete h[k]; });
    try { localStorage.setItem(KEYS.history, JSON.stringify(h)); } catch (e) { /* storage full: not recorded */ }
}

export function clearHistory() {
    try { localStorage.removeItem(KEYS.history); } catch (e) { /* ignore */ }
}

// Seconds and training days between two dates (from inclusive, to exclusive)
function range(h, from, to) {
    let seconds = 0, days = 0;
    for (let d = from; d < to; d = addDays(d, 1)) {
        const s = h[dayKey(d)] || 0;
        seconds += s;
        if (s >= 1) days++;
    }
    return { seconds, days };
}

// 2 h 15 / 45 min / 0 min
function fmt(seconds) {
    const m = Math.round(seconds / 60);
    if (m < 60) return `${m} min`;
    return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}
const daysText = (n) => n === 0 ? 'No training' : (n === 1 ? '1 training day' : `${n} training days`);

let chartMode = 'days';

function renderTiles(h, today) {
    const monday = mondayOf(today);
    const tomorrow = addDays(today, 1);
    const thisWeek = range(h, monday, tomorrow);
    const lastWeek = range(h, addDays(monday, -7), monday);
    const month1 = new Date(today.getFullYear(), today.getMonth(), 1);
    const thisMonth = range(h, month1, tomorrow);
    const lastMonth = range(h, new Date(today.getFullYear(), today.getMonth() - 1, 1), month1);

    const set = (id, val, sub, cls = '') => {
        document.getElementById(id + '-val').textContent = val;
        const s = document.getElementById(id + '-sub');
        s.textContent = sub;
        s.className = 'stat-sub' + (cls ? ' ' + cls : '');
    };

    const diff = Math.round(thisWeek.seconds / 60) - Math.round(lastWeek.seconds / 60);
    let cmp = 'Same as last week', cls = '';
    if (thisWeek.seconds === 0 && lastWeek.seconds === 0) cmp = 'No training yet';
    else if (diff > 0) { cmp = `▲ ${fmt(diff * 60)} vs last week`; cls = 'up'; }
    else if (diff < 0) { cmp = `▼ ${fmt(-diff * 60)} vs last week`; cls = 'down'; }

    set('st-week', fmt(thisWeek.seconds), cmp, cls);
    set('st-lastweek', fmt(lastWeek.seconds), daysText(lastWeek.days));
    set('st-month', fmt(thisMonth.seconds), daysText(thisMonth.days));
    set('st-lastmonth', fmt(lastMonth.seconds), daysText(lastMonth.days));
}

function renderChart(h, today) {
    const box = document.getElementById('st-chart');
    const note = document.getElementById('st-chart-note');
    document.querySelectorAll('#st-tabs button').forEach(b => b.classList.toggle('active', b.dataset.mode === chartMode));

    const bars = [];   // { minutes, label }
    if (chartMode === 'days') {
        const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        for (let i = 6; i >= 0; i--) {
            const d = addDays(today, -i);
            bars.push({ minutes: Math.round((h[dayKey(d)] || 0) / 60), label: names[d.getDay()] });
        }
    } else {
        const monday = mondayOf(today);
        for (let i = 11; i >= 0; i--) {
            const from = addDays(monday, -7 * i);
            bars.push({ minutes: Math.round(range(h, from, addDays(from, 7)).seconds / 60), label: '' });
        }
    }

    box.innerHTML = '';
    box.classList.toggle('weeks', chartMode === 'weeks');
    const empty = Object.keys(h).length === 0;
    if (empty) {
        box.innerHTML = '<div class="stat-empty">No training recorded yet.<br>Training time is recorded from now on.</div>';
    } else {
        const max = Math.max(1, ...bars.map(b => b.minutes));
        bars.forEach((b, i) => {
            const col = document.createElement('div');
            col.className = 'stat-col' + (i === bars.length - 1 ? ' now' : '');
            const val = document.createElement('div');
            val.className = 'stat-col-val';
            val.textContent = b.minutes > 0 ? b.minutes : '';
            const bar = document.createElement('div');
            bar.className = 'stat-bar' + (b.minutes > 0 ? '' : ' zero');
            bar.style.height = b.minutes > 0 ? Math.max(4, Math.round(130 * b.minutes / max)) + 'px' : '3px';
            col.append(val, bar);
            if (b.label) {
                const lbl = document.createElement('div');
                lbl.className = 'stat-col-lbl';
                lbl.textContent = b.label;
                col.append(lbl);
            }
            box.appendChild(col);
        });
    }

    if (chartMode === 'days') {
        const n = bars.filter(b => b.minutes > 0).length;
        note.textContent = `Minutes per day · today highlighted · ${daysText(n).replace('No training', '0 training days')}`;
    } else {
        note.textContent = 'Minutes per week, oldest left · this week highlighted';
    }
}

export function renderStats() {
    const h = loadHistory();
    const today = startOfDay(new Date());
    renderTiles(h, today);
    renderChart(h, today);
}

window.setStatsChart = (mode) => { chartMode = mode === 'weeks' ? 'weeks' : 'days'; renderStats(); };
