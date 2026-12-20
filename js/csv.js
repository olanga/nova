// CSV import / export of collections.
//
// Format (";" separated, first line is a header):
//   Collection;Ball;Name;Speed;Spin;Type;Height;Drop;BPM;Reps;Active;Scatter;Random
// - one row per ball; rows with the same Ball number are alternatives of one step (random mode)
// - Nova collections (Basic, Combined, Complex): drill names carry the level, e.g. "Push(B) (Lvl 2)"
// - old v2 files are understood: "Set" = A / B / C becomes the collection Custom A / B / C,
//   and the last three columns are optional
// Import only ADDS: new collections are created, drills are added to existing collections
// (never deleted or overwritten), Nova drill details are updated.
import { MAX_COLLECTIONS, MAX_DRILLS_PER_COLLECTION, MAX_BALLS } from './constants.js';
import {
    collections, userCustomDrills, drillOrder, currentDrills, getCollection, collectionDrills,
    createCollection, makeDrillKey, saveCollections, saveDrillsToStorage, calculateRPMs, formatNameForKey
} from './state.js';
import { sanitizeBall, sanitizeSteps, cleanName } from './validate.js';
import { showToast, activeBalls } from './utils.js';

const HEADER = "Collection;Ball;Name;Speed;Spin;Type;Height;Drop;BPM;Reps;Active;Scatter;Random";
const NOVA_IDS = ['basic', 'combined', 'complex'];

// What a CSV file can express about a drill (speed, spin, type, height, drop, BPM, reps, active, scatter).
// Two drills with the same signature are the same drill, even if the motor speeds differ by rounding.
function signature(steps) {
    return JSON.stringify((steps || []).map(step => step.map(raw => {
        const b = sanitizeBall(raw);
        return b ? [b[7], b[8], b[9], b[2], b[3], Math.round(30 + b[4] * 0.6), b[5], b[6], b[10]] : null;
    })));
}

// "A" / "basic" / "My collection"  ->  { novaId } or { name }
function resolveSet(raw) {
    const t = raw.trim();
    const up = t.toUpperCase();
    if (up === 'A' || up === 'B' || up === 'C') return { name: `Custom ${up}` };
    if (NOVA_IDS.includes(t.toLowerCase())) return { novaId: t.toLowerCase() };
    return { name: cleanName(t, 30) };
}

