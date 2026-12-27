import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { FormControl, NonNullableFormBuilder } from '@angular/forms';
import {
  InfoModuleContentDto,
  InfoModuleTopicDto,
  ManagerModuleInfoService,
} from '@gxp/api-client';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { phosphorPlus } from '@ng-icons/phosphor-icons/regular';

import {
  ArrangeItem,
  ArrangeListComponent,
  LANGUAGE_TEXTS,
  ModuleEdit,
  ModulePageComponent,
  Problems,
  PropertyDto,
  TextService,
  moduleTexts,
} from '../../core/modules/module-api';
import { INFO_TEXTS } from './info.texts';
import { merged } from './merge';
import { LinkTarget, TopicEditorComponent } from './topic-editor.component';
import {
  MAX_TOPICS,
  Topic,
  contentOfTopic,
  incompleteTopics,
  newTopic,
  topicOf,
  topicProblems,
} from './topic';

interface InfoForm {
  topics: Topic[];
}

/** What guests want to know about the house, as topics in an order. */
@Component({
  selector: 'app-info',
  imports: [ArrangeListComponent, ModulePageComponent, NgIcon, TopicEditorComponent],
  templateUrl: './info.component.html',
  styleUrl: './info.component.css',
  viewProviders: [provideIcons({ phosphorPlus })],
})
export class InfoComponent {
  private readonly api = inject(ManagerModuleInfoService);
  private readonly builder = inject(NonNullableFormBuilder);
  private readonly appText = inject(TextService).t;
  protected readonly t = moduleTexts(INFO_TEXTS);
  protected readonly maxTopics = MAX_TOPICS;

  protected readonly form = this.builder.group({
    topics: new FormControl<Topic[]>([], { nonNullable: true }),
  });
  /** The topics that somebody else has changed as well, after loading that. */
  private readonly clashes = signal<readonly string[]>([]);
  protected readonly edit = new ModuleEdit<InfoModuleContentDto, InfoForm, 'topics'>({
    key: 'info',
    form: this.form,
    fields: ['topics'],
    read: () => this.api.getInfoModuleContent('response'),
    write: (content, version) => this.api.updateInfoModuleContent(content, version, 'response'),
    empty: { topics: [] },
    valuesOf: ({ topics }) => ({ topics: topics.map(topicOf) }),
    contentOf: ({ topics }) => ({ topics: topics.map(contentOfTopic) }),
    check: (values, property) => this.check(values, property),
    merge: (before, mine, theirs) => {
      const { topics, clashes } = merged(before.topics, mine.topics, theirs.topics);
      this.clashes.set(clashes);
      return { topics };
    },
    stored: () => this.clashes.set([]),
    undone: () => this.clashes.set([]),
  });

  protected readonly topics = computed(() => this.edit.state.values().topics);
  protected readonly isFull = computed(() => this.topics().length >= MAX_TOPICS);
  protected readonly items = computed(() => {
    const property = this.edit.property();
    return this.topics().map((topic, index): ArrangeItem => {
      const isWrong = Object.keys(this.problemsOf(topic, property)).length > 0;
      return {
        key: topic.id,
        name: this.nameOf(topic, index),
        movable: true,
        notes: [
          { text: this.summaryOf(topic) || this.t('ledeOnly') },
          ...incompleteTopics([topic], property).map((code) => ({
            text: this.t('missing', { language: this.appText(LANGUAGE_TEXTS[code]) }),
          })),
          ...(isWrong ? [{ text: this.t('incomplete'), warning: true }] : []),
        ],
        action: this.t('edit'),
      };
    });
  });
  protected readonly clashNames = computed(() =>
    // one that they changed and that was removed here is not in the list
    this.topics()
      .flatMap((topic, index) =>
        this.clashes().includes(topic.id) ? [this.nameOf(topic, index)] : [],
      )
      .join(', '),
  );

  /** The topic in the panel; one that is not in the list yet is new. */
  protected readonly editing = signal<Topic | undefined>(undefined);
  protected readonly isNew = computed(
    () => !this.topics().some(({ id }) => id === this.editing()?.id),
  );
  /** The page around this one knows the menu. */
  private readonly page = viewChild.required(ModulePageComponent);
  protected readonly targets = computed(() =>
    Object.values(InfoModuleTopicDto.LinksEnum).map((key): LinkTarget => {
      const section = this.page().sections()?.get(key);
      return { key, name: section?.name ?? this.t(key), on: section?.on ?? true };
    }),
  );

  protected openNew(): void {
    this.editing.set(newTopic());
  }

  protected open(id: string): void {
    this.editing.set(this.topics().find((topic) => topic.id === id));
  }

  protected take(topic: Topic): void {
    const topics = this.topics();
    this.setTopics(
      this.isNew()
        ? [...topics, topic]
        : topics.map((other) => (other.id === topic.id ? topic : other)),
    );
    this.editing.set(undefined);
  }

  protected remove(): void {
    this.setTopics(this.topics().filter(({ id }) => id !== this.editing()!.id));
    this.editing.set(undefined);
  }

  protected arrange(ids: readonly string[]): void {
    const byId = new Map(this.topics().map((topic) => [topic.id, topic]));
    this.setTopics(ids.map((id) => byId.get(id)!));
  }

  private setTopics(topics: Topic[]): void {
    this.form.controls.topics.setValue(topics);
  }

  private nameOf({ title }: Topic, index: number): string {
    const main = title[this.edit.property().mainLanguage];
    return (main || title.de || title.en).trim() || this.t('topic', { number: index + 1 });
  }

  private summaryOf({ rows, links }: Topic): string {
    const names = links.map((link) => this.targets().find(({ key }) => key === link)?.name ?? link);
    return [
      // without rows there is a lede, or something is missing
      ...(rows.length === 0
        ? []
        : [rows.length === 1 ? this.t('oneRow') : this.t('rowsOf', { count: rows.length })]),
      ...(names.length > 0 ? [`${this.t('links')}: ${names.join(', ')}`] : []),
    ].join(' · ');
  }

  private problemsOf(topic: Topic, property: PropertyDto) {
    return topicProblems(topic, property, this.t('needsContent'), this.appText);
  }

  private check({ topics }: InfoForm, property: PropertyDto): Problems<'topics'> {
    if (topics.length > MAX_TOPICS) {
      return { topics: this.t('tooMany', { count: topics.length, max: MAX_TOPICS }) };
    }
    const wrong = topics.flatMap((topic, index) =>
      Object.keys(this.problemsOf(topic, property)).length > 0 ? [this.nameOf(topic, index)] : [],
    );
    return wrong.length > 0 ? { topics: this.t('topicsWrong', { topics: wrong.join(', ') }) } : {};
  }
}
