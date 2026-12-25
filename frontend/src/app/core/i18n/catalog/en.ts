import type { TranslationCatalog } from '../translation.model';

/**
 * English catalogue. Typed against the German key set, so a missing or
 * misspelled key is a build error (REQ-111) — never a runtime guess.
 */
export const en: TranslationCatalog = {
  'nav.aria': 'Main navigation',
  'nav.more': 'More',
  'nav.more.aria': 'More sections',
  'section.back': 'Back',
  'section.comingSoon': 'Coming soon.',
  'section.unavailable': 'This section is not available',
  'module.loading': 'Loading …',
  'module.unavailable': 'Not available right now',
  'module.unavailable.hint': 'The content appears by itself as soon as it is available again.',
  'widget.empty': 'Nothing set up yet',
  'widget.settings.aria': '{title}: Settings',
  'widget.open.aria': 'Open {title}',
  'widget.settings.chosen': '{n} selected',
  'widget.settings.done': 'Done',
  'widget.settings.unsaved': 'Not saved',
  'widget.settings.unavailable': 'Settings are not available right now',
  'widgets.more': '{n} more',
  'widgets.more.one': '1 more',
  'statusBar.language.aria': 'Choose language',
  'statusBar.appearance.aria': 'Choose appearance',
  'statusBar.time.aria': 'Current time',
  'appearance.light': 'Light',
  'appearance.dark': 'Dark',
  'appearance.system': 'System default',
  'settings.title': 'Settings',
  'settings.language.title': 'Language',
  'settings.language.hint': 'Language for menus, text and notices on this screen.',
  'settings.appearance.title': 'Appearance',
  'settings.appearance.hint': 'Light or dark appearance, often easier on the eyes at night.',
  'settings.selected.aria': 'Selected',
  'pairing.title': 'Pair this device',
  'pairing.instruction':
    'Confirm this code in the management area to assign this device to a room.',
  'pairing.waiting': 'Waiting for confirmation …',
  'pairing.renewing': 'Requesting a new code …',
  'pairing.offline': 'No connection to the server. Reconnecting automatically.',
  'connection.title': 'No connection',
  'connection.body': 'This display reconnects automatically as soon as the server is reachable.',
  'stale.asOf': 'As of {time}',
  'stale.banner.title': 'This display is out of date',
  'stale.banner.body':
    'There has been no connection to the server for over an hour. Please let your host know.',
  'stale.banner.bodyStandby':
    'There has been no connection to the server for over an hour. Please inform the property manager.',
};
