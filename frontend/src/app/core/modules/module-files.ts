import { DOCUMENT, Injectable, inject } from '@angular/core';
import { Configuration } from '@gxp/api-client';

const FILES_PATH = /^\/api\/guest\/modules\/[^/]+\/files\//;

export interface ModuleFileRequest {
  readonly url: string;
  readonly headers?: Record<string, string>;
}

/**
 * The files of a module on the box, for a library that fetches them by itself. For
 * MapLibre: `address(…, '{z}-{x}-{y}')` as the source's tiles and `request` as
 * `transformRequest`. The module hands `request` on and never looks at what it
 * returns: that carries the device's credential.
 */
@Injectable({ providedIn: 'root' })
export class ModuleFiles {
  private readonly api = inject(Configuration);
  private readonly document = inject(DOCUMENT);

  /**
   * @param key the module's
   * @param version the one its guest view names; the box has no other
   * @param name of one file, or a pattern the library fills in
   */
  address(key: string, version: string, name: string): string {
    const path = `/api/guest/modules/${encodeURIComponent(key)}/files/${encodeURIComponent(version)}/`;
    return this.document.location.origin + path + name;
  }

  /** What to ask for a file with. Any other address stays as it is, without the credential. */
  readonly request = (address: string): ModuleFileRequest => {
    const url = URL.parse(address, this.document.location.href);
    const credential = this.api.lookupCredential('bearerAuth');
    if (
      url === null ||
      url.origin !== this.document.location.origin ||
      !FILES_PATH.test(url.pathname) ||
      credential === undefined
    ) {
      return { url: address };
    }
    return { url: url.href, headers: { Authorization: `Bearer ${credential}` } };
  };
}
