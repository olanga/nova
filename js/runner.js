import { KEYS, MAX_BALLS } from './constants.js';
import { currentDrills, selectedLevel, levelFor, runMode, appStats, setLastPlayed, countdownSeconds,
         currentCollectionId, getCollectionSettings, recordPlayed } from './state.js';
import { sendPacket, packBall, bleState } from './bluetooth.js';
import { log, showToast, clamp, toggleBodyScroll } from './utils.js';
import { updateStatsUI, updateLastPlayedHighlight } from './ui.js';
import { addTrainingSeconds } from './stats.js';

let isRunning = false;
let isPaused = false;
let isTestMode = false; // true while the editor's "Test drill" loop is running
let currentCount = 0;
let targetCount = 0;
let remainingTime = 0;
let awaitingDone = false;   // a sequence was sent and the robot has not reported "done" yet

// Seamless play: the robot repeats the sequence itself (header "combos" in reps mode,
// "endless" in time mode). Used with pause 0 for drills without variants, scatter or random order.
let nativeRun = false;
// Random order, variants or scatter: the robot still repeats the drill itself, and after the last ball of
// every repetition the app sends the next repetition's balls with 0x84 ("change running drill", no gap)
let dynamicRun = false;
let repEnd = 0;             // ball count (robot's counter in this packet) at which the current repetition ends
let repIdx = 0;             // repetition of the current packet the robot is playing (0-based)
let nativeDone = 0;         // reps mode: repetitions finished in earlier packets
let packetCombos = 0;       // repetitions asked for in the current packet (reps mode)
let lastCombo = 0;          // repetition (0-based) of the latest ball report in the current packet

// Ball reports from the robot (one after every ball): statistics count balls really thrown
let packetBalls = 0;        // balls the robot reported for the current packet
let countBalls = false;     // true for normal drills (not the editor's test drill)
let pendingRecent = null;   // drill to put into Last played drills when its first ball is thrown
let lastBallAt = 0;         // time of the latest ball report
let doneDelay = 100;        // measured: last ball -> robot's "done" (ms), for the pause correction

// After a stop the robot still reports "done" (sometimes after one more ball).
// That "done" must not count as the end of the next packet.
let stopPending = false;
let stopPendingTimer = null;
let resumeWait = null;

// PAUSE uses the robot's own pause (80 01 00 02) and continue (80 01 00 03): the robot keeps its place,
// nothing is replayed. robotPaused = the robot was paused in the middle of a packet.
let robotPaused = false;
let testBall = null;           // Test ball with reps: { reps } while its window is open
let doneWhilePaused = false;   // the packet ended just as PAUSE was pressed: continue with the next one on RESUME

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
    if (document.visibilityState === 'visible' && isRunning) {
        requestWakeLock();
    }
    // The page may be closed or reloaded while it is hidden: save the training time so far
    if (document.visibilityState === 'hidden') saveRunningTime();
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

// Seconds the drill has been running since the clock was last started (0 when nothing runs)
export function currentActiveSeconds() {
    return activeSince ? (Date.now() - activeSince) / 1000 : 0;
}

// Books the training time of a drill that is still running and keeps the clock going.
// Called when the page is hidden, reloaded or closed, so no training time is lost.
export function saveRunningTime() {
    if (!activeSince) return;
    stopActiveClock();
    activeSince = Date.now();
}

function stopActiveClock() {
    if (!activeSince) return;
    const seconds = (Date.now() - activeSince) / 1000;
    activeSince = 0;
    appStats.seconds = (appStats.seconds || 0) + seconds;
    localStorage.setItem(KEYS.stats, JSON.stringify(appStats));
    addTrainingSeconds(seconds);   // daily history for the Statistics screen
    updateStatsUI();
}

