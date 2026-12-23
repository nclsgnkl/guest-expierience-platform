import { Component } from '@angular/core';

/**
 * Waiting for data, with the projected text below. It only fades in after a
 * moment, so that a fast answer shows nothing of it.
 */
@Component({
  selector: 'app-loading-spinner',
  template: '<span class="spinner" aria-hidden="true"></span><ng-content />',
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: var(--space-5);
      animation: appear var(--motion-duration-medium) var(--motion-ease-out)
        var(--motion-delay-loading) both;
    }

    .spinner {
      width: var(--size-spinner);
      height: var(--size-spinner);
      border: 0.25rem solid var(--color-divider);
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
export class LoadingSpinnerComponent {}
