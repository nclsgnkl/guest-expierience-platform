import { Component, computed, inject, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { RouterLink } from '@angular/router';
import {
  AssetMetadataDto,
  AssetUseDto,
  AssetUsePlace,
  ManagerAssetsService,
} from '@gxp/api-client';
import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

import { roomPath } from '../guest-app/sections';
import { HouseStore } from '../house/house.store';
import { TextKey, TextService } from '../i18n/text.service';
import { EDITORS, editorPath } from '../modules/module-editor';
import { confirmed } from '../page/confirm.component';
import { Reading } from '../page/reading';
import { problemOf } from '../session/attempt';
import { SessionService } from '../session/session.service';
import { ThumbnailDirective } from './thumbnail.directive';

/** How many to show at a time. */
const PAGE = 24;

/** All uploaded images with where they are used. One that is used nowhere can be deleted. */
@Component({
  selector: 'app-image-list',
  imports: [RouterLink, ThumbnailDirective],
  template: `
    <h2 id="images" tabindex="-1">{{ t('image.title') }}</h2>
    <p class="hint">{{ t('image.note') }}</p>
    <div role="alert">
      @if (problem() ?? reading.problem(); as text) {
        <p class="notice notice--warning alert">
          <span>{{ t(text) }}</span>
          <button
            type="button"
            class="button button--plain"
            [disabled]="reading.loading()"
            (click)="reload()"
          >
            {{ t('overview.reload') }}
          </button>
        </p>
      }
    </div>
    @if (images(); as images) {
      <ul class="images">
        @for (image of images.slice(0, shown()); track image.id) {
          <li class="image">
            <img class="image__picture picture-ground" [appThumbnail]="image.id" alt="" />
            <div class="image__text">
              <p class="image__name">{{ image.name }}</p>
              @if (image.date) {
                <p class="hint">{{ image.date }}</p>
              }
              @for (use of image.uses; track $index) {
                <p class="use">
                  @if (use.link) {
                    <a class="link" [routerLink]="use.link">{{ use.text }}</a>
                  } @else {
                    {{ use.text }}
                  }
                </p>
              } @empty {
                <p class="use use--none">
                  {{ t('image.unused') }}
                  <button
                    type="button"
                    class="button button--plain"
                    [disabled]="deleting()"
                    [attr.aria-label]="t('image.delete', { image: image.name })"
                    (click)="remove(image)"
                  >
                    {{ t('page.delete') }}
                  </button>
                </p>
              }
            </div>
          </li>
        } @empty {
          <li class="hint">{{ t('image.noImages') }}</li>
        }
      </ul>
      @if (images.length > shown()) {
        <button type="button" class="button button--plain" (click)="shown.set(shown() + page)">
          {{ t('image.more') }}
        </button>
      }
    } @else if (!reading.problem()) {
      <p class="hint" role="status">{{ t('overview.loading') }}</p>
    }
  `,
  styles: `
    :host {
      display: block;
    }

    h2 {
      outline: none;
    }

    .alert {
      margin: 1rem 0 0;
    }

    .images {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(20rem, 100%), 1fr));
      gap: 0.75rem;
      margin: 1rem 0 0;
      padding: 0;
      list-style: none;
    }

    .image {
      display: flex;
      align-items: center;
      gap: 0.875rem;
      padding: 0.75rem;
      border: 1px solid var(--color-line);
      border-radius: 0.75rem;
    }

    .image__picture {
      flex: none;
      width: 7rem;
      height: 5.25rem;
      border-radius: 0.375rem;
    }

    .image__text {
      flex: 1;
      min-width: 0;
    }

    .image__text > * {
      margin: 0;
    }

    .image__name {
      font-weight: 600;
      overflow-wrap: anywhere;
    }

    .use {
      overflow-wrap: anywhere;
    }

    .use--none {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      color: var(--color-text-muted);
    }
  `,
})
export class ImageListComponent {
  private readonly assets = inject(ManagerAssetsService);
  private readonly house = inject(HouseStore);
  private readonly session = inject(SessionService);
  private readonly dialogs = inject(MatDialog);
  private readonly texts = inject(TextService);
  private readonly editors = inject(EDITORS);
  protected readonly t = this.texts.t;

  protected readonly page = PAGE;
  protected readonly shown = signal(PAGE);
  protected readonly reading = new Reading(async () => {
    const [images] = await Promise.all([
      firstValueFrom(this.assets.listAssets()),
      this.house.current() ?? this.house.load(),
    ]);
    return images;
  });
  protected readonly images = computed(() =>
    this.reading.current()?.value.map((image) => ({
      id: image.id,
      name: image.name || this.t('image.unnamed'),
      date: this.dateOf(image),
      uses: image.uses.map((use) => this.useOf(use)),
    })),
  );
  protected readonly deleting = signal(false);
  protected readonly problem = signal<TextKey | undefined>(undefined);

  protected reload(): Promise<void> {
    this.problem.set(undefined);
    return this.reading.load();
  }

  protected async remove({ id, name }: { id: number; name: string }): Promise<void> {
    if (
      !(await confirmed(this.dialogs, {
        title: this.t('image.deleteTitle', { image: name }),
        text: this.t('image.deleteText'),
        yes: this.t('page.delete'),
        no: this.t('page.cancel'),
      }))
    ) {
      return;
    }
    this.deleting.set(true);
    this.problem.set(undefined);
    try {
      await firstValueFrom(this.assets.deleteAsset(id));
      await this.reading.load();
    } catch (error) {
      const status = error instanceof HttpErrorResponse && error.status;
      if (status === 409 || status === 404) {
        // used or deleted meanwhile: the list then says which
        await this.reading.load();
      }
      if (status !== 404) {
        this.problem.set(status === 409 ? 'image.usedMeanwhile' : problemOf(error));
      }
    } finally {
      this.deleting.set(false);
    }
  }

  private dateOf({ uploadedAt }: AssetMetadataDto): string | undefined {
    return uploadedAt && this.house.time()?.date(new Date(uploadedAt), this.session.now());
  }

  private useOf(use: AssetUseDto): { text: string; link?: string } {
    switch (use.place) {
      case AssetUsePlace.PropertyLogo:
        return { text: this.t('image.logo'), link: '/greeting' };
      case AssetUsePlace.PropertyArtwork:
        return { text: this.t('image.artwork'), link: '/greeting' };
      case AssetUsePlace.RoomArtwork:
        return {
          text: this.t('image.ofRoom', { room: use.roomName ?? '' }),
          link: roomPath(use.roomId!, 'look'),
        };
      case AssetUsePlace.Module:
        return {
          text: use.moduleLabel?.[this.texts.language()] ?? use.module ?? '',
          link: this.editors
            .filter(({ key }) => key === use.module)
            .map(({ key }) => editorPath(key))[0],
        };
    }
  }
}
