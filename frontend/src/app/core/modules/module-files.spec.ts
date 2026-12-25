import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { environment } from '../../../environments/environment';
import { DeviceTokenStore } from '../api/device-token.store';
import { provideGuestApi } from '../api/provide-guest-api';
import { ModuleFiles } from './module-files';

describe('ModuleFiles', () => {
  let files: ModuleFiles;

  beforeEach(() => {
    localStorage.clear();
    environment.devDeviceToken = null;
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideGuestApi()],
    });
    TestBed.inject(DeviceTokenStore).set('a-device-token');
    files = TestBed.inject(ModuleFiles);
  });

  afterEach(() => localStorage.clear());

  it('names a file and authorizes the request for it, the token staying out of the address', () => {
    const pattern = files.address('places', 'v1', '{z}-{x}-{y}');
    expect(pattern).toBe(`${location.origin}/api/guest/modules/places/files/v1/{z}-{x}-{y}`);

    const address = pattern.replace('{z}-{x}-{y}', '14-1-2');
    expect(files.request(address)).toEqual({
      url: address,
      headers: { Authorization: 'Bearer a-device-token' },
    });
  });

  it('keeps a key and a version from leading elsewhere', () => {
    expect(new URL(files.address('../../x', 'a/b?c', 'n')).pathname).toBe(
      '/api/guest/modules/..%2F..%2Fx/files/a%2Fb%3Fc/n',
    );
  });

  it.each([
    'https://tiles.example.org/api/guest/modules/places/files/v1/1-1-1',
    '//tiles.example.org/api/guest/modules/places/files/v1/1-1-1',
    `${location.origin}@tiles.example.org/api/guest/modules/places/files/v1/1-1-1`,
    `${location.protocol}//${location.hostname}:1/api/guest/modules/places/files/v1/1-1-1`,
    '/api/guest/content',
    '/api/guest/modules/places/files/../../../content',
    '/api/guest/modules/places/files/%2e%2e/%2e%2e/data',
    'blob:x',
    'http://',
  ])('gives the token to no other address: %s', (address) => {
    expect(files.request(address)).toEqual({ url: address });
  });

  it('reads the token when asked: an unpaired device sends none', () => {
    const address = files.address('places', 'v1', '1-1-1');
    TestBed.inject(DeviceTokenStore).clear();

    expect(files.request(address)).toEqual({ url: address });
  });
});
