import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TextService } from './text.service';

describe('TextService', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  function start(...browser: string[]): TextService {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(browser);
    TestBed.resetTestingModule();
    return TestBed.inject(TextService);
  }

  it('starts in the first language of the browser that it has', () => {
    expect(start('fr-FR', 'en-GB', 'de').language()).toBe('en');
  });

  it('starts in German when it has none of them', () => {
    expect(start('fr-FR').language()).toBe('de');
  });

  it('keeps the chosen language after a reload', () => {
    start('de').choose('en');

    const reloaded = start('de');

    expect(reloaded.language()).toBe('en');
    expect(reloaded.t('nav.overview')).toBe('Overview');
  });

  it('ignores a stored language it does not know', () => {
    localStorage.setItem('gxp.manager.language', 'xx');

    expect(start('de').language()).toBe('de');
  });
});
