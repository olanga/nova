// Home screen (list of collections) and collection screen (settings + drills of one collection).
import { handleDrag } from './reorder.js';
import {
    collections, currentCollectionId, setCurrentCollectionId, getCollection, collectionDrills,
    getCollectionSettings, saveCollectionSettings, setLevel, setMode, createCollection,
    renameCollection, deleteCollection, reorderCollections, validateCollectionName, COLLECTION_NAME_MAX
} from './state.js';
import { MAX_COLLECTIONS, KEYS } from './constants.js';
import { countdownSeconds, getRecentMax, recentIsOn } from './state.js';
import { renderDrillButtons, updateDrillButtonStates, markActiveTheme } from './ui.js';
import { isRunActive } from './runner.js';
import { showToast, askText } from './utils.js';
import { makeSwipeable } from './swipe.js';
import { renderStats } from './stats.js';
import { updateRemoteUI } from './remote.js';
import { updateMqttUI } from './mqtt.js';

const $ = (id) => document.getElementById(id);

// --- Home ---

export function renderHome() {
    const list = $('collection-list');
    if (!list) return;
    list.innerHTML = '';

    collections.forEach(col => {
        const pinned = col.type === 'recent';
        if (pinned && !recentIsOn()) return;   // switched off in the Settings
        const row = document.createElement('button');
        row.className = 'collection-row' + (col.type === 'nova' ? ' nova' : '') + (pinned ? ' pinned' : '');
        row.onclick = () => openCollection(col.id);

        const icon = document.createElement('div');
        icon.className = 'collection-icon';
        icon.innerHTML = col.type === 'recent'
            ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>'
            : '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 7.5a1.5 1.5 0 011.5-1.5h4l2 2h8a1.5 1.5 0 011.5 1.5v8a1.5 1.5 0 01-1.5 1.5H5a1.5 1.5 0 01-1.5-1.5z"/></svg>';
        if (col.type === 'recent') icon.classList.add('recent');
        row.appendChild(icon);

        const name = document.createElement('span');
        name.className = 'collection-name';
        name.textContent = col.name;
        row.appendChild(name);

        if (col.type === 'nova') {
            const tag = document.createElement('span');
            tag.className = 'nova-tag';
            tag.textContent = 'Nova';
            row.appendChild(tag);
        }

        const n = collectionDrills(col.id).length;
        const count = document.createElement('span');
        count.className = 'collection-count-pill';
        count.textContent = n;
        count.title = n === 1 ? '1 drill' : `${n} drills`;
        row.appendChild(count);

        row.dataset.id = col.id;
        if (pinned) {                                    // always on top: no handle, an empty space keeps the counts lined up
            const space = document.createElement('div');
            space.className = 'drill-grab-handle collection-grip pinned-space';
            space.setAttribute('aria-hidden', 'true');
            row.appendChild(space);
            list.appendChild(row);
            return;
        }

        // Drag handle (same behaviour as for drills): only the handle starts a drag
        const grip = document.createElement('div');
        grip.className = 'drill-grab-handle collection-grip';
        grip.innerHTML = '≡';
        grip.title = 'Drag to reorder';
        grip.onclick = (e) => e.stopPropagation();
        handleDrag(grip, row, list, '.collection-row:not(.pinned)',
            () => reorderCollections([...list.querySelectorAll('.collection-row:not(.pinned)')].map(r => r.dataset.id)));
        if (col.type === 'user') makeSwipeable(row, () => askDeleteCollection(col.id));
        row.appendChild(grip);

        list.appendChild(row);
    });

    const counter = $('collection-count');
    if (counter) counter.textContent = `${collections.length} of ${MAX_COLLECTIONS}`;
}

window.handleNewCollection = async () => {
    if (collections.length >= MAX_COLLECTIONS) {
        showToast(`Maximum ${MAX_COLLECTIONS} collections reached`);
        return;
    }
    const name = await askText({ title: 'New collection', max: COLLECTION_NAME_MAX, ok: 'Create', validate: (t) => validateCollectionName(t) });
    if (name === null) return;
    const res = createCollection(name);
    if (res.error) { showToast(res.error); return; }
    renderHome();
    showToast(`Created ${res.collection.name}`);
};

// --- Navigation ---

