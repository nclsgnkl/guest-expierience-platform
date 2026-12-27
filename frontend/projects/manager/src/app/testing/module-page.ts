import type { TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';
import type { MenuItemConfigEntryDto, MenuItemDefinitionDto } from '@gxp/api-client';

import { HouseStore } from '../core/house/house.store';
import { TextService } from '../core/i18n/text.service';
import { Box, provideApp } from './box';
import { section } from './guest-screen';
import { Panel } from './panel';

/** For specs: the page of a module as somebody uses it. Its inputs have the id `{key}-{field}`. */
export class ModulePage extends Panel {
  readonly url: string;

  private constructor(
    harness: RouterTestingHarness,
    box: Box,
    private readonly key: string,
  ) {
    super(harness, box, key);
    this.url = `/api/manager/modules/${key}`;
  }

  /** Logged in, before the page is open. */
  static async create(key: string): Promise<ModulePage> {
    TestBed.configureTestingModule({ providers: provideApp() });
    TestBed.inject(TextService).choose('de');
    const box = new Box();
    await box.loginAs('lisa');
    const house = TestBed.inject(HouseStore).load();
    await box.answerHouse([{ id: 2, code: '2', displayName: 'Suite' }]);
    await house;
    return new ModulePage(await RouterTestingHarness.create(), box, key);
  }

  /** Opens it; what the module itself asks for is still unanswered. */
  async open(
    menu: MenuItemConfigEntryDto[] = [],
    others: MenuItemDefinitionDto[] = [],
  ): Promise<void> {
    await this.harness.navigateByUrl(`/sections/${this.key}`);
    this.box.answer(await this.box.request('GET', '/api/manager/menu/catalogue'), [
      section(this.key, 'Bereich', 1),
      ...others,
    ]);
    this.box.answer(await this.box.request('GET', '/api/manager/menu-config'), menu);
  }

  async show(content: object, version = '"v1"'): Promise<void> {
    await this.open();
    this.box.answer(await this.box.request('GET', this.url), content, { ETag: version });
    await this.settled();
  }

  /** What was typed shows first: it can switch a button on. */
  override async press(text: string): Promise<void> {
    await this.settled();
    await super.press(text);
  }

  /** What the page sends when somebody saves; answered as the box stores it. */
  async save(version = '"v2"'): Promise<TestRequest['request']> {
    await this.press('Speichern');
    const request = await this.box.request('PUT', this.url);
    this.box.answer(request, request.request.body, { ETag: version });
    await this.settled();
    return request.request;
  }

  /** What is said about a field, below it. */
  note(field: string): string {
    const id = this.field(field).getAttribute('aria-describedby')!;
    return document.getElementById(id)!.textContent!.replace(/\s+/g, ' ').trim();
  }

  state(): string {
    return document.querySelector('app-save-bar [role=status]')!.textContent!.trim();
  }

  text(selector: string): string {
    const found = document.querySelector(selector)?.textContent ?? '';
    return found.replace(/\s+/g, ' ').trim();
  }
}
