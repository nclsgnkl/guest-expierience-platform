import { RouterTestingHarness } from '@angular/router/testing';

import type { Box } from './box';

/** For specs: an editor as somebody uses it. Its inputs have the id `{name}-{field}`. */
export class Panel {
  constructor(
    private readonly harness: RouterTestingHarness,
    private readonly box: Box,
    private readonly name: string,
  ) {}

  settled(): Promise<void> {
    return this.box.settled(this.harness.fixture);
  }

  field(name: string): HTMLInputElement {
    return document.getElementById(`${this.name}-${name}`) as HTMLInputElement;
  }

  type(name: string, text: string): void {
    const input = this.field(name);
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  async choose(name: string, option: string): Promise<void> {
    const select = document.querySelector<HTMLSelectElement>(`#${this.name}-${name}`)!;
    select.selectedIndex = this.options(name).indexOf(option);
    select.dispatchEvent(new Event('change'));
    await this.settled();
  }

  options(name: string): string[] {
    return [...document.querySelectorAll(`#${this.name}-${name} option`)].map((option) =>
      option.textContent!.trim(),
    );
  }

  /** The one in front, where a question has the same button as the panel. */
  async press(text: string): Promise<void> {
    [...document.querySelectorAll('button')]
      .filter((button) => button.textContent!.trim() === text)
      .at(-1)!
      .click();
    await this.settled();
  }

  question(): string | undefined {
    return document.querySelector('app-confirm h2')?.textContent?.trim();
  }

  problems(): Record<string, string> {
    return Object.fromEntries(
      [...document.querySelectorAll('.panel [aria-invalid=true]')].map((input) => [
        input.id.replace(`${this.name}-`, ''),
        document.getElementById(input.getAttribute('aria-describedby')!)!.textContent!.trim(),
      ]),
    );
  }

  alert(): string | undefined {
    return document.querySelector('.panel [role=alert]')?.textContent?.trim();
  }
}

export function textsOf(selector: string): string[] {
  return [...document.querySelectorAll(selector)].map((element) =>
    element.textContent!.replace(/\s+/g, ' ').trim(),
  );
}
