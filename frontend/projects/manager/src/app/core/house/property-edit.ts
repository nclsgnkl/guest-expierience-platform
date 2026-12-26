import type { HttpResponse } from '@angular/common/http';
import { inject, signal } from '@angular/core';
import { ManagerPropertyService, PropertyDto } from '@gxp/api-client';
import { firstValueFrom } from 'rxjs';

import type { FormState } from '../page/form-state';
import { HouseStore } from './house.store';

/**
 * For the constructor of a page that edits a part of the property. Several do, and the box stores
 * it only as a whole: what a page doesn't show goes back as it was read.
 */
export class PropertyEdit<Values extends object, Field extends string> {
  private readonly properties = inject(ManagerPropertyService);
  private readonly house = inject(HouseStore);

  /** As the box has it, with the version that saving compares. */
  readonly stored = signal<{ property: PropertyDto; version: string | undefined } | undefined>(
    undefined,
  );
  /** Whether it was saved here since it was read. */
  readonly saved = signal(false);

  constructor(
    private readonly state: FormState<Values, Field>,
    private readonly valuesOf: (property: PropertyDto) => Values,
  ) {
    void this.load();
  }

  /** Also takes the current state after somebody else saved, in place of what was entered here. */
  load(): Promise<void> {
    return this.state.run(async () => {
      const answer = await firstValueFrom(this.properties.getProperty('response'));
      this.store(answer);
      this.undo();
      this.saved.set(false);
    });
  }

  undo(): void {
    this.state.fill(this.valuesOf(this.stored()!.property));
  }

  /** @param change what the form holds */
  save(change: Partial<PropertyDto>): Promise<boolean> {
    const { property, version } = this.stored()!;
    return this.state.save(async () => {
      const answer = await firstValueFrom(
        this.properties.updateProperty({ ...property, ...change }, version, 'response'),
      );
      this.store(answer);
      this.saved.set(true);
      // for the other pages; it is saved also when this fails
      this.house.load().catch(() => undefined);
      return this.valuesOf(answer.body!);
    });
  }

  private store({ body, headers }: HttpResponse<PropertyDto>): void {
    this.stored.set({ property: body!, version: headers.get('ETag') ?? undefined });
  }
}
