import qrcode from 'qrcode-generator';

/** The margin scanners need around the symbol, in modules. */
const QUIET_ZONE = 4;

export interface QrSymbol {
  /** Edge length in modules, quiet zone included. */
  readonly size: number;
  /** SVG path of the dark modules. */
  readonly path: string;
}

export function qrSymbol(text: string): QrSymbol {
  const qr = qrcode(0, 'M');
  // The library keeps one byte per character (umlauts would be mangled), so it
  // is handed the UTF-8 bytes as characters.
  qr.addData(String.fromCharCode(...new TextEncoder().encode(text)), 'Byte');
  qr.make();

  const modules = qr.getModuleCount();
  let path = '';
  for (let y = 0; y < modules; y++) {
    for (let x = 0; x < modules; x++) {
      if (qr.isDark(y, x)) {
        path += `M${x + QUIET_ZONE} ${y + QUIET_ZONE}h1v1h-1z`;
      }
    }
  }
  return { size: modules + 2 * QUIET_ZONE, path };
}
