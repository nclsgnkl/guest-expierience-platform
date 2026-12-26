import { BreakpointObserver } from '@angular/cdk/layout';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute } from '@angular/router';
import { ActionCardDto, HomeWidgetDto, ManagerMenuService, WidgetConfigDto } from '@gxp/api-client';
import { provideIcons } from '@ng-icons/core';
import { firstValueFrom, map } from 'rxjs';

import {
  ArrangeItem,
  ArrangeListComponent,
  ArrangeNote,
} from '../core/arrange/arrange-list.component';
import { GUEST_ICONS, guestIcon } from '../core/guest-app/guest-icons';
import { Section, roomLink, roomPath, sectionsOf, textIn } from '../core/guest-app/sections';
import { exampleOf } from '../core/guest-texts/placeholders';
import { HouseStore } from '../core/house/house.store';
import { TextKey, TextService } from '../core/i18n/text.service';
import { EDITORS, editorLinks } from '../core/modules/module-editor';
import { FormAlertsComponent } from '../core/page/form-alerts.component';
import { Reading } from '../core/page/reading';
import { SaveBarComponent } from '../core/page/save-bar.component';
import { Stored } from '../core/page/stored';
import { DeviatingRoomsComponent } from '../core/rooms/deviating-rooms.component';
import { RoomHeadComponent } from '../core/rooms/room-head.component';
import { idIn } from '../core/rooms/room-id';
import { RoomSettings } from '../core/rooms/room-settings';
import { PreviewButtonComponent } from '../preview/preview-button.component';
import { PreviewPaneComponent } from '../preview/preview-pane.component';
import { ChoiceEdit, Chosen, Source, keyOf, moduleOf, nameIn } from './choice-edit';
import { askForSettings } from './widget-settings.component';
import {
  WidgetValues,
  areKnown,
  choicesOf,
  sameValues,
  settle,
  shownFields,
} from './widget-values';

/** As the box and the guest app have it. */
const MAX_CARDS = 4;

/** Something a module offers for the home screen. */
interface Offer {
  readonly key: string;
  readonly title: string;
  readonly icon: string;
  readonly widget?: HomeWidgetDto;
}

/** Which cards and widgets the home screen of the guests has: in the whole property, or in one room. */
@Component({
  selector: 'app-home',
  imports: [
    ArrangeListComponent,
    DeviatingRoomsComponent,
    FormAlertsComponent,
    NgTemplateOutlet,
    PreviewButtonComponent,
    PreviewPaneComponent,
    RoomHeadComponent,
    SaveBarComponent,
  ],
  templateUrl: './home.component.html',
  styleUrl: './home.component.css',
  viewProviders: [provideIcons(GUEST_ICONS)],
})
export class HomeComponent {
  private readonly menu = inject(ManagerMenuService);
  private readonly house = inject(HouseStore);
  private readonly dialogs = inject(MatDialog);
  private readonly editors = inject(EDITORS);
  private readonly texts = inject(TextService);
  protected readonly t = this.texts.t;
  protected readonly max = MAX_CARDS;
  /** Undefined for the property. Nothing leads from one room to the same page of another. */
  protected readonly roomId = idIn(inject(ActivatedRoute));

  protected readonly reading = new Reading(async () => {
    const [offered, sections, config, ofRoom] = await Promise.all([
      firstValueFrom(this.menu.getHomeCatalogue()),
      firstValueFrom(this.menu.getMenuCatalogue()),
      firstValueFrom(this.menu.getMenuConfig()),
      this.roomId === undefined
        ? undefined
        : firstValueFrom(this.menu.getRoomMenuConfig(this.roomId)),
      this.house.current() ?? this.house.load(),
    ]);
    return { offered, sections, config, ofRoom };
  });

  private readonly houseCards = new Stored<ActionCardDto[] | null>(
    () => this.menu.getActionCards('response'),
    (list, version) => this.menu.updateActionCards(list!, version, 'response'),
  );
  private readonly houseWidgets = new Stored<WidgetConfigDto[] | null>(
    () => this.menu.getWidgets('response'),
    (list, version) => this.menu.updateWidgets(list!, version, 'response'),
  );
  private readonly settings = inject(RoomSettings);

  protected readonly cards = new ChoiceEdit<ActionCardDto>(
    'cards',
    this.roomId === undefined ? this.houseCards : this.settings.cards(this.roomId),
    {
      from: ({ module, card }) => ({ key: keyOf(module, card) }),
      to: ({ key }) => ({ module: moduleOf(key), card: nameIn(key) }),
    },
    () => void this.reading.load(),
    this.roomId === undefined ? undefined : this.houseCards,
  );
  protected readonly widgets = new ChoiceEdit<WidgetConfigDto>(
    'widgets',
    this.roomId === undefined ? this.houseWidgets : this.settings.widgets(this.roomId),
    {
      from: ({ module, widget, settings }) => ({ key: keyOf(module, widget), settings }),
      to: ({ key, settings }) => ({
        module: moduleOf(key),
        widget: nameIn(key),
        settings: settings as WidgetConfigDto['settings'],
      }),
    },
    () => void this.reading.load(),
    this.roomId === undefined ? undefined : this.houseWidgets,
  );
  private readonly parts = [this.cards, this.widgets];

