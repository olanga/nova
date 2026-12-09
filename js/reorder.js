// Helpers for drag-to-reorder lists (collections on the home screen, drills in a collection).
// - the browser's drag picture (the copy that floats around the finger) is hidden, the row stays in the list
// - while dragging, the row moves live to where it would land and the other rows slide up / down
// - a coloured line (class "drop-up" / "drop-down") marks the spot

const blank = new Image();
blank.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export function startDrag(e, item, payload) {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', payload);
    try { e.dataTransfer.setDragImage(blank, 0, 0); } catch (err) { /* ignore */ }
    item.classList.add('dragging');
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
