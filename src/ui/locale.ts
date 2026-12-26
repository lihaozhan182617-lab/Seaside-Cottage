/** One live language for project-owned interfaces. Third-party guest content is never translated. */
export type Language = 'zh' | 'en';
export const RUNTIME_LANGUAGE_KEY = 'r188-runtime-language';
const BROWSER_PREFERENCE = 'r188-language-preference';
interface LanguageBridge {
  get(): Promise<unknown>;
  set(language: Language): Promise<boolean>;
}
declare global { interface Window { r188Language?: LanguageBridge } }

let language: Language = 'zh';
const listeners = new Set<(language: Language) => void>();
export const validLanguage = (value: unknown): value is Language => value === 'zh' || value === 'en';
export const currentLanguage = (): Language => language;
export const tr = (zh: string, en: string): string => language === 'zh' ? zh : en;
const storage = (): Storage | null => {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
};
const bridge = (): LanguageBridge | undefined => typeof window === 'undefined' ? undefined : window.r188Language;

export function browserLanguage(store: Storage | null): Language {
  try { const value = store?.getItem(BROWSER_PREFERENCE); return validLanguage(value) ? value : 'zh'; }
  catch { return 'zh'; }
}
export function setRuntimeLanguage(next: Language): void {
  if (!validLanguage(next)) return;
  const changed = next !== language;
  language = next;
  if (typeof document !== 'undefined') { document.documentElement.lang = next; document.title = next === 'en' ? 'Seaside Cottage' : '海边小屋'; }
  // Same-origin (same running port) studio music window notification only. Not the durable Electron preference.
  try { storage()?.setItem(RUNTIME_LANGUAGE_KEY, next); } catch { /* disabled/private browser storage */ }
  if (!changed) return;
  for (const listener of [...listeners]) {
    try { listener(next); } catch { console.warn('[language] UI listener failed'); }
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('r188-language-change', { detail: next }));
}
export function onLanguageChange(listener: (language: Language) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Host persists across randomized loopback ports. Only dev/browser visits read browser preference. */
export async function initializeRuntimeLanguage(visitOverride?: unknown): Promise<Language> {
  const native = bridge();
  let preferred: Language = 'zh';
  if (native) {
    try { const value = await native.get(); if (validLanguage(value)) preferred = value; }
    catch { /* missing/unavailable preference defaults to Chinese, never stale loopback storage */ }
  } else preferred = browserLanguage(storage());
  const initial = validLanguage(visitOverride) ? visitOverride : preferred;
  setRuntimeLanguage(initial);
  return initial;
}

/** Actual user choice: immediate in the running world, independently persisted. Runtime-only changes do not persist. */
export async function chooseLanguage(next: Language, browserStore = storage()): Promise<boolean> {
  if (!validLanguage(next)) return false;
  setRuntimeLanguage(next);
  const native = bridge();
  if (native) {
    try { return (await native.set(next)) === true; } catch { return false; }
  }
  try { browserStore?.setItem(BROWSER_PREFERENCE, next); return browserStore !== null; } catch { return false; }
}
