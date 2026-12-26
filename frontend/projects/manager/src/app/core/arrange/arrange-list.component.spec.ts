import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TextService } from '../i18n/text.service';
import { provideApp } from '../../testing/box';
import { ArrangeItem, ArrangeListComponent } from './arrange-list.component';

const item = (key: string, movable = true, on = true): ArrangeItem => ({
  key,
  icon: 'phosphorInfo',
  name: key.toUpperCase(),
  on,
  movable,
  notes: [],
});

@Component({
  imports: [ArrangeListComponent],
  template: `<app-arrange-list
    name="list"
    label="Liste"
    [items]="items()"
    (moved)="move($event)"
  />`,
})
class HostComponent {
  readonly items = signal([item('home', false), item('a'), item('b'), item('off', false)]);

  move(keys: string[]): void {
    this.items.update((items) => keys.map((key) => items.find((one) => one.key === key)!));
  }
}

describe('ArrangeListComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let page: HTMLElement;
  const announce = vi.fn(() => Promise.resolve());

  beforeEach(async () => {
    announce.mockClear();
    TestBed.configureTestingModule({
      providers: [...provideApp(), { provide: LiveAnnouncer, useValue: { announce } }],
    });
    TestBed.inject(TextService).choose('de');
    fixture = TestBed.createComponent(HostComponent);
    page = fixture.nativeElement;
    document.body.append(page);
    await fixture.whenStable();
  });

  const names = () => [...page.querySelectorAll('.name')].map((name) => name.textContent);
  const handle = (key: string) => document.getElementById(`list-${key}-handle`)!;

  async function press(key: string, arrow: 'ArrowUp' | 'ArrowDown'): Promise<void> {
    handle(key).dispatchEvent(new KeyboardEvent('keydown', { key: arrow, bubbles: true }));
    await fixture.whenStable();
  }

  it('sorts with the arrow keys, says the new place and keeps the focus on it', async () => {
    await press('a', 'ArrowDown');

    expect(names()).toEqual(['HOME', 'B', 'A', 'OFF']);
    expect(announce).toHaveBeenCalledWith('A: jetzt Platz 3 von 4');
    expect(document.activeElement).toBe(handle('a'));
    expect(handle('a').getAttribute('aria-label')).toBe('A verschieben, Platz 3 von 4');

    await press('a', 'ArrowUp');
    expect(names()).toEqual(['HOME', 'A', 'B', 'OFF']);
  });

  it('moves nothing beyond what stands fixed', async () => {
    await press('a', 'ArrowUp');
    await press('b', 'ArrowDown');

    expect(names()).toEqual(['HOME', 'A', 'B', 'OFF']);
    expect(announce).not.toHaveBeenCalled();
    expect(handle('home')).toBeNull();
  });

  it('moves past what is off, which has no place in the order', async () => {
    fixture.componentInstance.items.set([
      item('home', false),
      item('a'),
      item('x', false, false),
      item('b'),
      item('y', false, false),
    ]);
    await fixture.whenStable();
    expect(handle('b').getAttribute('aria-label')).toBe('B verschieben, Platz 3 von 3');

    await press('b', 'ArrowDown');
    expect(names()).toEqual(['HOME', 'A', 'X', 'B', 'Y']);
    expect(announce).not.toHaveBeenCalled();

    await press('b', 'ArrowUp');
    expect(names()).toEqual(['HOME', 'B', 'A', 'X', 'Y']);
    expect(announce).toHaveBeenCalledExactlyOnceWith('B: jetzt Platz 2 von 3');
    expect(document.activeElement).toBe(handle('b'));
  });
});
