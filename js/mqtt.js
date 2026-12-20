// MQTT (experimental), off by default. Nova connects to a MQTT broker over a WebSocket (wss://).
// Remote control: Nova listens to one topic. A message whose text equals one of the action texts
//   pauses, resumes, stops or toggles the drill. Zigbee2MQTT style JSON like {"action":"single"} works too.
// Session report: when the robot is disconnected, Nova sends {"balls", "training_s", "start"} to a topic.
//   Unsent reports (broker not reachable) are kept, up to the 10 latest, and sent with the next connection.
// Small built-in MQTT 3.1.1 client: connect, subscribe (QoS 0), publish (QoS 1), keep-alive. No library needed.
import { KEYS } from './constants.js';
import { remoteButton, remotePause, remoteResume, remoteStop } from './runner.js';
import { showToast, log } from './utils.js';
import { appStats } from './state.js';
import { bleState } from './bluetooth.js';

const DEFAULTS = {
    on: false, url: '', user: '', pass: '', topic: 'nova/remote',
    pause: 'pause', resume: 'resume', stop: 'stop', toggle: 'toggle',
    remote: true,                  // 3.3.0 had only the remote: keep it on for those users
    report: false, reportTopic: 'nova/session'
};
const MAX_REPORTS = 10;            // unsent reports kept
const ACK_MS = 8000;               // wait this long for the broker to confirm a report
const KEEPALIVE = 60;          // seconds, sent to the broker
const PING_MS = 30000;
const RETRY_MS = 5000;

let cfg = { ...DEFAULTS };
try { cfg = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEYS.mqtt) || '{}') }; } catch (e) { /* defaults */ }

let ws = null, pingTimer = null, retryTimer = null, buf = new Uint8Array(0);
let status = { state: 'off', text: '', sub: '' };   // off | connecting | connected | error
let lastMsg = '';
let nextId = 1;
const pending = new Map();      // packet id -> { ok, fail, timer }
let flushing = false;

function save() { try { localStorage.setItem(KEYS.mqtt, JSON.stringify(cfg)); } catch (e) { /* not saved */ } }
function dbg(msg) { log('MQTT: ' + msg); }

// --- MQTT packets ---
const enc = new TextEncoder(), dec = new TextDecoder();
function str(s) { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; }
function packet(type, body) {
    const len = []; let n = body.length;
    do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 128; len.push(d); } while (n > 0);
    return new Uint8Array([type, ...len, ...body]);
}
function send(bytes) { if (ws && ws.readyState === 1) ws.send(bytes); }

function sendConnect() {
    let flags = 0x02;                              // clean session
    const payload = str('nova-' + Math.random().toString(36).slice(2, 10));
    if (cfg.user) { flags |= 0x80; payload.push(...str(cfg.user)); }
    if (cfg.user && cfg.pass) { flags |= 0x40; payload.push(...str(cfg.pass)); }
    send(packet(0x10, [...str('MQTT'), 4, flags, KEEPALIVE >> 8, KEEPALIVE & 255, ...payload]));
}
function sendSubscribe() { send(packet(0x82, [0, 1, ...str(cfg.topic.trim()), 0])); }

// Publish with QoS 1: resolves when the broker confirms (PUBACK)
function publish(topic, text) {
    return new Promise((ok, fail) => {
        if (!ws || ws.readyState !== 1 || status.state !== 'connected') { fail(new Error('not connected')); return; }
        const id = nextId; nextId = nextId >= 65535 ? 1 : nextId + 1;
        const timer = setTimeout(() => { pending.delete(id); fail(new Error('no answer')); }, ACK_MS);
        pending.set(id, { ok, fail, timer });
        send(packet(0x32, [...str(topic), id >> 8, id & 255, ...enc.encode(text)]));
    });
}

const CONNACK_ERR = { 1: 'protocol version refused', 2: 'client id refused', 3: 'broker unavailable',
    4: 'wrong username or password', 5: 'not allowed (login needed?)' };

function onData(ev) {
    const chunk = new Uint8Array(ev.data);
    const all = new Uint8Array(buf.length + chunk.length); all.set(buf); all.set(chunk, buf.length); buf = all;
    for (;;) {                                     // one WebSocket frame may hold several MQTT packets, or a part of one
        if (buf.length < 2) return;
        let len = 0, mult = 1, i = 1, b;
        do { if (i >= buf.length) return; b = buf[i++]; len += (b & 127) * mult; mult *= 128; } while (b & 128);
        if (buf.length < i + len) return;
        handle(buf[0], buf.subarray(i, i + len));
        buf = buf.slice(i + len);
    }
}

