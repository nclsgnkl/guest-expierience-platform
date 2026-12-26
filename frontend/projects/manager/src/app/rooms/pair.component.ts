import { Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DOCUMENT,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { FormBuilder, FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router, RouterLink } from '@angular/router';
import { DeviceDto, ManagerDevicesService } from '@gxp/api-client';
import { NgIcon } from '@ng-icons/core';
import { firstValueFrom, timer } from 'rxjs';

import { HouseStore } from '../core/house/house.store';
import { TextKey, TextService } from '../core/i18n/text.service';
import { FormAlertsComponent } from '../core/page/form-alerts.component';
import { FormState, Problems } from '../core/page/form-state';
import { PanelComponent } from '../core/page/panel.component';
import { pairedOf } from '../core/screens/screen';
import { errorCode, problemOf } from '../core/session/attempt';

/** A tablet asks every 3 seconds, and every 30 while it had no connection. */
const WAIT_MS = 60_000;
const CHECK_EVERY_MS = 2_000;

interface PairForm {
  code: string;
  roomId: number | null;
  name: string;
}

type PairField = keyof PairForm;

const CODE_TEXTS: Record<string, TextKey> = {
  'pairing-not-found': 'pair.codeUnknown',
  'pairing-expired': 'pair.codeExpired',
  'pairing-already-confirmed': 'pair.codeUsed',
};

/** Gives a room the tablet that shows the code, and waits until it reports. */
@Component({
  selector: 'app-pair',
  imports: [
    FormAlertsComponent,
    MatProgressBarModule,
    NgIcon,
    PanelComponent,
    ReactiveFormsModule,
    RouterLink,
  ],
  templateUrl: './pair.component.html',
  styleUrl: './pair.component.css',
})
export class PairComponent {
  private readonly devices = inject(ManagerDevicesService);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  protected readonly house = inject(HouseStore);
  protected readonly t = inject(TextService).t;

  /** From the address: the room to begin with. */
  readonly room = input<string>();

  protected readonly step = signal<'form' | 'waiting' | 'paired' | 'silent'>('form');
  /** What the last check failed with, when it is not the tablet that is missing. */
  protected readonly checkProblem = signal<TextKey | undefined>(undefined);
  private readonly screens = signal<readonly DeviceDto[]>([]);
  /** What was confirmed: the box makes a device of it only when the tablet fetches its token. */
  protected readonly wanted = signal({ roomId: 0, room: '', name: '' });
  private known: ReadonlySet<number> = new Set();
  private closed = false;

  protected readonly form = inject(FormBuilder).nonNullable.group({
    code: '',
    roomId: new FormControl<number | null>(null),
    name: '',
  });
  protected readonly state = new FormState<PairForm, PairField>(this.form, {
    name: 'pair',
    fields: ['code', 'roomId', 'name'],
    explain: (error) => this.explain(error),
  });
  protected readonly hasRooms = computed(() => !!this.house.current()?.rooms.length);
  /** The screens that the chosen room already has. */
  protected readonly alreadyThere = computed(() => {
    const { roomId } = this.state.values();
    const screens = this.screens().filter((screen) => screen.roomId === roomId);
    return screens.length === 0
      ? undefined
      : this.t(screens.length === 1 ? 'pair.hasScreen' : 'pair.hasScreens', {
          room: this.roomName(roomId),
          screen: screens[0]!.name,
          count: screens.length,
        });
  });

  protected readonly guestAddress = `${this.document.location.origin}/`;
  protected readonly certificateAddress =
    this.document.location.origin + inject(Location).prepareExternalUrl('/certificate');

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.closed = true));
    void this.begin();
  }

  /** An empty form, also for the next tablet. */
  protected async begin(): Promise<void> {
    this.step.set('form');
    await this.state.run(async () => {
      const [screens] = await Promise.all([this.readScreens(), this.house.load()]);
      this.screens.set(screens);
      const { rooms } = this.house.current()!;
      const wanted =
        rooms.length === 1 ? rooms[0] : rooms.find(({ id }) => id === Number(this.room()));
      this.state.fill({ code: '', roomId: wanted?.id ?? null, name: this.t('pair.defaultName') });
    });
  }

  protected async pair(): Promise<void> {
    const { code, roomId, name } = this.form.getRawValue();
    const deviceName = name.trim();
    if (!code.trim() || roomId === null || !deviceName) {
      this.state.show({
        ...(!code.trim() && { code: this.t('pair.codeMissing') }),
        ...(roomId === null && { roomId: this.t('field.roomMissing') }),
        ...(!deviceName && { name: this.t('screen.nameMissing') }),
      });
      return;
    }
    let confirmed = false;
    await this.state.run(async () => {
      this.known = new Set((await this.readScreens()).map(({ id }) => id!));
      await firstValueFrom(this.devices.confirmPairing({ code, roomId, deviceName }));
      this.wanted.set({ roomId, room: this.roomName(roomId), name: deviceName });
      // it is used up; the rest stays for another try
      this.form.controls.code.setValue('');
      this.state.settle();
      confirmed = true;
    });
    if (confirmed) {
      await this.wait();
    }
  }

  /** Every check extends the session, so they end after a while. */
  protected async wait(): Promise<void> {
    this.show('waiting');
    const until = Date.now() + WAIT_MS;
    while (!this.closed) {
      let problem: TextKey | undefined;
      try {
        if ((await this.readScreens()).some((screen) => this.isTheNewOne(screen))) {
          this.show('paired');
          return;
        }
      } catch (error) {
        problem = problemOf(error);
      }
      if (Date.now() >= until) {
        this.checkProblem.set(problem);
        this.show('silent');
        return;
      }
      await firstValueFrom(timer(CHECK_EVERY_MS));
    }
  }

  protected enterNewCode(): void {
    this.step.set('form');
    this.focus('pair-code');
  }

  protected close(): Promise<void> {
    // the closed panel is no page to go back to
    return this.router.navigate(['/rooms'], { replaceUrl: true }).then(() => undefined);
  }

  /** Paired and, with its new token, heard of at least once. */
  private isTheNewOne({ id, roomId, name, lastSeenAt }: DeviceDto): boolean {
    const wanted = this.wanted();
    return !this.known.has(id!) && roomId === wanted.roomId && name === wanted.name && !!lastSeenAt;
  }

  private show(step: 'waiting' | 'paired' | 'silent'): void {
    this.step.set(step);
    // the button that had it is gone
    this.focus('pair-step');
  }

  private focus(id: string): void {
    afterNextRender(() => this.document.getElementById(id)?.focus(), { injector: this.injector });
  }

  private async readScreens(): Promise<DeviceDto[]> {
    return pairedOf(await firstValueFrom(this.devices.listDevices()));
  }

  private roomName(roomId: number | null): string {
    return this.house.current()!.rooms.find(({ id }) => id === roomId)?.displayName ?? '';
  }

  private explain(error: HttpErrorResponse): Problems<PairField> | undefined {
    const code = errorCode(error) ?? '';
    if (code === 'unknown-room') {
      return { roomId: this.t('field.refused') };
    }
    return CODE_TEXTS[code] && { code: this.t(CODE_TEXTS[code]) };
  }
}
