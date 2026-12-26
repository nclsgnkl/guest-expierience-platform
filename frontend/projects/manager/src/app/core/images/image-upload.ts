import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { AssetKind, AssetMetadataDto, Configuration, ManagerAssetsService } from '@gxp/api-client';
import type { Observable } from 'rxjs';

import type { TextKey } from '../i18n/text.service';
import { errorCode, problemOf } from '../session/attempt';

/** What the box takes; it makes every image smaller than this by itself. */
const MOST_BYTES = 10 * 1024 * 1024;
const LONGEST_NAME = 200;
/** As wide as the box keeps an image at most. */
const WIDTH = 2560;

const HEIC_BRANDS = ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'];

type UsableType = 'image/jpeg' | 'image/png';

/** A file that cannot become an image on the box, with what to say about it. */
export class UnusableImage extends Error {
  constructor(readonly text: TextKey) {
    super(text);
  }
}

/** Uploads what somebody picks on the PC or takes with the phone. */
@Injectable({ providedIn: 'root' })
export class ImageUpload {
  private readonly http = inject(HttpClient);
  private readonly configuration = inject(Configuration);

  /** Rejects with `UnusableImage` before anything is sent. */
  async prepare(kind: AssetKind, file: File): Promise<Observable<AssetMetadataDto>> {
    const type = await typeOf(file);
    const image = file.size > MOST_BYTES ? await smaller(file, type) : file;
    return this.serviceFor(type).uploadAsset(kind, image, file.name.slice(0, LONGEST_NAME));
  }

  /** Of its own the generated client calls every image a PNG, the first type in the contract. */
  private serviceFor(type: UsableType): ManagerAssetsService {
    const configuration = new Configuration({ basePath: this.configuration.basePath });
    configuration.selectHeaderContentType = () => type;
    return new ManagerAssetsService(this.http, '', configuration);
  }
}

export function uploadProblem(error: unknown): TextKey {
  if (error instanceof UnusableImage) {
    return error.text;
  }
  switch (error instanceof HttpErrorResponse && errorCode(error)) {
    case 'asset-too-large':
      return 'image.tooLarge';
    case 'content-type-mismatch':
    case 'undecodable-image':
      return 'image.broken';
    default:
      return problemOf(error);
  }
}

/** By its content: phones and messengers give HEIC photos names that end in `.jpg`. */
async function typeOf(file: File): Promise<UsableType> {
  let start: Uint8Array;
  try {
    start = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  } catch {
    throw new UnusableImage('image.unreadable'); // moved, or only in the cloud
  }
  const text = String.fromCharCode(...start);
  if (text.startsWith('\xff\xd8\xff')) {
    return 'image/jpeg';
  }
  if (text.startsWith('\x89PNG')) {
    return 'image/png';
  }
  throw new UnusableImage(
    text.slice(4, 8) === 'ftyp' && HEIC_BRANDS.includes(text.slice(8, 12))
      ? 'image.heic'
      : 'image.wrongType',
  );
}

/** For the photo of a phone that the box would refuse for its size. */
async function smaller(file: File, type: UsableType): Promise<Blob> {
  let image: Blob | undefined;
  if (type === 'image/jpeg') {
    try {
      const bitmap = await createImageBitmap(file, { resizeWidth: WIDTH, resizeQuality: 'high' });
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      // drawn, as handing the bitmap over loses the orientation of the photo in Chromium
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
      bitmap.close();
      image = await canvas.convertToBlob({ type, quality: 0.9 });
    } catch {
      // too much for this device, or no real photo
    }
  }
  if (!image || image.size > MOST_BYTES) {
    throw new UnusableImage('image.tooLarge');
  }
  return image;
}
