let toastTimer = null;

export function log(msg) {
    const t = new Date().toLocaleTimeString().split(' ')[0];
    const logBox = document.getElementById('log');
    if (logBox) {
        // Limit log size to 50 lines to prevent mobile lag
        if (logBox.children.length > 50) {
            logBox.removeChild(logBox.firstChild);
        }
        const line = document.createElement('div');
        line.textContent = `[${t}] ${msg}`;
        logBox.appendChild(line);
        logBox.scrollTop = logBox.scrollHeight;
    }
    console.log(`[${t}] ${msg}`);
}

export function showToast(text) {
    const t = document.getElementById('toast');
    if (t) {
        // Clear existing timer if one is running (Race condition fix)
        if (toastTimer) clearTimeout(toastTimer);
        
        t.textContent = text;
        // Long messages (e.g. the CSV import result) get a bigger box and stay longer; tap to close
        const long = text.length > 45;
        t.classList.toggle('long', long);
        t.classList.add('show');
        t.onclick = () => { t.classList.remove('show'); if (toastTimer) clearTimeout(toastTimer); toastTimer = null; };

        toastTimer = setTimeout(() => {
            t.classList.remove('show');
            toastTimer = null;
        }, long ? Math.min(12000, 4000 + text.length * 60) : 2500);
    }
}

export function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
}

// Added missing function to fix UI crash
export function toggleBodyScroll(lock) {
    if (lock) document.body.style.overflow = 'hidden';
    else document.body.style.overflow = '';
}

// Complete MD5 Implementation
export const MD5 = function(d) {
    var r = M(V(Y(X(d), 8 * d.length)));
    return r.toLowerCase()
};

function M(d) {
    for (var _, m = "0123456789ABCDEF", f = "", r = 0; r < d.length; r++) _ = d.charCodeAt(r), f += m.charAt(_ >>> 4 & 15) + m.charAt(15 & _);
    return f
}

function X(d) {
    for (var _ = Array(d.length >> 2), m = 0; m < _.length; m++) _[m] = 0;
    for (m = 0; m < 8 * d.length; m += 8) _[m >> 5] |= (255 & d.charCodeAt(m / 8)) << m % 32;
    return _
}

function V(d) {
    for (var _ = "", m = 0; m < 32 * d.length; m += 8) _ += String.fromCharCode(d[m >> 5] >>> m % 32 & 255);
    return _
}

