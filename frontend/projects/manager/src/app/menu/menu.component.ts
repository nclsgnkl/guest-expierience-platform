import type { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, NonNullableFormBuilder } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import {
  HomeCatalogueDto,
  ManagerMenuService,
  MenuItemConfigEntryDto,
  MenuItemDefinitionDto,
} from '@gxp/api-client';
import { provideIcons } from '@ng-icons/core';
import { firstValueFrom } from 'rxjs';

import {
  ArrangeItem,
  ArrangeListComponent,
  ArrangeNote,
} from '../core/arrange/arrange-list.component';
import { GUEST_ICONS, guestIcon } from '../core/guest-app/guest-icons';
import { nameOf, roomLink, roomsIn, textIn, usesOf } from '../core/guest-app/sections';
import { HouseStore } from '../core/house/house.store';
import { TextService } from '../core/i18n/text.service';
import { EDITORS, editorLinks } from '../core/modules/module-editor';
import { FormAlertsComponent } from '../core/page/form-alerts.component';
import { FormState, detailsOf } from '../core/page/form-state';
import { SaveBarComponent } from '../core/page/save-bar.component';
import { StoredList } from '../core/page/stored-list';
import { errorCode } from '../core/session/attempt';
import { PreviewButtonComponent } from '../preview/preview-button.component';
import { askForName } from './menu-name.component';
import { MenuDraft, draftsOf, entriesOf, lastInBar } from './menu.model';

/** Which sections the guests' menu has, in which order and under which names. */
@Component({
  selector: 'app-menu',
  imports: [ArrangeListComponent, FormAlertsComponent, PreviewButtonComponent, SaveBarComponent],
  templateUrl: './menu.component.html',
  styleUrl: './menu.component.css',
  viewProviders: [provideIcons(GUEST_ICONS)],
})
export class MenuComponent {
  private readonly menu = inject(ManagerMenuService);
  private readonly house = inject(HouseStore);
  private readonly dialogs = inject(MatDialog);
  private readonly editors = inject(EDITORS);
  private readonly texts = inject(TextService);
  protected readonly t = this.texts.t;

  private readonly form = inject(NonNullableFormBuilder).group({
    items: new FormControl<MenuDraft[]>([], { nonNullable: true }),
  });
  protected readonly state = new FormState<{ items: MenuDraft[] }, 'items'>(this.form, {
    name: 'menu',
    fields: ['items'],
    explain: (error) => this.explain(error),
  });
  private readonly config = new StoredList<MenuItemConfigEntryDto>(
    () => this.menu.getMenuConfig('response'),
    (list, version) => this.menu.updateMenuConfig(list, version, 'response'),
  );
  private readonly catalogues = signal<
    { sections: MenuItemDefinitionDto[]; home: HomeCatalogueDto } | undefined
  >(undefined);
  protected readonly saved = signal(false);

  /** Sections that somebody wanted to switch off although something leads there. */
  private readonly blocked = signal<ReadonlySet<string>>(new Set());
  /** By section, the rooms that switched it on for themselves. */
  private readonly blockedByRooms = signal<ReadonlyMap<string, readonly number[]>>(new Map());

  protected readonly items = computed(() => {
    const { sections } = this.catalogues()!;
    return this.state.values().items.map((draft) =>
      this.itemOf(
        draft,
        sections.find(({ key }) => key === draft.key)!,
      ),
    );
  });
  protected readonly lineAfter = computed(() => {
    const on = new Set(
      this.state
        .values()
        .items.filter((draft) => draft.on)
        .map(({ key }) => key),
    );
    return (keys: readonly string[]) => lastInBar(keys, (key) => on.has(key));
  });

  constructor() {
    void this.load();
  }

  /** Also takes the current state after somebody else saved, in place of what was entered here. */
  protected load(): Promise<void> {
    return this.state.run(async () => {
      await Promise.all([
        this.readCatalogues(),
        this.config.load(),
        this.house.current() ?? this.house.load(),
      ]);
      this.undo();
      this.saved.set(false);
    });
  }

  protected undo(): void {
    this.state.fill({ items: draftsOf(this.catalogues()!.sections, this.config.current()!.list) });
    this.unblock();
  }

  protected save(): Promise<void> {
    if (!this.state.changed()) {
      return Promise.resolve();
    }
    this.unblock();
    return this.state.run(async () => {
      await this.config.save(
        entriesOf(
          this.form.getRawValue().items,
          this.catalogues()!.sections,
          this.config.current()!.list,
        ),
      );
      this.undo();
      this.saved.set(true);
    });
  }

