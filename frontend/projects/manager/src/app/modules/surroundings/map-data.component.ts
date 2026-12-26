import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import {
  ManagerModuleSurroundingsService,
  SurroundingsPartDto,
  SurroundingsStateDto,
} from '@gxp/api-client';
import { firstValueFrom } from 'rxjs';

import {
  LoadProgress,
  LoadStateComponent,
  TextService,
  errorCode,
  problemOf,
} from '../../core/modules/module-api';
import type { SurroundingsText } from './surroundings.texts';
import { surroundingsWords } from './words';

const KNOWN_ERRORS = ['download-failed', 'insufficient-space', 'interrupted'] as const;

/** How it stands with the map and the places, each for itself, and loading them now. */
@Component({
  selector: 'app-map-data',
  imports: [LoadStateComponent],
  template: `
    <app-load-state [progress]="progress()" [heading]="t('data')" [loading]="t('loading')">
      @if (parts(); as parts) {
        <dl class="parts" role="status">
          @for (part of parts; track part.name) {
            <div class="part">
              <dt>{{ t(part.name) }}</dt>
              @for (line of part.lines; track line) {
                <dd>{{ line }}</dd>
              }
              @if (part.problem; as text) {
                <dd class="problem">{{ text }}</dd>
              }
            </div>
          }
        </dl>
      }
      <div class="ask">
        <button type="button" class="button" [disabled]="!canAsk()" (click)="ask()">
          {{ t('loadNow') }}
        </button>
        <span class="hint" role="status">{{
          !stored() ? t('saveFirst') : (refusal() ?? t('loadNowNote'))
        }}</span>
      </div>
    </app-load-state>
  `,
  styles: `
    .parts {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(16rem, 100%), 1fr));
      gap: 0.75rem;
      margin: 0.5rem 0 0.75rem;
    }

    .part {
      padding: 0.75rem 1rem;
      border: 1px solid var(--color-line);
      border-radius: 0.625rem;
    }

    dt {
      font-weight: 600;
    }

    dd {
      margin: 0.125rem 0 0;
    }

    .problem {
      font-weight: 600;
    }

    .ask {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.75rem;
    }

    .hint {
      flex: 1 1 12rem;
    }
  `,
})
export class MapDataComponent {
  readonly progress = input.required<LoadProgress<SurroundingsStateDto>>();
  /** Writes a point in time by the clock of the property. */
  readonly when = input.required<(at: string | Date) => string>();
  /** The point in time so many seconds from now. */
  readonly from = input.required<(seconds: number) => Date>();
  /** Whether the box loads by itself, as it is stored. */
  readonly automatic = input.required<boolean>();
  /** Whether the position on the page is the one the box has. */
  readonly stored = input.required<boolean>();

  private readonly api = inject(ManagerModuleSurroundingsService);
  private readonly appText = inject(TextService).t;
  protected readonly t = surroundingsWords().t;
  private readonly busy = signal(false);
  protected readonly refusal = signal<string | undefined>(undefined);

  protected readonly parts = computed(() => {
    const state = this.progress().state();
    return (
      state && [
        { name: 'map' as const, ...this.described(state.map, false) },
        {
          name: 'places' as const,
          ...this.described(state.places, state.loading && state.map.state === 'loading'),
        },
      ]
    );
  });
  protected readonly canAsk = computed(
    () => this.stored() && !this.busy() && !this.progress().state()?.loading,
  );

  protected async ask(): Promise<void> {
    this.busy.set(true);
    this.refusal.set(undefined);
    try {
      this.progress().state.set(await firstValueFrom(this.api.startSurroundingsUpdate()));
      void this.progress().follow();
    } catch (error) {
      const code = error instanceof HttpErrorResponse ? errorCode(error) : undefined;
      if (code === 'surroundings-update-running') {
        void this.progress().follow();
      } else if (code === 'surroundings-update-too-soon') {
        const seconds = Number((error as HttpErrorResponse).headers.get('Retry-After')) || 3600;
        this.refusal.set(this.t('tooSoon', { time: this.when()(this.from()(seconds)) }));
      } else {
        this.refusal.set(this.appText(problemOf(error)));
      }
    } finally {
      this.busy.set(false);
    }
  }

  private described(
    part: SurroundingsPartDto,
    isNext: boolean,
  ): { lines: string[]; problem?: string } {
    const { state, loadedAt, checkedAt, matchesPosition, retryAt } = part;
    const lines = [
      loadedAt ? this.t('loadedAt', { time: this.when()(loadedAt) }) : this.t('neverLoaded'),
    ];
    if (loadedAt && !matchesPosition) {
      lines.push(this.t('otherPosition'));
    }
    if (state === 'source-not-configured') {
      return { lines: [...(loadedAt ? lines : []), this.t('noSource')] };
    }
    if (state === 'loading' || isNext) {
      return { lines: [...lines, this.t(state === 'loading' ? 'partLoading' : 'partNext')] };
    }
    if (checkedAt && checkedAt !== loadedAt) {
      lines.push(this.t('checkedAt', { time: this.when()(checkedAt) }));
    }
    if (state !== 'failed') {
      return { lines };
    }
    return {
      lines: [
        ...lines,
        ...(retryAt
          ? [this.t('retryAt', { time: this.when()(retryAt) })]
          : this.automatic()
            ? []
            : [this.t('noRetry')]),
      ],
      problem: [this.t(errorText(part.error)), ...(loadedAt ? [this.t('keepsOld')] : [])].join(' '),
    };
  }
}

function errorText(code: string | null | undefined): SurroundingsText {
  return KNOWN_ERRORS.find((known) => known === code) ?? 'failed';
}
