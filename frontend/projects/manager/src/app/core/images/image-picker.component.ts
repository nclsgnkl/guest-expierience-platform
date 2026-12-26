import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { AssetKind, AssetMetadataDto, ManagerAssetsService } from '@gxp/api-client';
import { NgIcon } from '@ng-icons/core';
import { firstValueFrom, lastValueFrom } from 'rxjs';

import { TextKey, TextService } from '../i18n/text.service';
import { Reading } from '../page/reading';
import { ImageUpload, uploadProblem } from './image-upload';
import { ThumbnailDirective } from './thumbnail.directive';

export interface ImageWish {
  readonly kind: AssetKind;
  readonly title: string;
  /** What suits the place it is for. */
  readonly hint: string;
}

/** How many to show at a time. */
const PAGE = 24;

/** Picks one of the uploaded images, or uploads another one, which is then the picked one. */
@Component({
  selector: 'app-image-picker',
  imports: [MatDialogModule, NgIcon, ThumbnailDirective],
  template: `
    <div class="dialog picker">
      <h2 mat-dialog-title class="dialog__title">{{ wish.title }}</h2>
      <p class="hint note">{{ wish.hint }} {{ t('image.formats') }}</p>

      <input
        #file
        type="file"
        accept="image/jpeg,image/png"
        hidden
        (change)="upload(file.files?.[0]); file.value = ''"
      />
      <button type="button" class="button" [disabled]="uploading()" (click)="file.click()">
        <ng-icon name="phosphorUploadSimple" size="1.125rem" aria-hidden="true" />
        {{ t('image.upload') }}
      </button>
      <p class="hint" role="status">{{ uploading() ? t('image.uploading') : '' }}</p>
      <div role="alert">
        @if (problem() ?? reading.problem(); as text) {
          <p class="notice notice--warning problem-note">
            <ng-icon name="phosphorWarning" size="1.25rem" aria-hidden="true" />
            <span>{{ t(text) }}</span>
          </p>
        }
      </div>

      @if (images().length > 0) {
        <h3 class="title">{{ t('image.uploaded') }}</h3>
        <ul class="images">
          @for (image of images().slice(0, shown()); track image.id) {
            <li>
              <button
                type="button"
                class="image"
                [disabled]="uploading()"
                (click)="dialog.close(image.id)"
              >
                <img class="image__picture picture-ground" [appThumbnail]="image.id" alt="" />
                <span class="image__name">{{ image.name || t('image.unnamed') }}</span>
              </button>
            </li>
          }
        </ul>
        @if (images().length > shown()) {
          <button type="button" class="button button--plain" (click)="shown.set(shown() + page)">
            {{ t('image.more') }}
          </button>
        }
      }

      <div class="dialog__actions">
        <button type="button" class="button" mat-dialog-close>{{ t('page.cancel') }}</button>
      </div>
    </div>
  `,
  styles: `
    .picker {
      width: 40rem;
    }

    .note {
      margin: 0.5rem 0 1rem;
    }

    .problem-note {
      margin: 0.75rem 0 0;
    }

    .title {
      margin: 1.25rem 0 0.5rem;
      font-size: 0.875rem;
      font-weight: 600;
    }

    .images {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr));
      gap: 0.75rem;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .image {
      width: 100%;
      padding: 0.375rem;
      border: 1px solid var(--color-line);
      border-radius: 0.5rem;
      color: inherit;
      background: var(--color-surface);
      font: inherit;
      font-size: 0.8125rem;
      cursor: pointer;
    }

    .image:hover:enabled {
      border-color: var(--color-accent);
    }

    .image__picture {
      display: block;
      width: 100%;
      aspect-ratio: 4 / 3;
      border-radius: 0.25rem;
    }

    .image__name {
      display: block;
      overflow: hidden;
      padding-top: 0.25rem;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .dialog__actions {
      margin-top: 1rem;
    }
  `,
})
export class ImagePickerComponent {
  protected readonly wish = inject<ImageWish>(MAT_DIALOG_DATA);
  protected readonly dialog = inject<MatDialogRef<ImagePickerComponent, number>>(MatDialogRef);
  private readonly assets = inject(ManagerAssetsService);
  private readonly uploads = inject(ImageUpload);
  private readonly destroyed = inject(DestroyRef);
  protected readonly t = inject(TextService).t;

  protected readonly page = PAGE;
  protected readonly shown = signal(PAGE);
  protected readonly reading = new Reading(() => firstValueFrom(this.assets.listAssets()));
  protected readonly images = computed(() =>
    (this.reading.current()?.value ?? []).filter(({ kind }) => kind === this.wish.kind),
  );
  protected readonly uploading = signal(false);
  protected readonly problem = signal<TextKey | undefined>(undefined);

  protected async upload(file: File | undefined): Promise<void> {
    if (!file || this.uploading()) {
      return;
    }
    this.uploading.set(true);
    this.problem.set(undefined);
    try {
      const request = await this.uploads.prepare(this.wish.kind, file);
      const image = await lastValueFrom<AssetMetadataDto, undefined>(
        request.pipe(takeUntilDestroyed(this.destroyed)),
        { defaultValue: undefined },
      );
      if (image) {
        this.dialog.close(image.id);
      }
    } catch (error) {
      this.problem.set(uploadProblem(error));
    } finally {
      this.uploading.set(false);
    }
  }
}

/** The id of the image somebody picked; undefined when they picked none. */
export function pickImage(dialogs: MatDialog, wish: ImageWish): Promise<number | undefined> {
  const dialog = dialogs.open<ImagePickerComponent, ImageWish, number>(ImagePickerComponent, {
    data: wish,
    panelClass: 'sheet',
    autoFocus: 'first-heading',
    maxWidth: '95vw',
  });
  return firstValueFrom(dialog.afterClosed());
}
