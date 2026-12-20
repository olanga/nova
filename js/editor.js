import { renameRecentKey, currentDrills, userCustomDrills, levelFor, saveDrillsToStorage, saveCollections, collections, currentCollectionId, getCollection, findUserDrill, makeDrillKey, createCollection, validateCollectionName, COLLECTION_NAME_MAX, calculateRPMs, reverseCalculate } from './state.js';
import { SPIN_LIMITS, MAX_COLLECTIONS, MAX_DRILLS_PER_COLLECTION, MAX_BALLS, KEYS } from './constants.js';
import { sendPacket, packBall, bleState } from './bluetooth.js';
import { showToast, clamp, toggleBodyScroll, askText } from './utils.js';
import { uploadDrill, SHARE_SERVER_HOST } from './cloud.js';
import { startTestRun, startTestBall } from './runner.js';
import { askDeleteDrill } from './ui.js';

// --- Local State ---
let tempDrillData = null;
let editingDrillKey = null;
let selectedSaveCat = null; 

// --- Public Module Functions ---

export function openEditor(key) {
    editingDrillKey = key;
    updateTitleDisplay(key);

    const chk = document.getElementById('chk-drill-random');
    if (chk) chk.checked = !!(currentDrills[key] && currentDrills[key].random);

    if (currentDrills[key] && currentDrills[key][levelFor(key)]) {
        tempDrillData = JSON.parse(JSON.stringify(currentDrills[key][levelFor(key)]));
    } else {
        const def = calculateRPMs(5, 2, 'top');
        tempDrillData = [[[def.top, def.bot, 50, 0, 50, 1, 1, 5, 2, 'top']]];
    }

    renderEditor();
    editorSnapshot = editorState();
    
    const btnDel = document.querySelector('.btn-delete-drill');
    if(btnDel) {
        btnDel.disabled = !key.startsWith('cust_');
        btnDel.style.opacity = key.startsWith('cust_') ? '1' : '0.5';
    }

    document.getElementById('editor-modal').classList.add('open');
    toggleBodyScroll(true);
}

// What the editor would save: used to notice unsaved changes
let editorSnapshot = null;
function editorState() {
    return JSON.stringify([tempDrillData, !!document.getElementById('chk-drill-random')?.checked]);
}

// X button / tap outside the window: ask first if something was changed
export function requestCloseEditor() {
    if (editingDrillKey && editorSnapshot !== null && editorState() !== editorSnapshot) {
        document.getElementById('unsaved-modal').classList.add('open');
        return;
    }
    closeEditor();
}

// "Unsaved changes" dialog: keep editing (X / tap outside), save, or discard
window.closeUnsaved = () => document.getElementById('unsaved-modal').classList.remove('open');
window.saveFromUnsaved = () => { window.closeUnsaved(); saveDrillChanges(); };
window.discardFromUnsaved = () => { window.closeUnsaved(); closeEditor(); };

export function closeEditor() {
    editorSnapshot = null;
    document.getElementById('editor-modal').classList.remove('open');
    editingDrillKey = null;
    tempDrillData = null;
    toggleBodyScroll(false);
}

export function saveDrillChanges() {
    if (!editingDrillKey || !tempDrillData) return;

    const chk = document.getElementById('chk-drill-random');
    if (chk) currentDrills[editingDrillKey].random = chk.checked;

    tempDrillData.forEach(step => {
        step.forEach(ball => {
            if(ball[7] === undefined) { 
                const r = reverseCalculate(ball[0], ball[1]);
                ball[7]=r.speed; ball[8]=r.spin; ball[9]=r.type;
            }
            const maxSpin = SPIN_LIMITS[ball[7].toString()] ?? 10;
            if(ball[8] > maxSpin) ball[8] = maxSpin;

            const res = calculateRPMs(ball[7], ball[8], ball[9]);
            ball[0] = res.top; 
            ball[1] = res.bot;
            
            ball[2] = clamp(ball[2], -50, 100);  
            ball[3] = clamp(ball[3], -10, 10);   
            ball[4] = clamp(ball[4], 0, 100);    
            ball[5] = clamp(ball[5], 1, 200);
            
            if(ball[6] === undefined) ball[6] = 1;
            ball[6] = ball[6] === 1 ? 1 : 0; 
            
            // Validate Scatter (Index 10) on save
            const currentDrop = Math.abs(ball[3]);
            const scatter = ball[10] || 0;
            if (currentDrop + scatter > 10) {
                ball[10] = clamp(10 - currentDrop, 0, 10);
            }
        });
    });

    currentDrills[editingDrillKey][levelFor(editingDrillKey)] = tempDrillData;
    saveDrillsToStorage();

    closeEditor();
    showToast("Configuration saved");
    document.dispatchEvent(new CustomEvent('drills-updated'));
}