export function importCollectionsCsv(csvText) {
    try {
        // 1. read rows into  collection -> drill -> ball number -> balls
        const groups = new Map();
        let badRows = 0;

        csvText.split(/\r?\n/).forEach((line, index) => {
            if (!line.trim()) return;
            if (index === 0 && /speed/i.test(line) && /spin/i.test(line)) return;
            const p = line.split(line.includes(';') ? ';' : ',').map(x => x.trim());
            if (p.length < 10) { badRows++; return; }

            const set = resolveSet(p[0]);
            if (!set.novaId && !set.name) { badRows++; return; }
            const ballNum = parseFloat(p[1]);
            const speed = parseFloat(p[3]), spin = parseFloat(p[4]);
            const bpm = parseFloat(p[8]);
            const type = p[5].toLowerCase();
            if (isNaN(ballNum) || isNaN(speed) || isNaN(spin) || isNaN(bpm)) { badRows++; return; }

            const motors = calculateRPMs(speed, spin, type === 'top' ? 'top' : 'back');
            const ball = sanitizeBall([
                motors.top, motors.bot, parseInt(p[6]), parseFloat(p[7]), (bpm - 30) / 0.6, parseInt(p[9]),
                p.length > 10 && p[10] !== '' ? parseInt(p[10]) : 1,
                speed, spin, type,
                p.length > 11 && p[11] !== '' ? parseFloat(p[11]) : 0
            ]);
            if (!ball) { badRows++; return; }

            const random = p.length > 12 && ['1', 'true'].includes(p[12].toLowerCase());
            const setKey = set.novaId ? 'nova:' + set.novaId : 'user:' + set.name.toLowerCase();
            if (!groups.has(setKey)) groups.set(setKey, { set, drills: new Map() });
            const g = groups.get(setKey);

            const dname = cleanName(p[2], 40);
            if (!dname) { badRows++; return; }
            if (!g.drills.has(dname)) g.drills.set(dname, { random: false, balls: new Map() });
            const d = g.drills.get(dname);
            d.random = d.random || random;
            if (!d.balls.has(ballNum)) d.balls.set(ballNum, []);
            d.balls.get(ballNum).push(ball);
        });

        const stepsOf = (d) => sanitizeSteps(
            [...d.balls.keys()].sort((a, b) => a - b).map(k => d.balls.get(k))
        );

        // 2. apply
        const r = { added: 0, updated: 0, same: 0, newCollections: 0, dup: 0, full: 0, noCollection: 0, unknownNova: 0, bad: badRows, long: 0 };

        groups.forEach(({ set, drills }) => {
            if (set.novaId) {
                // Nova collections: only details of existing drills change, nothing is added
                drills.forEach((d, dname) => {
                    const m = dname.match(/\s*\(Lvl (\d)\)$/i);
                    const level = m ? Math.min(3, Math.max(1, parseInt(m[1]))) : 1;
                    const base = m ? dname.replace(m[0], '').trim() : dname;
                    const key = base.toLowerCase().replace(/ /g, '-');
                    const steps = stepsOf(d);
                    if (!steps) { r.bad++; return; }
                    if (!(drillOrder[set.novaId] || []).includes(key) || !currentDrills[key]) { r.unknownNova++; return; }
                    const changed = signature(currentDrills[key][level]) !== signature(steps)
                        || (d.random && !currentDrills[key].random);
                    if (!changed) { r.same++; return; }
                    currentDrills[key][level] = steps;
                    if (d.random) currentDrills[key].random = true;
                    if (activeBalls(steps) > MAX_BALLS) r.long++;
                    r.updated++;
                });
                return;
            }

            // own collections / Imported drills: find by name or create
            let col = collections.find(c => c.type !== 'nova' && c.type !== 'recent' && c.name.toLowerCase() === set.name.toLowerCase());
            if (!col) {
                if (collections.length >= MAX_COLLECTIONS) { r.noCollection++; return; }
                const res = createCollection(set.name);
                if (res.error) { r.noCollection++; return; }
                col = res.collection;
                r.newCollections++;
            }
            const list = userCustomDrills[col.id];
            drills.forEach((d, dname) => {
                const steps = stepsOf(d);
                if (!steps) { r.bad++; return; }
                if (list.some(x => x.name.toLowerCase() === dname.toLowerCase())) { r.dup++; return; }
                if (list.length >= MAX_DRILLS_PER_COLLECTION) { r.full++; return; }
                const key = makeDrillKey(dname);
                list.push({ name: dname, key });
                currentDrills[key] = { 1: steps, 2: [], 3: [], random: d.random };
                if (activeBalls(steps) > MAX_BALLS) r.long++;
                r.added++;
            });
        });

        saveCollections();
        saveDrillsToStorage();

        const skipped = r.dup + r.full + r.noCollection + r.unknownNova + r.bad;
        if (r.added + r.updated + r.newCollections === 0) {
            if (skipped === 0 && r.same === 0) { showToast("Nothing to import"); return false; }
            // everything in the file was already there
            const why = [];
            if (r.same) why.push(`${r.same} Nova drill${r.same === 1 ? '' : 's'} unchanged`);
            if (r.dup) why.push(`${r.dup} already there`);
            if (r.full) why.push(`${r.full} collection full`);
            if (r.noCollection) why.push(`${r.noCollection} no room for new collection`);
            if (r.unknownNova) why.push(`${r.unknownNova} unknown Nova drill`);
            if (r.bad) why.push(`${r.bad} invalid`);
            showToast(`Nothing changed\n${why.join(', ')}`);
                    return true;
        }

        let msg = `Imported ${r.added} drill${r.added === 1 ? '' : 's'}`;
        if (r.newCollections) msg += `, ${r.newCollections} new collection${r.newCollections === 1 ? '' : 's'}`;
        if (r.updated) msg += `, ${r.updated} Nova drill${r.updated === 1 ? '' : 's'} updated`;
        if (skipped) {
            const why = [];
            if (r.dup) why.push(`${r.dup} already there`);
            if (r.full) why.push(`${r.full} collection full`);
            if (r.noCollection) why.push(`${r.noCollection} no room for new collection`);
            if (r.unknownNova) why.push(`${r.unknownNova} unknown Nova drill`);
            if (r.bad) why.push(`${r.bad} invalid`);
            msg += `\nSkipped ${skipped}: ${why.join(', ')}`;
        }
        if (r.long) msg += `\n${r.long} drill${r.long === 1 ? ' has' : 's have'} more than ${MAX_BALLS} balls: shorten ${r.long === 1 ? 'it' : 'them'} in the editor before playing`;
        showToast(msg);
            return true;
    } catch (e) {
        console.error(e);
        showToast("Import Failed");
        return false;
    }
}

