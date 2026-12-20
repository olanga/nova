// One-time migration of v2 data (Basic/Combined/Complex + Custom A/B/C banks)
// into the v3 collection model. v2 keys are only READ here, never written or removed,
// so the v2 apps (nova / testnova) on the same origin keep working untouched.
import { DEFAULT_DRILLS, CATEGORIES, KEYS, MAX_DRILLS_PER_COLLECTION } from './constants.js';

const clone = (o) => JSON.parse(JSON.stringify(o));

export const NOVA_COLLECTIONS = [
    { id: 'basic', name: 'Basic' },
    { id: 'combined', name: 'Combined' },
    { id: 'complex', name: 'Complex' }
];

export const BANKS = [
    { id: 'custom-a', name: 'Custom A' },
    { id: 'custom-b', name: 'Custom B' },
    { id: 'custom-c', name: 'Custom C' }
];

// Built-in "Last played drills": drill references {key, level, from, at}, newest first
export const RECENT_ID = 'recent';
export function makeRecentCollection() {
    return { id: RECENT_ID, name: 'Last played drills', type: 'recent', drills: [] };
}

export function makeDefaultCollections() {
    const list = NOVA_COLLECTIONS.map(c => ({
        id: c.id, name: c.name, type: 'nova',
        drills: CATEGORIES[c.id].map(key => ({ key }))
    }));
    list.push({ id: 'imported', name: 'Imported drills', type: 'imported', drills: [] });
    list.unshift(makeRecentCollection());
    return list;
}

// v3 custom drills have a single version. A v2 custom drill could hold data in several
// levels: keep the lowest filled one as level 1, drop the rest.
function collapseToSingleLevel(drill) {
    const out = { 1: [], 2: [], 3: [], random: !!(drill && drill.random) };
    if (!drill) return out;
    for (let lvl = 1; lvl <= 3; lvl++) {
        if (Array.isArray(drill[lvl]) && drill[lvl].length > 0) { out[1] = drill[lvl]; break; }
    }
    return out;
}

// storage: anything with getItem/setItem (localStorage). Returns true if it migrated now.
export function migrateV2ToV3(storage) {
    try {
        if (storage.getItem(KEYS.migrated)) return false;

        const parse = (k) => {
            try { const v = storage.getItem(k); return v ? JSON.parse(v) : null; }
            catch (e) { return null; }
        };

        const drills = parse('custom_drills') || parse('user_defaults') || clone(DEFAULT_DRILLS);
        const order = parse('drill_order') || {};
        const banks = parse('custom_data') || {};

        const collections = makeDefaultCollections();
        collections.forEach(col => {
            if (col.type === 'nova' && Array.isArray(order[col.id])) {
                col.drills = order[col.id].map(key => ({ key }));
            }
        });

        BANKS.forEach(bank => {
            const list = (Array.isArray(banks[bank.id]) ? banks[bank.id] : [])
                .filter(d => d && d.key && d.name)
                .slice(0, MAX_DRILLS_PER_COLLECTION);
            if (list.length === 0) return;   // empty banks are not created
            list.forEach(d => { drills[d.key] = collapseToSingleLevel(drills[d.key]); });
            collections.push({
                id: bank.id, name: bank.name, type: 'user',
                drills: list.map(d => ({ key: d.key, name: d.name }))
            });
        });

        storage.setItem(KEYS.drills, JSON.stringify(drills));
        storage.setItem(KEYS.collections, JSON.stringify({ v: 1, collections }));

        const copy = (from, to) => {
            const v = storage.getItem(from);
            if (v !== null && v !== undefined) storage.setItem(to, v);
        };
        copy('user_defaults', KEYS.defaults);
        copy('nova_stats', KEYS.stats);
        copy('nova_theme_pref', KEYS.theme);
        copy('nova_countdown', KEYS.countdown);
        copy('nova_last_played', KEYS.lastPlayed);

        storage.setItem(KEYS.migrated, JSON.stringify({ from: 'v2', at: Date.now() }));
        return true;
    } catch (e) {
        console.error('v2 -> v3 migration failed', e);
        return false;
    }
}