function handle(head, body) {
    const type = head >> 4;
    if (type === 2) {                              // CONNACK
        if (body[1] !== 0) { fail('Broker refused: ' + (CONNACK_ERR[body[1]] || 'code ' + body[1]) + '.'); return; }
        clearInterval(pingTimer); pingTimer = setInterval(() => send(new Uint8Array([0xc0, 0])), PING_MS);
        if (cfg.remote) { dbg('connected, subscribing to ' + cfg.topic); sendSubscribe(); }
        else { dbg('connected'); ready(); }
    } else if (type === 9) {                       // SUBACK
        if (body[2] === 0x80) { fail('Broker refused the topic.'); return; }
        ready();
    } else if (type === 4) {                       // PUBACK
        const id = (body[0] << 8) | body[1], p = pending.get(id);
        if (p) { clearTimeout(p.timer); pending.delete(id); p.ok(); }
    } else if (type === 3) {                       // PUBLISH
        const qos = (head >> 1) & 3, retained = head & 1;
        const tl = (body[0] << 8) | body[1];
        let p = 2 + tl;
        if (qos > 0) { send(new Uint8Array([0x40, 2, body[p], body[p + 1]])); p += 2; }   // PUBACK
        const text = dec.decode(body.subarray(p));
        if (retained) { dbg('old (retained) message ignored: ' + text); return; }
        onMessage(text);
    }
}

// --- What a message does ---
function actionOf(text) {
    let t = text.trim();
    if (t.startsWith('{')) { try { const j = JSON.parse(t); if (j && j.action != null) t = String(j.action); } catch (e) { /* plain text */ } }
    t = t.trim().toLowerCase();
    if (!t) return null;
    for (const a of ['pause', 'resume', 'stop', 'toggle']) {
        if ((cfg[a] || '').trim().toLowerCase() === t) return a;
    }
    return null;
}

function onMessage(text) {
    const a = actionOf(text);
    let done = '';
    if (a === 'pause' && remotePause()) done = 'Paused';
    else if (a === 'resume' && remoteResume()) done = 'Resumed';
    else if (a === 'stop' && remoteStop()) done = 'Stopped';
    else if (a === 'toggle') {
        const r = remoteButton();
        done = r === 'paused' ? 'Paused' : r === 'resumed' ? 'Resumed' : r === 'skipped' ? 'Countdown skipped' : '';
    }
    if (done) showToast(done + ' by MQTT');
    const time = new Date().toLocaleTimeString();
    const shown = text.length > 30 ? text.slice(0, 30) + '…' : text;
    lastMsg = 'Last message: ' + shown + ' at ' + time + (a ? (done ? '' : ' (nothing to do)') : ' (no action)');
    dbg('message "' + text + '" -> ' + (a || 'no action') + (done ? ', ' + done : ''));
    setStatus('connected', 'Connected', idleText());
}

