import { DOCUMENT, Injectable, inject } from '@angular/core';

/**
 * The worker script of MapLibre, which asks for it again with every map. Kept until
 * the app ends: a map opened while the box cannot be reached still finds it.
 */
@Injectable({ providedIn: 'root' })
export class MapWorker {
  private readonly document = inject(DOCUMENT);
  private script: Promise<string> | null = null;

  /**
   * Its address, or an error without it: then the library would show pins on an empty
   * map and never recover. The next call tries again.
   *
   * @param version of the library, so that the browser never pairs it with another worker
   */
  address(version: string): Promise<string> {
    this.script ??= this.load(version).catch((error: unknown) => {
      this.script = null;
      throw error;
    });
    return this.script;
  }

  private async load(version: string): Promise<string> {
    const address = new URL(`maplibre-gl-worker.mjs?v=${version}`, this.document.baseURI).href;
    const answer = await fetch(address);
    if (!answer.ok) {
      throw new Error('no worker');
    }
    return URL.createObjectURL(new Blob([await answer.text()], { type: 'text/javascript' }));
  }
}