function Y(d, _) {
    d[_ >> 5] |= 128 << _ % 32, d[14 + (_ + 64 >>> 9 << 4)] = _;
    for (var m = 1732584193, f = -271733879, r = -1732584194, i = 271733878, n = 0; n < d.length; n += 16) {
        var h = m,
            t = f,
            g = r,
            e = i;
        f = md5_ii(f = md5_ii(f = md5_ii(f = md5_ii(f = md5_hh(f = md5_hh(f = md5_hh(f = md5_hh(f = md5_gg(f = md5_gg(f = md5_gg(f = md5_gg(f = md5_ff(f = md5_ff(f = md5_ff(f = md5_ff(f, r = md5_ff(r, i = md5_ff(i, m = md5_ff(m, f, r, i, d[n + 0], 7, -680876936), f, r, d[n + 1], 12, -389564586), m, f, d[n + 2], 17, 606105819), i, m, d[n + 3], 22, -1044525330), r = md5_ff(r, i = md5_ff(i, m = md5_ff(m, f, r, i, d[n + 4], 7, -176418897), f, r, d[n + 5], 12, 1200080426), m, f, d[n + 6], 17, -1473231341), i, m, d[n + 7], 22, -45705983), r = md5_ff(r, i = md5_ff(i, m = md5_ff(m, f, r, i, d[n + 8], 7, 1770035416), f, r, d[n + 9], 12, -1958414417), m, f, d[n + 10], 17, -42063), i, m, d[n + 11], 22, -1990404162), r = md5_ff(r, i = md5_ff(i, m = md5_ff(m, f, r, i, d[n + 12], 7, 1804603682), f, r, d[n + 13], 12, -40341101), m, f, d[n + 14], 17, -1502002290), i, m, d[n + 15], 22, 1236535329), r = md5_gg(r, i = md5_gg(i, m = md5_gg(m, f, r, i, d[n + 1], 5, -165796510), f, r, d[n + 6], 9, -1069501632), m, f, d[n + 11], 14, 643717713), i, m, d[n + 0], 20, -373897302), r = md5_gg(r, i = md5_gg(i, m = md5_gg(m, f, r, i, d[n + 5], 5, -701558691), f, r, d[n + 10], 9, 38016083), m, f, d[n + 15], 14, -660478335), i, m, d[n + 4], 20, -405537848), r = md5_gg(r, i = md5_gg(i, m = md5_gg(m, f, r, i, d[n + 9], 5, 568446438), f, r, d[n + 14], 9, -1019803690), m, f, d[n + 3], 14, -187363961), i, m, d[n + 8], 20, 1163531501), r = md5_gg(r, i = md5_gg(i, m = md5_gg(m, f, r, i, d[n + 13], 5, -1444681467), f, r, d[n + 2], 9, -51403784), m, f, d[n + 7], 14, 1735328473), i, m, d[n + 12], 20, -1926607734), r = md5_hh(r, i = md5_hh(i, m = md5_hh(m, f, r, i, d[n + 5], 4, -378558), f, r, d[n + 8], 11, -2022574463), m, f, d[n + 11], 16, 1839030562), i, m, d[n + 14], 23, -35309556), r = md5_hh(r, i = md5_hh(i, m = md5_hh(m, f, r, i, d[n + 1], 4, -1530992060), f, r, d[n + 4], 11, 1272893353), m, f, d[n + 7], 16, -155497632), i, m, d[n + 10], 23, -1094730640), r = md5_hh(r, i = md5_hh(i, m = md5_hh(m, f, r, i, d[n + 13], 4, 681279174), f, r, d[n + 0], 11, -358537222), m, f, d[n + 3], 16, -722521979), i, m, d[n + 6], 23, 76029189), r = md5_hh(r, i = md5_hh(i, m = md5_hh(m, f, r, i, d[n + 9], 4, -640364487), f, r, d[n + 12], 11, -421815835), m, f, d[n + 15], 16, 530742520), i, m, d[n + 2], 23, -995338651), r = md5_ii(r, i = md5_ii(i, m = md5_ii(m, f, r, i, d[n + 0], 6, -198630844), f, r, d[n + 7], 10, 1126891415), m, f, d[n + 14], 15, -1416354905), i, m, d[n + 5], 21, -57434055), r = md5_ii(r, i = md5_ii(i, m = md5_ii(m, f, r, i, d[n + 12], 6, 1700485571), f, r, d[n + 3], 10, -1894986606), m, f, d[n + 10], 15, -1051523), i, m, d[n + 1], 21, -2054922799), r = md5_ii(r, i = md5_ii(i, m = md5_ii(m, f, r, i, d[n + 8], 6, 1873313359), f, r, d[n + 15], 10, -30611744), m, f, d[n + 6], 15, -1560198380), i, m, d[n + 13], 21, 1309151649), r = md5_ii(r, i = md5_ii(i, m = md5_ii(m, f, r, i, d[n + 4], 6, -145523070), f, r, d[n + 11], 10, -1120210379), m, f, d[n + 2], 15, 718787259), i, m, d[n + 9], 21, -343485551), m = safe_add(m, h), f = safe_add(f, t), r = safe_add(r, g), i = safe_add(i, e)
    }
    return Array(m, f, r, i)
}

function md5_cmn(d, _, m, f, r, i) {
    return safe_add(bit_rol(safe_add(safe_add(_, d), safe_add(f, i)), r), m)
}

function md5_ff(d, _, m, f, r, i, n) {
    return md5_cmn(_ & m | ~_ & f, d, _, r, i, n)
}

function md5_gg(d, _, m, f, r, i, n) {
    return md5_cmn(_ & f | m & ~f, d, _, r, i, n)
}

