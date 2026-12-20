import { KEYS } from './constants.js';
import { 
    initData, 
    setLevel, 
    getRecentMax,
    setRecentMax,
    clearRecent,
    setMode, 
    resetStats, 
    factoryReset,
    appStats,
    currentCollectionId,
    userCustomDrills,
    currentDrills,
    saveDrillsToStorage,
    saveCollections,
    makeDrillKey,
    selectedLevel,
    countdownSeconds,
    setCountdownSeconds,
    goalMinutes,
    setGoalMinutes
} from './state.js';

import { 
    connectDevice, 
    disconnectDevice, 
    bleState 
} from './bluetooth.js';

import { 
    openEditor, 
    closeEditor, 
    requestCloseEditor,
    saveDrillChanges 
} from './editor.js';

import { 
    renderDrillButtons, 
    updateDrillButtonStates, 
    setTheme, 
    updateStatsUI,
    updateSessionCard,
    showSessionSummary 
} from './ui.js';

import { showToast, unlockAudio } from './utils.js';
import { initScreens, renderAll, chooseLevel, chooseMode, commitRunInputs } from './screens.js';

import { 
    startDrillSequence, 
    stopRun, 
    togglePause,
    skipCountdown, // <--- ADDED IMPORT
    handleVisibilityChange,
    saveRunningTime
} from './runner.js';

import { downloadDrill } from './cloud.js';
import { remoteIsOn, setRemoteOn, initRemote } from './remote.js';
import { mqttIsOn, setMqttOn, setMqttField, mqttReconnect, initMqtt, setMqttRemote, setMqttReport, sendTestReport, mqttRemoteOn, mqttReportOn } from './mqtt.js';
import { importCollectionsCsv, exportCollectionsCsv } from './csv.js';
import { sanitizeSteps, cleanName } from './validate.js';

// --- Initialization ---

document.addEventListener('DOMContentLoaded', () => {
    initData();
    initScreens();
    updateStatsUI();
    setupEventListeners();
    initRemote();
    initMqtt();
    showGoalValue();
    // Goal field: Enter / Done closes the keyboard, and so does a tap anywhere else
    const goalInput = document.getElementById('goal-input');
    goalInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') goalInput.blur(); });
    document.addEventListener('pointerdown', (e) => {
        if (document.activeElement === goalInput && e.target !== goalInput) goalInput.blur();
    });
    // The signal tone needs one tap on the page before the browser allows sound
    ['pointerdown', 'touchend', 'keydown'].forEach(ev => document.addEventListener(ev, unlockAudio, { passive: true }));
    console.log("Nova Drill Control: Modules Loaded");
});

// --- Event Listeners Setup ---

function setupEventListeners() {
    const btnConnect = document.getElementById('btn-connect');
    if (btnConnect) {
        btnConnect.onclick = () => {
            if (bleState.isConnected) {
                disconnectDevice();
                showSessionSummary(); 
            }
            else connectDevice();
        };
    }

    // --- NEW: Tap to Skip Countdown ---
    const runDisplay = document.getElementById('run-display');
    if (runDisplay) {
        runDisplay.onclick = () => {
            skipCountdown();
        };
    }
    // ----------------------------------

    document.addEventListener('drills-updated', () => {
        renderAll();
        updateDrillButtonStates();
    });
    
    // --- ADDED: Listen for stats reset ---
    document.addEventListener('stats-updated', () => {
        updateStatsUI();
    });
    
    // --- Screen Wake Lock: re-acquire when the tab becomes visible again ---
    document.addEventListener('visibilitychange', handleVisibilityChange);
    // Reload or close in the middle of a drill: book the training time so far
    window.addEventListener('pagehide', saveRunningTime);

    document.addEventListener('connection-changed', () => {
        updateDrillButtonStates();
        updateSessionCard();
        const editorModal = document.getElementById('editor-modal');
        if(editorModal && editorModal.classList.contains('open')) {
            const testBtns = document.querySelectorAll('.btn-act-test');
            testBtns.forEach(b => b.disabled = !bleState.isConnected);
        }
    });
}

// --- Window Binding for HTML Compatibility ---


// Show or hide the on-page debug log (useful for Bluetooth problems on phones)
window.toggleDebugLog = () => {
    const box = document.getElementById('log');
    if (box) box.style.display = (box.style.display === 'block') ? 'none' : 'block';
    const sw = document.getElementById('switch-debug');
    if (sw) sw.classList.toggle('on', !!box && box.style.display === 'block');
};

// Test ball with reps: off = Test ball plays 1 ball, on = as many as the ball's Reps
// Remote key (Enter from a Bluetooth remote), experimental
window.toggleRemote = () => setRemoteOn(!remoteIsOn());

// MQTT remote, experimental
window.toggleMqtt = () => setMqttOn(!mqttIsOn());
window.setMqttField = (name, value) => setMqttField(name, value);
window.mqttReconnect = () => mqttReconnect();
window.toggleMqttRemote = () => setMqttRemote(!mqttRemoteOn());
window.toggleMqttReport = () => setMqttReport(!mqttReportOn());
window.sendTestReport = () => sendTestReport();

window.toggleTestReps = () => {
    let on = false;
    try { on = localStorage.getItem(KEYS.testReps) !== '1'; localStorage.setItem(KEYS.testReps, on ? '1' : '0'); } catch (e) { /* not saved */ }
    document.getElementById('switch-testreps').classList.toggle('on', on);
};