  protected readonly ready = computed(
    () => !!this.reading.current() && this.parts.every(({ state }) => state.ready()),
  );
  protected readonly changed = computed(() => this.parts.some(({ state }) => state.changed()));
  protected readonly busy = computed(() => this.parts.some(({ state }) => state.busy()));
  protected readonly saved = signal(false);
  /** Of what is stored, for the preview; both are saved before it shows again. */
  protected readonly version = signal(0);

  protected readonly narrow = toSignal(
    inject(BreakpointObserver)
      .observe('(max-width: 47.99rem)')
      .pipe(map(({ matches }) => matches)),
    { requireSync: true },
  );
  protected readonly property = computed(() => this.house.current()!.property);
  protected readonly room = computed(() =>
    this.house.current()!.rooms.find(({ id }) => id === this.roomId),
  );

  private readonly sections = computed(() => {
    const { sections, config, ofRoom } = this.reading.current()!.value;
    return sectionsOf(sections, config, this.texts.language(), ofRoom);
  });

  protected readonly cardItems = computed(() => {
    const { cards } = this.reading.current()!.value.offered;
    const offers = cards.map(({ module, card, icon, title }) => ({
      key: keyOf(module, card),
      title: this.titleOf(title),
      icon,
    }));
    const isFull = this.chosenOf(this.cards).length >= MAX_CARDS;
    return this.itemsOf(this.cards, offers, (on) =>
      isFull && !on ? { text: this.t('home.full', { max: MAX_CARDS }) } : undefined,
    );
  });

  protected readonly widgetItems = computed(() => {
    const { widgets } = this.reading.current()!.value.offered;
    const offers = widgets.map((widget) => ({
      key: keyOf(widget.module, widget.widget),
      title: this.titleOf(widget.title),
      icon: this.sections().get(widget.module)!.icon,
      widget,
    }));
    return this.itemsOf(this.widgets, offers, () => undefined);
  });

  protected retry(): void {
    void this.reading.load();
    for (const part of this.parts.filter(({ state }) => !state.ready())) {
      void part.load();
    }
  }

  protected async save(): Promise<void> {
    if (!this.changed() || this.busy()) {
      return;
    }
    let saved = true;
    for (const part of this.parts) {
      saved = (await part.save()) && saved;
    }
    this.saved.set(saved);
    this.version.update((version) => version + 1);
  }

  protected undo(): void {
    this.parts.forEach((part) => part.undo());
  }

  protected arrange<T>(part: ChoiceEdit<T>, keys: readonly string[]): void {
    part.choose(this.chosenOf(part, keys));
  }

  protected switch<T>(part: ChoiceEdit<T>, { key, on }: { key: string; on: boolean }): void {
    const others = this.chosenOf(part).filter((chosen) => chosen.key !== key);
    part.choose(on ? [...others, part.last(key)] : others);
  }

  protected take<T>(part: ChoiceEdit<T>, source: Source): void {
    const offered = this.offeredKeys();
    part.take(source, ({ key }) => offered.has(key) && !!this.sections().get(moduleOf(key))?.on);
  }

  protected sourcesOf(part: ChoiceEdit<unknown>): readonly { source: Source; label: TextKey }[] {
    return [
      { source: 'house', label: 'home.likeHouse' },
      { source: 'own', label: 'home.ownChoice' },
      { source: 'none', label: part.name === 'cards' ? 'home.noCards' : 'home.noWidgets' },
    ];
  }

  /** What the choice means for later, and what there is to see. */
  protected sourceNote(part: ChoiceEdit<unknown>): string {
    switch (part.source()) {
      case 'house':
        return this.t(part.chosen().length > 0 ? 'home.likeHouseNote' : 'home.likeHouseNone');
      case 'own':
        return this.t('home.ownChoiceNote');
      case 'none':
        return this.t('home.noneNote');
    }
  }

  /** Without what a former release offered: the box would refuse it. */
  private chosenOf<T>(
    part: ChoiceEdit<T>,
    keys: readonly string[] = part.chosen().map(({ key }) => key),
  ): readonly Chosen[] {
    const offered = this.offeredKeys();
    return keys
      .filter((key) => offered.has(key))
      .flatMap((key) => part.chosen().find((chosen) => chosen.key === key) ?? []);
  }

  private offeredKeys(): ReadonlySet<string> {
    const { cards, widgets } = this.reading.current()!.value.offered;
    return new Set([
      ...cards.map(({ module, card }) => keyOf(module, card)),
      ...widgets.map(({ module, widget }) => keyOf(module, widget)),
    ]);
  }