// Speed / spin <-> motor RPM: calculateRPMs and reverseCalculate come from state.js (one copy for the whole app)

// --- RENDER EDITOR ---

// Editor rules: random order needs at least 2 balls; a ball with variants has no scatter
// (the variants already give different spots). Applied after every change, before the display.
function applyEditorRules() {
    const chk = document.getElementById('chk-drill-random');
    if (chk && tempDrillData.length < 2) chk.checked = false;
    tempDrillData.forEach(step => {
        if (step.length > 1) step.forEach(opt => { if (opt[10]) opt[10] = 0; });
    });
}

function renderEditor() {
    const modalBody = document.getElementById('editor-body');
    modalBody.innerHTML = '';
    applyEditorRules();
    
    // Hide "Shuffle balls" toggle if drill has only 1 step
    const shuffleContainer = document.querySelector('.random-toggle-container');
    if (shuffleContainer) {
        shuffleContainer.style.display = (tempDrillData && tempDrillData.length > 1) ? 'flex' : 'none';
    }

    const isConnected = bleState.isConnected;

    tempDrillData.forEach((stepOptions, stepIndex) => {
        const isActive = stepOptions[0][6] === undefined ? 1 : stepOptions[0][6];

        if (stepIndex > 0) {
            const swapDiv = document.createElement('div');
            swapDiv.className = 'swap-zone';
            swapDiv.innerHTML = `<button class="btn-swap" onclick="window.handleSwapSteps(${stepIndex - 1}, ${stepIndex})">⇅</button>`;
            modalBody.appendChild(swapDiv);
        }

        const groupDiv = document.createElement('div');
        groupDiv.className = `ball-group ${isActive ? '' : 'inactive'}`;
        
        const isSingle = stepOptions.length === 1;
        
        // --- SCATTER LOGIC ---
        const currentDrop = stepOptions[0][3];
        const currentScatter = stepOptions[0][10] || 0; 
        const maxScatter = 10 - Math.abs(currentDrop); 

        const scatterHtml = isSingle ? `
            <div style="display:flex; align-items:center; gap:5px; margin-left:auto; margin-right:10px;">
                <div class="editor-field" style="flex-direction:row; align-items:center; gap:6px; padding:2px 6px; background:var(--bg); border:1px solid var(--border);">
                    <label style="font-size:0.6rem; color:var(--text-light); font-weight:800; text-transform:uppercase;">Scatter</label>
                    <input type="number" inputmode="decimal" 
                           value="${currentScatter}" 
                           step="0.5" min="0" max="${maxScatter}"
                           style="width:40px; text-align:center; font-weight:bold; color:var(--primary); font-size:0.9rem;"
                           onchange="window.handleScatterChange(${stepIndex}, this.value)">
                </div>
            </div>` : '';

        // Duplicate/Next Step Button (Header)
        const plusBtn = `
            <button class="btn-add-opt" title="Duplicate Ball" onclick="window.handleAddSequenceStep(${stepIndex})" ${tempDrillData.length >= MAX_BALLS ? 'disabled' : ''}>
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                </svg>
            </button>`;

        groupDiv.innerHTML = `
            <div class="group-title">
                <div style="display:flex; align-items:center; gap:10px; flex:1;">
                    <span>Ball ${stepIndex + 1}</span>
                    <div class="ball-toggle ${isActive ? 'active' : ''}" onclick="window.handleToggleBallActive(${stepIndex})">
                        <div class="toggle-switch"></div>
                    </div>
                    ${scatterHtml}
                </div>
                ${plusBtn}
            </div>`;

        stepOptions.forEach((ballParams, optIndex) => {
            if (ballParams[7] === undefined) {
                const rev = reverseCalculate(ballParams[0], ballParams[1]);
                ballParams[7] = clamp(rev.speed, 0, 10);
                ballParams[8] = clamp(rev.spin, 0, 10);
                ballParams[9] = rev.type;
            }

            const speed = ballParams[7];
            const spin = ballParams[8];
            const type = ballParams[9];
            const currentMaxSpin = SPIN_LIMITS[speed.toString()] ?? 10;
            
            // --- UPDATED: Backspin Visual Logic (Red Input Field) ---
            const spinStyle = type === 'back' ? 'background:var(--danger); color:#fff; border-radius:4px;' : '';
            // -------------------------------------
            
            // BPM Calculation: 30 + (Percent * 0.6)
            const bpmValue = Math.round(30 + (ballParams[4] * 0.6));

            const optDiv = document.createElement('div');
            optDiv.className = 'option-card';

            // --- UPDATED: Swap Colors for Top/Back Toggle (Top=Blue, Back=Red) ---
            const toggleHtml = `
                <div class="spin-row">
                    <span class="spin-label">Rotation:</span>
                    <div class="spin-capsule">
                        <div class="sc-opt ${type === 'top' ? 'active' : ''}" 
                             style="${type === 'top' ? 'background:#0984e3' : ''}"
                             onclick="window.handleTypeToggle(${stepIndex}, ${optIndex}, 'top')">TOP</div>
                        <div class="sc-opt ${type === 'back' ? 'active' : ''}" 
                             style="${type === 'back' ? 'background:var(--danger)' : ''}"
                             onclick="window.handleTypeToggle(${stepIndex}, ${optIndex}, 'back')">BACK</div>
                    </div>
                </div>`;
            // ---------------------------------------------------------------------

            // NOTE: 'Drop' and 'Speed' use onchange to prevent re-rendering while typing negative numbers or clearing input
            const inputsHtml = `
                <div class="editor-grid">
                    <div class="editor-field">
                        <div class="field-header"><label>Speed</label><span class="range-hint">0-10</span></div>
                        <input type="number" inputmode="decimal" id="inp-speed-${stepIndex}-${optIndex}" value="${speed}" step="0.5" min="0" max="10"
                            onchange="window.handleEditorInput(${stepIndex}, ${optIndex}, 7, this.value)">
                    </div>
                    <div class="editor-field">
                        <div class="field-header"><label>Spin</label><span class="range-hint" id="lbl-spin-${stepIndex}-${optIndex}">Max ${currentMaxSpin}</span></div>
                        <input type="number" inputmode="decimal" id="inp-spin-${stepIndex}-${optIndex}" value="${spin}" step="0.5" min="0" max="${currentMaxSpin}"
                            style="${spinStyle}"
                            oninput="window.handleEditorInput(${stepIndex}, ${optIndex}, 8, this.value)">
                    </div>
                    <div class="editor-field">
                        <div class="field-header"><label>Height</label><span class="range-hint">-50/100</span></div>
                        <input type="number" inputmode="decimal" value="${ballParams[2]}" step="1" min="-50" max="100"
                            oninput="window.handleEditorInput(${stepIndex}, ${optIndex}, 2, this.value)">
                    </div>
                    <div class="editor-field">
                        <div class="field-header"><label>Drop</label><span class="range-hint">&minus;L/+R</span></div>
                        <input type="number" inputmode="decimal" value="${ballParams[3]}" step="0.5" min="-10" max="10"
                            onchange="window.handleEditorInput(${stepIndex}, ${optIndex}, 3, this.value)">
                    </div>
                    <div class="editor-field">
                        <div class="field-header"><label>BPM</label><span class="range-hint">30-90</span></div>
                        <input type="number" inputmode="decimal" value="${bpmValue}" step="1" min="30" max="90"
                            oninput="window.handleEditorInput(${stepIndex}, ${optIndex}, 4, this.value)">
                    </div>
                    <div class="editor-field">
                        <div class="field-header"><label>Reps</label><span class="range-hint">#</span></div>
                        <input type="number" inputmode="decimal" value="${ballParams[5]}" step="1" min="1" max="100"
                            oninput="window.handleEditorInput(${stepIndex}, ${optIndex}, 5, this.value)">
                    </div>
                </div>`;

            const isLastBall = tempDrillData.length === 1 && stepOptions.length === 1;
            
            const actionsHtml = `
                <div class="card-actions">
                     <button class="btn-action btn-act-test" 
                             onclick="window.handleTestBall(${stepIndex}, ${optIndex})" 
                             ${isConnected && isActive ? '' : 'disabled'}>Test Ball</button>
                     <button class="btn-action btn-act-clone" 
                             onclick="window.handleAddVariant(${stepIndex}, ${optIndex})">+ Variant</button>
                     <button class="btn-action btn-act-del" 
                             onclick="window.handleDeleteBall(${stepIndex}, ${optIndex})" 
                             ${isLastBall ? 'disabled' : ''}>Delete</button>
                </div>
            `;
            
            const label = stepOptions.length > 1 ? `<span class="option-label">Variant ${optIndex + 1}</span>` : '';
            optDiv.innerHTML = label + toggleHtml + inputsHtml + actionsHtml;
            groupDiv.appendChild(optDiv);
        });
        modalBody.appendChild(groupDiv);
    });

    // --- NEW: Add Button at Bottom of Sequence ---
    const atLimit = tempDrillData.length >= MAX_BALLS;
    const addZone = document.createElement('div');
    addZone.className = 'swap-zone';
    addZone.style.margin = "-10px 0 20px 0"; 
    addZone.innerHTML = `
        <button class="btn-swap" 
                style="color:var(--primary); border-color:var(--primary); width:32px; height:32px;" 
                onclick="window.handleAddSequenceStep(${tempDrillData.length - 1})" 
                title="Add New Ball" ${atLimit ? 'disabled' : ''}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                <line x1="12" y1="5" x2="12" y2="19"></line>
                <line x1="5" y1="12" x2="19" y2="12"></line>
            </svg>
        </button>`;
    modalBody.appendChild(addZone);

    // The robot plays at most 9 balls per drill
    if (atLimit) {
        const note = document.createElement('div');
        note.className = 'ball-limit-note';
        const over = tempDrillData.length - MAX_BALLS;
        note.textContent = over > 0
            ? `This drill has ${tempDrillData.length} balls, the robot plays at most ${MAX_BALLS}. Delete or switch off ${over} ball${over === 1 ? '' : 's'}.`
            : `The robot plays at most ${MAX_BALLS} balls per drill.`;
        modalBody.appendChild(note);
    }
}

