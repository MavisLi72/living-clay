// Both studios keep their own p5 instance, history and unfinished clay. Only
// the first switch loads a second document, always inside this same tab.
(() => {
  const button = document.getElementById('switch-studio');
  const home = location.href;
  const destination = new URL(button.dataset.studio, home);
  const host = window.frameElement;
  const setActive = (active) => {
    document.documentElement.toggleAttribute('data-studio-paused', !active);
    window.dispatchEvent(new Event(active ? 'studio-resume' : 'studio-pause'));
  };

  // The embedded studio returns to its host instead of nesting another copy.
  if (host?.id === 'studio-peer') {
    button.onclick = () => host.dispatchEvent(new Event('studio-return'));
    host.addEventListener('studio-hide', () => setActive(false));
    host.addEventListener('studio-show', () => setActive(true));
    host.dispatchEvent(new Event('studio-ready'));
    return;
  }

  let dialog, frame, pending;
  function returnHome() {
    if (!dialog.open) return;
    const loaded = pending.hidden;
    if (loaded) frame.dispatchEvent(new Event('studio-hide'));
    dialog.close();
    if (!loaded) {
      // A cancelled load must not start a camera later in the background.
      frame.remove();
      dialog.remove();
      dialog = null;
    }
    history.replaceState(history.state, '', home);
    setActive(true);
    button.focus({ preventScroll: true });
  }

  function showPeer() {
    pending.hidden = true;
    frame.style.visibility = 'visible';
    history.replaceState(history.state, '', destination);
    frame.focus();
  }

  button.onclick = () => {
    if (dialog?.open) return;
    setActive(false);
    if (dialog) {
      dialog.showModal();
      showPeer();
      frame.dispatchEvent(new Event('studio-show'));
      return;
    }
    dialog = document.createElement('dialog');
    dialog.id = 'studio-view';
    const title = 'Living Clay ' + button.dataset.label;
    dialog.setAttribute('aria-label', title);
    pending = document.createElement('button');
    pending.type = 'button';
    pending.textContent = 'Opening ' + button.dataset.label + '…  Cancel';
    pending.onclick = returnHome;
    frame = document.createElement('iframe');
    frame.id = 'studio-peer';
    frame.title = title;
    frame.allow = 'camera';
    // Initialize the 3D camera with the real viewport, even while loading.
    frame.style.visibility = 'hidden';
    frame.addEventListener('studio-ready', showPeer, { once: true });
    frame.addEventListener('studio-return', returnHome);
    frame.onload = () => {
      if (!pending.hidden) pending.textContent = 'Couldn’t open ' + button.dataset.label + '. Go back';
    };
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      returnHome();
    });
    frame.src = destination.href;
    dialog.append(pending, frame);
    document.body.append(dialog);
    dialog.showModal();
  };
})();
