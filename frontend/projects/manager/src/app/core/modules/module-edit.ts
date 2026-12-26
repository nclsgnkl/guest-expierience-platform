import { HttpErrorResponse, HttpResponse } from '@angular/common/http';
import { Signal, computed, inject, signal } from '@angular/core';
import type { FormGroup } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import type { LanguageCode, PropertyDto } from '@gxp/api-client';
import { Observable, firstValueFrom } from 'rxjs';

import { languageOfProblem } from '../guest-texts/localized';
import { HouseStore } from '../house/house.store';
import { TextKey, TextService } from '../i18n/text.service';
import { confirmed } from '../page/confirm.component';
import { FormState, Problems, fieldsOf } from '../page/form-state';
import { errorCode } from '../session/attempt';
import { SessionService } from '../session/session.service';

export interface ModuleEditOptions<Content, Values extends object, Field extends string> {
  /** The section in the catalogue of the box. The input of a field has the id `{key}-{field}`. */
  readonly key: string;
  readonly form: FormGroup;
  /**
   * In the order of the page; a function where that changes. That of a text for the guests ends
   * with its language.
   */
  readonly fields: readonly Field[] | (() => readonly Field[]);
  readonly read: () => Observable<HttpResponse<Content>>;
  readonly write: (content: Content, version?: string) => Observable<HttpResponse<Content>>;
  /** To begin with when nothing is stored. */
  readonly empty: Content;
  readonly valuesOf: (content: Content) => Values;
  readonly contentOf: (values: Values) => Content;
  /** What the box would refuse. */
  readonly check?: (values: Values, property: PropertyDto) => Problems<Field>;
  /** The content was read or saved. */
  readonly stored?: (content: Content) => void;
}

/** What `app-module-page` needs of it, whatever the content is. */
export type EditedModule = Pick<
  ModuleEdit<unknown, object, never>,
  'key' | 'unreadable' | 'saved' | 'load' | 'startOver' | 'undo' | 'save'
> & {
  readonly state: Pick<FormState<object, never>, 'outdated' | 'problem' | 'busy' | 'changed'>;
  readonly stored: Signal<unknown>;
};

/** For the constructor of a module's page, which shows it with `app-module-page`. */
export class ModuleEdit<Content, Values extends object, Field extends string> {
  private readonly house = inject(HouseStore);
  private readonly session = inject(SessionService);
  private readonly dialogs = inject(MatDialog);
  private readonly t = inject(TextService).t;

  readonly key: string;
  readonly state: FormState<Values, Field>;
  /** As the box has it; without a version there is nothing yet that anybody could read. */
  readonly stored = signal<{ content: Content; version: string | undefined } | undefined>(
    undefined,
  );
  /** The box has something but cannot read it any more. */
  readonly unreadable = signal(false);
  /** Whether it was saved here since it was read. */
  readonly saved = signal(false);
  /** Of the texts for the guests, for the whole page. */
  readonly language = signal<LanguageCode>('de');
  readonly property = computed(() => this.house.current()!.property);

  constructor(private readonly options: ModuleEditOptions<Content, Values, Field>) {
    this.key = options.key;
    this.state = new FormState<Values, Field>(options.form, {
      name: options.key,
      fields: options.fields,
      explain: (error) => this.explain(error),
    });
    void this.load().then(() => {
      const main = this.house.current()?.property.mainLanguage;
      this.language.update((language) => main ?? language);
    });
  }

  /** Also takes the current state after somebody else saved, in place of what was entered here. */
  load(): Promise<void> {
    return this.state.run(async () => {
      const [answer] = await Promise.all([this.read(), this.house.current() ?? this.house.load()]);
      this.unreadable.set(answer === 'unreadable');
      this.saved.set(false);
      if (answer === 'unreadable') {
        this.stored.set(undefined);
      } else {
        this.show(answer === 'missing' ? this.options.empty : answer.body!, versionOf(answer));
      }
    });
  }

  /** Instead of what cannot be read. The box keeps that until somebody saves. */
  async startOver(): Promise<void> {
    const yes = await confirmed(this.dialogs, {
      title: this.t('module.startOverTitle'),
      text: this.t('module.startOverText'),
      yes: this.t('module.startOver'),
      no: this.t('page.cancel'),
    });
    if (yes) {
      this.unreadable.set(false);
      this.show(this.options.empty, undefined);
    }
  }

  undo(): void {
    this.state.fill(this.options.valuesOf(this.stored()!.content));
  }

  async save(): Promise<void> {
    if (!this.state.changed()) {
      return;
    }
    const problems = this.check();
    if (Object.keys(problems).length > 0) {
      this.turnTo(problems);
      this.state.show(problems);
      return;
    }
    await this.write(this.options.contentOf(this.state.values()));
  }

  /** What is stored, so that the box starts anew with what it does after saving. */
  saveAgain(): Promise<void> {
    return this.write(this.stored()!.content);
  }

  problem(field: Field): string | undefined {
    return this.state.problems()[field];
  }

  /** Of the text that ends with the language that shows. */
  textProblem(name: string): string | undefined {
    return this.problem(`${name}.${this.language()}` as Field);
  }

  /** A point in time as the box writes it, by the clock of the property. */
  when(at: string | Date): string {
    return this.house.time()!.dateTime(new Date(at), this.session.now());
  }

  /** By the clock of the box. */
  isPast(at: Date): boolean {
    return at < this.session.now();
  }

  private write(content: Content): Promise<void> {
    return this.state.run(async () => {
      const { version } = this.stored()!;
      // the box has nothing to compare then
      if (version === undefined && typeof (await this.read()) === 'object') {
        this.state.outdated.set(true);
        return;
      }
      const answer = await firstValueFrom(this.options.write(content, version));
      this.show(answer.body!, versionOf(answer));
      this.saved.set(true);
    });
  }

  private show(content: Content, version: string | undefined): void {
    this.stored.set({ content, version });
    this.undo();
    this.options.stored?.(content);
  }

  private async read(): Promise<HttpResponse<Content> | 'missing' | 'unreadable'> {
    try {
      return await firstValueFrom(this.options.read());
    } catch (error) {
      const code = error instanceof HttpErrorResponse ? errorCode(error) : undefined;
      if (code === 'module-content-missing') {
        return 'missing';
      }
      if (code === 'module-content-unreadable') {
        return 'unreadable';
      }
      throw error;
    }
  }

  private check(): Problems<Field> {
    return this.options.check?.(this.state.values(), this.property()) ?? {};
  }

  /** The page has checked it before: perhaps the property has another main language by now. */
  private async explain(error: HttpErrorResponse): Promise<Problems<Field> | TextKey | undefined> {
    if (error.status !== 400) {
      return undefined;
    }
    await this.house.load();
    const problems = this.check();
    this.turnTo(problems);
    return Object.keys(problems).length > 0 ? problems : 'module.refused';
  }

  private turnTo(problems: Problems<Field>): void {
    this.language.update((language) =>
      languageOfProblem(fieldsOf(this.options), problems, language),
    );
  }
}

function versionOf(answer: HttpResponse<unknown> | 'missing'): string | undefined {
  return answer === 'missing' ? undefined : (answer.headers.get('ETag') ?? undefined);
}
