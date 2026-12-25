import { Component, DestroyRef, effect, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { PropertyContentService } from './core/content/property-content.service';
import type { PropertyBranding } from './core/content/property.model';
import { GuestStateRoutingService } from './core/guest/guest-state-routing.service';
import { ModuleTheme } from './core/modules/module-theme';
import { PreferencesService } from './core/preferences/preferences.service';

/**
 * Runtime branding hook (REQ-003 → REQ-512): applied whenever a (validated)
 * brand is held, overriding only primitives (never semantic roles) — see
 * docs/design/tokens.md -> Implementation.
 */
function applyBranding(branding: PropertyBranding): void {
  const root = document.documentElement;
  root.style.setProperty('--brand-primary', branding.primary);
  root.style.setProperty('--brand-primary-deep', branding.primaryDeep);
  root.style.setProperty('--brand-secondary', branding.secondary);
}

/**
 * The un-apply half (REQ-509/512, review finding 🟡-1): a brand that goes
 * away must go away on screen too. After a runtime 401 wipe the kiosk shows
 * the deliberately brandless pairing screen — whose status dot resolves
 * through `--color-icon-active-start` → `--brand-primary` — so leaving the
 * revoked property's primitives inline on `<html>` would keep painting its
 * brand until the next reload. Removing the property (rather than writing a
 * default) hands the roles back to the token layer, which IS the design for
 * every unbranded state.
 */
function clearBranding(): void {
  const root = document.documentElement;
  root.style.removeProperty('--brand-primary');
  root.style.removeProperty('--brand-primary-deep');
  root.style.removeProperty('--brand-secondary');
}

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class App {
  private readonly content = inject(PropertyContentService);
  private readonly preferences = inject(PreferencesService);
  private readonly moduleTheme = inject(ModuleTheme);
  /* Instantiates the state→route effect for the app's lifetime (REQ-517/520):
     injecting it here is what turns the providedIn-root class on. */
  private readonly stateRouting = inject(GuestStateRoutingService);

  /** The latest crossfade; skipping one that is over does nothing. */
  private crossfade: ViewTransition | undefined;

  constructor() {
    /* The only code in `src/` that touches document.documentElement
       (frontend/CLAUDE.md), so all writes live side by side (REQ-110).

       Branding became an effect (guest-frontend-integration REQ-512): the
       brand now ARRIVES with the session — possibly only after a pairing
       claim, possibly re-arriving changed on a poll. The app initializer has
       already settled before this constructor runs, so on a paired kiosk the
       first effect flush (before first paint) applies the final brand — the
       no-flash structure is unchanged. A null brand (unpaired, connection
       screen, or a rejected invalid wire value) removes whatever a previous
       property wrote: the token-layer defaults ARE the design for those
       states, and a revoked kiosk must not keep painting the old brand. */
    effect(() => {
      const branding = this.content.branding();
      if (branding !== null) {
        applyBranding(branding);
      } else {
        clearBranding();
      }
    });
    effect(() => {
      const theme = this.preferences.resolvedTheme();
      const shown = document.documentElement.dataset['theme'];
      if (
        shown === undefined ||
        shown === theme ||
        !document.startViewTransition ||
        matchMedia('(prefers-reduced-motion: reduce)').matches
      ) {
        this.writeTheme();
      } else {
        // `ready` rejects when a touch, the next change or a hidden page skips the crossfade.
        this.crossfade = document.startViewTransition(() => this.writeTheme());
        this.crossfade.ready.catch(() => undefined);
      }
    });
    // While the crossfade runs, every touch lands on `<html>`. Ended on the way down,
    // the click that follows reaches the control under the finger.
    const endCrossfade = () => this.crossfade?.skipTransition();
    document.addEventListener('pointerdown', endCrossfade, { capture: true });
    inject(DestroyRef).onDestroy(() =>
      document.removeEventListener('pointerdown', endCrossfade, { capture: true }),
    );
    effect(() => {
      document.documentElement.lang = this.preferences.language();
    });
  }

  /**
   * Always a resolved value, never `system` and never absent. Reads it when it is
   * called: the browser calls this later, also for a crossfade already overtaken.
   */
  private writeTheme(): void {
    const theme = this.preferences.resolvedTheme();
    document.documentElement.dataset['theme'] = theme;
    this.moduleTheme.current.set(theme);
  }
}
