/**
 * Fullscreen helpers with the WebKit fallback still needed by some mobile
 * browsers. All calls must originate from a user gesture.
 */

interface FullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

function fullscreenDocument(): FullscreenDocument {
  return document as FullscreenDocument;
}

function fullscreenElement(): FullscreenElement {
  return document.documentElement as FullscreenElement;
}

export function isFullscreenActive(): boolean {
  const doc = fullscreenDocument();
  return Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement);
}

export function isFullscreenSupported(): boolean {
  const doc = fullscreenDocument();
  const element = fullscreenElement();
  return Boolean(
    (doc.fullscreenEnabled || doc.webkitFullscreenEnabled) &&
    (element.requestFullscreen || element.webkitRequestFullscreen),
  );
}

/** Toggle browser fullscreen. Returns the resulting active state if known. */
export async function toggleFullscreen(): Promise<boolean> {
  const doc = fullscreenDocument();
  const element = fullscreenElement();
  try {
    if (isFullscreenActive()) {
      if (doc.exitFullscreen) await doc.exitFullscreen();
      else await doc.webkitExitFullscreen?.();
      return false;
    }
    if (element.requestFullscreen) {
      await element.requestFullscreen({ navigationUI: 'hide' });
    } else if (element.webkitRequestFullscreen) {
      await element.webkitRequestFullscreen();
    }
    return isFullscreenActive();
  } catch {
    return isFullscreenActive();
  }
}
