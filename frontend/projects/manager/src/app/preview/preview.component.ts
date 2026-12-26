import {
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { AppearanceMode, RoomPreview } from '@gxp/api-client';
import { NgIcon } from '@ng-icons/core';

import { HouseStore } from '../core/house/house.store';
import { APPEARANCE_TEXTS, LANGUAGE_TEXTS } from '../core/house/start-choices';
import { TextService } from '../core/i18n/text.service';
import { UnsavedChanges } from '../core/page/unsaved-changes';
import { PreviewFrameComponent, PreviewLook, PreviewTheme } from './preview-frame.component';
import { PreviewRun } from './preview-run';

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
  private readonly unsaved = inject(UnsavedChanges);
  protected readonly house = inject(HouseStore);
  protected readonly t = inject(TextService).t;
  private readonly frame = viewChild(PreviewFrameComponent);
  protected readonly run = new PreviewRun(() => this.start());

  protected readonly room = signal(inject<number>(MAT_DIALOG_DATA));
  /** Counts only while nobody is there. */
  protected readonly exampleGuest = signal(false);
  /** What the frame shows; undefined while it loads. */
  protected readonly shown = linkedSignal<RoomPreview | undefined, PreviewLook | undefined>({
    source: this.run.current,
    computation: () => undefined,
  });
  /** What was chosen here, also for the next room. */
  protected readonly chosen = signal<Partial<PreviewLook>>({});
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
  }

  protected start(): void {
    this.run.start(this.room(), this.exampleGuest());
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
