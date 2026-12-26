import { Component, TemplateRef, inject, signal, viewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideBox } from '../../testing/box';
import { KeptFocus } from './kept-focus';

@Component({
  template: `
    <ul>
      @for (name of names(); track name) {
        <li>
          <button type="button" [id]="name" [disabled]="busy()">{{ name }}</button>
        </li>
      }
    </ul>
    <ng-template #question>
      @if (asked()) {
        <p id="answer">Done</p>
      } @else {
        <button type="button" id="yes">Yes</button>
      }
    </ng-template>
  `,
})
class PageComponent {
  readonly names = signal(['one', 'two']);
  readonly busy = signal(false);
  readonly asked = signal(false);
  private readonly question = viewChild.required<TemplateRef<unknown>>('question');
  private readonly dialogs = inject(MatDialog);

  constructor() {
    inject(KeptFocus);
  }

  ask(): MatDialogRef<unknown> {
    return this.dialogs.open(this.question());
  }
}

describe('KeptFocus', () => {
  let fixture: ComponentFixture<PageComponent>;
  let page: PageComponent;
  const control = (id: string) => document.getElementById(id)!;
  const focused = () => document.activeElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: provideBox() });
    fixture = TestBed.createComponent(PageComponent);
    document.body.append(fixture.nativeElement);
    page = fixture.componentInstance;
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    await fixture.whenStable();
  });

  it('goes to what surrounded a control that is gone', async () => {
    control('one').focus();

    page.names.set(['two']);
    await fixture.whenStable();

    const list = fixture.nativeElement.querySelector('ul');
    expect(focused()).toBe(list);
    control('two').focus();
    expect(list.hasAttribute('tabindex')).toBe(false);
  });

  it('goes back to a control that was switched off for a moment', async () => {
    control('two').focus();
    page.busy.set(true);
    await fixture.whenStable();
    control('two').blur(); // as browsers do

    page.busy.set(false);
    await fixture.whenStable();

    expect(focused()).toBe(control('two'));
  });

  it('leaves whoever pointed somewhere else alone', async () => {
    control('one').focus();
    document.dispatchEvent(new Event('pointerdown'));

    page.names.set(['two']);
    await fixture.whenStable();

    expect(focused()).toBe(document.body);
  });

  it('stays in a dialog, and returns to the page after it even when its control is gone', async () => {
    control('one').focus();
    const dialog = page.ask();
    await fixture.whenStable();
    control('yes').focus();

    page.asked.set(true);
    await fixture.whenStable();
    expect(focused()?.contains(control('answer'))).toBe(true);
    expect(focused()?.closest('.cdk-overlay-pane')).not.toBeNull();

    page.names.set(['two']);
    await fixture.whenStable();
    dialog.close();
    await vi.waitFor(() => expect(focused()).toBe(fixture.nativeElement.querySelector('ul')));
  });
});
