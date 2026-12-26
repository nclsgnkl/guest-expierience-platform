import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TextKey, TextService } from '../core/i18n/text.service';
import { SessionService } from '../core/session/session.service';

interface Device {
  readonly name: TextKey;
  readonly steps: readonly TextKey[];
  /** Found in the browser's name for itself: opens the instructions for the device in hand. */
  readonly pattern: RegExp;
}

const DEVICES: readonly Device[] = [
  {
    name: 'certificate.windows',
    steps: [
      'certificate.windows1',
      'certificate.windows2',
      'certificate.windows3',
      'certificate.windows4',
    ],
    pattern: /Windows/,
  },
  {
    name: 'certificate.apple',
    steps: [
      'certificate.apple1',
      'certificate.apple2',
      'certificate.apple3',
      'certificate.apple4',
      'certificate.apple5',
    ],
    pattern: /iPhone|iPad/,
  },
  {
    name: 'certificate.mac',
    steps: ['certificate.mac1', 'certificate.mac2', 'certificate.mac3'],
    pattern: /Macintosh/,
  },
  {
    name: 'certificate.android',
    steps: ['certificate.android1', 'certificate.android2', 'certificate.android3'],
    pattern: /Android/,
  },
];

/** How the host's own PC and phone come to trust the box. Open without a login, where the warning is met. */
@Component({
  selector: 'app-certificate',
  imports: [RouterLink],
  template: `
    <article>
      <h1>{{ t('certificate.title') }}</h1>
      <p>{{ t('certificate.why') }}</p>
      <!-- .crt: under .pem Windows does not know what to do with it -->
      <a class="button button--primary" href="/api/pairing/ca" download="gxp-box.crt">
        {{ t('certificate.download') }}
      </a>
      @for (device of devices; track device.name) {
        <details [open]="device.pattern.test(browser)">
          <summary>{{ t(device.name) }}</summary>
          <ol>
            @for (step of device.steps; track step) {
              <li>{{ t(step) }}</li>
            }
          </ol>
        </details>
      }
      <p>{{ t('certificate.after') }}</p>
      <a class="link" routerLink="/">
        {{ t(session.signedIn() ? 'certificate.toOverview' : 'certificate.toLogin') }}
      </a>
    </article>
  `,
  styles: `
    article {
      max-width: 40rem;
      font-size: 1rem;
      line-height: 1.5;
    }

    details {
      border-bottom: 1px solid var(--color-line);
    }

    details:first-of-type {
      margin-top: 1.5rem;
    }

    summary {
      min-height: var(--size-target);
      align-content: center;
      font-weight: 600;
      cursor: pointer;
    }

    li {
      margin-bottom: 0.5rem;
    }
  `,
})
export class CertificateComponent {
  protected readonly t = inject(TextService).t;
  protected readonly session = inject(SessionService);
  protected readonly devices = DEVICES;
  /** Safari on the iPad calls itself one on a Mac; only the iPad has a touch screen. */
  protected readonly browser =
    navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1
      ? 'iPad'
      : navigator.userAgent;
}