function md5_hh(d, _, m, f, r, i, n) {
    return md5_cmn(_ ^ m ^ f, d, _, r, i, n)
}

function md5_ii(d, _, m, f, r, i, n) {
    return md5_cmn(m ^ (_ | ~f), d, _, r, i, n)
}

function safe_add(d, _) {
    var m = (65535 & d) + (65535 & _);
    return (d >> 16) + (_ >> 16) + (m >> 16) << 16 | 65535 & m
}

function bit_rol(d, _) {
    return d << _ | d >>> 32 - _
}

// --- NEW: Duration Formatter ---
export function formatDuration(ms) {
    if (!ms || ms < 0) return "0:00";
    
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    
    if (minutes >= 60) {
        const hours = Math.floor(minutes / 60);
        const remMin = minutes % 60;
        return `${hours}h ${remMin}m`;
    }
    
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

// In-page text dialog (replacement for prompt()). Resolves with the entered text, or null if cancelled.
// validate(text) may return an error string to keep the dialog open and show the message inline.
// Closing blurs the input explicitly so the on-screen keyboard disappears on mobile.
export function askText({ title, value = '', max = 40, ok = 'OK', placeholder = '', validate = null }) {
    const modal = document.getElementById('text-modal');
    const input = document.getElementById('text-modal-input');
    const err = document.getElementById('text-modal-error');
    const okBtn = document.getElementById('text-modal-ok');
    const cancelBtn = document.getElementById('text-modal-cancel');
    const xBtn = document.getElementById('text-modal-x');
    document.getElementById('text-modal-title').textContent = title;
    okBtn.textContent = ok;
    input.maxLength = max;
    input.placeholder = placeholder;
    input.value = value;
    err.textContent = '';
    modal.classList.add('open');
    setTimeout(() => { input.focus(); const n = input.value.length; input.setSelectionRange(n, n); }, 50);

    return new Promise(resolve => {
        const finish = (result) => {
            input.blur();
            if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
            modal.classList.remove('open');
            okBtn.onclick = cancelBtn.onclick = xBtn.onclick = input.onkeydown = input.oninput = null;
            resolve(result);
        };
        const submit = () => {
            const text = input.value.trim();
            const msg = validate ? validate(text) : null;
            if (msg) { err.textContent = msg; return; }
            finish(text);
        };
        okBtn.onclick = submit;
        cancelBtn.onclick = xBtn.onclick = () => finish(null);
        input.oninput = () => { err.textContent = ''; };
        input.onkeydown = (e) => {
            if (e.key === 'Enter') { e.preventDefault(); submit(); }
            else if (e.key === 'Escape') finish(null);
        };
    });
}

// --- Signal tone (Web Audio, no sound file needed) ---
// Browsers only allow sound after a tap on the page, so the audio context is unlocked by the first touch.
let audioCtx = null;

export function unlockAudio() {
    try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        if (!audioCtx) audioCtx = new AC();
        if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) { /* no sound available */ }
}

// Rising four-note chime followed by a short chord (about 1.8 s)
export function playGoalChime() {
    try {
        unlockAudio();
        if (!audioCtx) return;
        const t0 = audioCtx.currentTime + 0.05;
        const note = (freq, start, dur, vol) => {
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = 'triangle';
            osc.frequency.value = freq;
            gain.gain.setValueAtTime(0.0001, t0 + start);
            gain.gain.exponentialRampToValueAtTime(vol, t0 + start + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0001, t0 + start + dur);
            osc.connect(gain).connect(audioCtx.destination);
            osc.start(t0 + start);
            osc.stop(t0 + start + dur + 0.05);
        };
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => note(f, i * 0.2, 0.45, 0.35));
        [783.99, 1046.5, 1318.5].forEach(f => note(f, 0.85, 0.95, 0.28));
        if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 400]);
    } catch (e) { /* sound is optional */ }
}

// Balls of a drill that are sent to the robot (switched-off balls are not sent)
export function activeBalls(steps) {
    return (steps || []).filter(step => step && step[0] && (step[0][6] === undefined || step[0][6] === 1)).length;
}
