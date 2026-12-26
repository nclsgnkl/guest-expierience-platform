import { Component, computed, effect, inject, input, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import type { LanguageCode, RoomDto } from '@gxp/api-client';
import { filter, startWith, switchMap, tap } from 'rxjs';

import { HouseStore } from '../core/house/house.store';
import { TextService } from '../core/i18n/text.service';
import { PreviewFrameComponent } from './preview-frame.component';
import { PreviewRun } from './preview-run';
import { PreviewComponent } from './preview.component';

/**
 * The guest screen beside a form, to look at only: it is too small to be used. It rests while the
 * whole preview is open, whatever happens meanwhile: the box keeps only the token asked for last,
 * and that must be the one of the preview somebody looks at.
 */
@Component({
  selector: 'app-preview-pane',
  imports: [PreviewFrameComponent],
  template: `
    @if (shown(); as room) {
      <div class="screen" inert>
        @for (current of run.current() ? [run.current()!] : []; track current.token) {
          <app-preview-frame
            class="frame"
            [token]="current.token"
            [look]="{ language: language() }"
            (ended)="run.end()"
          />
        }
      </div>
      <p class="hint note">
        {{ t('preview.savedState', { room: room.displayName }) }}
        @if (run.ended() || run.problem()) {
          <button type="button" class="button button--plain" (click)="start()">
            {{ t('overview.reload') }}
          </button>
        }
      </p>
    }
  `,
  styles: `
    .screen {
      aspect-ratio: 4 / 3;
      border-radius: 0.75rem;
      background: var(--color-neutral-surface);
    }

    .frame {
      height: 100%;
    }

    .note {
      display: flex;
      align-items: center;
      justify-content: space-between;
      min-height: var(--size-target);
    }
  `,
})
export class PreviewPaneComponent {
  /** Without one it is the first. */
  readonly room = input<RoomDto>();
  /** Of the texts that are being edited. */
  readonly language = input.required<LanguageCode>();
  /** What was saved last; it shows again with every change of it. */
  readonly version = input<unknown>();

  private readonly house = inject(HouseStore);
  protected readonly t = inject(TextService).t;
  protected readonly run = new PreviewRun(() => this.start());
  private readonly frame = viewChild(PreviewFrameComponent);
  protected readonly shown = computed(() => this.room() ?? this.house.current()?.rooms[0]);
  private readonly roomId = computed(() => this.shown()?.id);
  private rests = false;

  constructor() {
    effect(() => {
      this.version();
      this.roomId();
      untracked(() => this.start());
    });
    effect(() => this.frame()?.show({ language: this.language() }));

    const dialogs = inject(MatDialog);
    dialogs.afterOpened
      .pipe(
        // also one that was opened before the form was there
        startWith(...dialogs.openDialogs),
        filter(({ componentInstance }) => componentInstance instanceof PreviewComponent),
        tap(() => {
          this.rests = true;
          this.run.end();
        }),
        switchMap((dialog) => dialog.afterClosed()),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.rests = false;
        this.start();
      });
  }

  protected start(): void {
    const room = this.roomId();
    if (room !== undefined && !this.rests) {
      this.run.start(room, true);
    }
  }
}
