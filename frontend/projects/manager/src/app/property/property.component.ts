import { HttpErrorResponse } from '@angular/common/http';
import { Component, DOCUMENT, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ManagerPropertyService, PropertyDto } from '@gxp/api-client';
import { NgIcon } from '@ng-icons/core';
import { firstValueFrom, map } from 'rxjs';

import { HouseStore } from '../core/house/house.store';
import { TextKey, TextService } from '../core/i18n/text.service';
import { SaveBarComponent } from '../core/page/save-bar.component';
import { UnsavedChanges } from '../core/page/unsaved-changes';
import { PreviewButtonComponent } from '../preview/preview-button.component';
import { problemOf } from '../core/session/attempt';
import { clockTyped } from '../core/time/typed';

type Field = 'arrival' | 'departure';

/** The property itself; so far only the times that new stays start with. */
@Component({
  selector: 'app-property',
  imports: [NgIcon, PreviewButtonComponent, ReactiveFormsModule, SaveBarComponent],
  templateUrl: './property.component.html',
  styleUrl: './property.component.css',
})
export class PropertyComponent {
  private readonly properties = inject(ManagerPropertyService);
  private readonly house = inject(HouseStore);
  private readonly document = inject(DOCUMENT);
  protected readonly t = inject(TextService).t;

  protected readonly fields: readonly { name: Field; label: TextKey }[] = [
    { name: 'arrival', label: 'property.arrival' },
    { name: 'departure', label: 'property.departure' },
  ];
  protected readonly form = inject(FormBuilder).nonNullable.group({ arrival: '', departure: '' });
  private readonly values = toSignal(
    this.form.valueChanges.pipe(map(() => this.form.getRawValue())),
    { initialValue: this.form.getRawValue() },
  );

  /** As the box has it, with the version that saving compares. */
  protected readonly stored = signal<
    { property: PropertyDto; version: string | undefined } | undefined
  >(undefined);
  protected readonly changed = computed(() => {
    const property = this.stored()?.property;
    const { arrival, departure } = this.values();
    return (
      !!property &&
      (arrival !== property.defaultCheckInTime || departure !== property.defaultCheckOutTime)
    );
  });
  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly wrong = signal<Partial<Record<Field, boolean>>>({});
  protected readonly problem = signal<TextKey | undefined>(undefined);
  /** Somebody else saved the property meanwhile. */
  protected readonly outdated = signal(false);

  constructor() {
    inject(UnsavedChanges).watch(() => this.changed());
    for (const { name } of this.fields) {
      this.form.controls[name].valueChanges.subscribe(() =>
        this.wrong.update((wrong) => ({ ...wrong, [name]: false })),
      );
    }
    void this.load();
  }

  /** Also takes the current state after somebody else saved, in place of what was entered here. */
  protected load(): Promise<void> {
    return this.run(async () => {
      const answer = await firstValueFrom(this.properties.getProperty('response'));
      this.show(answer.body!, answer.headers.get('ETag'));
      this.saved.set(false);
    });
  }

  protected undo(): void {
    const { defaultCheckInTime, defaultCheckOutTime } = this.stored()!.property;
    this.form.setValue({ arrival: defaultCheckInTime!, departure: defaultCheckOutTime! });
    this.wrong.set({});
  }

  /** Writes a typed time out in full. */
  protected complete(field: Field): void {
    const control = this.form.controls[field];
    const clock = clockTyped(control.value);
    if (clock && clock !== control.value) {
      control.setValue(clock);
    }
  }

  protected async save(): Promise<void> {
    this.complete('arrival');
    this.complete('departure');
    if (!this.changed()) {
      return;
    }
    const { arrival, departure } = this.form.getRawValue();
    const wrong = { arrival: !clockTyped(arrival), departure: !clockTyped(departure) };
    this.wrong.set(wrong);
    if (wrong.arrival || wrong.departure) {
      this.document.getElementById(`property-${wrong.arrival ? 'arrival' : 'departure'}`)?.focus();
      return;
    }
    const { property, version } = this.stored()!;
    await this.run(async () => {
      const answer = await firstValueFrom(
        this.properties.updateProperty(
          { ...property, defaultCheckInTime: arrival, defaultCheckOutTime: departure },
          version,
          'response',
        ),
      );
      this.show(answer.body!, answer.headers.get('ETag'));
      this.saved.set(true);
      // for the other pages; it is saved also when this fails
      this.house.load().catch(() => undefined);
    });
  }

  private show(property: PropertyDto, version: string | null): void {
    this.stored.set({ property, version: version ?? undefined });
    this.outdated.set(false);
    this.undo();
  }

  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.problem.set(undefined);
    try {
      await action();
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 412) {
        this.outdated.set(true);
      } else {
        this.problem.set(problemOf(error));
      }
    } finally {
      this.busy.set(false);
    }
  }
}