// Count / Time / Pause of the open collection (already checked and saved, see commitRunInputs)
function runSettings() {
    return getCollectionSettings(currentCollectionId);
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
    const rawParams = currentDrills[drillName] ? currentDrills[drillName][levelFor(drillName)] : null;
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
    if (executableSteps.length > MAX_BALLS) {
        showToast(tooManyBalls(executableSteps.length));
        document.querySelectorAll('.btn-drill').forEach(b => b.classList.remove('running'));
        return;
    }
    
    activeDrillParams = executableSteps;
    // Random order only makes sense with 2 or more balls (also for drills saved before this rule)
    activeDrillRandom = !!currentDrills[drillName].random && executableSteps.length > 1;
    isTestMode = false;
    
    // --- NEW: SAVE LAST PLAYED STATE ---
    setLastPlayed(drillName);
    pendingRecent = { key: drillName, level: levelFor(drillName), from: currentCollectionId };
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

    // Start countdown length is user-configurable (Settings screen, 0-5 s)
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

function tooManyBalls(n) {
    return `This drill has ${n} balls. The robot plays at most ${MAX_BALLS} - please shorten it in the editor`;
}

// --- TEST DRILL: plays the drill from the editor endlessly until STOP ---
// Test ball with reps (editor): one ball played Reps times, in the test window with a ball counter
export async function startTestBall(packedBall, reps, label) {
    if (isRunActive()) return;
    isTestMode = true; isRunning = true; isPaused = false;
    nativeRun = false; dynamicRun = false; countBalls = false;
    testBall = { reps };
    setTestWindow('TESTING BALL', label, `0 / ${reps}`);
    toggleBodyScroll(true);
    if (ui.testOverlay) ui.testOverlay.classList.add('open');
    requestWakeLock();
    packetBalls = 0;
    awaitingDone = true;
    await sendPacket(buildPacket([packedBall], 0x01, 1));
}

function setTestWindow(title, sub, count) {
    const t = document.getElementById('test-title'), s = document.getElementById('test-sub'), c = document.getElementById('test-count');
    if (!t) return;
    t.textContent = title;
    s.textContent = sub || ''; s.classList.toggle('hidden', !sub);
    c.textContent = count || ''; c.classList.toggle('hidden', !count);
}

export function startTestRun(drillSteps, isRandom) {
    const executableSteps = drillSteps.filter(step => {
        const isActive = step[0][6];
        return isActive === undefined || isActive === 1;
    });

    if (executableSteps.length === 0) {
        showToast("No active balls to test");
        return;
    }
    if (executableSteps.length > MAX_BALLS) {
        showToast(tooManyBalls(executableSteps.length));
        return;
    }

    activeDrillParams = executableSteps;
    activeDrillRandom = !!isRandom && executableSteps.length > 1;
    isTestMode = true;
    isRunning = true;
    isPaused = false;
    nativeRun = false;
    countBalls = false;

    setTestWindow('TESTING DRILL');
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
    localStorage.setItem(KEYS.stats, JSON.stringify(appStats));
    updateStatsUI();
    // ---------------------------------------------------------------

    ui.btnPause.style.display = 'block';
    ui.btnPause.textContent = "PAUSE";
    ui.btnPause.classList.remove('pulse-anim');
    ui.label.textContent = "REMAINING";

    ui.progress.style.transition = 'none';
    ui.progress.style.strokeDashoffset = '0';

    if (runMode === 'time') {
        remainingTime = runSettings().time;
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
        targetCount = runSettings().reps;
        currentCount = 0;
        ui.display.textContent = targetCount;
        ui.progress.style.transition = 'stroke-dashoffset 0.5s ease';
    }

    nativeRun = canRunNative();
    dynamicRun = nativeRun && (activeDrillRandom
        || activeDrillParams.some(step => step.length > 1 || Number(step[0][10]) > 0));   // variants or scatter
    nativeDone = 0;
    countBalls = true;
    log(!nativeRun ? "One packet per repetition"
        : dynamicRun ? "Seamless: new balls for every repetition (84)" : "Seamless: the robot repeats the sequence");

    runIteration();
}

// Seamless play: every drill with pause 0 (random order, variants and scatter via 0x84)
function canRunNative() {
    return !isTestMode && !(runSettings().pause > 0);
}

function showRepsLeft(done) {
    ui.display.textContent = Math.max(0, targetCount - done);
    ui.progress.style.strokeDashoffset = 565 * Math.min(1, done / targetCount);
}

// One packet for all remaining repetitions (max 255 per packet) or endless in time mode
async function sendNative() {
    let mode = 0x03, count = 0;
    if (runMode === 'reps') {
        const left = targetCount - nativeDone;
        if (left <= 0) { stopRun(); return; }
        mode = 0x01;
        count = Math.min(255, left);
        showRepsLeft(nativeDone);
    }
    packetCombos = count;
    lastCombo = 0; packetBalls = 0;
    const balls = makeBalls();
    repIdx = 0;
    repEnd = balls.throws;
    const packet = buildPacket(balls, mode, count);
    awaitingDone = true;
    log(mode === 0x03 ? "TX endless" : `TX ${count} repetitions`);
    await sendPacket(packet);
}

// Called by bluetooth.js for every ball report: 00 05 07 00 | seconds | repetition | balls | position
export function handleBall({ combo, count }) {
    lastBallAt = Date.now();
    if (testBall && isRunning) {
        const c = document.getElementById('test-count');
        if (c) c.textContent = `${Math.min(count, testBall.reps)} / ${testBall.reps}`;
    }
    if (count > packetBalls) {
        if (countBalls && pendingRecent) {          // the drill really played: Last played drills
            recordPlayed(pendingRecent.key, pendingRecent.level, pendingRecent.from);
            pendingRecent = null;
        }
        if (countBalls) {
            appStats.balls += count - packetBalls;
            localStorage.setItem(KEYS.stats, JSON.stringify(appStats));
            updateStatsUI();
        }
        packetBalls = count;
    }
    if (isRunning && !isPaused && nativeRun && runMode === 'reps') {
        lastCombo = combo;
        showRepsLeft(nativeDone + combo);
    }
    // Last ball of a repetition: give the robot the balls of the next repetition
    if (isRunning && !isPaused && dynamicRun && count >= repEnd) {
        repIdx++;
        if (runMode !== 'reps' || repIdx < packetCombos) {
            const next = makeBalls();
            repEnd += next.throws;
            sendPacket(buildChange(next)).catch(() => {});
            log(`TX next repetition (84)`);
        } else {
            repEnd = Infinity;   // that was the last repetition of this packet
        }
    }
}

// 0x84: change the running drill. [84, length lo, length hi] + balls (24 bytes each), no mode bytes
function buildChange(balls) {
    const u = new Uint8Array(3 + balls.length * 24);
    const len = balls.length * 24;
    u[0] = 0x84; u[1] = len & 0xff; u[2] = len >> 8;
    balls.forEach((b, i) => u.set(b, 3 + i * 24));
    return u;
}

function markStopPending() {
    stopPending = true;
    clearTimeout(stopPendingTimer);
    stopPendingTimer = setTimeout(() => {
        stopPending = false;
        if (!isRunning) countBalls = false;
    }, 1500);
}

// RESUME / restart: wait for the robot's "done" of the stop first (max 1.2 s)
function startWhenRobotReady() {
    if (!stopPending) { runIteration(); return; }
    clearTimeout(resumeWait);
    resumeWait = setTimeout(() => {
        resumeWait = null;
        stopPending = false;
        if (isRunning && !isPaused) runIteration();
    }, 1200);
}

async function runIteration() {
    if(!isRunning || isPaused) return;
    if (nativeRun) return sendNative();

    if (!isTestMode && runMode === 'reps') {
        const remaining = targetCount - currentCount;
        ui.display.textContent = remaining;
        
        const fractionCompleted = currentCount / targetCount;
        ui.progress.style.strokeDashoffset = 565 * fractionCompleted;
        currentCount++;
    }

    const packet = buildPacket(makeBalls());
    packetBalls = 0;
    awaitingDone = true;
    await sendPacket(packet);
}

// The balls of one repetition: random order, one variant per ball, scatter
function makeBalls() {
    let sequence = activeDrillParams; 
    if (activeDrillRandom) {
        sequence = [...activeDrillParams]; 
        for (let i = sequence.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [sequence[i], sequence[j]] = [sequence[j], sequence[i]];
        }
    }

    const balls = [];
    balls.throws = 0;   // balls the robot throws for this repetition (a ball with REPS 3 = 3 throws)
    sequence.forEach((stepOptions, i) => {
        const chosenOption = stepOptions[Math.floor(Math.random() * stepOptions.length)];
        const tempBall = [...chosenOption];

        // Scatter only for a ball without variants (older drills may still have a value stored)
        const scatter = stepOptions.length === 1 ? (tempBall[10] || 0) : 0;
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
        balls.throws += Number.isFinite(reps) && reps > 0 ? reps : 1;
    });
    return balls;
}

// Callback from bluetooth.js when robot finishes
// True while a countdown or a drill (normal or test) is on screen
export function isRunActive() {
    return isRunning
        || ui.overlay.classList.contains('open')
        || !!(ui.testOverlay && ui.testOverlay.classList.contains('open'));
}

export function handleDone() {
    // The robot's answer to a stop or pause: not the end of a packet
    if (stopPending) {
        stopPending = false;
        clearTimeout(stopPendingTimer);
        if (!isRunning) countBalls = false;
        if (resumeWait) {
            clearTimeout(resumeWait); resumeWait = null;
            if (isRunning && !isPaused) runIteration();
        }
        return;
    }
    if(!isRunning) { countBalls = false; return; }
    awaitingDone = false;
    if (testBall) { stopRun(); return; }   // Test ball finished all its balls: close the window
    if (isPaused) {
        // The packet finished just as PAUSE was pressed: there is nothing left to continue
        robotPaused = false;
        doneWhilePaused = true;
        return;
    }

    if (nativeRun) {
        if (runMode === 'reps') {
            nativeDone += packetCombos;
            showRepsLeft(nativeDone);
            if (nativeDone >= targetCount) { stopRun(); return; }
        }
        runIteration();   // more than 255 repetitions: next packet (endless ended by itself: start again)
        return;
    }
    
    if (!isTestMode && runMode === 'reps' && currentCount >= targetCount) {
        stopRun();
        return;
    }
    
    // Pause correction: the robot's "done" and the next packet take about 0.2 s,
    // so the next packet goes that much earlier (measured "done" delay + 0.1 s)
    if (lastBallAt && Date.now() - lastBallAt < 3000) doneDelay = clamp(Date.now() - lastBallAt, 0, 400);
    const pauseSet = runSettings().pause * 1000;
    const pauseMs = pauseSet > 0 ? Math.max(0, pauseSet - (doneDelay + 100)) : 0;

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
        if (doneWhilePaused) {
            // The packet ended during the pause: carry on as after a normal "done"
            doneWhilePaused = false;
            handleDone();
        } else if (robotPaused) {
            // The robot continues exactly where it paused
            robotPaused = false;
            sendPacket([0x80,1,0,3]).catch(() => {});
            log("Continue");
        } else {
            // Paused between two repetitions: send the next one
            startWhenRobotReady();
        }
    } else {
        isPaused = true;
        stopActiveClock();
        // The screen stays on during a pause (the remote button only works while the page is visible)
        // In the middle of a packet the robot pauses itself; between repetitions only the app's timer stops
        if (awaitingDone) {
            robotPaused = true;
            sendPacket([0x80,1,0,2]).catch(() => {});
            log("Pause");
        }
        ui.btnPause.textContent = "RESUME";
        ui.btnPause.classList.add('pulse-anim');
        clearTimeout(pauseTimer);
        
        const computedStyle = window.getComputedStyle(ui.progress);
        const currentOffset = computedStyle.getPropertyValue('stroke-dashoffset');
        ui.progress.style.transition = 'none';
        ui.progress.style.strokeDashoffset = currentOffset;
    }
}

