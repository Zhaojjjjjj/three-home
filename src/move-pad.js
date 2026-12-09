// Keep each finger's contribution until that finger lifts, slides away or is cancelled.
export function bindMovePad(pad, brake, held, changed) {
  const buttons = [...pad.querySelectorAll('button'), brake];
  const pointers = new Map();
  const keys = new Map(buttons.map(button => [button, new Set()]));
  const zones = [
    [pad.querySelector('[data-steer="left"]'), pad.querySelector('.up'), pad.querySelector('[data-steer="right"]')],
    [pad.querySelector('.left'), pad.querySelector('.down'), pad.querySelector('.right')]
  ];

  function sync() {
    held.clear();
    const pressed = new Set(pointers.values());
    for (const button of buttons) {
      if (!keys.get(button).size && !pressed.has(button)) continue;
      if (button.dataset.steer) held.add('forward');
      held.add(button.dataset.steer || button.dataset.move);
    }
    for (const button of buttons) {
      const steer = button.dataset.steer;
      const active = steer ? held.has('forward') && held.has(steer) : held.has(button.dataset.move);
      button.classList.toggle('on', active);
    }
    changed();
  }

  function zoneAt(event) {
    const rect = pad.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    if (x < 0 || x >= 1 || y < 0 || y >= 1) return null;
    return zones[Math.floor(y * 2)][Math.floor(x * 3)];
  }

  function release(event) {
    if (pointers.delete(event.pointerId)) sync();
  }

  // Capture on the original button so move/up still arrive outside its bounds.
  for (const surface of [...buttons, pad]) {
    surface.addEventListener('pointerdown', event => {
      if (event.target !== surface || surface.disabled || event.button !== 0) return;
      const touchPad = event.pointerType === 'touch' && surface !== brake;
      if (surface === pad && !touchPad) return;
      event.preventDefault();
      if (event.isTrusted) surface.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, touchPad ? zoneAt(event) : surface);
      sync();
    });
    surface.addEventListener('pointermove', event => {
      if (event.target !== surface || event.pointerType !== 'touch' || surface === brake || !pointers.has(event.pointerId)) return;
      const next = zoneAt(event);
      if (pointers.get(event.pointerId) !== next) {
        pointers.set(event.pointerId, next);
        sync();
      }
    });
    for (const type of ['pointerup','pointercancel','lostpointercapture']) surface.addEventListener(type, release);
    surface.addEventListener('pointerleave', event => {
      if (event.target === surface && !surface.hasPointerCapture(event.pointerId)) release(event);
    });
  }

  for (const button of buttons) {
    const heldKeys = keys.get(button);
    button.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      if (!heldKeys.has(event.key)) { heldKeys.add(event.key); sync(); }
    });
    button.addEventListener('keyup', event => {
      if (heldKeys.delete(event.key)) { event.preventDefault(); sync(); }
    });
    button.addEventListener('blur', () => {
      if (heldKeys.size) { heldKeys.clear(); sync(); }
    });
  }
  return () => {
    pointers.clear();
    for (const heldKeys of keys.values()) heldKeys.clear();
    sync();
  };
}