// --- HANDLERS ---

window.handleScatterChange = (stepIdx, value) => {
    if (!tempDrillData) return;
    const ball = tempDrillData[stepIdx][0]; // Scatter applies to the first ball (group level)
    
    let val = parseFloat(value);
    if(isNaN(val)) val = 0;
    
    const currentDrop = Math.abs(ball[3]);
    if (val + currentDrop > 10) {
        val = 10 - currentDrop;
        showToast(`Limit is ${val} for this Drop position`);
    }
    
    ball[10] = clamp(val, 0, 10);
    renderEditor();
};

window.handleEditorInput = (stepIdx, optIdx, paramIdx, value) => {
    if (!tempDrillData) return;
    const ball = tempDrillData[stepIdx][optIdx];
    let val = parseFloat(value);
    if(isNaN(val)) val = 0;

    if (paramIdx === 4) {
        let percent = (val - 30) / 0.6;
        ball[paramIdx] = clamp(percent, 0, 100);
    } 
    else if (paramIdx === 3) {
        val = clamp(val, -10, 10);
        ball[paramIdx] = val;
        
        const currentScatter = ball[10] || 0;
        if (Math.abs(val) + currentScatter > 10) {
            ball[10] = 10 - Math.abs(val);
        }
        renderEditor(); 
        return; 
    } 
    else {
        ball[paramIdx] = val;
    }

    if (paramIdx === 7) { 
        const maxAllowed = SPIN_LIMITS[val.toString()] ?? 10;
        if (ball[8] > maxAllowed) ball[8] = maxAllowed;
        
        const spinInput = document.getElementById(`inp-spin-${stepIdx}-${optIdx}`);
        const spinLabel = document.getElementById(`lbl-spin-${stepIdx}-${optIdx}`);
        if (spinInput) { spinInput.max = maxAllowed; spinInput.value = ball[8]; }
        if (spinLabel) spinLabel.textContent = `Max ${maxAllowed}`;
    }

    if (paramIdx === 7 || paramIdx === 8) {
        const res = calculateRPMs(ball[7], ball[8], ball[9]);
        ball[0] = res.top; ball[1] = res.bot;
    }
};