// --- Connection ---
export function urlProblem(url) {
    const u = (url || '').trim();
    if (!u) return 'Enter the broker address, for example wss://test.mosquitto.org:8081';
    if (/^ws:\/\//i.test(u) && location.protocol === 'https:') return 'Use wss:// here. Plain ws:// is blocked by the browser on this https page.';
    if (!/^wss?:\/\/[^\s/]+/i.test(u)) return 'The address has to start with wss://';
    return '';
}

function idleText() {
    return lastMsg || (cfg.remote ? 'Listening to ' + cfg.topic : 'Ready to send session reports');
}
function ready() {
    setStatus('connected', 'Connected', idleText());
    flushReports();
}

function setStatus(state, text, sub) { status = { state, text, sub }; updateMqttUI(); }
function fail(msg) { dbg(msg); close(); setStatus('error', 'Cannot connect', msg + ' Trying again every 5 seconds.'); retry(); }
function retry() { clearTimeout(retryTimer); if (cfg.on) retryTimer = setTimeout(connect, RETRY_MS); }

function close() {
    clearInterval(pingTimer); pingTimer = null;
    for (const [id, p] of pending) { clearTimeout(p.timer); p.fail(new Error('connection closed')); pending.delete(id); }
    if (ws) {
        ws.onopen = ws.onclose = ws.onerror = ws.onmessage = null;
        try { if (ws.readyState === 1) ws.send(new Uint8Array([0xe0, 0])); ws.close(); } catch (e) { /* closed */ }
        ws = null;
    }
    buf = new Uint8Array(0);
}

function connect() {
    close(); clearTimeout(retryTimer);
    if (!cfg.on || (!cfg.remote && !cfg.report)) { setStatus('off', '', ''); return; }
    const problem = urlProblem(cfg.url) || (cfg.remote && !cfg.topic.trim() ? 'Enter a topic for the remote control.' : '');
    if (problem) { setStatus('error', 'Not connected', problem); return; }
    setStatus('connecting', 'Connecting…', cfg.url.trim());
    dbg('connecting to ' + cfg.url.trim());
    try {
        ws = new WebSocket(cfg.url.trim(), ['mqtt']);
    } catch (e) { fail('Wrong address.'); return; }
    ws.binaryType = 'arraybuffer';
    ws.onopen = sendConnect;
    ws.onmessage = onData;
    ws.onerror = () => fail('The broker did not answer.');
    ws.onclose = () => fail('Connection closed.');
}

// --- Settings screen ---
export function mqttIsOn() { return cfg.on; }
export function mqttRemoteOn() { return cfg.remote; }
export function mqttReportOn() { return cfg.report; }
export function setMqttOn(val) { cfg.on = !!val; save(); lastMsg = ''; if (cfg.on) startTracking(); else stopTracking(); connect(); }
export function mqttReconnect() { lastMsg = ''; connect(); }
export function setMqttRemote(val) { cfg.remote = !!val; save(); lastMsg = ''; if (cfg.on) connect(); else updateMqttUI(); }
export function setMqttReport(val) {
    cfg.report = !!val; save();
    if (cfg.report) startTracking(); else stopTracking();
    if (cfg.on) connect(); else updateMqttUI();
}

export function setMqttField(name, value) {
    if (!(name in DEFAULTS) || name === 'on') return;
    if (cfg[name] === value) return;
    cfg[name] = value; save();
    if (['url', 'user', 'pass', 'topic'].includes(name) && cfg.on) connect();
    else updateMqttUI();
}

export function updateMqttUI() {
    const sw = document.getElementById('switch-mqtt');
    if (sw) sw.classList.toggle('on', cfg.on);
    const box = document.getElementById('mqtt-settings');
    if (!box) return;
    box.hidden = !cfg.on;
    const swR = document.getElementById('switch-mqtt-remote');
    if (swR) swR.classList.toggle('on', cfg.remote);
    const swP = document.getElementById('switch-mqtt-report');
    if (swP) swP.classList.toggle('on', cfg.report);
    const sum = document.getElementById('mqtt-remote-sum');
    if (sum) sum.textContent = (cfg.topic.trim() || '(no topic)') + ' · ' +
        (['pause', 'resume', 'stop', 'toggle'].map(a => (cfg[a] || '').trim()).filter(Boolean).join(', ') || 'no texts');
    updateReportUI();
    for (const f of ['url', 'user', 'pass', 'topic', 'reportTopic', 'pause', 'resume', 'stop', 'toggle']) {
        const el = document.getElementById('mqtt-' + f);
        if (el && document.activeElement !== el) el.value = cfg[f];
    }
    const dot = document.getElementById('mqtt-dot');
    dot.className = 'mqtt-dot ' + status.state;
    const title = document.getElementById('mqtt-title');
    title.textContent = status.text || 'Not connected';
    title.classList.toggle('bad', status.state === 'error');
    document.getElementById('mqtt-sub').textContent = status.sub;
    const problem = cfg.on ? urlProblem(cfg.url) : '';
    const url = document.getElementById('mqtt-url');
    url.classList.toggle('bad', !!problem && !!cfg.url.trim());
    const hint = document.getElementById('mqtt-url-hint');
    hint.textContent = problem && cfg.url.trim() ? problem : 'Secure WebSocket address of the broker, starting with wss://';
    hint.classList.toggle('bad', !!problem && !!cfg.url.trim());
}

export function initMqtt() {
    // Back online, or the page comes back to the front: reconnect if the line was lost
    window.addEventListener('online', () => { if (cfg.on && status.state !== 'connected') connect(); });
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && cfg.on && (!ws || ws.readyState > 1)) connect();
    });
    document.addEventListener('connection-changed', onRobotConnection);
    // The page was closed during a session: report it now (it is sent once the broker is reached)
    if (cfg.on && cfg.report && loadOpen() && !bleState.isConnected) finishSession();
    if (cfg.on) connect();
}