// Countdown before a drill starts: - / + buttons on the Settings screen (0 - 5 s)
// Last played drills: how many are kept, and clearing the list
window.stepRecentMax = (delta) => {
    const v = Math.max(0, Math.round((getRecentMax() + delta * 5) / 5) * 5);   // Off, 5, 10 … 50
    document.getElementById('recent-max-value').textContent = setRecentMax(v) || 'Off';
    renderAll();
};
window.clearRecent = () => document.getElementById('clear-recent-modal').classList.add('open');
window.closeClearRecent = () => document.getElementById('clear-recent-modal').classList.remove('open');
window.performClearRecent = () => { window.closeClearRecent(); clearRecent(); renderAll(); showToast('Last played drills cleared'); };

window.stepCountdown = (delta) => {
    const v = setCountdownSeconds((countdownSeconds || 0) + delta);
    document.getElementById('countdown-value').textContent = v;
};

// Session training goal in minutes (empty or 0 = off): the signal tone plays when it is reached
export function showGoalValue() {
    const el = document.getElementById('goal-input');
    if (el) el.value = goalMinutes > 0 ? String(goalMinutes) : '';
}
// Digits only, max 999; saved while typing
window.goalTyped = (el) => {
    const digits = el.value.replace(/\D/g, '').slice(0, 3);
    if (el.value !== digits) el.value = digits;
    setGoalMinutes(digits);
    updateSessionCard();
};
// When the field is left: tidy the value (007 -> 7, 0 -> empty)
window.goalDone = () => showGoalValue();
window.setTheme = setTheme;

window.setLevel = (lvl) => chooseLevel(lvl);
window.setMode = (mode) => chooseMode(mode);

window.resetStats = () => document.getElementById('reset-stats-modal').classList.add('open');
window.closeResetStats = () => document.getElementById('reset-stats-modal').classList.remove('open');
window.performResetStats = () => { window.closeResetStats(); resetStats(); };
window.factoryReset = () => document.getElementById('factory-reset-modal').classList.add('open');
window.closeFactoryReset = () => document.getElementById('factory-reset-modal').classList.remove('open');
window.performFactoryReset = () => { window.closeFactoryReset(); factoryReset(); };
window.exportCustomDrills = () => exportCollectionsCsv();
window.handleShareCollection = () => { if (currentCollectionId) exportCollectionsCsv(currentCollectionId); };

window.handleCSVUpload = (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) { 
        const success = importCollectionsCsv(e.target.result);
        if (success) {
            renderAll();
            window.goHomeFromSettings();   // show the result on the home screen
        }
    };
    reader.readAsText(file);
    event.target.value = '';
};

window.openEditor = openEditor;
window.closeEditor = closeEditor;
window.requestCloseEditor = requestCloseEditor;
window.saveDrillChanges = saveDrillChanges;
window.togglePause = togglePause;
window.stopRun = stopRun;

window.handleDrillClick = (key, btn) => {
    if (!bleState.isConnected) {
        showToast("Not connected - connect on the home screen");
        return;
    }
    commitRunInputs();   // empty or invalid Count / Time / Pause fields are corrected before the start
    document.querySelectorAll('.btn-drill').forEach(b => b.classList.remove('running'));
    btn.classList.add('running');
    if (btn.dataset.level) setLevel(Number(btn.dataset.level));   // Last played drills: the level that was played
    startDrillSequence(key);
};

// --- DOWNLOAD MODAL LOGIC (New) ---

const IMPORT_TARGET = 'imported';   // drills imported with a share code always land here

// 1. Open the Modal
window.handleDownloadDialog = () => {
    const codeInput = document.getElementById('dl-code');
    if (codeInput) codeInput.value = '';

    const modal = document.getElementById('download-modal');
    if(modal) {
        modal.classList.add('open');
        setTimeout(() => { if(codeInput) codeInput.focus(); }, 100);
    }
};

// 2. Close the Modal
window.closeDownloadModal = () => {
    const modal = document.getElementById('download-modal');
    if(modal) modal.classList.remove('open');
};

// 4. Perform Download
window.performDownload = async () => {
    const codeInput = document.getElementById('dl-code');
    if(!codeInput) return;
    
    const code = codeInput.value.trim().toUpperCase();

    if (!/^[A-Z0-9]{6}$/.test(code)) {
        showToast("Invalid code: 6 letters or digits");
        return;
    }

    // Check capacity before calling server
    // UPDATED LIMIT: 100
    if (userCustomDrills[IMPORT_TARGET].length >= 100) {
        showToast("Imported drills is full (Max 100) - delete some first");
        return;
    }

    showToast("Searching...");

    try {
        const data = await downloadDrill(code);
        if (!data) {
            showToast("Code not found");
            return;
        }

        // Shared data can be incomplete or come from older app versions: check and repair it
        const steps = sanitizeSteps(data.params);
        if (!steps) {
            showToast("This shared drill is empty or invalid");
            return;
        }

        let name = cleanName(data.name, 40) || 'Shared drill';
        // Check for duplicates in the specific target category
        const existingNames = userCustomDrills[IMPORT_TARGET].map(d => d.name);
        if (existingNames.includes(name)) {
            name = `${name} (Imp)`;
        }

        const newKey = makeDrillKey(name);

        // Save Data
        userCustomDrills[IMPORT_TARGET].push({ name: name, key: newKey });
        
        const newDrillObj = { 1: [], 2: [], 3: [], random: !!data.random };
        newDrillObj[1] = steps; 
        currentDrills[newKey] = newDrillObj;

        saveCollections();
        saveDrillsToStorage();

        // UI Refresh
        renderAll();
        window.closeDownloadModal();

        showToast("Imported to Imported drills");
        window.goHomeFromSettings();

    } catch (e) {
        console.error(e);
        showToast("Download Error");
    }
};