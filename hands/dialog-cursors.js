// An open dialog covers the overlay, so hands get small cursors inside it.
export class DialogCursors {
  #marks = [];

  update(dialog, cursors) {
    if (!dialog || !cursors.length) {
      this.#marks.forEach((mark) => mark.remove());
      this.#marks = [];
      return;
    }
    while (this.#marks.length > cursors.length) this.#marks.pop().remove();
    while (this.#marks.length < cursors.length) this.#marks.push(createMark());
    cursors.forEach(({ x, y, state }, i) => {
      const mark = this.#marks[i];
      if (mark.parentElement !== dialog) dialog.append(mark);
      mark.dataset.state = state;
      mark.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    });
  }
}

function createMark() {
  const mark = document.createElement('i');
  mark.className = 'hand-cursor';
  mark.setAttribute('aria-hidden', 'true');
  return mark;
}