// --- Session report ---
// The open session is kept in localStorage, so a closed page or a reload can still report it later.
function loadJSON(key, fallback) { try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; } }
function saveJSON(key, v) { try { if (v == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* not saved */ } }
function loadOpen() { return loadJSON(KEYS.mqttSession, null); }
function loadQueue() { const q = loadJSON(KEYS.mqttQueue, []); return Array.isArray(q) ? q : []; }
function loadLast() { return loadJSON(KEYS.mqttLast, null); }

// Local time with offset, for example 2026-12-19T17:32:00+01:00
function isoLocal(d) {
    const p = n => String(n).padStart(2, '0');
    const off = -d.getTimezoneOffset(), sign = off >= 0 ? '+' : '-', a = Math.abs(off);
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` +
        `${sign}${p(Math.floor(a / 60))}:${p(a % 60)}`;
}

function startTracking() {
    if (!cfg.on || !cfg.report || loadOpen() || !bleState.isConnected) return;
    saveJSON(KEYS.mqttSession, { start: isoLocal(new Date()), balls: appStats.balls || 0, seconds: appStats.seconds || 0 });
    dbg('session started');
}
function stopTracking() { saveJSON(KEYS.mqttSession, null); }

function onRobotConnection() {
    if (!cfg.on || !cfg.report) return;
    if (bleState.isConnected) startTracking();
    else if (!bleState.connecting && loadOpen()) finishSession();
}

// Robot disconnected (or the page was closed during a session): build the report and send or keep it
function finishSession() {
    const open = loadOpen();
    saveJSON(KEYS.mqttSession, null);
    if (!open) return;
    const balls = Math.max(0, (appStats.balls || 0) - (open.balls || 0));
    const training_s = Math.max(0, Math.round((appStats.seconds || 0) - (open.seconds || 0)));
    if (balls === 0) { dbg('session without balls: no report'); return; }
    const q = loadQueue();
    q.push({ balls, training_s, start: open.start });
    while (q.length > MAX_REPORTS) q.shift();      // keep the latest only
    saveJSON(KEYS.mqttQueue, q);
    dbg('session report: ' + balls + ' balls, ' + training_s + ' s');
    if (cfg.on && status.state === 'connected') flushReports(true);
    else { showToast('Session report kept\nSent with the next connection'); updateMqttUI(); }
}

function minutes(s) { return Math.round(s / 60) + ' min'; }

// Send the waiting reports, oldest first; each one is removed only when the broker confirmed it
async function flushReports(fromDisconnect = false) {
    if (flushing || !cfg.report) return;
    flushing = true;
    let sent = 0, lastSent = null;
    try {
        for (;;) {
            const q = loadQueue();
            if (!q.length) break;
            await publish(cfg.reportTopic.trim() || DEFAULTS.reportTopic, JSON.stringify(q[0]));
            lastSent = q[0];
            saveJSON(KEYS.mqttQueue, loadQueue().slice(1));
            saveJSON(KEYS.mqttLast, { at: Date.now(), balls: q[0].balls, training_s: q[0].training_s });
            sent++;
        }
    } catch (e) {
        dbg('report not sent: ' + e.message);
        if (fromDisconnect) showToast('Session report kept\nSent with the next connection');
    }
    flushing = false;
    if (sent === 1 && lastSent) showToast('Session report sent\n' + lastSent.balls + ' balls · ' + minutes(lastSent.training_s) + ' training');
    else if (sent > 1) showToast(sent + ' session reports sent');
    updateMqttUI();
}

export async function sendTestReport() {
    if (!(cfg.on && status.state === 'connected')) { showToast('Not connected to the broker'); return; }
    try {
        await publish(cfg.reportTopic.trim() || DEFAULTS.reportTopic, JSON.stringify({ balls: 0, training_s: 0, start: isoLocal(new Date()), test: true }));
        showToast('Test report sent to ' + (cfg.reportTopic.trim() || DEFAULTS.reportTopic));
    } catch (e) { showToast('Test report not sent: ' + e.message); }
}

function updateReportUI() {
    const box = document.getElementById('report-status');
    if (!box) return;
    const q = loadQueue(), last = loadLast();
    const icon = document.getElementById('report-icon'), title = document.getElementById('report-title'), sub = document.getElementById('report-sub');
    if (q.length) {
        icon.className = 'report-icon waiting';
        title.textContent = q.length === 1 ? '1 report waiting' : q.length + ' reports waiting';
        sub.textContent = 'Sent when the broker is reached';
    } else if (last) {
        icon.className = 'report-icon sent';
        title.textContent = 'Last report sent';
        const d = new Date(last.at), today = new Date().toDateString() === d.toDateString();
        const when = (today ? 'Today ' : d.toLocaleDateString() + ' ') + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        sub.textContent = when + ': ' + last.balls + ' balls, ' + minutes(last.training_s) + ' training';
    } else {
        icon.className = 'report-icon';
        title.textContent = 'No report sent yet';
        sub.textContent = cfg.report ? 'Sent when you disconnect the robot' : 'Switch on to send reports';
    }
}
