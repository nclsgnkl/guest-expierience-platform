import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { ManagerPreviewService, RoomPreview } from '@gxp/api-client';
import type { Subscription } from 'rxjs';

import type { TextKey } from '../core/i18n/text.service';
import { errorCode, problemOf } from '../core/session/attempt';
import { SAVES_NOTHING, SessionService } from '../core/session/session.service';

/**
 * For the constructor of what shows a preview: its token. It ends with the session, and
 * `restart` is called after the next login. The box gives a session one token at a time.
 */
export class PreviewRun {
  private readonly previews = inject(ManagerPreviewService);
  private readonly session = inject(SessionService);
  private request: Subscription | undefined;

  private readonly started = signal<RoomPreview | undefined>(undefined);
  readonly current = this.started.asReadonly();
  readonly ended = signal(false);
  readonly problem = signal<TextKey | undefined>(undefined);

  constructor(restart: () => void) {
    effect(() => {
      this.session.logins();
      // a request that waited for the login is sent by itself
      if (this.request?.closed) {
        untracked(restart);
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
  start(roomId: number, exampleGuest: boolean): void {
    this.request?.unsubscribe();
    this.started.set(undefined);
    this.ended.set(false);
    this.problem.set(undefined);
    this.request = this.previews
      .startRoomPreview(roomId, { exampleGuest }, 'body', false, {
        context: new HttpContext().set(SAVES_NOTHING, true),
      })
      .subscribe({
        next: (preview) => this.started.set(preview),
        error: (error: unknown) =>
          this.problem.set(
            error instanceof HttpErrorResponse && errorCode(error) === 'unknown-room'
              ? 'preview.gone'
              : problemOf(error),
          ),
      });
  }

  end(): void {
    this.request?.unsubscribe();
    this.started.set(undefined);
    this.ended.set(true);
  }
}
