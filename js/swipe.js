// Swipe a row to the left to delete it. The row only slides and shows a red trash area;
// the caller must ask for confirmation in onDelete (nothing is deleted here).
const START = 12;      // px of horizontal movement before it counts as a swipe
const ARMED = 90;      // px the row must be pulled to trigger onDelete
const MAX = 140;       // furthest the row can be pulled

export function makeSwipeable(el, onDelete) {
    el.classList.add('swipe-del');
    let startX = 0, startY = 0, dx = 0, active = false, swiping = false, armed = false, blockClick = false;

    // A swipe must not also count as a tap on the row (open collection / start drill)
    el.addEventListener('click', (e) => {
        if (blockClick) { e.stopImmediatePropagation(); e.preventDefault(); }
    }, true);

    el.addEventListener('pointerdown', (e) => {
        if (e.target.closest('.drill-grab-handle')) return;       // the handle is for reordering
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        active = true; swiping = false; armed = false; dx = 0;
        startX = e.clientX; startY = e.clientY;
    });

    el.addEventListener('pointermove', (e) => {
        if (!active) return;
        const x = e.clientX - startX, y = e.clientY - startY;
        if (!swiping) {
            if (x < -START && Math.abs(x) > Math.abs(y) * 1.5) {
                swiping = true;
                try { el.setPointerCapture(e.pointerId); } catch (err) {}
                el.classList.add('swiping');
            } else if (Math.abs(y) > START) {
                active = false;                                    // vertical scroll, not a swipe
                return;
            } else return;
        }
        dx = Math.max(-MAX, Math.min(0, x));
        el.style.transform = `translateX(${dx}px)`;
        el.style.setProperty('--swipe-w', `${-dx}px`);
        const nowArmed = -dx >= ARMED;
        if (nowArmed && !armed && navigator.vibrate) navigator.vibrate(15);
        armed = nowArmed;
        el.classList.toggle('swipe-armed', armed);
    });

    const finish = () => {
        if (!active) return;
        active = false;
        if (!swiping) return;
        swiping = false;
        blockClick = true;
        setTimeout(() => { blockClick = false; }, 350);
        const trigger = armed;
        el.classList.remove('swiping', 'swipe-armed');
        el.style.transform = '';
        el.style.removeProperty('--swipe-w');
        if (trigger) onDelete();
    };
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
}
