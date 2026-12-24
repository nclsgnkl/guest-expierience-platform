import { Component, computed, effect, signal, type Signal } from '@angular/core';

/** Waiting shorter than this shows no spinner. */
export const LOADING_DELAY_MS = 400;

/** A spinner that has shown stays at least this long. */
export const LOADING_MIN_MS = 400;

/**
 * Whether to show the loading state: while `loading`, and on until a spinner that
 * has shown has had its minimum time. To call in an injection context.
 */
export function spinning(loading: () => boolean): Signal<boolean> {
  const held = signal(false);
  const shown = computed(() => loading() || held());
  // runs once per stretch of `shown`, so a new request does not restart the times
  effect((onCleanup) => {
    if (!shown()) {
      return;
    }
    const show = setTimeout(() => held.set(true), LOADING_DELAY_MS);
    const release = setTimeout(() => held.set(false), LOADING_DELAY_MS + LOADING_MIN_MS);
    onCleanup(() => {
      clearTimeout(show);
      clearTimeout(release);
    });
  });
  return shown;
}

/**
 * Waiting for data, with the projected text below. It only fades in after a
 * moment, so that a fast answer shows nothing of it.
 */
@Component({
  selector: 'app-loading-spinner',
  template: '<span class="spinner" aria-hidden="true"></span><ng-content />',
  host: { '[style.animation-delay]': 'delay' },
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: var(--space-5);
      animation: appear var(--motion-duration-medium) var(--motion-ease-out) both;
    }

    .spinner {
      width: var(--size-spinner);
      height: var(--size-spinner);
      border: max(0.1875rem, var(--size-spinner) / 11) solid var(--color-divider);
      border-top-color: var(--color-text-primary);
      border-radius: 50%;
      animation: turn var(--motion-duration-spin) linear infinite;
    }

    @keyframes appear {
      from {
        opacity: 0;
      }
    }

    @keyframes turn {
      to {
        transform: rotate(1turn);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .spinner {
        animation: none;
      }
    }
  `,
})
export class LoadingSpinnerComponent {
  protected readonly delay = `${LOADING_DELAY_MS}ms`;
}
