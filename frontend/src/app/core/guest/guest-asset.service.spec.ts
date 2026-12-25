import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../environments/environment';
import { DeviceTokenStore } from '../api/device-token.store';
import { provideGuestApi } from '../api/provide-guest-api';
import { GuestAssetService, UNUSED_IMAGE_BYTES } from './guest-asset.service';

/**
 * S-asset — authorized blob delivery (REQ-513): the Authorization header on
 * the asset GET, the object-URL lifecycle (create / revoke on teardown), the
 * per-id memo (one fetch per id) and the 404 → null fallback path. jsdom has
 * no `URL.createObjectURL`; the stub records calls instead.
 */
describe('GuestAssetService', () => {
  const created: string[] = [];
  const revoked: string[] = [];
  let counter = 0;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    environment.devDeviceToken = null;
    created.length = 0;
    revoked.length = 0;
    counter = 0;
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: () => {
        const url = `blob:test-${(counter += 1)}`;
        created.push(url);
        return url;
      },
      revokeObjectURL: (url: string) => revoked.push(url),
    });
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideGuestApi(), provideHttpClientTesting()],
    });
    TestBed.inject(DeviceTokenStore).set('a-device-token');
    // Captured here: the destroy test resets the TestBed, after which the
    // controller could no longer be injected in afterEach.
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('fetches with the device bearer and exposes the object URL as a signal', () => {
    const service = TestBed.inject(GuestAssetService);
    const url = service.url(7);
    expect(url()).toBeNull(); // not yet arrived

    const request = TestBed.inject(HttpTestingController).expectOne('/api/guest/assets/7');
    expect(request.request.headers.get('Authorization')).toBe('Bearer a-device-token');
    request.flush(new Blob(['x'], { type: 'image/png' }));

    expect(url()).toBe('blob:test-1');
  });

  it('memoizes per id — a second read triggers no second fetch', () => {
    const service = TestBed.inject(GuestAssetService);
    service.url(7);
    TestBed.inject(HttpTestingController)
      .expectOne('/api/guest/assets/7')
      .flush(new Blob(['x'], { type: 'image/png' }));

    expect(service.url(7)()).toBe('blob:test-1');
    TestBed.inject(HttpTestingController).expectNone('/api/guest/assets/7');
  });

  it('a 404 resolves to null — components fall back, never a broken image', () => {
    const service = TestBed.inject(GuestAssetService);
    const url = service.url(9);
    TestBed.inject(HttpTestingController)
      .expectOne('/api/guest/assets/9')
      .flush(new Blob(), { status: 404, statusText: 'Not Found' });

    expect(url()).toBeNull();
  });

  it('revokes every object URL on destroy (24/7 kiosk — no slow leak)', () => {
    const service = TestBed.inject(GuestAssetService);
    service.url(7);
    TestBed.inject(HttpTestingController)
      .expectOne('/api/guest/assets/7')
      .flush(new Blob(['x'], { type: 'image/png' }));
    expect(created).toEqual(['blob:test-1']);

    TestBed.resetTestingModule(); // destroys the root injector → DestroyRef teardown

    expect(revoked).toEqual(['blob:test-1']);
  });

  it('clear() revokes and forgets everything — the 401 wipe reaches the bytes', () => {
    const service = TestBed.inject(GuestAssetService);
    service.url(7);
    http.expectOne('/api/guest/assets/7').flush(new Blob(['x'], { type: 'image/png' }));
    expect(created).toEqual(['blob:test-1']);

    service.clear();

    expect(revoked).toEqual(['blob:test-1']);
    // The memo is gone too: a re-paired device must re-fetch id 7 under its
    // NEW token instead of re-serving the revoked device's blob (🟡-2).
    const url = service.url(7);
    expect(url()).toBeNull();
    http.expectOne('/api/guest/assets/7').flush(new Blob(['y'], { type: 'image/png' }));
    expect(url()).toBe('blob:test-2');
  });

  describe('images on loan', () => {
    const answer = (id: number, bytes = 1) => {
      const blob = new Blob(['x'], { type: 'image/png' });
      Object.defineProperty(blob, 'size', { value: bytes });
      http.expectOne(`/api/guest/assets/${id}`).flush(blob);
    };

    it('drops the longest unused beyond the bound, never one that is shown or kept', () => {
      const service = TestBed.inject(GuestAssetService);
      const third = UNUSED_IMAGE_BYTES / 3;
      service.url(1);
      const shown = service.use(2);
      const [a, b, c, d] = [3, 4, 5, 6].map((id) => service.use(id));
      [1, 2].forEach((id) => answer(id, UNUSED_IMAGE_BYTES));
      [3, 4, 5, 6].forEach((id) => answer(id, third));

      [a, b, c].forEach((image) => image!.release());
      expect(revoked).toEqual([]);
      service.use(3).release(); // seen again: now the last to go
      d!.release();

      expect(revoked).toEqual(['blob:test-4']);
      expect(shown.url()).toBe('blob:test-2');
      // the dropped one is asked for again, which the browser's cache answers
      service.use(4);
      answer(4);
    });

    it('stays while one of two still shows it, and releasing twice counts once', () => {
      const service = TestBed.inject(GuestAssetService);
      const one = service.use(7);
      const other = service.use(7);
      answer(7, UNUSED_IMAGE_BYTES + 1);

      one.release();
      one.release();
      expect(other.url()).toBe('blob:test-1');
      other.release();
      expect(revoked).toEqual(['blob:test-1']);
    });

    it('gives up the request nobody waits for any more', () => {
      const service = TestBed.inject(GuestAssetService);
      service.use(7).release();

      expect(http.expectOne('/api/guest/assets/7').cancelled).toBe(true);
    });

    it('asks again for what the box could not send, but not for what it does not have', () => {
      const service = TestBed.inject(GuestAssetService);
      const lost = service.use(7);
      service.use(8);
      http.expectOne('/api/guest/assets/7').error(new ProgressEvent('error'));
      http
        .expectOne('/api/guest/assets/8')
        .flush(new Blob(), { status: 404, statusText: 'Not Found' });

      service.retryFailed();

      answer(7);
      expect(lost.url()).toBe('blob:test-1');
      service.retryFailed();
    });

    it('clear() also stops what is on its way and survives a late release', () => {
      const service = TestBed.inject(GuestAssetService);
      const late = service.use(7);
      const shown = service.use(8);
      const request = http.expectOne('/api/guest/assets/7');
      answer(8);

      service.clear();

      expect(request.cancelled).toBe(true);
      expect(shown.url()).toBeNull();
      const next = service.use(8);
      answer(8);
      late.release();
      shown.release();
      expect(next.url()).toBe('blob:test-2');
    });

    describe('small ones', () => {
      const handedOut: Blob[] = [];
      const small = new Blob(['small']);
      const decode = vi.fn();
      beforeEach(() => {
        handedOut.length = 0;
        const { createObjectURL } = URL;
        URL.createObjectURL = (blob) => {
          handedOut.push(blob as Blob);
          return createObjectURL(blob);
        };
        decode.mockReset().mockResolvedValue({ width: 340, height: 256 });
        vi.stubGlobal('createImageBitmap', decode);
        vi.stubGlobal(
          'OffscreenCanvas',
          class {
            getContext = () => ({ transferFromImageBitmap: () => undefined });
            convertToBlob = () => Promise.resolve(small);
          },
        );
      });

      it('are images of their own beside the full size', async () => {
        const service = TestBed.inject(GuestAssetService);
        const inList = service.use(7, true);
        answer(7);
        await vi.waitFor(() => expect(inList.url()).toBe('blob:test-1'));
        expect(handedOut).toEqual([small]);

        const opened = service.use(7);
        answer(7);
        expect(opened.url()).toBe('blob:test-2');
        expect(handedOut[1]).not.toBe(small);
      });

      it('keep their size when the browser cannot shrink them', async () => {
        decode.mockRejectedValue(new Error('no memory'));
        const image = TestBed.inject(GuestAssetService).use(7, true);
        answer(7);
        await vi.waitFor(() => expect(image.url()).toBe('blob:test-1'));
      });

      it('leave nothing behind when given back meanwhile', async () => {
        const image = TestBed.inject(GuestAssetService).use(7, true);
        answer(7);
        image.release();
        await new Promise((done) => setTimeout(done));
        expect(created).toEqual([]);
      });
    });
  });
});
