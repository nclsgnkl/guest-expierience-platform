import type { HttpResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';

/** Something that the box stores only as a whole, such as a list, with the version that saving compares. */
export class Stored<V> {
  private readonly answer = signal<{ value: V; version: string | undefined } | undefined>(
    undefined,
  );
  /** As the box has it. */
  readonly current = this.answer.asReadonly();

  constructor(
    private readonly read: () => Observable<HttpResponse<V>>,
    private readonly write: (value: V, version?: string) => Observable<HttpResponse<V>>,
  ) {}

  async load(): Promise<void> {
    this.show(await firstValueFrom(this.read()));
  }

  async save(value: V): Promise<void> {
    this.show(await firstValueFrom(this.write(value, this.answer()!.version)));
  }

  private show({ body, headers }: HttpResponse<V>): void {
    this.answer.set({ value: body as V, version: headers.get('ETag') ?? undefined });
  }
}