  protected async set(key: string): Promise<void> {
    const { title, fields } = this.reading
      .current()!
      .value.offered.widgets.find(({ module, widget }) => keyOf(module, widget) === key)!;
    const before = this.settingsOf(key);
    const values = await askForSettings(this.dialogs, {
      title: this.titleOf(title),
      fields: fields!,
      values: before,
    });
    // without any the box takes the same ones
    const applied = Object.keys(before).length > 0 ? before : settle(fields!, {});
    if (values && !sameValues(values, applied)) {
      this.widgets.choose(
        this.chosenOf(this.widgets).map((chosen) =>
          chosen.key === key ? { key, settings: values } : chosen,
        ),
      );
    }
  }

  /** What is on, in its order, and then the rest. */
  private itemsOf<T>(
    part: ChoiceEdit<T>,
    offers: readonly Offer[],
    refusal: (on: boolean) => ArrangeNote | undefined,
  ): ArrangeItem[] {
    const on = part.chosen().flatMap(({ key }) => offers.find((offer) => offer.key === key) ?? []);
    if (part.source() === 'house') {
      return on.map((offer) => ({
        key: offer.key,
        name: offer.title,
        icon: guestIcon(offer.icon),
        movable: false,
        notes: this.notesOf(offer, true, this.sections().get(moduleOf(offer.key))!),
      }));
    }
    return [...on, ...offers.filter((offer) => !on.includes(offer))].map((offer) => {
      const isOn = on.includes(offer);
      const section = this.sections().get(moduleOf(offer.key))!;
      const refused = refusal(isOn);
      return {
        key: offer.key,
        name: offer.title,
        icon: guestIcon(offer.icon),
        on: isOn,
        fixed: !isOn && (!section.on || !!refused),
        movable: isOn,
        notes: [
          ...this.notesOf(offer, isOn, section),
          ...(refused && section.on ? [refused] : []),
          ...this.offNotes(part, section),
        ],
        action: isOn && this.canBeSet(offer) ? this.t('home.set') : undefined,
      };
    });
  }

  private notesOf({ key, widget }: Offer, isOn: boolean, section: Section): ArrangeNote[] {
    if (!section.on && section.inHouse) {
      return [
        {
          text: this.t('home.sectionHidden', { section: section.name }),
          links: [{ text: this.t('home.toMenu'), path: roomPath(this.roomId!, 'menu') }],
        },
      ];
    }
    if (!section.on) {
      return [
        {
          text: this.t('home.sectionOff', { section: section.name }),
          links: [{ text: this.t('home.toMenu'), path: '/menu' }],
        },
      ];
    }
    const settings = isOn && widget ? this.summary(widget, key) : '';
    return [
      { text: settings || this.t('home.leadsTo', { section: section.name }) },
      ...(section.content === 'present'
        ? []
        : [
            {
              text: this.t('home.missing', { section: section.name }),
              links: editorLinks(this.editors, section.key, this.t('module.setUp')),
            },
          ]),
      ...(isOn && widget && !areKnown(widget.fields ?? [])
        ? [{ text: this.t('home.unknownChoices') }]
        : []),
    ];
  }

  private offNotes<T>(part: ChoiceEdit<T>, section: Section): ArrangeNote[] {
    const rooms = part.offInRooms().get(section.key) ?? [];
    // a room says itself where its own menu lacks the section
    return rooms.length === 0 || this.roomId !== undefined
      ? []
      : [
          {
            text: this.t('home.offInRooms'),
            warning: true,
            links: rooms.map((id) => roomLink(id, this.house.current()!.rooms, 'menu')),
          },
        ];
  }

  private canBeSet({ key, widget }: Offer): boolean {
    const fields = widget?.fields ?? [];
    return areKnown(fields) && shownFields(fields, settle(fields, this.settingsOf(key))).length > 0;
  }

  /** What the widget shows at first, where there is something to choose. */
  private summary({ fields = [] }: HomeWidgetDto, key: string): string {
    if (!areKnown(fields)) {
      return '';
    }
    const language = this.texts.language();
    const values = settle(fields, this.settingsOf(key));
    return shownFields(fields, values)
      .filter(({ name }) => values[name]!.length > 0)
      .map((field) => {
        const chosen = choicesOf(field, values)
          .filter(({ value }) => values[field.name]!.includes(value))
          .map(({ label }) => textIn(label, language));
        const label = textIn(field.label, language);
        return chosen.length > 0 ? `${label}: ${chosen.join(', ')}` : label;
      })
      .join(' · ');
  }

  private settingsOf(key: string): WidgetValues {
    return this.widgets.chosen().find((chosen) => chosen.key === key)?.settings ?? {};
  }

  private titleOf(title: Readonly<Record<string, string>>): string {
    const language = this.texts.language();
    const text = textIn(title, language);
    return exampleOf(text, language, this.property()) ?? text;
  }
}
