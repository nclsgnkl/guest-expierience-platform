/**
 * What the editor of a module may use of this app, besides its own folder, its own part of
 * `@gxp/api-client` and libraries. It never imports anything else, and the app names no module:
 * only `modules/index.ts` does.
 */
export type { ModuleEditor } from './module-editor';
export { ModuleEdit, type ModuleEditOptions } from './module-edit';
export { ModulePageComponent } from './module-page.component';
export { moduleTexts, type ModuleTexts } from './module-texts';

export { coordinatesOf, type Coordinates } from './coordinates';
export { LoadProgress } from './load-progress';
export { LoadStateComponent } from './load-state.component';
export { ModuleSearch, SearchProblem } from './module-search';
export { ModuleSearchComponent } from './module-search.component';

export type { LanguageCode, PropertyDto } from '@gxp/api-client';
export { TextService } from '../i18n/text.service';
export { LOCALES, type Language } from '../i18n/language';
export { errorCode, problemOf } from '../session/attempt';
export { FormState, detailsOf, type Problems } from '../page/form-state';
export { PanelComponent } from '../page/panel.component';
export { confirmed } from '../page/confirm.component';
export type { Day } from '../time/days';
export { HOUSE_DATES } from '../time/house-date-adapter';
export {
  ArrangeListComponent,
  type ArrangeItem,
  type ArrangeNote,
} from '../arrange/arrange-list.component';
export { GuestTextFieldComponent } from '../guest-texts/guest-text-field.component';
export { LanguageSwitchComponent } from '../guest-texts/language-switch.component';
export { LANGUAGE_TEXTS } from '../house/start-choices';
export { PLACEHOLDERS } from '../guest-texts/placeholders';
export {
  TEXT_LANGUAGES,
  incompleteLanguages,
  localized,
  textProblems,
  written,
  type LocalizedText,
} from '../guest-texts/localized';
export { pickImage } from '../images/image-picker.component';
export { ThumbnailDirective } from '../images/thumbnail.directive';