export function stopRun() {
    stopActiveClock();
    isRunning = false;
    isPaused = false;
    isTestMode = false;
    if (awaitingDone) markStopPending();   // the robot still answers with "done" (also when it was paused)
    awaitingDone = false;
    robotPaused = false;
    doneWhilePaused = false;
    testBall = null;
    clearTimeout(resumeWait); resumeWait = null;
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
    pendingRecent = null;
    // Last played drills is redrawn only now, so a running drill's button does not jump away
    document.dispatchEvent(new CustomEvent('run-ended'));
    
    // Stop command (rejects if the robot is already disconnected)
    sendPacket([0x80,1,0,1]).catch(() => {});
    log("Drill Stopped");
}

// Remote key (js/remote.js): during the countdown it skips it,
// during a drill, Test drill or Test ball it pauses / resumes. Returns what it did, or null.
export function remoteButton() {
    if (isTestMode) {
        // Test drill / Test ball: pause and resume too (the window shows PAUSED)
        if (!isRunning) return null;
        togglePause();
        markTestPaused(isPaused);
        return isPaused ? 'paused' : 'resumed';
    }
    if (!ui.overlay.classList.contains('open')) return null;
    if (!isRunning) { skipCountdown(); return 'skipped'; }
    togglePause();
    return isPaused ? 'paused' : 'resumed';
}

