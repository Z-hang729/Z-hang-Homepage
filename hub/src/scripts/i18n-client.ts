type Language = 'en' | 'zh-CN';
const languageKey = 'zh-language';
const toggle = document.querySelector<HTMLButtonElement>('[data-language-toggle]');
const configuration = document.documentElement.dataset.defaultLanguage === 'zh-CN' ? 'zh-CN' : 'en';
const savedLanguage = () => { try { return localStorage.getItem(languageKey); } catch { return null; } };
const stored = savedLanguage();
const initial = stored === 'en' || stored === 'zh-CN' ? stored : configuration;
let active: Language = 'en';
let requested: Language = active;
let revision = 0;
let pendingRuntime: Promise<typeof import('./i18n-runtime')> | undefined;

function runtime() {
  pendingRuntime ??= import('./i18n-runtime').catch((error: unknown) => {
    pendingRuntime = undefined;
    throw error;
  });
  return pendingRuntime;
}

async function select(next: Language, remember: boolean) {
  requested = next;
  const current = ++revision;
  if (active !== next) toggle?.setAttribute('aria-busy', 'true');
  try {
    if (active !== next) {
      const translation = await runtime();
      if (current !== revision) return;
      translation.applyLanguage(next);
    }
    active = next;
    if (remember) { try { localStorage.setItem(languageKey, next); } catch {} }
  } catch {
    if (current !== revision) return;
    requested = active;
    const message = document.querySelector('#toast');
    if (message) {
      message.textContent = 'Language could not be loaded. Try again.';
      message.classList.add('visible');
      setTimeout(() => message.classList.remove('visible'), 2500);
    }
  } finally {
    if (current === revision) toggle?.removeAttribute('aria-busy');
  }
}

toggle?.setAttribute('aria-pressed', 'false');
toggle?.setAttribute('aria-label', 'Switch to Chinese');
toggle?.addEventListener('click', () => select(requested === 'en' ? 'zh-CN' : 'en', true));
document.defaultView?.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  const saved = savedLanguage();
  if ((saved === 'en' || saved === 'zh-CN') && saved !== active) void select(saved, false);
});
if (initial === 'zh-CN') void select(initial, false);
