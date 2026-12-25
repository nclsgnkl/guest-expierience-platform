import { Component, DOCUMENT, effect, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';

import { TextService } from './core/i18n/text.service';
import { ShellComponent } from './shell/shell.component';

@Component({
  selector: 'app-root',
  imports: [ShellComponent],
  template: '<app-shell />',
})
export class App {
  constructor() {
    const texts = inject(TextService);
    const document = inject(DOCUMENT);
    const title = inject(Title);
    effect(() => {
      document.documentElement.lang = texts.language();
      title.setTitle(texts.t('app.name'));
    });
  }
}
