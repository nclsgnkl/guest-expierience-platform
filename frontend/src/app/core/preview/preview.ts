import type { LanguageCode } from '../i18n/translation.model';

export type PreviewTheme = 'light' | 'dark';

/** How the manager wants to see the screen; what is missing stays as it is for the guest. */
export interface PreviewLook {
  readonly language?: LanguageCode;
  readonly theme?: PreviewTheme;
}

/** The manager app's half is `projects/manager/src/app/preview/preview-frame.component.ts`. */
export type FromManager =
  | ({ readonly gxpPreview: 'start'; readonly token: string } & PreviewLook)
  | ({ readonly gxpPreview: 'show' } & PreviewLook);

export type ToManager =
  | { readonly gxpPreview: 'ready' }
  | {
      readonly gxpPreview: 'shown';
      readonly language: LanguageCode;
      readonly theme: PreviewTheme;
    }
  | { readonly gxpPreview: 'ended' };

/**
 * Whether the app runs in the manager's preview, that is in a frame: only the box itself may
 * frame it (`ContentSecurityPolicy.java`), and only the manager app does. A kiosk shows it in
 * a window of its own, which no address and no message can change.
 *
 * The preview reads with a token of its own and holds everything in memory: a kiosk in the
 * same browser keeps what it has stored. It changes nothing for the guest.
 */
export function inPreview(): boolean {
  return window.parent !== window;
}

export function tellManager(message: ToManager): void {
  window.parent.postMessage(message, location.origin);
}
