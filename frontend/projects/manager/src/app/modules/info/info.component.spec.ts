import { beforeEach, describe, expect, it } from 'vitest';

import { section } from '../../testing/guest-screen';
import { ModulePage } from '../../testing/module-page';
import { textsOf } from '../../testing/panel';

const both = (text: string) => ({ de: text, en: `${text} (en)` });
const row = (label: string, value: string, style = 'TEXT') => ({
  label: both(label),
  value: both(value),
  style,
});
const topic = (id: string, title: string, more: object = {}) => ({
  id,
  title: both(title),
  lede: {},
  rows: [row(`${title} Frage`, 'Antwort')],
  links: [] as string[],
  ...more,
});
const PARKING = topic('parking', 'Parken');
const WASTE = topic('waste', 'Müll', { lede: both('Bitte trennen'), links: ['weather'] });

describe('InfoComponent', () => {
  let page: ModulePage;

  beforeEach(async () => (page = await ModulePage.create('info')));

  const titles = () =>
    [...document.querySelectorAll('app-module-page .item [id$=-name]')].map((name) =>
      name.textContent!.trim(),
    );
  const button = (text: string) =>
    [...document.querySelectorAll('button')].find(
      (candidate) => candidate.textContent!.trim() === text,
    )!;
  const box = (key: string) =>
    document.getElementById(`info-topic-link-${key}`) as HTMLInputElement;

  async function edit(id: string): Promise<void> {
    (document.getElementById(`info-list-${id}-action`) as HTMLButtonElement).click();
    await page.settled();
  }

  async function panel(field: string, text: string): Promise<void> {
    const input = document.getElementById(`info-topic-${field}`) as HTMLInputElement;
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  async function arrow(id: string, key: 'ArrowUp' | 'ArrowDown'): Promise<void> {
    document.getElementById(id)!.dispatchEvent(new KeyboardEvent('keydown', { key }));
    await page.settled();
  }

  const invalid = (field: string) =>
    document.getElementById(`info-topic-${field}`)!.getAttribute('aria-invalid');

  it('adds a topic with rows and a link, and sends it with all others', async () => {
    await page.show({ topics: [PARKING] });
    await page.press('Thema hinzufügen');
    await panel('title.de', 'Pool');
    await page.press('Zeile hinzufügen');
    expect(document.activeElement?.id).toBe('info-topic-rows.0.label.de');
    await page.press('Zeile hinzufügen');
    await panel('rows.0.label.de', 'Offen bis');
    await panel('rows.0.value.de', '{stay.checkOut|time}\nUhr');
    await page.settled();
    // the first of the two
    button('Groß').click();
    await page.settled();
    box('transit').click();
    await page.settled();
    await page.press('Übernehmen');
    expect(page.state()).toBe('Ungespeicherte Änderungen');

    const request = await page.save();
    expect(request.headers.get('If-Match')).toBe('"v1"');
    const [first, added] = (request.body as { topics: ReturnType<typeof topic>[] }).topics;
    expect(first).toEqual(PARKING);
    expect(added).toEqual({
      id: expect.stringMatching(/^[a-z0-9-]{1,36}$/),
      title: { de: 'Pool' },
      lede: {},
      // the second row stayed empty
      rows: [
        { label: { de: 'Offen bis' }, value: { de: '{stay.checkOut|time} Uhr' }, style: 'FACT' },
      ],
      links: ['transit'],
    });
    expect(titles()).toEqual(['Parken', 'Pool']);
  });

  it('takes a topic only with a title and something below it', async () => {
    await page.show({ topics: [] });
    await page.press('Thema hinzufügen');
    await page.press('Übernehmen');
    expect([invalid('title.de'), invalid('lede.de')]).toEqual(['true', 'true']);
    expect(document.activeElement?.id).toBe('info-topic-title.de');

    await panel('title.de', 'Pool');
    await page.press('Zeile hinzufügen');
    expect(invalid('lede.de')).toBe('false');
    await panel('rows.0.value.de', 'Bis {stay.name}');
    button('Englisch unvollständig').click();
    await page.settled();
    await page.press('Übernehmen');

    // back to the language that has the problems
    expect(invalid('rows.0.label.de')).toBe('true');
    expect(invalid('rows.0.value.de')).toBe('true');
    expect(titles()).toEqual([]);
  });

  it('sorts topics and their rows', async () => {
    const two = topic('parking', 'Parken', { rows: [row('Wo', 'Hof'), row('Was', 'frei')] });
    await page.show({ topics: [two, WASTE] });
    await arrow('info-list-parking-handle', 'ArrowDown');
    await edit('parking');
    await arrow('info-topic-row-0-handle', 'ArrowDown');
    await page.press('Übernehmen');

    expect((await page.save()).body).toEqual({
      topics: [WASTE, { ...two, rows: [row('Was', 'frei'), row('Wo', 'Hof')] }],
    });
  });

  it('stays unchanged when a topic is opened and applied as it was', async () => {
    await page.show({ topics: [PARKING, WASTE] });
    await edit('waste');
    await page.press('Zeile hinzufügen');
    (document.getElementById('info-topic-row-1-remove') as HTMLButtonElement).click();
    await page.settled();
    await page.press('Übernehmen');

    expect(page.state()).toBe('');
  });

  it('deletes a topic after asking', async () => {
    await page.show({ topics: [PARKING, WASTE] });
    await edit('parking');
    await page.press('Thema löschen');
    expect(page.question()).toBe('„Parken“ löschen?');
    await page.press('Löschen');

    expect((await page.save()).body).toEqual({ topics: [WASTE] });
  });

  it('names the sections as the menu does, and takes no more than three', async () => {
    await page.open(
      [{ menuItemKey: 'transit', enabled: false }],
      [section('wlan', 'Internet', 2), section('transit', 'Bus', 3)],
    );
    page.box.answer(await page.box.request('GET', page.url), { topics: [PARKING] });
    await page.settled();
    await page.press('Thema hinzufügen');

    expect(textsOf('fieldset label')).toEqual([
      'Internet',
      'Umgebung',
      'Bus (nicht im Menü)',
      'Wetter',
    ]);
    for (const key of ['wlan', 'transit', 'weather']) {
      box(key).click();
      await page.settled();
    }
    expect(box('surroundings').disabled).toBe(true);
    expect(box('wlan').disabled).toBe(false);
  });

  it('takes no more than twenty topics and ten rows', async () => {
    const rows = Array.from({ length: 10 }, (_, index) => row(`${index}`, 'x'));
    await page.show({
      topics: Array.from({ length: 20 }, (_, index) => topic(`t${index}`, `${index}`, { rows })),
    });
    expect(button('Thema hinzufügen').disabled).toBe(true);
    await edit('t0');
    expect(button('Zeile hinzufügen').disabled).toBe(true);
  });

  it('names the topics the box would refuse instead of saving', async () => {
    // as after another language became the main one
    await page.show({ topics: [PARKING, topic('pool', 'Pool', { title: { en: 'Pool' } })] });
    await arrow('info-list-pool-handle', 'ArrowUp');
    await page.press('Speichern');

    expect(page.box.open(page.url)).toBe(0);
    expect(page.text('.problem')).toContain('Hier stimmt noch etwas nicht: Pool.');
    expect(document.activeElement?.id).toBe('info-topics');
  });

  it('keeps what was entered when somebody else saved meanwhile', async () => {
    await page.show({ topics: [PARKING, WASTE] });
    await arrow('info-list-waste-handle', 'ArrowUp');
    await edit('parking');
    await panel('title.de', 'Parkplatz');
    await page.settled();
    await page.press('Übernehmen');
    await page.press('Speichern');
    page.box.refuse(await page.box.request('PUT', page.url), 412);
    await page.settled();

    await page.press('Neuen Stand laden');
    const theirs = [
      topic('parking', 'Garage'),
      topic('waste', 'Müll', { lede: both('Anders'), links: [] }),
      topic('pool', 'Pool'),
    ];
    page.box.answer(await page.box.request('GET', page.url), { topics: theirs }, { ETag: '"v2"' });
    await page.settled();

    expect(titles()).toEqual(['Müll', 'Parkplatz', 'Pool']);
    expect(page.text('.notice--warning')).toContain('geändert: Parkplatz.');
    const request = await page.save('"v3"');
    expect(request.headers.get('If-Match')).toBe('"v2"');
    expect((request.body as { topics: unknown[] }).topics[0]).toEqual(theirs[1]);
  });

  it('warns when a topic deleted here was changed by somebody else', async () => {
    await page.show({ topics: [PARKING, WASTE] });
    await edit('parking');
    await page.press('Thema löschen');
    await page.press('Löschen');
    await page.press('Speichern');
    page.box.refuse(await page.box.request('PUT', page.url), 412);
    await page.settled();

    await page.press('Neuen Stand laden');
    const theirs = [topic('parking', 'Garage'), WASTE];
    page.box.answer(await page.box.request('GET', page.url), { topics: theirs }, { ETag: '"v2"' });
    await page.settled();

    expect(titles()).toEqual(['Müll']);
    expect(page.text('.notice--warning')).toContain('geändert: Garage.');
  });

  it('heads a topic without a title in the main language with the one it has', async () => {
    await page.show({ topics: [topic('pool', 'Pool', { title: { en: 'Pool' } })] });
    await edit('pool');
    await page.press('Thema löschen');

    expect(page.question()).toBe('„Pool“ löschen?');
  });
});
