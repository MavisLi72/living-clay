// Keep the other studio open so switching back preserves the unfinished piece.
{
  const button = document.getElementById('switch-studio');
  const destination = new URL(button.dataset.studio, location.href);
  let other = window.opener;
  button.onclick = () => {
    try {
      if (other && !other.closed && other.location.origin === destination.origin &&
          other.location.pathname === destination.pathname) {
        other.focus();
        return;
      }
    } catch {
      // The other tab may have navigated to a different origin.
    }
    other = window.open(destination.href, '_blank');
    if (!other) {
      // A camera pinch isn't a trusted browser click. Never discard a piece
      // when the browser blocks a new tab.
      const welcome = document.body.classList.contains('welcoming') || document.body.dataset.scene === 'start';
      if (welcome) location.assign(destination.href);
      else {
        button.textContent = 'Click';
        setTimeout(() => { button.textContent = button.dataset.label; }, 2400);
      }
    }
  };
}
