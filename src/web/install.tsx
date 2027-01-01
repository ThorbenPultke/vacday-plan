import { useEffect, useState } from 'preact/hooks';

/** Chrome's offer to install the app. Other browsers do not have it. */
interface InstallEvent extends Event {
  prompt: () => Promise<unknown>;
}

// Sent early, possibly before the first render.
let offer: InstallEvent | null = null;
const listeners = new Set<() => void>();
function setOffer(event: InstallEvent | null) {
  offer = event;
  for (const listener of listeners) listener();
}
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  setOffer(event as InstallEvent);
});
window.addEventListener('appinstalled', () => setOffer(null));

/** Opened from the Home Screen, so there is no address bar and no back button. */
export const isInstalled = () =>
  matchMedia('(display-mode: standalone)').matches ||
  (navigator as { standalone?: boolean }).standalone === true;

/** iPads call themselves Macs, which have no touch screen. */
const isApplePhone = () =>
  /iPhone|iPad/.test(navigator.userAgent) ||
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);

/** How the app can be installed: by the browser, by hand, or not (any more). */
export function useInstall(): { kind: 'prompt'; prompt: () => void } | { kind: 'manual' } | null {
  const [current, setCurrent] = useState(offer);
  useEffect(() => {
    const update = () => setCurrent(offer);
    update();
    listeners.add(update);
    return () => void listeners.delete(update);
  }, []);
  if (isInstalled()) return null;
  if (current) {
    return {
      kind: 'prompt',
      prompt: () => {
        // Each offer can be used only once.
        setOffer(null);
        void current.prompt();
      },
    };
  }
  return isApplePhone() ? { kind: 'manual' } : null;
}
