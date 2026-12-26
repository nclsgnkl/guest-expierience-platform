import { Injectable, effect, inject, signal } from '@angular/core';

import { DeviceTokenStore } from '../api/device-token.store';
import { PropertyContentService } from '../content/property-content.service';
import { GuestBootstrapService } from '../guest/guest-bootstrap.service';
import { PreferencesService } from '../preferences/preferences.service';
import { tellManager, type FromManager, type PreviewLook } from './preview';

/** Starts the app in the manager's preview, in place of `GuestBootstrapService` alone. */
@Injectable({ providedIn: 'root' })
export class PreviewService {
  private readonly tokenStore = inject(DeviceTokenStore);
  private readonly bootstrap = inject(GuestBootstrapService);
  private readonly content = inject(PropertyContentService);
  private readonly preferences = inject(PreferencesService);
  private readonly running = signal(false);

  constructor() {
    // the guest's controls change it, too
    effect(() => {
      if (this.running()) {
        tellManager({
          gxpPreview: 'shown',
          language: this.preferences.language(),
          theme: this.preferences.resolvedTheme(),
        });
      }
    });
  }

  /** Waits for the token of the manager app: until then there is nothing to show. */
  async run(): Promise<void> {
    const { token, ...look } = await this.started();
    this.tokenStore.set(token);
    await this.bootstrap.run();
    this.show(look);
    this.running.set(true);
  }

  private started(): Promise<{ token: string } & PreviewLook> {
    return new Promise((resolve) => {
      window.addEventListener('message', ({ source, origin, data }: MessageEvent) => {
        if (source !== window.parent || origin !== location.origin) {
          return;
        }
        const message = data as FromManager | null;
        if (message?.gxpPreview === 'start') {
          resolve(message); // only the first counts
        } else if (message?.gxpPreview === 'show' && this.running()) {
          this.show(message);
        }
      });
      tellManager({ gxpPreview: 'ready' });
    });
  }

  private show({ language, theme }: PreviewLook): void {
    if (!this.content.loaded()) {
      return;
    }
    if (language !== undefined) {
      this.preferences.setLanguage(language);
    }
    if (theme !== undefined) {
      const { appearances } = this.content.settingsConfig();
      const offered = appearances.some(({ mode }) => mode === theme);
      this.preferences.assumeSystem(theme === 'dark');
      this.preferences.setAppearance(offered ? theme : 'system');
    }
  }
}
