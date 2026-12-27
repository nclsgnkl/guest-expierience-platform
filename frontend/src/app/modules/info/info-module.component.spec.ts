import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { InfoModuleComponent } from './info-module.component';
import type { InfoScreen, InfoTopic } from './info.definition';

/** jsdom computes no layout, so only the DOM contract is asserted here. */
const topic = (id: string, title: string, changes: Partial<InfoTopic> = {}): InfoTopic => ({
  id,
  title,
  lede: null,
  rows: [{ label: `${title} label`, value: `${title} value`, style: 'TEXT' }],
  links: [],
  ...changes,
});

const screen = (...topics: InfoTopic[]): InfoScreen => ({
  topics,
  texts: { related: 'Passt dazu' },
});

const CONTENT = screen(
  topic('out', 'Check-out', {
    lede: 'Vor der Abreise',
    rows: [
      { label: 'Bis', value: '11 Uhr', style: 'FACT' },
      { label: 'Schlüssel', value: 'Auf den Tisch', style: 'TEXT' },
    ],
  }),
  topic('bins', 'Müll'),
  topic('car', 'Parken'),
);

describe('InfoModuleComponent', () => {
  beforeEach(() => TestBed.resetTestingModule());

  async function render(content: InfoScreen, params: { topic: string } | null = null) {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(InfoModuleComponent);
    fixture.componentRef.setInput('content', content);
    fixture.componentRef.setInput('params', params);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const all = (selector: string) =>
      [...element.querySelectorAll(selector)].map((node) => node.textContent!.trim());
    const title = () => element.querySelector('h2')!.textContent!.trim();
    const open = async (name: string) => {
      [...element.querySelectorAll('button')]
        .find((button) => button.textContent!.trim() === name)!
        .click();
      await fixture.whenStable();
    };
    const arrive = async (next: InfoScreen) => {
      fixture.componentRef.setInput('content', next);
      await fixture.whenStable();
    };
    return { element, all, title, open, arrive };
  }

  it('lists all topics in their order and opens the first one', async () => {
    const { element, all, title } = await render(CONTENT);

    expect(all('button')).toEqual(['Check-out', 'Müll', 'Parken']);
    expect(all('[aria-current]')).toEqual(['Check-out']);
    expect(title()).toBe('Check-out');
    expect(all('.info-module__lede')).toEqual(['Vor der Abreise']);
    expect(all('dt')).toEqual(['Bis', 'Schlüssel']);
    expect(all('dd')).toEqual(['11 Uhr', 'Auf den Tisch']);
    expect(all('.info-module__value--fact')).toEqual(['11 Uhr']);
    expect(element.querySelector('footer')).toBeNull();
  });

  it('shows the tapped topic, from its top', async () => {
    const { element, all, open, title } = await render(CONTENT);
    const before = element.querySelector('.info-module__body');

    await open('Müll');

    expect(title()).toBe('Müll');
    expect(all('[aria-current]')).toEqual(['Müll']);
    expect(all('.info-module__lede')).toEqual([]);
    expect(element.querySelector('.info-module__body')).not.toBe(before);
  });

  it('keeps the topic when the content arrives reordered and in another language', async () => {
    const { element, open, arrive, title } = await render(CONTENT);
    await open('Müll');
    const before = element.querySelector('.info-module__body');

    await arrive(screen(topic('bins', 'Waste'), topic('out', 'Check-out')));

    expect(title()).toBe('Waste');
    // the same view, so it stays scrolled where it was
    expect(element.querySelector('.info-module__body')).toBe(before);
  });

  it('keeps the topic opened first when another one is put before it', async () => {
    const { arrive, title } = await render(CONTENT);

    await arrive(screen(topic('new', 'Neu'), ...CONTENT.topics));

    expect(title()).toBe('Check-out');
  });

  it('shows the first topic once the chosen one is gone', async () => {
    const { open, arrive, title } = await render(CONTENT);
    await open('Parken');

    await arrive(screen(topic('bins', 'Müll')));

    expect(title()).toBe('Müll');
  });

  it('opens with the topic it is told, or the first when that is gone', async () => {
    expect((await render(CONTENT, { topic: 'car' })).title()).toBe('Parken');

    TestBed.resetTestingModule();
    expect((await render(CONTENT, { topic: 'gone' })).title()).toBe('Check-out');
  });
});
