import type { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, NonNullableFormBuilder } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, RouterLink } from '@angular/router';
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
import {
  houseCatalogue,
  isOff,
  nameOf,
  roomName,
  roomPath,
  roomsIn,
  textIn,
  usesInRoom,
  usesOf,
} from '../core/guest-app/sections';
import { HouseStore } from '../core/house/house.store';
import { TextService } from '../core/i18n/text.service';
import { EDITORS, editorLinks } from '../core/modules/module-editor';
import { FormAlertsComponent } from '../core/page/form-alerts.component';
import { FormState, detailsOf } from '../core/page/form-state';
import { SaveBarComponent } from '../core/page/save-bar.component';
import { Stored } from '../core/page/stored';
import { idIn } from '../core/rooms/room-id';
import { DeviatingRoomsComponent } from '../core/rooms/deviating-rooms.component';
import { RoomHeadComponent } from '../core/rooms/room-head.component';
import { RoomOverrides } from '../core/rooms/room-overrides';
import { RoomSettings } from '../core/rooms/room-settings';
import { errorCode } from '../core/session/attempt';
import { PreviewButtonComponent } from '../preview/preview-button.component';
import { askForName } from './menu-name.component';
import { MenuDraft, draftsOf, entriesOf, hasOrder, isOriginalOrder, lastInBar } from './menu.model';

interface MenuForm {
  items: MenuDraft[];
  /** Of a room: whether it has an order of its own; else it has that of the property. */
  ownOrder: boolean;
}

/**
 * Which sections the guests' menu has, in which order and under which names: in the whole property,
 * or in one room, which follows the property in everything that it doesn't set itself.
 */
@Component({
  selector: 'app-menu',
  imports: [
    ArrangeListComponent,
    DeviatingRoomsComponent,
    FormAlertsComponent,
    PreviewButtonComponent,
    RoomHeadComponent,
    RouterLink,
    SaveBarComponent,
  ],
  templateUrl: './menu.component.html',
  styleUrl: './menu.component.css',
  viewProviders: [provideIcons(GUEST_ICONS)],
})
export class MenuComponent {
  private readonly menu = inject(ManagerMenuService);
  private readonly house = inject(HouseStore);
  private readonly dialogs = inject(MatDialog);
  private readonly editors = inject(EDITORS);
  private readonly overrides = inject(RoomOverrides);
  private readonly texts = inject(TextService);
  protected readonly t = this.texts.t;
  /** Undefined for the property. Nothing leads from one room to the same page of another. */
  protected readonly roomId = idIn(inject(ActivatedRoute));