function show(screen) {
    $('screen-home').classList.toggle('hidden', screen !== 'home');
    $('screen-collection').classList.toggle('hidden', screen !== 'collection');
    $('screen-settings').classList.toggle('hidden', screen !== 'settings');
    $('screen-stats').classList.toggle('hidden', screen !== 'stats');
    $('screen-mqtt').classList.toggle('hidden', screen !== 'mqtt');
    window.scrollTo(0, 0);
}

export function showHome() {
    setCurrentCollectionId(null);
    renderHome();
    show('home');
    updateDrillButtonStates();
}

export function openCollection(id, push = true) {
    const col = getCollection(id);
    if (!col) { showHome(); return; }
    const alreadyThere = currentCollectionId === id;
    setCurrentCollectionId(id);

    $('collection-title').textContent = col.name;
    $('collection-title').classList.toggle('editable', col.type === 'user');
    $('collection-hint').textContent = col.type === 'user'
        ? 'Long press a drill to edit it. Swipe left to delete.'
        : col.type === 'recent'
            ? 'Newest on top. Long press a drill to edit it: changes go to the drill in its own collection.'
            : 'Long press a drill to edit it.';
    $('collection-tag').classList.toggle('hidden', col.type !== 'nova');
    $('grp-difficulty').style.display = col.type === 'nova' ? 'flex' : 'none';
    // Only own collections can be renamed (delete: swipe on the home screen)
    $('btn-rename-collection').classList.toggle('hidden', col.type !== 'user');
    $('btn-share-collection').classList.toggle('hidden', col.type === 'recent');   // nothing of its own to share

    const s = getCollectionSettings(id);
    setMode(s.mode);
    setLevel(col.type === 'nova' ? s.level : 1);
    applyModeUI(s.mode);
    applyLevelUI(col.type === 'nova' ? s.level : 1);
    $('input-reps').value = s.reps;
    $('input-time').value = s.time;
    $('input-pause').value = Number(s.pause).toFixed(1);

    show('collection');
    renderDrillButtons();
    updateDrillButtonStates();
    if (push && !alreadyThere) history.pushState({ collection: id }, '');
}

window.handleRenameCollection = async () => {
    const col = getCollection(currentCollectionId);
    if (!col || col.type !== 'user') return;
    const name = await askText({ title: 'Rename collection', value: col.name, max: COLLECTION_NAME_MAX, ok: 'Rename', validate: (t) => validateCollectionName(t, col.id) });
    if (name === null || name === col.name) return;
    const res = renameCollection(col.id, name);
    if (res.error) { showToast(res.error); return; }
    $('collection-title').textContent = res.collection.name;
    showToast("Renamed");
};

let pendingDeleteId = null;

// Used by the trash button (collection screen) and by swiping a row on the home screen
function askDeleteCollection(id) {
    const col = getCollection(id);
    if (!col || col.type !== 'user') return;
    pendingDeleteId = id;
    const n = collectionDrills(col.id).length;
    $('delete-coll-name').textContent = col.name;
    $('delete-coll-info').textContent = n === 0
        ? 'This collection is empty.'
        : (n === 1 ? 'Its 1 drill will be deleted as well.' : `All ${n} drills in it will be deleted as well.`);
    $('delete-collection-modal').classList.add('open');
}

window.handleDeleteCollection = () => askDeleteCollection(currentCollectionId);

window.closeDeleteCollection = () => {
    pendingDeleteId = null;
    $('delete-collection-modal').classList.remove('open');
};

window.performDeleteCollection = () => {
    const col = getCollection(pendingDeleteId);
    window.closeDeleteCollection();
    if (!col) return;
    const name = col.name;
    const wasOpen = currentCollectionId === col.id;
    if (!deleteCollection(col.id)) return;
    if (wasOpen) window.goHome(); else renderHome();
    showToast(`Deleted ${name}`);
};

// --- Settings screen (opened with the ☰ button on the home screen) ---

export function openSettings(push = true) {
    $('settings-version').textContent = document.querySelector('#screen-home .app-version').textContent;
    $('countdown-value').textContent = countdownSeconds;
    $('recent-max-value').textContent = getRecentMax() || 'Off';
    $('switch-debug').classList.toggle('on', $('log').style.display === 'block');
    updateRemoteUI();
    updateMqttUI();
    let testReps = false;
    try { testReps = localStorage.getItem(KEYS.testReps) === '1'; } catch (e) { /* off */ }
    $('switch-testreps').classList.toggle('on', testReps);
    markActiveTheme();
    show('settings');
    if (push) history.pushState({ settings: true }, '');
}

