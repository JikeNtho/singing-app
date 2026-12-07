// In-page replacements for prompt / confirm / alert.
//
// Not a style preference: browsers block window.prompt and window.confirm
// inside cross-origin iframes, and the published app runs in one. Every
// feature built on them is a button that does nothing there — which is
// exactly how this was found, on a phone, on a first load.
//
// Promise-based: await Dialog.prompt(...) resolves the text, or null if
// dismissed, matching what the native calls returned so call sites read
// the same way.

const Dialog = (() => {
  let open = null;

  function close(result, resolve) {
    if (open && open.parentNode) open.remove();
    open = null;
    document.removeEventListener('keydown', onKey);
    resolve(result);
  }

  let escapeHandler = null;
  function onKey(event) {
    if (event.key === 'Escape' && escapeHandler) escapeHandler();
  }

  function build({ title, body, fields, actions }) {
    const backdrop = document.createElement('div');
    backdrop.className = 'dlg-backdrop';

    const card = document.createElement('div');
    card.className = 'dlg-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');

    if (title) {
      const h = document.createElement('div');
      h.className = 'dlg-title';
      h.textContent = title;
      card.appendChild(h);
    }
    if (body) {
      const p = document.createElement('div');
      p.className = 'dlg-body';
      p.textContent = body;
      card.appendChild(p);
    }
    (fields || []).forEach((f) => card.appendChild(f));

    const row = document.createElement('div');
    row.className = 'dlg-actions';
    actions.forEach((b) => row.appendChild(b));
    card.appendChild(row);

    backdrop.appendChild(card);
    document.body.appendChild(backdrop);
    open = backdrop;
    document.addEventListener('keydown', onKey);
    return { backdrop, card };
  }

  function button(label, kind) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `dlg-btn${kind ? ' dlg-' + kind : ''}`;
    b.textContent = label;
    return b;
  }

  function prompt(title, defaultValue, { body, multiline } = {}) {
    return new Promise((resolve) => {
      const input = document.createElement(multiline ? 'textarea' : 'input');
      input.className = 'dlg-input';
      if (!multiline) input.type = 'text';
      if (multiline) input.rows = 5;
      input.value = defaultValue == null ? '' : String(defaultValue);

      const cancel = button(I18N.t('dlgCancel'));
      const ok = button(I18N.t('dlgOk'), 'primary');

      build({ title, body, fields: [input], actions: [cancel, ok] });

      const done = (v) => close(v, resolve);
      escapeHandler = () => done(null);
      cancel.addEventListener('click', () => done(null));
      ok.addEventListener('click', () => done(input.value));
      if (!multiline) {
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); done(input.value); }
        });
      }
      // Focus after paint so the phone keyboard opens reliably.
      setTimeout(() => { input.focus(); input.select?.(); }, 50);
    });
  }

  function confirm(title, { body, confirmLabel, danger } = {}) {
    return new Promise((resolve) => {
      const cancel = button(I18N.t('dlgCancel'));
      const ok = button(confirmLabel || I18N.t('dlgOk'), danger ? 'danger' : 'primary');
      build({ title, body, actions: [cancel, ok] });
      const done = (v) => close(v, resolve);
      escapeHandler = () => done(false);
      cancel.addEventListener('click', () => done(false));
      ok.addEventListener('click', () => done(true));
      setTimeout(() => ok.focus(), 50);
    });
  }

  function alert(title, { body } = {}) {
    return new Promise((resolve) => {
      const ok = button(I18N.t('dlgOk'), 'primary');
      build({ title, body, actions: [ok] });
      const done = () => close(undefined, resolve);
      escapeHandler = done;
      ok.addEventListener('click', done);
      setTimeout(() => ok.focus(), 50);
    });
  }

  // A list of actions, one per row, the way iOS presents a choice of what
  // to do with something. Resolves the chosen item's key, or null when
  // dismissed. Items: [{ key, label, danger }].
  function menu(title, items, { body } = {}) {
    return new Promise((resolve) => {
      const list = document.createElement('div');
      list.className = 'dlg-menu';
      const cancel = button(I18N.t('dlgCancel'));
      build({ title, body, fields: [list], actions: [cancel] });
      const done = (v) => close(v, resolve);
      escapeHandler = () => done(null);
      items.forEach((item) => {
        const b = button(item.label, item.danger ? 'danger' : null);
        b.classList.add('dlg-menu-item');
        b.addEventListener('click', () => done(item.key));
        list.appendChild(b);
      });
      cancel.addEventListener('click', () => done(null));
    });
  }

  // Several values in one dialog, so adding a song is one step rather
  // than three dialogs in a row.
  function form(title, specs, { body } = {}) {
    return new Promise((resolve) => {
      const inputs = specs.map((spec) => {
        const wrap = document.createElement('label');
        wrap.className = 'dlg-field';
        const label = document.createElement('span');
        label.textContent = spec.label;
        const input = document.createElement(spec.multiline ? 'textarea' : 'input');
        if (spec.multiline) input.rows = spec.rows || 6;
        else input.type = 'text';
        input.className = 'dlg-input';
        input.value = spec.value == null ? '' : String(spec.value);
        if (spec.placeholder) input.placeholder = spec.placeholder;
        wrap.append(label, input);
        return { spec, wrap, input };
      });

      const cancel = button(I18N.t('dlgCancel'));
      const ok = button(I18N.t('dlgOk'), 'primary');
      build({ title, body, fields: inputs.map((i) => i.wrap), actions: [cancel, ok] });

      const done = (v) => close(v, resolve);
      escapeHandler = () => done(null);
      cancel.addEventListener('click', () => done(null));
      ok.addEventListener('click', () => {
        const out = {};
        inputs.forEach(({ spec, input }) => { out[spec.name] = input.value; });
        done(out);
      });
      setTimeout(() => { inputs[0] && inputs[0].input.focus(); }, 50);
    });
  }

  return { prompt, confirm, alert, form, menu };
})();

if (typeof module !== 'undefined') module.exports = Dialog;
