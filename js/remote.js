// Optional remote key (experimental), off by default.
// A Bluetooth remote (for example a cheap selfie remote) paired in the phone's Bluetooth settings
// sends a key press. The Android app Key Mapper turns the remote's button into the F9 key,
// or a media remote sends MediaPlayPause (keyCode 179) by itself. This file reacts to both:
// 1 press: pause / resume (drill, Test drill, Test ball), skips the countdown. 2 quick presses: stop.
import { KEYS } from './constants.js';
import { remoteButton, remoteStop, isRunActive } from './runner.js';
import { showToast } from './utils.js';

const REMOTE_KEYS = ['F9', 'MediaPlayPause'];
const REMOTE_KEYCODES = [120, 179];   // F9, MediaPlayPause (for browsers that leave e.key empty)

function isRemoteKey(e) {
    return REMOTE_KEYS.includes(e.key) || REMOTE_KEYCODES.includes(e.keyCode);
}
const DOUBLE_MS = 600;      // second press within this time = STOP
const BOUNCE_MS = 150;      // one press can arrive twice

let on = false;
try { on = localStorage.getItem(KEYS.remoteKey) === '1'; } catch (e) { on = false; }
let lastPress = 0;

export function remoteIsOn() { return on; }

export function setRemoteOn(val) {
    on = !!val;
    try { localStorage.setItem(KEYS.remoteKey, on ? '1' : '0'); } catch (e) { /* not saved */ }
    lastPress = 0;
    updateRemoteUI();
}

function onKey(e) {
    if (!on || !isRemoteKey(e) || !isRunActive()) return;   // no drill on screen: nothing to do
    // The key is used up here, the page does nothing else with it
    e.preventDefault();
    e.stopPropagation();
    if (e.type !== 'keydown' || e.repeat) return;
    const now = Date.now();
    if (now - lastPress < BOUNCE_MS) return;
    const quick = now - lastPress < DOUBLE_MS;
    lastPress = now;
    if (quick) {
        lastPress = 0;                            // a third quick press starts again
        if (remoteStop()) showToast('Stopped by remote');
        return;
    }
    const what = remoteButton();
    if (what === 'paused') showToast('Paused by remote');
    else if (what === 'resumed') showToast('Resumed by remote');
}

export function updateRemoteUI() {
    const sw = document.getElementById('switch-remote');
    if (sw) sw.classList.toggle('on', on);
}

export function initRemote() {
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('keyup', onKey, true);
    updateRemoteUI();
}
