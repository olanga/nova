import { currentDrills, selectedLevel, runMode, appStats, setLastPlayed, countdownSeconds } from './state.js';
import { sendPacket, packBall, bleState } from './bluetooth.js';
import { log, showToast, clamp, toggleBodyScroll } from './utils.js';
import { updateStatsUI, updateLastPlayedHighlight } from './ui.js';

let isRunning = false;
let isPaused = false;
let isTestMode = false; // true while the editor's "Test drill" loop is running
let currentCount = 0;
let targetCount = 0;
let remainingTime = 0;

// --- Screen Wake Lock: keeps the screen on while a drill is running ---
let wakeLockSentinel = null;

export async function requestWakeLock() {
    if (!('wakeLock' in navigator)) return;
    try {
        if (!wakeLockSentinel || wakeLockSentinel.released) {
            wakeLockSentinel = await navigator.wakeLock.request('screen');
            wakeLockSentinel.addEventListener('release', () => {
                log("Wake Lock released");
            });
            log("Wake Lock acquired");
        }
    } catch (err) {
        log("Wake Lock error: " + err.message);
    }
}

export async function releaseWakeLock() {
    if (wakeLockSentinel) {
        try {
            await wakeLockSentinel.release();
        } catch (err) {
            log("Wake Lock release error: " + err.message);
        } finally {
            wakeLockSentinel = null;
        }
    }
}

// The browser drops the lock when the tab is hidden; take it again when visible
export function handleVisibilityChange() {
    if (document.visibilityState === 'visible' && isRunning && !isPaused) {
        requestWakeLock();
    }
}

// Timers
let pauseTimer = null;
let countdownTimer = null;
let runTimer = null;
let startTimeout = null; // --- ADDED: Track the start delay

let activeDrillParams = null;
let activeDrillRandom = false;

// --- TRAINING TIME: counts only while a drill is really running (not countdown, pause or test mode) ---
let activeSince = 0;

function startActiveClock() {
    if (!isTestMode && !activeSince) activeSince = Date.now();
}

function stopActiveClock() {
    if (!activeSince) return;
    const seconds = (Date.now() - activeSince) / 1000;
    activeSince = 0;
    appStats.seconds = (appStats.seconds || 0) + seconds;
    localStorage.setItem('nova_stats', JSON.stringify(appStats));
    updateStatsUI();
}

// UI Elements (Cached for performance)
const ui = {
    overlay: document.getElementById('run-overlay'),
    testOverlay: document.getElementById('test-overlay'),
    display: document.getElementById('run-display'),
    label: document.getElementById('run-label'),
    progress: document.getElementById('run-progress'),
    btnPause: document.getElementById('btn-pause')
};

export function startDrillSequence(drillName) {
    const rawParams = currentDrills[drillName] ? currentDrills[drillName][selectedLevel] : null;
    if(!rawParams) {
         log("Drill data not found: " + drillName);
         return;
    }

    // --- FILTER INACTIVE STEPS ---
    const executableSteps = rawParams.filter(step => {
        const isActive = step[0][6]; 
        return isActive === undefined || isActive === 1;
    });

    if (executableSteps.length === 0) {
        showToast("no active balls to play");
        document.querySelectorAll('.btn-drill').forEach(b => b.classList.remove('running'));
        return;
    }
    
    activeDrillParams = executableSteps;
    activeDrillRandom = !!currentDrills[drillName].random;
    isTestMode = false;
    
    // --- NEW: SAVE LAST PLAYED STATE ---
    setLastPlayed(drillName);
    updateLastPlayedHighlight();

    // --- LOCK SCROLL ON START ---
    toggleBodyScroll(true);
    ui.overlay.classList.add('open');
    requestWakeLock();
    
    // Countdown 0 = no countdown: show GO! and start the drill immediately
    if (countdownSeconds === 0) {
        ui.display.textContent = "GO!";
        beginDrillExecution();
        return;
    }

    // Start countdown length is user-configurable (menu setting, 1-5 s)
    let count = countdownSeconds;
    ui.display.textContent = count;
    ui.label.textContent = "GET READY";
    ui.btnPause.style.display = 'none';
    
    ui.progress.style.transition = 'none';
    ui.progress.style.strokeDashoffset = '0';
    void ui.progress.offsetWidth; 
    
    requestAnimationFrame(() => {
        ui.progress.style.transition = `stroke-dashoffset ${countdownSeconds}s linear`;
        ui.progress.style.strokeDashoffset = '565'; 
    });

    countdownTimer = setInterval(() => {
        count--;
        if (count > 0) {
            ui.display.textContent = count;
        } else {
            clearInterval(countdownTimer);
            ui.display.textContent = "GO!";
            // --- UPDATED: Store timeout to allow cancelling ---
            startTimeout = setTimeout(beginDrillExecution, 800);
        }
    }, 1000);
}

