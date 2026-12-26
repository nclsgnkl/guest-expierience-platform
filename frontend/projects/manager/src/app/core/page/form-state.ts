import { HttpErrorResponse } from '@angular/common/http';
import {
  DOCUMENT,
  Injector,
  Signal,
  afterNextRender,
  computed,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import type { FormGroup } from '@angular/forms';
import type { ApiErrorDetail } from '@gxp/api-client';
import { map } from 'rxjs';

import type { TextKey } from '../i18n/text.service';
import { problemOf } from '../session/attempt';
import { UnsavedChanges } from './unsaved-changes';

export type Problems<Field extends string> = Partial<Record<Field, string>>;

export interface FormOptions<Field extends string> {
  /** The input of a field has the id `{name}-{field}`. */
  readonly name: string;
  /** In the order of the page, for the first one with a problem; a function where that changes. */
  readonly fields: readonly Field[] | (() => readonly Field[]);
  /** What the box means: a text for the whole form or for its fields; undefined for a general one. */
  readonly explain: (
    error: HttpErrorResponse,
  ) => TextKey | Problems<Field> | undefined | Promise<TextKey | Problems<Field> | undefined>;
}

/** For the constructor of a panel with a form: what is unsaved, what is under way, what went wrong. */
export class FormState<Values extends object, Field extends string> {
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);

  readonly values: Signal<Values>;
  /** What the fields held at first; undefined until there is something to edit. */
  private readonly initial = signal<string | undefined>(undefined);
  readonly ready = computed(() => this.initial() !== undefined);
  readonly changed = computed(
    () => this.ready() && this.initial() !== JSON.stringify(this.values()),
  );

  readonly busy = signal(false);
  readonly problem = signal<TextKey | undefined>(undefined);
  readonly problems = signal<Problems<Field>>({});
  /** Somebody else saved the same meanwhile. */
  readonly outdated = signal(false);

  constructor(
    private readonly form: FormGroup,
    private readonly options: FormOptions<Field>,
  ) {
    this.values = toSignal(form.valueChanges.pipe(map(() => form.getRawValue() as Values)), {
      initialValue: form.getRawValue() as Values,
    });
    inject(UnsavedChanges).watch(() => this.changed());
    // what somebody corrects is no problem any more
    for (const field of fieldsOf(options)) {
      form.get(field)!.valueChanges.subscribe(() => this.solved(field));
    }
  }

  fill(values: Values): void {
    this.form.setValue(values);
    this.settle();
    this.problems.set({});
    this.outdated.set(false);
  }

  /** Nothing is unsaved any more. */
  settle(): void {
    this.initial.set(JSON.stringify(this.form.getRawValue()));
  }

  /** One at a time; says what went wrong. */
  async run(action: () => Promise<void>): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.problem.set(undefined);
    try {
      await action();
    } catch (error) {
      await this.explain(error);
    } finally {
      this.busy.set(false);
    }
  }

  /** Names the problems at their fields and goes to the first. */
  show(problems: Problems<Field>): void {
    this.problems.set(problems);
    const first = fieldsOf(this.options).find((field) => problems[field]);
    afterNextRender(() => this.document.getElementById(`${this.options.name}-${first}`)?.focus(), {
      injector: this.injector,
    });
  }

  solved(field: Field): void {
    if (this.problems()[field]) {
      this.problems.update((problems) => ({ ...problems, [field]: undefined }));
    }
  }

  private async explain(error: unknown): Promise<void> {
    if (error instanceof HttpErrorResponse && error.status === 412) {
      this.outdated.set(true);
      return;
    }
    const meant =
      error instanceof HttpErrorResponse ? await this.options.explain(error) : undefined;
    if (typeof meant === 'object' && Object.keys(meant).length > 0) {
      this.show(meant);
    } else {
      this.problem.set(typeof meant === 'string' ? meant : problemOf(error));
    }
  }
}

export function fieldsOf<Field extends string>({
  fields,
}: Pick<FormOptions<Field>, 'fields'>): readonly Field[] {
  return typeof fields === 'function' ? fields() : fields;
}

export function detailsOf(error: HttpErrorResponse): ApiErrorDetail[] {
  return (error.error as { details?: ApiErrorDetail[] } | null)?.details ?? [];
}