window.handleTypeToggle = (stepIdx, optIdx, newType) => {
    if (!tempDrillData) return;
    const ball = tempDrillData[stepIdx][optIdx];
    if(ball[9] === newType) return;
    ball[9] = newType;
    const res = calculateRPMs(ball[7], ball[8], ball[9]);
    ball[0] = res.top; ball[1] = res.bot;
    renderEditor(); 
};

window.handleSwapSteps = (idxA, idxB) => {
    if (!tempDrillData) return;
    [tempDrillData[idxA], tempDrillData[idxB]] = [tempDrillData[idxB], tempDrillData[idxA]];
    renderEditor(); 
};

window.handleToggleBallActive = (stepIdx) => {
    if (!tempDrillData) return;
    const currentVal = tempDrillData[stepIdx][0][6] === undefined ? 1 : tempDrillData[stepIdx][0][6];
    tempDrillData[stepIdx].forEach(opt => opt[6] = currentVal === 1 ? 0 : 1);
    renderEditor();
};

window.handleAddSequenceStep = (sourceStepIndex) => {
    if (tempDrillData.length >= MAX_BALLS) { showToast(`The robot plays at most ${MAX_BALLS} balls per drill`); return; }
    const fullStepClone = JSON.parse(JSON.stringify(tempDrillData[sourceStepIndex]));
    tempDrillData.splice(sourceStepIndex + 1, 0, fullStepClone);
    renderEditor();
};