// --- TEST DRILL: plays the drill from the editor endlessly until STOP ---
export function startTestRun(drillSteps, isRandom) {
    const executableSteps = drillSteps.filter(step => {
        const isActive = step[0][6];
        return isActive === undefined || isActive === 1;
    });

    if (executableSteps.length === 0) {
        showToast("No active balls to test");
        return;
    }

    activeDrillParams = executableSteps;
    activeDrillRandom = !!isRandom;
    isTestMode = true;
    isRunning = true;
    isPaused = false;

    toggleBodyScroll(true);
    if (ui.testOverlay) ui.testOverlay.classList.add('open');
    requestWakeLock();

    // No countdown, no statistics: start right away
    runIteration();
}

export function beginDrillExecution() {
    isRunning = true;
    isPaused = false;
    startActiveClock();
    
    // --- FIX: Increment Drill Count ONCE per session, not per rep ---
    appStats.drills += 1;
    localStorage.setItem('nova_stats', JSON.stringify(appStats));
    updateStatsUI();
    // ---------------------------------------------------------------

    ui.btnPause.style.display = 'block';
    ui.btnPause.textContent = "PAUSE";
    ui.btnPause.classList.remove('pulse-anim');
    ui.label.textContent = "REMAINING";

    ui.progress.style.transition = 'none';
    ui.progress.style.strokeDashoffset = '0';

    if (runMode === 'time') {
        const tVal = document.getElementById('input-time').value;
        remainingTime = parseInt(tVal);
        ui.display.textContent = formatTime(remainingTime);
        
        requestAnimationFrame(() => {
             if(isRunning && !isPaused) {
                 ui.progress.style.transition = `stroke-dashoffset ${remainingTime}s linear`;
                 ui.progress.style.strokeDashoffset = '565';
             }
        });

        runTimer = setInterval(() => {
            if (!isPaused) {
                remainingTime--;
                ui.display.textContent = formatTime(remainingTime);
                if (remainingTime <= 0) stopRun();
            }
        }, 1000);
    } else {
        targetCount = parseInt(document.getElementById('input-reps').value) || 1;
        currentCount = 0;
        ui.display.textContent = targetCount;
        ui.progress.style.transition = 'stroke-dashoffset 0.5s ease';
    }
    
    runIteration();
}

async function runIteration() {
    if(!isRunning || isPaused) return;

    if (!isTestMode && runMode === 'reps') {
        const remaining = targetCount - currentCount;
        ui.display.textContent = remaining;
        
        const fractionCompleted = currentCount / targetCount;
        ui.progress.style.strokeDashoffset = 565 * fractionCompleted;
        currentCount++;
    }

    let sequence = activeDrillParams; 
    if (activeDrillRandom) {
        sequence = [...activeDrillParams]; 
        for (let i = sequence.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [sequence[i], sequence[j]] = [sequence[j], sequence[i]];
        }
    }

    const balls = [];
    let ballsThrown = 0; // a step with REPS 3 makes the robot throw 3 balls
    sequence.forEach((stepOptions, i) => {
        const chosenOption = stepOptions[Math.floor(Math.random() * stepOptions.length)];
        const tempBall = [...chosenOption];

        const scatter = tempBall[10] || 0;
        if (scatter > 0) {
            const currentDrop = tempBall[3];
            const minDrop = currentDrop - scatter;
            const maxDrop = currentDrop + scatter;
            const span = maxDrop - minDrop;
            const steps = Math.floor(span / 0.5);
            
            if (steps > 0) {
                const randomStep = Math.floor(Math.random() * (steps + 1));
                let newDrop = minDrop + (randomStep * 0.5);
                newDrop = clamp(newDrop, -10, 10);
                tempBall[3] = newDrop;
                log(`Scatter Active: Base ${currentDrop} ±${scatter} -> ${newDrop}`);
            }
        }

        log(`TX Ball ${i+1}: ${tempBall.join(' ')}`);
        balls.push(packBall(...tempBall));
        const reps = Number(tempBall[5]);
        ballsThrown += Number.isFinite(reps) ? reps : 1;
    });

    // --- FIX: Only increment BALLS here (not in test mode) ---
    if (!isTestMode) {
        appStats.balls += ballsThrown;
        localStorage.setItem('nova_stats', JSON.stringify(appStats));
        updateStatsUI();
    }
    // --------------------------------------

    const packet = buildPacket(balls);
    await sendPacket(packet);
}

