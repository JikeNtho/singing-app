// Light / dark / follow-the-phone.
//
// The attribute is set by an inline script in <head>, before the stylesheet
// paints, because a theme applied afterwards shows as a flash of the wrong
// one. This file only handles the switch and keeps the choice; it must
// agree with that snippet on both the storage key and the attribute.

const Theme = (() => {
  const KEY = 'singingAssistant.theme';
  const CHOICES = ['auto', 'light', 'dark'];

  function stored() {
    try {
      const value = localStorage.getItem(KEY);
      return CHOICES.includes(value) ? value : 'auto';
    } catch (err) {
      return 'auto';
    }
  }

  function systemPrefersLight() {
    return Boolean(window.matchMedia
      && window.matchMedia('(prefers-color-scheme: light)').matches);
  }

  function resolved(choice) {
    const value = choice || stored();
    if (value === 'light') return 'light';
    if (value === 'dark') return 'dark';
    return systemPrefersLight() ? 'light' : 'dark';
  }

  function apply(choice) {
    document.documentElement.setAttribute('data-theme', resolved(choice));
  }

  function set(choice) {
    if (!CHOICES.includes(choice)) return;
    try { localStorage.setItem(KEY, choice); } catch (err) { /* private mode */ }
    apply(choice);
    paint();
  }

  // Marks which of the three buttons is the current choice.
  function paint() {
    const now = stored();
    document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.themeChoice === now);
    });
  }

  function init() {
    apply();
    paint();
    document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
      btn.addEventListener('click', () => set(btn.dataset.themeChoice));
    });
    // On "auto", the phone switching at sunset should carry straight over.
    if (window.matchMedia) {
      const media = window.matchMedia('(prefers-color-scheme: light)');
      const onChange = () => { if (stored() === 'auto') apply(); };
      if (media.addEventListener) media.addEventListener('change', onChange);
      else if (media.addListener) media.addListener(onChange);
    }
  }

  return { init, set, get: stored, resolved, apply };
})();

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', Theme.init);
  } else {
    Theme.init();
  }
}

if (typeof module !== 'undefined') module.exports = Theme;
