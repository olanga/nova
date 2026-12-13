import { 
    currentDrills, 
    userCustomDrills, 
    currentCollectionId,
    collectionDrills,
    getCollection,
    makeDrillKey,
    findUserDrill,
    deleteDrill,
    appStats, 
    drillOrder, 
    saveDrillOrder, 
    saveDrillsToStorage,
    saveCollections,
    selectedLevel,
    lastPlayedDrill,
    getSessionSummary,
    goalMinutes,
    levelFor
} from './state.js';
import { currentActiveSeconds } from './runner.js';
import { startDrag, endDrag, dragOverItem } from './reorder.js';
import { KEYS } from './constants.js';
import { bleState } from './bluetooth.js';
import { showToast, formatDuration, askText, playGoalChime, activeBalls } from './utils.js'; 
import { openEditor } from './editor.js';
import { makeSwipeable } from './swipe.js';

// --- Create a new drill in a collection ---
window.handleCreateNewDrill = async (collectionId) => {
    const list = userCustomDrills[collectionId];
    if (!list) return;
    if (list.length >= 100) {
        showToast("Collection is full (Max 100)");
        return;
    }

    const newName = await askText({
        title: 'New drill', max: 25, ok: 'Create',
        validate: (t) => !t ? 'Enter a name' : (!/^[a-zA-Z0-9.\-#\[\]><\+\)\( ]+$/.test(t) ? 'Invalid characters' : null)
    });
    if (!newName) return;

    const newKey = makeDrillKey(newName);

    list.push({ name: newName, key: newKey });

    currentDrills[newKey] = { 
        1: [[[4123, 2233, 50, 0, 50, 1, 1, 5, 2, 'top']]], 
        2: [], 
        3: [],
        random: false 
    };

    saveCollections();
    saveDrillsToStorage();

    renderDrillButtons();
    showToast(`Created ${newName}`);
    openEditor(newKey);
};

// --- Drill list of the collection that is currently open ---

export function renderDrillButtons() {
    const container = document.getElementById('drill-list');
    if (!container) return;
    container.innerHTML = '';
    if (!currentCollectionId) return;
    const col = getCollection(currentCollectionId);
    if (!col) return;

    collectionDrills(col.id).forEach(item => {
        const label = col.type === 'nova' ? formatDrillName(item.key) : item.name;
        createButton(container, item.key, label, true, col.id);
    });

    if (col.type !== 'nova') {
        const addBtn = document.createElement('button');
        addBtn.className = 'collection-add';
        addBtn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg> New drill';
        addBtn.onclick = () => window.handleCreateNewDrill(col.id);
        container.appendChild(addBtn);
    }

    updateLastPlayedHighlight();
}

export function updateLastPlayedHighlight() {
    document.querySelectorAll('.btn-drill').forEach(b => b.classList.remove('last-played'));
    
    if (lastPlayedDrill) {
        const btn = document.querySelector(`.btn-drill[data-key="${lastPlayedDrill}"]`);
        if (btn) btn.classList.add('last-played');
    }
}

function createButton(container, key, label, allowSort, category) {
    const btn = document.createElement('button');
    btn.className = 'btn-drill';
    btn.dataset.key = key;
    
    // Number of balls the robot plays (active balls of the selected level; variants do not count)
    const balls = document.createElement('div');
    balls.className = 'drill-balls';
    const n = currentDrills[key] ? activeBalls(currentDrills[key][levelFor(key)]) : 0;
    balls.textContent = n;
    balls.title = `${n} ball${n === 1 ? '' : 's'}`;
    btn.appendChild(balls);

    const span = document.createElement('span');
    span.textContent = label;
    btn.appendChild(span);

    if (currentDrills[key] && currentDrills[key].random) {
        const rMark = document.createElement('div');
        rMark.className = 'mark-random';
        rMark.textContent = 'R';
        btn.appendChild(rMark);
    }
    
    if (allowSort) {
        const grip = document.createElement('div');
        grip.className = 'drill-grab-handle';
        grip.innerHTML = '≡'; 
        grip.title = "Drag to reorder";
        
        btn.draggable = false; 

        const enableDrag = () => { btn.draggable = true; };
        const disableDrag = () => { btn.draggable = false; };

        grip.addEventListener('mousedown', enableDrag);
        grip.addEventListener('touchstart', enableDrag, {passive: true});
        grip.addEventListener('mouseup', disableDrag);
        grip.addEventListener('mouseleave', disableDrag);
        grip.addEventListener('touchend', disableDrag);

        btn.addEventListener('dragstart', (e) => startDrag(e, btn, key));

        btn.addEventListener('dragend', () => {
            endDrag(btn);
            btn.draggable = false; 
            handleReorder(container, category);
        });
        
        btn.addEventListener('dragover', (e) => {
            e.preventDefault(); 
            dragOverItem(e, container, container.querySelector('.dragging'), btn);
        });

        grip.onclick = (e) => e.stopPropagation();
        btn.appendChild(grip);
    }
    
    let pressTimer;
    let startX = 0, startY = 0;
    let longPressFired = false;

    btn.onclick = (e) => {
        if(btn.classList.contains('dragging')) return;
        // Releasing after a long press (which opened the editor) must not also start the drill
        if (longPressFired) { longPressFired = false; return; }
        window.handleDrillClick(key, btn);
    };
    
    const start = (e) => {
        if (e.target.closest('.drill-grab-handle')) return;
        if(btn.classList.contains('running')) return;
        
        if (e.type === 'touchstart') {
            startX = e.touches[0].clientX;
            startY = e.touches[0].clientY;
        } else {
            startX = e.clientX;
            startY = e.clientY;
        }

        longPressFired = false;
        pressTimer = setTimeout(() => {
            longPressFired = true;
            if (navigator.vibrate) navigator.vibrate(50);
            openEditor(key);
        }, 600);
    };

    // The click event follows the release, so the flag is cleared a little later
    const cancel = () => {
        clearTimeout(pressTimer);
        setTimeout(() => { longPressFired = false; }, 400);
    };

    const move = (e) => {
        if (!pressTimer) return;

        let curX, curY;
        if (e.type === 'touchmove') {
            curX = e.touches[0].clientX;
            curY = e.touches[0].clientY;
        } else {
            curX = e.clientX;
            curY = e.clientY;
        }

        const diffX = Math.abs(curX - startX);
        const diffY = Math.abs(curY - startY);

        if (diffX > 10 || diffY > 10) {
            clearTimeout(pressTimer);
            pressTimer = null;
        }
    };
    
    btn.addEventListener('mousedown', start);
    btn.addEventListener('mousemove', move);
    btn.addEventListener('mouseup', cancel);
    btn.addEventListener('mouseleave', cancel);

    btn.addEventListener('touchstart', start, { passive: true });
    btn.addEventListener('touchmove', move, { passive: true });
    btn.addEventListener('touchend', cancel);
    btn.addEventListener('touchcancel', cancel);

    // Own drills can be deleted by swiping left (after a confirmation); Nova drills cannot
    if (key.startsWith('cust_')) makeSwipeable(btn, () => askDeleteDrill(key));

    container.appendChild(btn);
}

let pendingDeleteDrill = null;
let afterDeleteDrill = null;   // optional: what to do after the drill was deleted (e.g. close the editor)

export function askDeleteDrill(key, onDeleted = null) {
    const owner = findUserDrill(key);
    if (!owner) return;
    pendingDeleteDrill = key;
    afterDeleteDrill = onDeleted;
    document.getElementById('delete-drill-name').textContent = owner.entry.name;
    document.getElementById('delete-drill-modal').classList.add('open');
}

window.closeDeleteDrill = () => {
    pendingDeleteDrill = null;
    afterDeleteDrill = null;
    document.getElementById('delete-drill-modal').classList.remove('open');
};

window.performDeleteDrill = () => {
    const key = pendingDeleteDrill;
    const after = afterDeleteDrill;
    const owner = key ? findUserDrill(key) : null;
    window.closeDeleteDrill();
    if (!owner) return;
    const name = owner.entry.name;
    if (!deleteDrill(key)) return;
    if (after) after();
    renderDrillButtons();
    document.dispatchEvent(new CustomEvent('drills-updated'));
    showToast(`Deleted ${name}`);
};

function handleReorder(container, collectionId) {
    const buttons = Array.from(container.querySelectorAll('.btn-drill'));
    const newKeys = buttons.map(b => b.dataset.key);
    const col = getCollection(collectionId);
    if (!col) return;

    if (col.type === 'nova') {
        if (newKeys.length === drillOrder[collectionId].length) {
            drillOrder[collectionId] = newKeys;
            saveDrillOrder();
        }
    } else {
        const oldList = userCustomDrills[collectionId];
        if (newKeys.length === oldList.length) {
            const newList = [];
            newKeys.forEach(k => {
                const item = oldList.find(d => d.key === k);
                if (item) newList.push(item);
            });
            userCustomDrills[collectionId] = newList;
            saveCollections();
        }
    }
}

export function updateDrillButtonStates() {
    const btns = document.querySelectorAll('.btn-drill');
    btns.forEach(b => {
         b.style.opacity = bleState.isConnected ? "1" : "0.6"; 
    });
    
    const btnConnect = document.getElementById('btn-connect');
    
    // The button text alone shows the connection state
    if (btnConnect) {
        btnConnect.classList.toggle('connecting', !!bleState.connecting && !bleState.isConnected);
        if (bleState.isConnected) {
            btnConnect.textContent = "Disconnect Nova S Pro";
            btnConnect.classList.add('connected');
        } else if (bleState.connecting) {
            btnConnect.textContent = "Connecting…";
            btnConnect.classList.remove('connected');
        } else {
            btnConnect.textContent = "Connect to Nova S Pro";
            btnConnect.classList.remove('connected');
        }
    }
}

// Total training time for the footer: "42 min" or "5h 20m"
function formatTrainingTime(totalSeconds) {
    const minutes = Math.floor((totalSeconds || 0) / 60);
    // \u00A0 = non-breaking space, so a line break can only happen between the three items
    if (minutes < 60) return `${minutes}\u00A0min`;
    return `${Math.floor(minutes / 60)}h\u00A0${String(minutes % 60).padStart(2, '0')}m`;
}

// "This session" card below the Connect button (only while connected)
let sessionTicker = null;   // refreshes the card every second while connected (live training time)
let wasConnected = false;
let goalSignalled = false;  // the goal tone was already played in this session

export function updateSessionCard() {
    const card = document.getElementById('session-card');
    if (!card) return;
    const connected = bleState.isConnected;
    card.hidden = !connected;
    const settingsCard = document.querySelector('#screen-home .settings-card');
    if (settingsCard) settingsCard.style.marginBottom = connected ? '12px' : '';

    if (connected && !wasConnected) {
        goalSignalled = false;
        if (!sessionTicker) sessionTicker = setInterval(updateSessionCard, 1000);
    } else if (!connected && sessionTicker) {
        clearInterval(sessionTicker);
        sessionTicker = null;
    }
    wasConnected = connected;
    if (!connected) return;

    const s = getSessionSummary();
    // Training time of the session = finished drills + the drill that is running right now
    const seconds = s.duration / 1000 + currentActiveSeconds();
    const goal = goalMinutes * 60;
    const reached = goal > 0 && seconds >= goal;

    document.getElementById('ses-balls').textContent = s.balls.toLocaleString();
    document.getElementById('ses-drills').textContent = s.drills.toLocaleString();
    document.getElementById('ses-time').textContent = formatDuration(seconds * 1000);

    card.classList.toggle('has-goal', goal > 0);
    card.classList.toggle('goal-reached', reached);
    document.getElementById('ses-goal').textContent = reached ? 'Goal reached \u2713' : `Goal ${formatDuration(goal * 1000)}`;
    document.getElementById('ses-bar').style.width = (goal > 0 ? Math.min(100, seconds / goal * 100) : 0) + '%';

    if (reached && !goalSignalled) {
        goalSignalled = true;
        playGoalChime();
        showToast('Session goal reached');
    } else if (!reached) {
        goalSignalled = false;
    }
}

export function updateStatsUI() {
    updateSessionCard();
    const el = document.getElementById('stats-display');
    // toLocaleString() adds the thousands separator of the user's language (12,430 or 12.430)
    if(el) el.textContent = `Balls:\u00A0${appStats.balls.toLocaleString()} | Drills:\u00A0${appStats.drills.toLocaleString()} | Time:\u00A0${formatTrainingTime(appStats.seconds)}`;
}

export function setTheme(themeName) {
    document.documentElement.setAttribute('data-theme', themeName);
    localStorage.setItem(KEYS.theme, themeName);
    markActiveTheme();
}

// Frame around the colour button of the theme that is in use (Settings screen)
export function markActiveTheme() {
    const current = document.documentElement.getAttribute('data-theme');
    document.querySelectorAll('.swatch').forEach(b => b.classList.toggle('active', b.dataset.themeName === current));
}

function formatDrillName(key) {
    if (key.startsWith('cust_')) return key; 
    return key.replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
}

// --- NEW: About Modal Handlers ---
window.openAboutModal = () => {
    const m = document.getElementById('about-modal');
    if(m) m.classList.add('open');
};

window.closeAboutModal = () => {
    const m = document.getElementById('about-modal');
    if(m) m.classList.remove('open');
};

// --- NEW: Session Summary UI ---
export function showSessionSummary() {
    const summary = getSessionSummary();
    
    const dVal = document.getElementById('sum-drills-val');
    const bVal = document.getElementById('sum-balls-val');
    const tVal = document.getElementById('sum-time-val'); // <--- NEW
    
    if(dVal) dVal.textContent = summary.drills.toLocaleString();
    if(bVal) bVal.textContent = summary.balls.toLocaleString();
    if(tVal) tVal.textContent = formatDuration(summary.duration); // <--- NEW
    
    const modal = document.getElementById('summary-modal');
    if(modal) modal.classList.add('open');
}

window.closeSummaryModal = () => {
    const modal = document.getElementById('summary-modal');
    if(modal) modal.classList.remove('open');
};