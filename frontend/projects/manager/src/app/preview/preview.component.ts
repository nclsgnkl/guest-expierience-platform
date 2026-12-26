import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { AppearanceMode, ManagerPreviewService, RoomPreview } from '@gxp/api-client';
import { NgIcon } from '@ng-icons/core';
import type { Subscription } from 'rxjs';

import { HouseStore } from '../core/house/house.store';
import { APPEARANCE_TEXTS, LANGUAGE_TEXTS } from '../core/house/start-choices';
import { TextKey, TextService } from '../core/i18n/text.service';
import { UnsavedChanges } from '../core/page/unsaved-changes';
import { errorCode, problemOf } from '../core/session/attempt';
import { SAVES_NOTHING, SessionService } from '../core/session/session.service';
import { PreviewFrameComponent, PreviewLook, PreviewTheme } from './preview-frame.component';

const THEMES: readonly PreviewTheme[] = ['light', 'dark'];

/**
 * The guest screen of a room beside the page. Looking at it does not keep the session alive:
 * it ends with it, and starts again with the next login.
 */
@Component({
  selector: 'app-preview',
  imports: [MatDialogModule, MatProgressBarModule, NgIcon, PreviewFrameComponent],
  templateUrl: './preview.component.html',
  styleUrl: './preview.component.css',
})
export class PreviewComponent {
  private readonly previews = inject(ManagerPreviewService);
  private readonly session = inject(SessionService);
  private readonly unsaved = inject(UnsavedChanges);
  protected readonly house = inject(HouseStore);
  protected readonly t = inject(TextService).t;
  private readonly frame = viewChild(PreviewFrameComponent);
  private request: Subscription | undefined;

  protected readonly room = signal(inject<number>(MAT_DIALOG_DATA));
  /** Counts only while nobody is there. */
  protected readonly exampleGuest = signal(false);
  protected readonly preview = signal<RoomPreview | undefined>(undefined);
  /** What the frame shows; undefined while it loads. */
  protected readonly shown = signal<PreviewLook | undefined>(undefined);
  /** What was chosen here, also for the next room. */
  protected readonly chosen = signal<Partial<PreviewLook>>({});
  protected readonly ended = signal(false);
  protected readonly problem = signal<TextKey | undefined>(undefined);

  protected readonly small = signal(false);
  protected readonly large = signal(false);

  protected readonly hasChanges = computed(() => this.unsaved.any());
  protected readonly languages = computed(() =>
    this.house
      .current()!
      .property.languages.map(({ code }) => ({ code, label: LANGUAGE_TEXTS[code] })),
  );
  /** Where the tablet itself decides, guests may see either. */
  protected readonly themes = computed(() => {
    const modes = this.house.current()!.property.appearances.map(({ mode }) => mode);
    return THEMES.filter(
      (theme) => modes.includes(theme) || modes.includes(AppearanceMode.System),
    ).map((theme) => ({ theme, label: APPEARANCE_TEXTS[theme] }));
  });

  constructor() {
    effect(() => {
      this.room();
      this.exampleGuest();
      untracked(() => this.start());
    });
    effect(() => {
      this.session.logins();
      // a request that waited for the login is sent by itself
      if (this.request?.closed) {
        untracked(() => this.start());
      }
    });
    effect(() => {
      if (this.session.needsLogin()) {
        this.end();
      }
    });
    inject(DestroyRef).onDestroy(() => this.request?.unsubscribe());
  }

  /** The token of before ends on the box with this, so its frame goes first. */
  protected start(): void {
    this.request?.unsubscribe();
    this.preview.set(undefined);
    this.shown.set(undefined);
    this.ended.set(false);
    this.problem.set(undefined);
    this.request = this.previews
      .startRoomPreview(this.room(), { exampleGuest: this.exampleGuest() }, 'body', false, {
        context: new HttpContext().set(SAVES_NOTHING, true),
      })
      .subscribe({
        next: (preview) => this.preview.set(preview),
        error: (error: unknown) =>
          this.problem.set(
            error instanceof HttpErrorResponse && errorCode(error) === 'unknown-room'
              ? 'preview.gone'
              : problemOf(error),
          ),
      });
  }

  protected end(): void {
    this.preview.set(undefined);
    this.shown.set(undefined);
    this.ended.set(true);
  }

  /** What was tapped in the frame counts like what was chosen here. */
  protected follow(look: PreviewLook): void {
    this.shown.set(look);
    this.chosen.update(({ language, theme }) => ({
      ...(language && { language: look.language }),
      ...(theme && { theme: look.theme }),
    }));
  }

  protected choose(change: Partial<PreviewLook>): void {
    this.chosen.update((chosen) => ({ ...chosen, ...change }));
    this.frame()?.show(change);
  }

  protected chooseRoom(value: string): void {
    this.room.set(Number(value));
  }
}
