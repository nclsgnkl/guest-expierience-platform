import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormBuilder, FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { Router, RouterLink } from '@angular/router';
import {
  DeviceDto,
  ManagerDevicesService,
  ManagerRoomsService,
  ManagerStaysService,
  RoomDto,
  StayDto,
  StayStatus,
} from '@gxp/api-client';
import { firstValueFrom } from 'rxjs';

import { HouseStore } from '../core/house/house.store';
import { offeredStart, startChoices } from '../core/house/start-choices';
import { TextKey, TextService } from '../core/i18n/text.service';
import { ImageFieldComponent } from '../core/images/image-field.component';
import { confirmed } from '../core/page/confirm.component';
import { FormAlertsComponent } from '../core/page/form-alerts.component';
import { FormState, Problems, detailsOf } from '../core/page/form-state';
import { PanelComponent } from '../core/page/panel.component';
import { pairedOf } from '../core/screens/screen';
import { errorCode } from '../core/session/attempt';
import { SessionService } from '../core/session/session.service';
import { visitOf } from '../core/stays/visit';

interface RoomForm {
  name: string;
  code: string;
  /** Empty: like the property. */
  language: string;
  appearance: string;
  /** Null: that of the property. */
  artwork: number | null;
}

type RoomField = keyof RoomForm;

/** The fields of the box's errors that are named differently here. */
const FIELDS: Record<string, RoomField> = {
  displayName: 'name',
  code: 'code',
  defaultLanguage: 'language',
  defaultAppearance: 'appearance',
  artworkAssetId: 'artwork',
};

/** For the errors with better words than that something is gone. */
const TEXTS: Record<string, TextKey> = {
  'room-code-exists': 'room.codeTaken',
  'unknown-asset': 'image.gone',
};

/** One room, new or stored. */
@Component({
  selector: 'app-room-editor',
  imports: [
    FormAlertsComponent,
    ImageFieldComponent,
    PanelComponent,
    ReactiveFormsModule,
    RouterLink,
  ],
  templateUrl: './room-editor.component.html',
  styles: `
    .blocked {
      padding: 1rem;
      border-radius: 0.625rem;
      background: var(--color-warning-surface);
      overflow-wrap: anywhere;
    }

    .blocked h3 {
      margin: 0;
      font-size: 1rem;
      font-weight: 600;
    }

    .blocked p {
      margin: 0.5rem 0 0;
    }

    .blocked ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
  `,
})
export class RoomEditorComponent {
  private readonly rooms = inject(ManagerRoomsService);
  private readonly stays = inject(ManagerStaysService);
  private readonly devices = inject(ManagerDevicesService);
  private readonly house = inject(HouseStore);
  private readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly dialogs = inject(MatDialog);
  private readonly injector = inject(Injector);
  protected readonly t = inject(TextService).t;

  /** From the address; absent for a new room. */
  readonly id = input<string>();

  protected readonly form = inject(FormBuilder).nonNullable.group({
    name: '',
    code: '',
    language: '',
    appearance: '',
    artwork: new FormControl<number | null>(null),
  });
  protected readonly state = new FormState<RoomForm, RoomField>(this.form, {
    name: 'room',
    fields: ['name', 'code', 'artwork', 'language', 'appearance'],
    explain: (error) => this.explain(error),
  });
  /** As the box has it, with the version that saving compares; undefined for a new one. */
  protected readonly stored = signal<{ room: RoomDto; version: string | undefined } | undefined>(
    undefined,
  );
  protected readonly houseArtwork = computed(() => this.house.current()?.property.artworkAssetId);
  protected readonly choices = computed(() => {
    const { property } = this.house.current()!;
    const above = { language: property.mainLanguage, appearance: property.defaultAppearance };
    return startChoices(property, above, 'room.likeHouse', this.t);
  });
  /** What still belongs to the room and so keeps it from being deleted. */
  protected readonly blockers = signal<{ stays: StayDto[]; screens: DeviceDto[] } | undefined>(
    undefined,
  );
  private readonly blockersShown = viewChild<ElementRef<HTMLElement>>('blocked');

  constructor() {
    effect(() => {
      this.id();
      untracked(() => this.load());
    });
  }

