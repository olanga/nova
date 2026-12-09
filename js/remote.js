// Optional remote button (experimental): any button on a paired game controller
// pauses / resumes a running drill, or skips the countdown. Off by default.
// Uses the browser's Gamepad API, so the controller has to be paired in the phone's
// Bluetooth settings (it is not connected through the robot connection).
import { KEYS } from './constants.js';
import { remoteButton, isRunActive } from './runner.js';
import { showToast } from './utils.js';

let on = false;
try { on = localStorage.getItem(KEYS.remote) === '1'; } catch (e) { on = false; }

let timer = null;
let lastAction = 0;
const wasDown = {};

export function remoteIsOn() { return on; }

function connectedPads() {
    try {
        return Array.from(navigator.getGamepads ? navigator.getGamepads() : []).filter(g => g && g.connected);
    } catch (e) { return []; }
}

function poll() {
    if (document.hidden) return;
    for (const g of connectedPads()) {
        const before = wasDown[g.index] || [];
        let pressed = false;
        g.buttons.forEach((b, i) => { if (b.pressed && !before[i]) pressed = true; });
        wasDown[g.index] = g.buttons.map(b => b.pressed);
        if (!pressed || Date.now() - lastAction < 350) continue;
        lastAction = Date.now();
        const what = remoteButton();
        if (what === 'paused') showToast('Paused by button');
        else if (what === 'resumed') showToast('Resumed by button');
    }
}

// Android also turns the A button into an Enter key press. While a drill is on screen
// that must not "click" a button behind it, so Enter and Space are blocked then.
function blockKeys(e) {
    if (on && isRunActive() && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
}

function startPolling() { if (!timer) timer = setInterval(poll, 60); }
function stopPolling() { clearInterval(timer); timer = null; }

export function setRemoteOn(val) {
    on = !!val;
    try { localStorage.setItem(KEYS.remote, on ? '1' : '0'); } catch (e) { /* not saved */ }
    if (on) startPolling(); else stopPolling();
    updateRemoteUI();
}

// Settings screen: switch, status card
export function updateRemoteUI() {
    const sw = document.getElementById('switch-remote');
    const card = document.getElementById('remote-card');
    if (!sw || !card) return;
    sw.classList.toggle('on', on);
    card.hidden = !on;
    if (!on) return;
    const pad = connectedPads()[0];
    document.getElementById('remote-dot').classList.toggle('on', !!pad);
    document.getElementById('remote-title').textContent = pad ? 'Controller connected' : 'No controller found';
    document.getElementById('remote-name').textContent = pad
        ? (pad.id.replace(/\s*\(.*$/, '') || 'Game controller')
        : 'Pair it in Bluetooth settings, then press any button on it.';
}

export function initRemote() {
    window.addEventListener('gamepadconnected', updateRemoteUI);
    window.addEventListener('gamepaddisconnected', updateRemoteUI);
    document.addEventListener('keydown', blockKeys, true);
    document.addEventListener('keyup', blockKeys, true);
    if (on) startPolling();
    updateRemoteUI();
}
