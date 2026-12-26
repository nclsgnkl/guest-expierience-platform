import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatMenuModule } from '@angular/material/menu';
import { RouterLink } from '@angular/router';

import { RoomPage, roomPath } from '../core/guest-app/sections';
import { TextKey, TextService } from '../core/i18n/text.service';
import { confirmed } from '../core/page/confirm.component';
import { detailsOf } from '../core/page/form-state';
import { errorCode, problemOf } from '../core/session/attempt';
import type { Deviation } from './deviations';

/** What is different in a room than in the rest of the property, and the way back for each of it. */
@Component({
  selector: 'app-room-deviations',
  imports: [MatMenuModule, RouterLink],
  templateUrl: './room-deviations.component.html',
  styleUrl: './room-deviations.component.css',
})
export class RoomDeviationsComponent {
  readonly roomId = input.required<number>();
  readonly name = input.required<string>();
  readonly deviations = input.required<readonly Deviation[]>();
  /** With a single room there is nothing to deviate from. */
  readonly mayAdd = input.required<boolean>();
  /** What a section of the guest app is called, by its key. */
  readonly sectionName = input.required<(key: string) => string>();
  /** Something in the room is different from what is shown. */
  readonly changed = output();

  private readonly dialogs = inject(MatDialog);
  protected readonly t = inject(TextService).t;
  private readonly frame = viewChild<ElementRef<HTMLElement>>('frame');

  protected readonly pages: readonly { page: RoomPage; label: TextKey }[] = [
    { page: 'menu', label: 'nav.menu' },
    { page: 'home', label: 'deviation.homePage' },
    { page: 'look', label: 'deviation.lookPage' },
  ];
  protected readonly busy = signal(false);
  protected readonly done = signal<TextKey | undefined>(undefined);
  protected readonly problem = signal<{ text: string; toMenu?: boolean } | undefined>(undefined);
  protected readonly isShown = computed(
    () => this.mayAdd() || this.deviations().length > 0 || !!this.done(),
  );

  protected path(page: RoomPage): string {
    return roomPath(this.roomId(), page);
  }

  protected async reset(deviation: Deviation): Promise<void> {
    if (
      this.busy() ||
      (deviation.isChoice &&
        !(await confirmed(this.dialogs, {
          title: this.t('deviation.resetTitle'),
          text: this.t('deviation.resetText', { what: deviation.text }),
          yes: this.t('deviation.reset'),
          no: this.t('page.cancel'),
        })))
    ) {
      return;
    }
    this.busy.set(true);
    this.done.set(undefined);
    this.problem.set(undefined);
    try {
      if (await deviation.reset()) {
        this.done.set('deviation.done');
        // its button is about to disappear
        this.frame()?.nativeElement.focus();
      } else {
        this.outdated();
      }
      this.changed.emit();
    } catch (error) {
      this.explain(error);
    } finally {
      this.busy.set(false);
    }
  }

  private explain(error: unknown): void {
    if (!(error instanceof HttpErrorResponse)) {
      this.problem.set({ text: this.t(problemOf(error)) });
    } else if (error.status === 412) {
      this.outdated();
      this.changed.emit();
    } else if (error.status === 404) {
      this.problem.set({ text: this.t('room.gone') });
      this.changed.emit();
    } else if (errorCode(error) === 'target-disabled') {
      const keys = detailsOf(error).map(({ reference }) => reference!.split('/')[0]!);
      const sections = [...new Set(keys)].map((key) => this.sectionName()(key)).join(', ');
      this.problem.set({ text: this.t('deviation.refused', { sections }), toMenu: true });
    } else {
      this.problem.set({ text: this.t(problemOf(error)) });
    }
  }

  private outdated(): void {
    this.problem.set({ text: this.t('deviation.outdated') });
  }
}