  /** Also takes the current state after somebody else saved, in place of what was entered here. */
  protected async load(): Promise<void> {
    const id = this.id();
    this.blockers.set(undefined);
    await this.state.run(async () => {
      const [answer] = await Promise.all([
        id ? firstValueFrom(this.rooms.getRoom(Number(id), 'response')) : undefined,
        this.house.load(),
      ]);
      const room = answer?.body ?? undefined;
      this.stored.set(room && { room, version: answer!.headers.get('ETag') ?? undefined });
      const { property, rooms } = this.house.current()!;
      this.state.fill({
        name: room?.displayName ?? '',
        code: room?.code ?? unusedNumber(rooms),
        artwork: room?.artworkAssetId ?? null,
        ...offeredStart(property, {
          language: room?.defaultLanguage,
          appearance: room?.defaultAppearance,
        }),
      });
    });
  }

  protected async save(): Promise<void> {
    const stored = this.stored();
    if (stored && !this.state.changed()) {
      return this.close();
    }
    const form = this.form.getRawValue();
    const room: RoomDto = {
      // with what this page doesn't show
      ...stored?.room,
      displayName: form.name.trim(),
      code: form.code.trim(),
      artworkAssetId: form.artwork ?? undefined,
      defaultLanguage: (form.language || undefined) as RoomDto['defaultLanguage'],
      defaultAppearance: (form.appearance || undefined) as RoomDto['defaultAppearance'],
    };
    if (!room.displayName || !room.code) {
      this.state.show({
        ...(!room.displayName && { name: this.t('room.nameMissing') }),
        ...(!room.code && { code: this.t('room.codeMissing') }),
      });
      return;
    }
    await this.state.run(async () => {
      await firstValueFrom(
        stored
          ? this.rooms.updateRoom(stored.room.id!, room, stored.version)
          : this.rooms.createRoom(room),
      );
      await this.done();
    });
  }

  protected async remove(): Promise<void> {
    const { room } = this.stored()!;
    let free = false;
    await this.state.run(async () => {
      free = !(await this.findBlockers(room.id!));
    });
    if (
      !free ||
      !(await confirmed(this.dialogs, {
        title: this.t('room.deleteTitle', { room: room.displayName }),
        text: this.t('room.deleteText'),
        yes: this.t('page.delete'),
        no: this.t('page.cancel'),
      }))
    ) {
      return;
    }
    await this.state.run(async () => {
      try {
        await firstValueFrom(this.rooms.deleteRoom(room.id!));
      } catch (error) {
        const status = error instanceof HttpErrorResponse && error.status;
        // something was added to the room meanwhile
        if (status === 409 && (await this.findBlockers(room.id!))) {
          return;
        }
        // for 404 somebody else was faster
        if (status !== 404) {
          throw error;
        }
      }
      await this.done();
    });
  }

  protected stayText(stay: StayDto): string {
    const time = this.house.time()!;
    const now = this.session.now();
    const { guest, from, until } = visitOf(stay);
    const begin = time.date(from, now);
    return [
      guest,
      until
        ? this.t('stays.period', { from: begin, to: time.date(until, now) })
        : `${begin}, ${this.t('stays.noDeparture')}`,
      ...(stay.status === StayStatus.Cancelled ? [this.t('stays.cancelled')] : []),
    ].join(', ');
  }

  protected close(): Promise<void> {
    // the closed editor is no page to go back to
    return this.router.navigate(['/rooms'], { replaceUrl: true }).then(() => undefined);
  }

  /** Shows them, if there are any. */
  private async findBlockers(roomId: number): Promise<boolean> {
    const [stays, devices] = await Promise.all([
      firstValueFrom(this.stays.listStays(roomId)),
      firstValueFrom(this.devices.listDevices()),
    ]);
    const screens = pairedOf(devices).filter((device) => device.roomId === roomId);
    if (stays.length === 0 && screens.length === 0) {
      this.blockers.set(undefined);
      return false;
    }
    this.blockers.set({ stays, screens });
    afterNextRender(() => this.blockersShown()?.nativeElement.focus(), {
      injector: this.injector,
    });
    return true;
  }

  /** Nothing is unsaved any more. */
  private done(): Promise<void> {
    this.state.settle();
    return this.close();
  }

  private explain(error: HttpErrorResponse): TextKey | Problems<RoomField> {
    if (error.status === 404) {
      return 'room.gone';
    }
    const text = TEXTS[errorCode(error) ?? ''] ?? 'field.refused';
    return Object.fromEntries(
      detailsOf(error)
        .map(({ field }) => FIELDS[field ?? ''])
        .filter((field) => field)
        .map((field) => [field, this.t(text)]),
    );
  }
}

/** A suggestion for the code of a new room. */
function unusedNumber(rooms: readonly RoomDto[]): string {
  const used = new Set(rooms.map(({ code }) => code));
  let number = 1;
  while (used.has(String(number))) {
    number++;
  }
  return String(number);
}