window.handleAddVariant = (stepIndex, sourceOptIndex) => {
    const baseConfig = JSON.parse(JSON.stringify(tempDrillData[stepIndex][sourceOptIndex]));
    tempDrillData[stepIndex].push(baseConfig);
    renderEditor();
};

window.handleDeleteBall = (stepIdx, optIdx) => {
    if (tempDrillData.length <= 1 && tempDrillData[0].length <= 1) {
        showToast("Cannot delete last ball"); return;
    }
    tempDrillData[stepIdx].splice(optIdx, 1);
    if (tempDrillData[stepIdx].length === 0) tempDrillData.splice(stepIdx, 1);
    renderEditor();
};

// --- Save As: pick the target collection from a list ---

function targetCollections() {
    return collections.filter(c => c.type !== 'nova' && c.type !== 'recent');   // these take no new drills
}

function renderSaveAsList() {
    const box = document.getElementById('save-cat-list');
    if (!box) return;
    box.innerHTML = '';

    targetCollections().forEach(col => {
        const n = (userCustomDrills[col.id] || []).length;
        const full = n >= MAX_DRILLS_PER_COLLECTION;
        const row = document.createElement('div');
        row.className = 'pick-row' + (col.id === selectedSaveCat ? ' selected' : '') + (full ? ' full' : '');
        const name = document.createElement('span');
        name.textContent = col.name;
        const info = document.createElement('span');
        info.className = 'pick-info';
        info.textContent = full ? 'full' : `${n} / ${MAX_DRILLS_PER_COLLECTION}`;
        row.appendChild(name);
        row.appendChild(info);
        if (!full) row.onclick = () => { selectedSaveCat = col.id; renderSaveAsList(); };
        box.appendChild(row);
    });

    if (collections.length < MAX_COLLECTIONS) {
        const add = document.createElement('div');
        add.className = 'pick-row pick-new';
        add.textContent = '+ New collection…';
        add.onclick = async () => {
            const name = await askText({ title: 'New collection', max: COLLECTION_NAME_MAX, ok: 'Create', validate: (t) => validateCollectionName(t) });
            if (name === null) return;
            const res = createCollection(name);
            if (res.error) { showToast(res.error); return; }
            selectedSaveCat = res.collection.id;
            renderSaveAsList();
        };
        box.appendChild(add);
    }
}

