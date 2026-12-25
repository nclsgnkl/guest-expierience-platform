import type { Texts } from './text.service';

export const en: Texts = {
  'app.name': 'Administration',

  'nav.label': 'Main navigation',
  'nav.overview': 'Overview',
  'nav.more': 'More',

  'house.room': '1 room',
  'house.rooms': '{count} rooms',

  'account.label': 'Account of {user}',
  'account.language': 'Language',
  'account.password': 'Change password',
  'account.certificate': 'Stop the browser warning',
  'account.logout': 'Log out {user}',

  'login.title': 'Log in',
  'login.user': 'User',
  'login.password': 'Password',
  'login.submit': 'Log in',
  'login.wrong': 'User or password is not correct.',
  'login.secondFactor': 'You cannot log in here from outside the house.',
  'login.forgotten': 'Forgotten your password?',
  'login.forgottenHelp':
    'Whoever has access to the box itself can set a new one there with a command. It is in the instructions of the box under “Forgotten password”.',
  'login.certificate': 'Does the browser warn about this page?',

  'again.title': 'Log in again',
  'again.idle': 'You were not active for {minutes} minutes.',
  'again.ended': 'Your session has ended.',
  'again.changed': 'Your password is changed. Log in with the new one.',
  'again.kept': 'The page stays open, with everything you entered.',
  'again.keptAndSaved': 'What you entered is still here and will be saved afterwards.',
  'again.otherUser': 'If somebody else logs in, what was entered on this page is lost.',
  'again.submitAndSave': 'Log in and save',

  'warning.minutes': 'You will be logged out in {minutes} minutes.',
  'warning.minute': 'You will be logged out in one minute.',
  'warning.stay': 'Stay logged in',

  'password.title': 'Change password',
  'password.current': 'Current password',
  'password.next': 'New password',
  'password.rule': 'At least 8 characters',
  'password.repeat': 'Repeat the new password',
  'password.submit': 'Change password',
  'password.cancel': 'Cancel',
  'password.wrong': 'The current password is not correct.',
  'password.short': 'The new password needs at least 8 characters.',
  'password.differs': 'The two new passwords differ.',
  'password.done':
    'Your password is changed. Other devices that were logged in with your account are logged out.',
  'password.close': 'Close',

  'problem.tooMany': 'Too many failed attempts.',
  'problem.wait': 'Possible again in {time}',
  'problem.offline': 'The box cannot be reached. Check that you are in the WiFi of the property.',
  'problem.unexpected': 'That did not work. Try again.',

  'overview.loading': 'Loading …',
  'overview.retry': 'Try again',
  'overview.asOf': 'As of {time}',
  'overview.reload': 'Refresh',
  'overview.silent': 'The screen in {room} has not reported since {time}. Check power and WiFi.',
  'overview.silentNamed':
    'The screen “{device}” in {room} has not reported since {time}. Check power and WiFi.',
  'overview.today': 'Today',
  'overview.nobodyToday': 'Nobody arrives or leaves today.',
  'overview.arrival': 'Arrival',
  'overview.departure': 'Departure',
  'overview.rooms': 'Rooms',
  'overview.noRooms': 'There is no room yet.',
  'overview.screenOn': 'Screen on',
  'overview.screenSilent': 'Not reachable',
  'overview.screenNone': 'No screen',
  'overview.vacant': 'Vacant',
  'overview.until': 'until {time}',
  'overview.leavesToday': 'Leaves {time}',
  'overview.noDeparture': 'without departure',
  'overview.nothingPlanned': 'no stay planned',
  'overview.next': 'Next: {guest} from {time}',
  'overview.nextVacant': 'Next: vacant',
  'overview.todayAt': 'today, {time}',

  'certificate.title': 'Stop the browser warning',
  'certificate.why':
    'The box encrypts the connection with a certificate of its own, which your device does not know yet. That is why the browser warns before it opens this page. Install the certificate once per device and it stops.',
  'certificate.download': 'Download certificate',
  'certificate.windows': 'Windows',
  'certificate.windows1': 'Open the downloaded file and choose “Install Certificate”.',
  'certificate.windows2': 'Choose “Current User” and “Next”.',
  'certificate.windows3':
    'Choose “Place all certificates in the following store”, then “Browse” and “Trusted Root Certification Authorities”.',
  'certificate.windows4': 'Finish and answer the question with “Yes”.',
  'certificate.mac': 'Mac with Chrome, Edge or Firefox',
  'certificate.mac1': 'Open the downloaded file. Keychain Access takes it in.',
  'certificate.mac2': 'Double-click “GXP Instance CA” there.',
  'certificate.mac3': 'Under “Trust” choose “Always Trust” and confirm with your password.',
  'certificate.android': 'Android',
  'certificate.android1': 'Open the settings and search them for “CA certificate”.',
  'certificate.android2':
    'Tap “CA certificate” and confirm the notice with “Install anyway”. Android warns here about every certificate.',
  'certificate.android3': 'Choose the downloaded file.',
  'certificate.apple': 'iPhone, iPad and Safari on the Mac',
  'certificate.apple1':
    'The warning stays here for now: Apple refuses certificates that are valid for as long as the one of the box. Go on confirming it while you are in the WiFi of the property.',
  'certificate.after':
    'Then close the browser completely and open the page again, at the address that was set when the box was set up. At any other address it goes on warning.',
  'certificate.toLogin': 'To the login',
  'certificate.toOverview': 'To the overview',
};
