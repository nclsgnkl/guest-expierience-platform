import { beforeEach, describe, expect, it } from 'vitest';

import { ModulePage } from '../../testing/module-page';
import { textsOf } from '../../testing/panel';

const row = (label: string, value: string) => ({
  label: { de: label, en: `${label} (en)` },
  value: { de: value, en: `${value} (en)` },
});
const PARKING = row('Parken', 'Im Hof');
const WASTE = row('Müll', 'Hinter dem Haus');

describe('InfoComponent', () => {
  let page: ModulePage;

  beforeEach(async () => (page = await ModulePage.create('info')));

  const values = () =>
    [...document.querySelectorAll<HTMLInputElement>('li input')].map(({ value }) => value);

  async function move(place: number, arrow: 'ArrowUp' | 'ArrowDown'): Promise<void> {
    page.field(`${place}-handle`).dispatchEvent(new KeyboardEvent('keydown', { key: arrow }));
    await page.settled();
  }

  it('sorts, removes and adds rows, and leaves an empty one out', async () => {
    await page.show({ rows: [PARKING, WASTE, row('Ruhe', 'Ab 22 Uhr')] });
    await move(0, 'ArrowDown');
    expect(values()).toEqual(['Müll', 'Parken', 'Ruhe']);
    page.field('2-remove').click();
    await page.settled();
    await page.press('Zeile hinzufügen');
    await page.press('Zeile hinzufügen');
    expect(document.activeElement).toBe(page.field('rows.3.label.de'));
    page.type('rows.2.label.de', 'Pool');
    page.type('rows.2.value.de', 'Bis {stay.checkOut|time} Uhr\noffen');
    await page.settled();

    const request = await page.save();
    expect(request.headers.get('If-Match')).toBe('"v1"');
    expect(request.body).toEqual({
      rows: [
        WASTE,
        PARKING,
        { label: { de: 'Pool' }, value: { de: 'Bis {stay.checkOut|time} Uhr offen' } },
      ],
    });
    expect(values()).toEqual(['Müll', 'Parken', 'Pool']);
  });

  it('is unchanged again when what was moved or added goes back', async () => {
    await page.show({ rows: [PARKING, WASTE] });
    await move(0, 'ArrowDown');
    expect(page.state()).toBe('Ungespeicherte Änderungen');
    await move(0, 'ArrowUp');
    await page.press('Zeile hinzufügen');
    page.type('rows.2.label.de', 'Pool');
    page.field('2-remove').click();
    await page.settled();

    expect(page.state()).toBe('');
  });

  it('goes to the first problem as the rows stand, in the language that has it', async () => {
    await page.show({ rows: [PARKING, WASTE] });
    await move(0, 'ArrowDown');
    page.type('rows.0.value.de', '');
    page.type('rows.1.value.de', 'Tonne {stay.name}');
    await page.press('Englisch');
    await page.press('Speichern');

    expect(document.activeElement).toBe(page.field('rows.1.value.de'));
    expect(page.note('rows.1.value.de')).toContain('{stay.name}');
    expect(page.note('rows.0.value.de')).toContain('Hauptsprache');
  });

  it('takes no more than ten', async () => {
    await page.show({ rows: Array.from({ length: 9 }, (_, index) => row(`${index}`, 'x')) });
    await page.press('Zeile hinzufügen');

    const add = [...document.querySelectorAll('button')].find((button) =>
      button.textContent!.includes('Zeile hinzufügen'),
    )!;
    expect(add.disabled).toBe(true);
    expect(textsOf('#info-count')).toEqual([
      'Mehr als 10 Zeilen passen nicht. Entferne erst eine andere.',
    ]);
  });
});
