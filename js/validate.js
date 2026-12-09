// Checks and repairs drill data that comes from outside (share codes, CSV files).
// Old app versions and other clients produced several ball formats; everything is brought
// into the current 11-value ball: [top, bottom, height, drop, freq, reps, active, speed, spin, type, scatter]
import { SPIN_LIMITS, RPM_MIN, RPM_MAX } from './constants.js';
import { calculateRPMs, reverseCalculate } from './state.js';
import { clamp } from './utils.js';

const num = (v, dflt = null) => {
    const n = typeof v === 'string' ? parseFloat(v) : v;
    return (typeof n === 'number' && isFinite(n)) ? n : dflt;
};

export function sanitizeBall(raw) {
    let o;
    if (Array.isArray(raw)) {
        o = { top: raw[0], bot: raw[1], height: raw[2], drop: raw[3], freq: raw[4], reps: raw[5],
              active: raw[6], speed: raw[7], spin: raw[8], type: raw[9], scatter: raw[10] };
    } else if (raw && typeof raw === 'object') {
        o = { top: raw.top ?? raw.us, bot: raw.bot ?? raw.ls, height: raw.height, drop: raw.drop, freq: raw.freq,
              reps: raw.reps, active: raw.active, speed: raw.speed, spin: raw.spin, type: raw.type, scatter: raw.scatter };
    } else return null;

    let height = num(o.height), drop = num(o.drop), freq = num(o.freq);
    if (height === null || drop === null || freq === null) return null;

    const reps = clamp(Math.round(num(o.reps, 1)), 1, 200);
    const active = (o.active === 0 || o.active === false) ? 0 : 1;

    let speed = num(o.speed), spin = num(o.spin);
    let type = typeof o.type === 'string' ? o.type.toLowerCase() : null;
    if (type && type !== 'top') type = 'back';
    let top = num(o.top), bot = num(o.bot);

    if (speed !== null && spin !== null && type) {
        speed = clamp(Math.round(speed * 2) / 2, 0, 10);
        spin = clamp(Math.round(spin * 2) / 2, 0, SPIN_LIMITS[String(speed)] ?? 10);
        const r = calculateRPMs(speed, spin, type);
        top = r.top; bot = r.bot;
    } else {
        // old format without speed/spin: keep the motor speeds, derive the rest
        if (top === null || bot === null) return null;
        top = clamp(Math.round(top), RPM_MIN, RPM_MAX);
        bot = clamp(Math.round(bot), RPM_MIN, RPM_MAX);
        const rv = reverseCalculate(top, bot);
        speed = rv.speed; spin = rv.spin; type = rv.type;
    }

    height = clamp(height, -50, 100);
    drop = clamp(drop, -10, 10);
    freq = clamp(freq, 0, 100);
    const scatter = clamp(num(o.scatter, 0) || 0, 0, Math.max(0, 10 - Math.abs(drop)));

    return [top, bot, height, drop, freq, reps, active, speed, spin, type, scatter];
}

// params: [[ball, ball...], ...] (a step = alternatives for random mode). Returns clean steps or null if nothing usable.
export function sanitizeSteps(params) {
    if (!Array.isArray(params)) return null;
    const steps = [];
    params.forEach(step => {
        if (!Array.isArray(step)) return;
        // flat ball instead of a step, or one level of nesting too many
        if (step.length > 0 && typeof step[0] === 'number') step = [step];
        else if (step.length === 1 && Array.isArray(step[0]) && Array.isArray(step[0][0])) step = step[0];
        const balls = step.map(sanitizeBall).filter(b => b !== null);
        if (balls.length > 0) steps.push(balls);
    });
    return steps.length > 0 ? steps : null;
}

export function hasActiveBall(steps) {
    return !!steps && steps.some(st => st.some(b => b[6] !== 0));
}

// Quotes and backslashes would break element lookups by key, everything else is shown as plain text
export function cleanName(name, max) {
    return String(name ?? '').replace(/["'`\\]/g, '').replace(/\s+/g, ' ').trim().substring(0, max);
}