  private readonly form = inject(NonNullableFormBuilder).group({
    items: new FormControl<MenuDraft[]>([], { nonNullable: true }),
    ownOrder: false,
  });
  protected readonly state = new FormState<MenuForm, 'items'>(this.form, {
    name: 'menu',
    fields: ['items'],
    explain: (error) => this.explain(error),
  });
  private readonly config =
    this.roomId === undefined
      ? new Stored<MenuItemConfigEntryDto[]>(
          () => this.menu.getMenuConfig('response'),
          (list, version) => this.menu.updateMenuConfig(list, version, 'response'),
        )
      : inject(RoomSettings).menu(this.roomId);
  /** For a room the sections as the property has them, and which of them are off there. */
  private readonly catalogues = signal<
    | {
        sections: MenuItemDefinitionDto[];
        home: HomeCatalogueDto;
        offInHouse: ReadonlySet<string>;
      }
    | undefined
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
        .items.filter((draft) => draft.on && !this.catalogues()!.offInHouse.has(draft.key))
        .map(({ key }) => key),
    );
    return (keys: readonly string[]) => lastInBar(keys, (key) => on.has(key));
  });
  protected readonly ownOrder = computed(() => this.state.values().ownOrder);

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
    this.state.fill(this.storedForm());
    this.unblock();
  }

  private storedForm(): MenuForm {
    const config = this.config.current()!.value;
    return {
      items: draftsOf(this.catalogues()!.sections, config),
      ownOrder: this.roomId !== undefined && hasOrder(config),
    };
  }

  protected async save(): Promise<void> {
    if (!this.state.changed()) {
      return;
    }
    this.unblock();
    await this.state.save(async () => {
      const { items, ownOrder } = this.form.getRawValue();
      await this.config.save(
        entriesOf(
          items,
          this.catalogues()!.sections,
          this.config.current()!.value,
          this.roomId === undefined ? undefined : ownOrder,
        ),
      );
      this.saved.set(true);
      return this.storedForm();
    });
  }

  protected arrange(keys: readonly string[]): void {
    const { items } = this.form.getRawValue();
    this.form.setValue({
      items: keys.map((key) => items.find((draft) => draft.key === key)!),
      ownOrder: this.roomId !== undefined && !isOriginalOrder(keys, this.catalogues()!.sections),
    });
  }

  protected takeHouseOrder(): void {
    this.arrange(draftsOf(this.catalogues()!.sections, []).map(({ key }) => key));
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
    const answer = await askForName(this.dialogs, {
      draft,
      definition: this.definition(key),
      back: this.roomId === undefined ? 'menu.reset' : 'menu.resetToHouse',
    });
    if (answer) {
      this.change(key, answer);
    }
  }

  private itemOf(draft: MenuDraft, definition: MenuItemDefinitionDto): ArrangeItem {
    const language = this.texts.language();
    const offInHouse = this.catalogues()!.offInHouse.has(draft.key);
    const on = draft.on && !offInHouse;
    return {
      key: draft.key,
      icon: guestIcon(draft.icon || definition.defaultIcon),
      name: nameOf(definition, draft.names, language),
      on,
      fixed: definition.mandatory || offInHouse,
      movable: !definition.mandatory,
      notes: offInHouse
        ? [
            {
              text: this.t('menu.offInHouse'),
              links: [{ text: this.t('menu.toHouse'), path: '/menu' }],
            },
          ]
        : this.notesOf(draft, definition),
      action: on && !definition.mandatory ? this.t('menu.rename') : undefined,
    };
  }

  private notesOf(draft: MenuDraft, definition: MenuItemDefinitionDto): ArrangeNote[] {
    const language = this.texts.language();
    const { rooms } = this.house.current()!;
    const notes: ArrangeNote[] = [];
    if (this.roomId !== undefined && !draft.on) {
      notes.push({ text: this.t('menu.hiddenHere') });
    }
    if (draft.names[language]) {
      const name = textIn(definition.label, language);
      notes.push({
        text: this.t(this.roomId === undefined ? 'menu.renamed' : 'menu.renamedHere', { name }),
      });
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
        notes.push({
          text: this.t('menu.blocked'),
          warning: true,
          links:
            this.roomId === undefined
              ? uses.places
              : [{ text: this.t('menu.homeOfRoom'), path: roomPath(this.roomId, 'home') }],
        });
      }
    }
    const byRooms = this.blockedByRooms().get(draft.key);
    if (byRooms) {
      notes.push({
        text: this.t('menu.blockedByRooms'),
        warning: true,
        // it is no change that the menu of the room could save, but the list of its deviations has it
        links: byRooms.map((id) => ({
          text: roomName(id, rooms),
          path: '/rooms',
          fragment: `room-${id}`,
        })),
      });
    }
    return notes;
  }

  private definition(key: string): MenuItemDefinitionDto {
    return this.catalogues()!.sections.find((section) => section.key === key)!;
  }

  private change(key: string, change: Partial<MenuDraft>): void {
    const { items } = this.form.getRawValue();
    this.form.patchValue({
      items: items.map((draft) => (draft.key === key ? { ...draft, ...change } : draft)),
    });
  }

  private unblock(): void {
    this.blocked.set(new Set());
    this.blockedByRooms.set(new Map());
    this.state.problem.set(undefined);
  }

  private async readCatalogues(): Promise<void> {
    const { roomId } = this;
    const [sections, home, house] = await Promise.all([
      firstValueFrom(this.menu.getMenuCatalogue()),
      firstValueFrom(this.menu.getHomeCatalogue()),
      roomId === undefined ? undefined : firstValueFrom(this.menu.getMenuConfig()),
      roomId === undefined ? undefined : this.overrides.load(),
    ]);
    if (roomId === undefined || !house) {
      this.catalogues.set({ sections, home, offInHouse: new Set() });
      return;
    }
    const own = this.overrides.of(roomId);
    this.catalogues.set({
      sections: houseCatalogue(sections, house).map((definition) => ({
        ...definition,
        usedBy: usesInRoom(definition.usedBy, roomId, own),
      })),
      home,
      offInHouse: new Set(
        sections
          .filter(({ key, mandatory }) => !mandatory && isOff(house, key))
          .map(({ key }) => key),
      ),
    });
  }

  /** What prevents it was chosen meanwhile, or the page would have said so before. */
  private async explain(error: HttpErrorResponse) {
    if (error.status === 404) {
      return 'room.gone';
    }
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
