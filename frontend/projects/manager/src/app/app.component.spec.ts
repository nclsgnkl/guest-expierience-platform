import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatMenuHarness } from '@angular/material/menu/testing';
import { Router, provideRouter } from '@angular/router';
import { provideIcons } from '@ng-icons/core';
import {
  phosphorCheck,
  phosphorHouse,
  phosphorList,
  phosphorUser,
} from '@ng-icons/phosphor-icons/regular';
import { beforeEach, describe, expect, it } from 'vitest';

import { App } from './app.component';
import { routes } from './app.routes';

describe('App', () => {
  let fixture: ComponentFixture<App>;
  let page: HTMLElement;

  beforeEach(() => {
    localStorage.setItem('gxp.manager.language', 'de');
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter(routes),
        provideIcons({ phosphorCheck, phosphorHouse, phosphorList, phosphorUser }),
      ],
    });
    fixture = TestBed.createComponent(App);
    page = fixture.nativeElement;
  });

  async function open(address: string): Promise<void> {
    await TestBed.inject(Router).navigateByUrl(address);
    await fixture.whenStable();
  }

  it('shows the page and marks its entry as the current one', async () => {
    await open('/');

    expect(page.querySelector('h1')?.textContent).toBe('Übersicht');
    expect(page.querySelector('nav [aria-current="page"]')?.textContent?.trim()).toBe('Übersicht');
  });

  it('opens the start page at an address it does not know', async () => {
    await open('/gone');

    expect(TestBed.inject(Router).url).toBe('/');
    expect(page.querySelector('h1')).not.toBeNull();
  });

  it('switches all texts, the title and the language of the document', async () => {
    await open('/');

    const menu = await TestbedHarnessEnvironment.loader(fixture).getHarness(MatMenuHarness);
    await menu.clickItem({ text: 'English' });
    await fixture.whenStable();

    expect(page.querySelector('h1')?.textContent).toBe('Overview');
    expect(document.title).toBe('Administration');
    expect(document.documentElement.lang).toBe('en');
  });
});