// Callback from bluetooth.js when robot finishes
// True while a countdown or a drill (normal or test) is on screen
export function isRunActive() {
    return isRunning
        || ui.overlay.classList.contains('open')
        || !!(ui.testOverlay && ui.testOverlay.classList.contains('open'));
}

export function handleDone() {
    if(!isRunning) return;
    
    if (!isTestMode && runMode === 'reps' && currentCount >= targetCount) {
        stopRun();
        return;
    }
    
    const pauseInput = parseFloat(document.getElementById('input-pause').value);
    const pauseMs = (isNaN(pauseInput) ? 1.0 : pauseInput) * 1000;

    if (!isPaused) {
         // A repeated "done" notification must not schedule a second iteration
         clearTimeout(pauseTimer);
         pauseTimer = setTimeout(() => { 
             if(isRunning && !isPaused) runIteration(); 
         }, pauseMs);
    }
}

export function togglePause() {
    if (isPaused) {
        isPaused = false;
        startActiveClock();
        requestWakeLock();
        ui.btnPause.textContent = "PAUSE";
        ui.btnPause.classList.remove('pulse-anim');
        
        if(runMode === 'time') {
             ui.progress.style.transition = `stroke-dashoffset ${remainingTime}s linear`;
             ui.progress.style.strokeDashoffset = '565';
        }
        runIteration(); 
    } else {
        isPaused = true;
        stopActiveClock();
        releaseWakeLock();
        ui.btnPause.textContent = "RESUME";
        ui.btnPause.classList.add('pulse-anim');
        clearTimeout(pauseTimer);
        
        const computedStyle = window.getComputedStyle(ui.progress);
        const currentOffset = computedStyle.getPropertyValue('stroke-dashoffset');
        ui.progress.style.transition = 'none';
        ui.progress.style.strokeDashoffset = currentOffset;
        
        sendPacket([0x80,1,0,1]); 
    }
}

export function stopRun() {
    stopActiveClock();
    isRunning = false;
    isPaused = false;
    isTestMode = false;
    releaseWakeLock();
    clearInterval(countdownTimer);
    clearInterval(runTimer);
    clearTimeout(pauseTimer);
    clearTimeout(startTimeout); // --- ADDED: Clear start delay on stop
    
    // --- UNLOCK SCROLL ON STOP (stay locked if the editor is still open) ---
    const editorOpen = document.getElementById('editor-modal')?.classList.contains('open');
    toggleBodyScroll(!!editorOpen);
    ui.overlay.classList.remove('open');
    if (ui.testOverlay) ui.testOverlay.classList.remove('open');
    document.querySelectorAll('.btn-drill').forEach(b => b.classList.remove('running'));
    
    // Stop command (rejects if the robot is already disconnected)
    sendPacket([0x80,1,0,1]).catch(() => {});
    log("Drill Stopped");
}

// --- NEW FUNCTION: Skip Countdown ---
export function skipCountdown() {
    // Only execute if NOT running and overlay IS open (i.e., we are in countdown state)
    if (isRunning) return;
    if (!ui.overlay.classList.contains('open')) return;
    
    // Cancel any pending start mechanisms
    clearInterval(countdownTimer);
    clearTimeout(startTimeout);
    
    // Visual feedback
    ui.display.textContent = "GO!";
    
    // Start immediately
    beginDrillExecution();
}

function formatTime(s) {
    return `${Math.floor(s/60)}:${(s%60).toString().padStart(2,'0')}`;
}

function buildPacket(balls) {
    const b = new ArrayBuffer(7 + balls.length*24);
    const v = new DataView(b);
    v.setUint8(0, 0x81); v.setUint16(1, 4+balls.length*24, true);
    v.setUint8(3, 1); v.setUint16(4, 1, true); v.setUint8(6, 0);
    const u = new Uint8Array(b);
    let off = 7;
    balls.forEach(ba => { u.set(ba, off); off+=24; });
    return u;
}