window.openSettings = () => openSettings();
window.goHomeFromSettings = () => {
    if (!$('screen-stats').classList.contains('hidden')) { showHome(); history.replaceState(null, ''); return; }
    if (!$('screen-settings').classList.contains('hidden')) window.closeSettings();
};
window.closeSettings = () => {
    if (history.state && history.state.settings) history.back();
    else showHome();
};

// --- Statistics screen (Settings -> Data -> Statistics) ---

export function openStats(push = true) {
    renderStats();
    show('stats');
    if (push) history.pushState({ stats: true }, '');
}
window.openStats = () => openStats();

// MQTT remote control: topic and message texts (from Settings)
export function openMqttTexts(push = true) {
    updateMqttUI();
    show('mqtt');
    if (push) history.pushState({ mqtt: true }, '');
}
window.openMqttTexts = () => openMqttTexts();
window.closeMqttTexts = () => {
    if (history.state && history.state.mqtt) history.back();
    else openSettings();
};
window.closeStats = () => {
    if (history.state && history.state.stats) history.back();
    else openSettings();
};

window.goHome = () => {
    if (history.state && history.state.collection) history.back();
    else showHome();
};

// --- Per-collection run settings ---

function applyModeUI(mode) {
    document.querySelectorAll('#mode-switch .mode-option').forEach(d => {
        d.classList.toggle('active', d.dataset.mode === mode);
    });
    $('ui-reps').classList.toggle('hidden', mode !== 'reps');
    $('ui-time').classList.toggle('hidden', mode === 'reps');
}

function applyLevelUI(lvl) {
    document.querySelectorAll('.lvl-dot').forEach(d => {
        d.classList.toggle('active', parseInt(d.dataset.level) === lvl);
    });
}

export function chooseMode(mode) {
    setMode(mode);
    applyModeUI(mode);
    if (currentCollectionId) saveCollectionSettings(currentCollectionId, { mode });
}

export function chooseLevel(lvl) {
    setLevel(lvl);
    applyLevelUI(lvl);
    if (currentCollectionId) {
        saveCollectionSettings(currentCollectionId, { level: lvl });
        renderDrillButtons();   // the ball counts can differ between levels
    }
}

// Read Count / Time / Pause, correct invalid or empty values, show the corrected values and save them.
// Called when a field changes and again right before a drill starts.
export function commitRunInputs() {
    if (!currentCollectionId) return;
    const saved = getCollectionSettings(currentCollectionId);
    const num = (v, parse) => { const n = parse(v); return Number.isFinite(n) ? n : NaN; };
    let reps = num($('input-reps').value, parseInt);
    let time = num($('input-time').value, parseInt);
    let pause = num($('input-pause').value, parseFloat);
    reps = isNaN(reps) ? saved.reps : Math.max(1, Math.min(9999, reps));
    time = isNaN(time) ? saved.time : Math.max(1, Math.min(9999, time));
    pause = isNaN(pause) ? saved.pause : Math.max(0, Math.min(5, Math.round(pause * 10) / 10));
    $('input-reps').value = reps;
    $('input-time').value = time;
    $('input-pause').value = pause.toFixed(1);
    saveCollectionSettings(currentCollectionId, { reps, time, pause });
}

export function initScreens() {
    ['input-reps', 'input-time', 'input-pause'].forEach(id => $(id).addEventListener('change', commitRunInputs));

    // The phone's back button leaves a collection instead of leaving the app
    history.replaceState(null, '');
    window.addEventListener('popstate', (e) => {
        const id = e.state && e.state.collection;
        if (isRunActive() && currentCollectionId) {
            history.pushState({ collection: currentCollectionId }, '');
            return;
        }
        if (e.state && e.state.stats) openStats(false);
        else if (e.state && e.state.mqtt) openMqttTexts(false);
        else if (e.state && e.state.settings) openSettings(false);
        else if (id) openCollection(id, false); else showHome();
    });

    document.addEventListener('open-collection', (e) => openCollection(e.detail));
    // Last played drills changes after a drill ran: redraw its list and the counts on the home screen
    document.addEventListener('run-ended', () => {
        const col = currentCollectionId && getCollection(currentCollectionId);
        if (col && col.type === 'recent') renderDrillButtons();
        renderHome();
    });
    showHome();
}

export function renderAll() {
    renderHome();
    if (currentCollectionId) renderDrillButtons();
}
