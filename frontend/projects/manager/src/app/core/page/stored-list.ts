import type { HttpResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';

/** A list that the box stores only as a whole, with the version that saving compares. */
export class StoredList<T> {
  private readonly answer = signal<{ list: readonly T[]; version: string | undefined } | undefined>(
    undefined,
  );
  /** As the box has it. */
  readonly current = this.answer.asReadonly();

  constructor(
    private readonly read: () => Observable<HttpResponse<T[]>>,
    private readonly write: (list: T[], version?: string) => Observable<HttpResponse<T[]>>,
  ) {}

  async load(): Promise<void> {
    this.show(await firstValueFrom(this.read()));
  }

  async save(list: T[]): Promise<void> {
    this.show(await firstValueFrom(this.write(list, this.answer()!.version)));
  }

  private show({ body, headers }: HttpResponse<T[]>): void {
    this.answer.set({ list: body!, version: headers.get('ETag') ?? undefined });
  }
}