// Remote "pause" / "resume" only (MQTT): does nothing when the drill is already in that state
export function remotePause() {
    if (!isRunning || isPaused) return false;
    if (!isTestMode && !ui.overlay.classList.contains('open')) return false;
    togglePause();
    if (isTestMode) markTestPaused(true);
    return true;
}

export function remoteResume() {
    if (!isRunning || !isPaused) return false;
    if (!isTestMode && !ui.overlay.classList.contains('open')) return false;
    togglePause();
    if (isTestMode) markTestPaused(false);
    return true;
}

// Remote "stop": drill, countdown, Test drill or Test ball
export function remoteStop() {
    if (!isRunActive()) return false;
    stopRun();
    return true;
}

function markTestPaused(paused) {
    const t = document.getElementById('test-title');
    if (!t) return;
    if (paused) { t.dataset.title = t.textContent; t.textContent = 'PAUSED'; }
    else if (t.dataset.title) { t.textContent = t.dataset.title; delete t.dataset.title; }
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

// Header: 0x81, length, mode (01 = repetitions, 03 = endless), repetitions, mirror 0, order 0
function buildPacket(balls, mode = 0x01, count = 1) {
    const b = new ArrayBuffer(7 + balls.length*24);
    const v = new DataView(b);
    v.setUint8(0, 0x81); v.setUint16(1, 4+balls.length*24, true);
    v.setUint8(3, mode); v.setUint8(4, count); v.setUint8(5, 0); v.setUint8(6, 0);
    const u = new Uint8Array(b);
    let off = 7;
    balls.forEach(ba => { u.set(ba, off); off+=24; });
    return u;
}