// Export all collections (no argument) or just one collection (its id)
export function exportCollectionsCsv(onlyId = null) {
    if (typeof onlyId !== 'string') onlyId = null;
    let csv = HEADER + "\n";

    const append = (setLabel, name, steps, random) => {
        steps.forEach((options, stepIndex) => {
            options.forEach(raw => {
                const ball = sanitizeBall(raw);
                if (!ball) return;
                const bpm = Math.round(30 + ball[4] * 0.6);
                csv += [setLabel, stepIndex + 1, name, ball[7], ball[8], ball[9], ball[2], ball[3], bpm, ball[5],
                        ball[6], ball[10], random ? 1 : 0].join(";") + "\n";
            });
        });
    };
    const safe = (t) => String(t).replace(/;/g, ',');

    const list = onlyId ? collections.filter(c => c.id === onlyId) : collections;
    list.forEach(col => {
        if (col.type === 'recent') return;   // Last played drills only points to drills of other collections
        if (col.type === 'nova') {
            const label = col.id.charAt(0).toUpperCase() + col.id.slice(1);
            collectionDrills(col.id).forEach(({ key }) => {
                for (let lvl = 1; lvl <= 3; lvl++) {
                    const steps = currentDrills[key][lvl];
                    if (steps && steps.length > 0) {
                        append(label, `${formatNameForKey(key)} (Lvl ${lvl})`, steps, currentDrills[key].random);
                    }
                }
            });
        } else {
            collectionDrills(col.id).forEach(({ key, name }) => {
                const steps = currentDrills[key] && currentDrills[key][1];
                if (steps && steps.length > 0) append(safe(col.name), safe(name), steps, currentDrills[key].random);
            });
        }
    });

    if (onlyId && csv === HEADER + "\n") { showToast("Nothing to share: collection is empty"); return; }
    if (onlyId) {
        const long = collectionDrills(onlyId).filter(({ key }) => currentDrills[key] && activeBalls(currentDrills[key][1]) > MAX_BALLS).length;
        if (long) showToast(`${long} drill${long === 1 ? ' has' : 's have'} more than ${MAX_BALLS} balls and will not play on the robot until shortened`);
    }

    const only = onlyId ? getCollection(onlyId) : null;
    const filename = only ? `nova_${only.name.replace(/[^a-zA-Z0-9._-]+/g, '_')}.csv` : "nova_collections.csv";
    // On phones/tablets both a single collection and the full backup open the share sheet (save to Files,
    // send by mail, messenger...). On a computer the file is simply downloaded.
    deliverCsv(csv, filename, true);
}

const IS_TOUCH = navigator.maxTouchPoints > 0;
const IS_IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

async function deliverCsv(csv, filename, preferShare) {
    if (preferShare && IS_TOUCH && navigator.share && navigator.canShare) {
        try {
            const file = new File([csv], filename, { type: 'text/csv' });
            if (navigator.canShare({ files: [file] })) {
                await navigator.share({ files: [file], title: filename });
                return;
            }
        } catch (e) {
            if (e && e.name === 'AbortError') return; // the user closed the share sheet
            console.warn('Share failed, falling back to download', e);
        }
    }
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    if (IS_IOS) showToast("If nothing happened: this browser cannot save files");
}
