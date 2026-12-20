// Drag-to-reorder lists (collections on the home screen, drills in a collection).
// The drag starts on the row's handle and uses pointer events, so it works the same with a finger
// (Android Chrome, iOS) and a mouse. The browser's own HTML drag-and-drop is not used: Chrome on
// Android does not start it from a touch.
// - while dragging, the row moves live to where it would land and the other rows slide up / down
// - a coloured line (class "drop-up" / "drop-down") marks the spot
// - near the top or bottom edge of the screen the page scrolls

const EDGE = 70;        // px from the screen edge where the page starts to scroll
const SPEED = 12;       // px per frame

export function handleDrag(grip, item, list, selector, onDrop) {
    grip.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        item.classList.add('dragging');
        const startY = e.clientY;
        let y = e.clientY, moved = false;

        const place = () => {
            const target = [...list.querySelectorAll(selector)].find(c => {
                if (c === item) return false;
                const b = c.getBoundingClientRect();
                return y >= b.top && y <= b.bottom;
            });
            if (target) dragOverItem({ clientY: y }, list, item, target);
        };
        const scroller = setInterval(() => {
            const dir = y < EDGE ? -1 : y > window.innerHeight - EDGE ? 1 : 0;
            if (dir && moved) { window.scrollBy(0, dir * SPEED); place(); }
        }, 16);
        // Listen on the whole page: moving the row in the list detaches the handle for a moment,
        // which ends the browser's pointer capture on it
        const id = e.pointerId;
        const move = (ev) => {
            if (ev.pointerId !== id) return;
            ev.preventDefault();
            y = ev.clientY;
            if (Math.abs(y - startY) > 4) moved = true;
            if (moved) place();
        };
        const done = (ev) => {
            if (ev.pointerId !== id) return;
            clearInterval(scroller);
            document.removeEventListener('pointermove', move);
            document.removeEventListener('pointerup', done);
            document.removeEventListener('pointercancel', done);
            endDrag(item);
            if (moved) onDrop();
        };
        document.addEventListener('pointermove', move, { passive: false });
        document.addEventListener('pointerup', done);
        document.addEventListener('pointercancel', done);
    });
}

export function endDrag(item) {
    item.classList.remove('dragging', 'drop-up', 'drop-down');
}

// Move `dragging` next to `target` (before it when e.clientY is in its upper half), animating the other rows.
export function dragOverItem(e, list, dragging, target) {
    if (!dragging || dragging === target) return;
    const box = target.getBoundingClientRect();
    const before = e.clientY - box.top - box.height / 2 < 0;
    const ref = before ? target : target.nextElementSibling;
    if (ref === dragging || dragging.nextElementSibling === ref) return; // already there

    const items = [...list.children].filter(c => c !== dragging);
    const first = new Map(items.map(c => [c, c.getBoundingClientRect().top]));

    list.insertBefore(dragging, ref);
    dragging.classList.toggle('drop-up', before);
    dragging.classList.toggle('drop-down', !before);

    items.forEach(c => {
        const dy = first.get(c) - c.getBoundingClientRect().top;
        if (!dy) return;
        c.style.transition = 'none';
        c.style.transform = `translateY(${dy}px)`;
        requestAnimationFrame(() => requestAnimationFrame(() => {
            c.style.transition = 'transform 0.18s ease';
            c.style.transform = '';
            setTimeout(() => { c.style.transition = ''; }, 220);
        }));
    });
}