  protected arrange(keys: readonly string[]): void {
    const { items } = this.form.getRawValue();
    this.form.setValue({ items: keys.map((key) => items.find((draft) => draft.key === key)!) });
  }

  protected switch({ key, on }: { key: string; on: boolean }): void {
    if (!on && this.definition(key).usedBy.length > 0) {
      this.blocked.set(new Set([key]));
      // perhaps nothing leads there any more
      this.readCatalogues().catch(() => undefined);
      return;
    }
    this.unblock();
    this.change(key, { on });
  }

  protected async rename(key: string): Promise<void> {
    const draft = this.form.getRawValue().items.find((item) => item.key === key)!;
    const answer = await askForName(this.dialogs, { draft, definition: this.definition(key) });
    if (answer) {
      this.change(key, answer);
    }
  }

  private itemOf(draft: MenuDraft, definition: MenuItemDefinitionDto): ArrangeItem {
    const language = this.texts.language();
    return {
      key: draft.key,
      icon: guestIcon(draft.icon || definition.defaultIcon),
      name: nameOf(definition, draft.names, language),
      on: draft.on,
      fixed: definition.mandatory,
      movable: !definition.mandatory,
      notes: this.notesOf(draft, definition),
      action: draft.on && !definition.mandatory ? this.t('menu.rename') : undefined,
    };
  }

  private notesOf(draft: MenuDraft, definition: MenuItemDefinitionDto): ArrangeNote[] {
    const language = this.texts.language();
    const { rooms } = this.house.current()!;
    const notes: ArrangeNote[] = [];
    if (draft.names[language]) {
      const name = textIn(definition.label, language);
      notes.push({ text: this.t('menu.renamed', { name }) });
    }
    if (definition.mandatory) {
      notes.push({ text: this.t('menu.always') });
    }
    if (definition.content !== 'present') {
      notes.push({
        text: this.t(`menu.${definition.content}${draft.on ? 'On' : 'Off'}`),
        links: editorLinks(this.editors, draft.key, this.t('module.setUp')),
      });
    }
    if (definition.usedBy.length > 0) {
      const uses = usesOf(definition, this.catalogues()!.home, rooms, language, this.t);
      notes.push({ text: this.t('menu.usedBy', { uses: uses.names }) });
      if (this.blocked().has(draft.key)) {
        notes.push({ text: this.t('menu.blocked'), warning: true, links: uses.places });
      }
    }
    const byRooms = this.blockedByRooms().get(draft.key);
    if (byRooms) {
      notes.push({
        text: this.t('menu.blockedByRooms'),
        warning: true,
        links: byRooms.map((id) => roomLink(id, rooms)),
      });
    }
    return notes;
  }

  private definition(key: string): MenuItemDefinitionDto {
    return this.catalogues()!.sections.find((section) => section.key === key)!;
  }

  private change(key: string, change: Partial<MenuDraft>): void {
    const { items } = this.form.getRawValue();
    this.form.setValue({
      items: items.map((draft) => (draft.key === key ? { ...draft, ...change } : draft)),
    });
  }

  private unblock(): void {
    this.blocked.set(new Set());
    this.blockedByRooms.set(new Map());
    this.state.problem.set(undefined);
  }

  private async readCatalogues(): Promise<void> {
    const [sections, home] = await Promise.all([
      firstValueFrom(this.menu.getMenuCatalogue()),
      firstValueFrom(this.menu.getHomeCatalogue()),
    ]);
    this.catalogues.set({ sections, home });
  }

  /** What prevents it was chosen meanwhile, or the page would have said so before. */
  private async explain(error: HttpErrorResponse) {
    const code = errorCode(error);
    if (code === 'menu-item-on-home-screen') {
      await this.readCatalogues().catch(() => undefined);
      const off = this.form.getRawValue().items.filter(({ on }) => !on);
      this.blocked.set(new Set(off.map(({ key }) => key)));
      return 'menu.refused';
    }
    if (code === 'menu-item-enabled-by-rooms') {
      const details = detailsOf(error);
      const keys = new Set(details.map(({ reference }) => reference!));
      this.blockedByRooms.set(
        new Map(
          [...keys].map((key) => [
            key,
            roomsIn(details.filter(({ reference }) => reference === key)),
          ]),
        ),
      );
      return 'menu.refused';
    }
    return undefined;
  }
}