// Suggested name for "Save As": the current drill name plus a free number ("Spin Loop" -> "Spin Loop 1")
function suggestCopyName() {
    const el = document.getElementById('editor-drill-name');
    let base = (el ? el.textContent : '').replace(/[^a-zA-Z0-9.\-#\[\]><\+\)\( ]/g, '').trim().replace(/ \d+$/, '');
    if (!base) base = 'New Drill';
    const used = new Set();
    Object.values(userCustomDrills).forEach(list => list.forEach(d => used.add(d.name.toLowerCase())));
    for (let i = 1; i < 1000; i++) {
        const suffix = ` ${i}`;
        const name = base.slice(0, 40 - suffix.length).trim() + suffix;
        if (!used.has(name.toLowerCase())) return name;
    }
    return base.slice(0, 40);
}

window.handleSaveAsDrill = () => {
    // Default target: the collection you are in, otherwise the first one with room
    const open = getCollection(currentCollectionId);
    const hasRoom = (c) => c && c.type !== 'nova' && c.type !== 'recent' && (userCustomDrills[c.id] || []).length < MAX_DRILLS_PER_COLLECTION;
    const fallback = targetCollections().find(hasRoom);
    selectedSaveCat = hasRoom(open) ? open.id : (fallback ? fallback.id : null);

    const nameInput = document.getElementById('save-name');
    if (nameInput) nameInput.value = suggestCopyName();
    renderSaveAsList();

    document.getElementById('save-as-modal').classList.add('open');
    setTimeout(() => {
        if (!nameInput) return;
        nameInput.focus();
        const n = nameInput.value.length;
        nameInput.setSelectionRange(n, n);
    }, 100);
};

window.closeSaveAsModal = () => {
    document.getElementById('save-as-modal').classList.remove('open');
};

window.performSaveAs = () => {
    const newName = document.getElementById('save-name').value.trim();
    if(!newName) { showToast("Enter a name"); return; }
    if (newName.length > 40) { showToast("Name too long"); return; }
    if (!/^[a-zA-Z0-9.\-#\[\]><\+\)\( ]+$/.test(newName)) { showToast("Invalid characters"); return; }

    const targetCat = selectedSaveCat;
    const target = getCollection(targetCat);
    if (!target || !userCustomDrills[targetCat]) { showToast("Choose a collection"); return; }
    if (userCustomDrills[targetCat].length >= MAX_DRILLS_PER_COLLECTION) { 
        showToast(`${target.name} is full (Max ${MAX_DRILLS_PER_COLLECTION})`); return; 
    }

    const newKey = makeDrillKey(newName);
    userCustomDrills[targetCat].push({ name: newName, key: newKey });

    let baseDrill = currentDrills[editingDrillKey] || { 1: [], 2: [], 3: [] }; 
    const newDrillData = JSON.parse(JSON.stringify(baseDrill));
    // A new drill has one version only: the one currently being edited
    newDrillData[1] = tempDrillData;
    newDrillData[2] = [];
    newDrillData[3] = [];
    
    const chk = document.getElementById('chk-drill-random');
    if (chk) newDrillData.random = chk.checked;

    currentDrills[newKey] = newDrillData;
    saveDrillsToStorage(); 
    saveCollections();

    window.closeSaveAsModal();
    closeEditor();
    openEditor(newKey);
    document.dispatchEvent(new CustomEvent('drills-updated'));
    document.dispatchEvent(new CustomEvent('open-collection', { detail: targetCat }));
    showToast(`Saved to ${target.name}`);
};

// Same delete dialog as swiping a drill in the list; the editor closes after deleting
window.handleDeleteDrill = () => {
    if (!editingDrillKey || !editingDrillKey.startsWith('cust_')) return;
    askDeleteDrill(editingDrillKey, () => closeEditor());
};

window.handleRenameDrill = async () => {
    if (!editingDrillKey || !editingDrillKey.startsWith('cust_')) return;
    
    const nameEl = document.getElementById('editor-drill-name');
    const currentName = nameEl ? nameEl.textContent : "New Drill";
    
    const newName = await askText({
        title: 'Rename drill', value: currentName, max: 40, ok: 'Rename',
        validate: (t) => !t ? 'Enter a name' : (!/^[a-zA-Z0-9.\-#\[\]><\+\)\( ]+$/.test(t) ? 'Invalid characters' : null)
    });
    if (!newName || newName === currentName) return;

    const newKey = makeDrillKey(newName);
    const owner = findUserDrill(editingDrillKey);
    const entry = owner ? owner.entry : null;
    
    if (entry) {
        entry.name = newName;
        entry.key = newKey;
        currentDrills[newKey] = currentDrills[editingDrillKey];
        delete currentDrills[editingDrillKey];
        renameRecentKey(editingDrillKey, newKey);   // Last played drills follows the new name

        editingDrillKey = newKey;
        saveCollections(); 
        saveDrillsToStorage(); 
        updateTitleDisplay(newKey);
        showToast("Renamed");
        document.dispatchEvent(new CustomEvent('drills-updated'));
    }
};

function updateTitleDisplay(key) {
    let displayName = key;
    let isCustom = false;
    
    if (key.startsWith('cust_')) {
        isCustom = true;
        const owner = findUserDrill(key);
        displayName = owner ? owner.entry.name : key.replace(/^cust_([A-C]_)?/, '');
    } else {
        displayName = key.replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
    }
    
    const nameEl = document.getElementById('editor-drill-name');
    const iconEl = document.getElementById('editor-drill-edit-icon');
    const container = document.querySelector('#editor-modal .title-container');

    if(nameEl) nameEl.textContent = displayName;
    
    if(isCustom) {
        if(iconEl) iconEl.style.display = 'inline-block';
        if(container) {
            container.style.pointerEvents = '';
            container.onclick = () => window.handleRenameDrill();
        }
    } else {
        if(iconEl) iconEl.style.display = 'none';
        if(container) {
            container.style.pointerEvents = 'none';
            container.onclick = null;
        }
    }
}

window.handleTestBall = async (stepIdx, optIdx) => {
    if (!bleState.isConnected) { showToast("Device not connected"); return; }
    const d = tempDrillData[stepIdx][optIdx];

    // Setting "Test ball with reps": play the ball as often as its Reps, in the test window with STOP
    let withReps = false;
    try { withReps = localStorage.getItem(KEYS.testReps) === '1'; } catch (e) { /* off */ }
    const reps = Math.max(1, Math.round(Number(d[5]) || 1));
    if (withReps && reps > 1) {
        const variant = tempDrillData[stepIdx].length > 1 ? ` · Variant ${optIdx + 1}` : '';
        try { await startTestBall(packBall(d[0], d[1], d[2], d[3], d[4], reps), reps, `Ball ${stepIdx + 1}${variant} · Reps ${reps}`); }
        catch (e) { console.error(e); showToast("Test Failed"); }
        return;
    }

    const ballData = packBall(d[0], d[1], d[2], d[3], d[4], 1); 
    const buffer = new ArrayBuffer(31); 
    const view = new DataView(buffer);
    view.setUint8(0, 0x81); view.setUint16(1, 28, true); 
    view.setUint8(3, 1);
    view.setUint16(4, 1, true); 
    view.setUint8(6, 0);
    new Uint8Array(buffer).set(ballData, 7);
    try { await sendPacket(new Uint8Array(buffer)); showToast("Test Ball Fired"); } 
    catch (e) { console.error(e); showToast("Test Failed"); }
};

window.handleTestCombo = () => {
    if (!bleState.isConnected) { showToast("Device not connected"); return; }
    if (!tempDrillData || tempDrillData.length === 0) return;

    // Play the drill endlessly via the runner until the user presses STOP
    const isRandom = document.getElementById('chk-drill-random')?.checked || false;
    startTestRun(tempDrillData, isRandom);
};

// --- SHARE DRILL (upload to the server, get a 6-character code) ---
let lastSharedCode = null;
let lastSharedName = '';

// Step 1: explain what happens and ask before uploading anything
window.handleShareDrill = () => {
    if (!editingDrillKey || !tempDrillData) return;
    // Empty drills are useless to others (13% of all uploads so far were empty)
    if (!tempDrillData.some(step => step.some(ball => ball[6] !== 0))) {
        showToast("Add at least one active ball before sharing");
        return;
    }
    const nameEl = document.getElementById('editor-drill-name');
    document.getElementById('share-confirm-name').textContent = nameEl ? nameEl.textContent : 'Shared Drill';
    const hostEl = document.getElementById('share-server-host');
    if (hostEl) hostEl.textContent = SHARE_SERVER_HOST;
    document.getElementById('share-confirm-modal').classList.add('open');
};

window.closeShareConfirm = () => {
    document.getElementById('share-confirm-modal').classList.remove('open');
};

// Step 2: upload after the user confirmed, then show the code
window.performShare = async () => {
    if (!editingDrillKey || !tempDrillData) return;
    const nameEl = document.getElementById('editor-drill-name');
    const drillName = nameEl ? nameEl.textContent : 'Shared Drill';

    const payload = {
        name: drillName,
        level: levelFor(editingDrillKey),
        params: tempDrillData,
        random: document.getElementById('chk-drill-random')?.checked || false
    };

    const btn = document.getElementById('btn-share-confirm');
    const originalText = btn.textContent;
    btn.textContent = 'Uploading...';
    btn.disabled = true;

    try {
        const code = await uploadDrill(payload);
        lastSharedCode = code;
        lastSharedName = drillName;
        window.closeShareConfirm();
        document.getElementById('share-result-name').textContent = drillName;
        document.getElementById('share-code').textContent = code;
        // "Send..." only where the phone offers a share sheet
        document.getElementById('btn-share-send').style.display = navigator.share ? 'flex' : 'none';
        document.getElementById('share-result-modal').classList.add('open');
    } catch (e) {
        console.error("Share Error:", e);
        showToast("Share failed. Check network.");
    } finally {
        btn.textContent = originalText;
        btn.disabled = false;
    }
};

window.closeShareResult = () => {
    document.getElementById('share-result-modal').classList.remove('open');
};

window.copyShareCode = async () => {
    if (!lastSharedCode) return;
    try {
        await navigator.clipboard.writeText(lastSharedCode);
        showToast("Code copied");
    } catch (e) {
        // Clipboard can be blocked: the code is selectable, so the user can copy it by hand
        showToast("Copy failed: press and hold the code");
    }
};

window.sendShareCode = async () => {
    if (!lastSharedCode || !navigator.share) return;
    const appUrl = location.origin + location.pathname;
    try {
        await navigator.share({
            title: 'Nova drill: ' + lastSharedName,
            text: `Nova drill "${lastSharedName}", code: ${lastSharedCode}\n` +
                  `In Nova Drill Control open Settings (⚙) → Import by code and enter the code.\n${appUrl}`
        });
    } catch (e) {
        // Dismissing the share sheet is not an error
    }
};

// Tapping the free space around a dialog closes it, like its X / Cancel button.
// Only a tap that starts AND ends on the backdrop counts, so dragging a slider past the edge does not close it.
// Not included on purpose: the name dialogs (typed text would be lost) and the running-drill screens.
const BACKDROP_CLOSE = {
    'editor-modal': () => requestCloseEditor(),
    'unsaved-modal': () => window.closeUnsaved(),
    'download-modal': () => window.closeDownloadModal(),
    'share-confirm-modal': () => window.closeShareConfirm(),
    'share-result-modal': () => window.closeShareResult(),
    'delete-collection-modal': () => window.closeDeleteCollection(),
    'delete-drill-modal': () => window.closeDeleteDrill(),
    'factory-reset-modal': () => window.closeFactoryReset(),
    'reset-stats-modal': () => window.closeResetStats(),
    'about-modal': () => window.closeAboutModal(),
    'summary-modal': () => window.closeSummaryModal()
};
let backdropPressed = null;
document.addEventListener('pointerdown', (e) => {
    const id = e.target && e.target.id;
    backdropPressed = (id && BACKDROP_CLOSE[id] && e.target.classList.contains('open')) ? id : null;
});
document.addEventListener('click', (e) => {
    const id = e.target && e.target.id;
    if (backdropPressed && id === backdropPressed) BACKDROP_CLOSE[id]();
    backdropPressed = null;
});
