import type {
  AuditEntryDto,
  PropertyDto,
  RoomDto,
  StayDto,
  UpdateSettingsRequest,
} from '@gxp/api-client';

import type { Language } from '../core/i18n/language';
import type { TextKey, TextService } from '../core/i18n/text.service';
import type { ModuleEditor } from '../core/modules/module-editor';

type Texts = Readonly<Record<string, TextKey>>;

/** What happened, by what the box calls the thing and the action. */
export const ACTION_TEXTS: Readonly<Record<string, Texts>> = {
  user: {
    'login-success': 'log.loggedIn',
    'login-failure': 'log.loginFailed',
    'user-create': 'log.userCreated',
    'user-deactivate': 'log.userDeactivated',
    'user-reactivate': 'log.userReactivated',
    'password-reset': 'log.passwordReset',
    'password-change': 'log.passwordChanged',
    'second-factor-reset': 'log.factorReset',
    'second-factor-enroll': 'log.factorEnrolled',
    'second-factor-confirm': 'log.factorConfirmed',
    'second-factor-disable': 'log.factorDisabled',
    'recovery-codes-regenerate': 'log.codesRenewed',
    'factory-reset': 'log.factoryReset',
  },
  property: { update: 'log.propertyChanged' },
  room: {
    create: 'log.roomCreated',
    update: 'log.roomChanged',
    delete: 'log.roomDeleted',
    confirm: 'log.screenPaired',
  },
  stay: { create: 'log.stayCreated', update: 'log.stayChanged', delete: 'log.stayDeleted' },
  asset: { create: 'log.imageUploaded', delete: 'log.imageDeleted' },
  device: { rename: 'log.screenRenamed', revoke: 'log.screenRevoked' },
  'menu-config': { replace: 'log.menuChanged' },
  'action-cards': { replace: 'log.cardsChanged' },
  widgets: { replace: 'log.widgetsChanged' },
  'module-content': { replace: 'log.sectionChanged' },
  update: { 'update-check': 'log.updateChecked', 'update-apply': 'log.updateRequested' },
  'update-settings': { update: 'log.updateSettingsChanged' },
};

/** The same of a single room, whose id the entry has in place of `property`. */
const OF_A_ROOM: Texts = {
  'menu-config': 'log.menuOfRoomChanged',
  'action-cards': 'log.cardsOfRoomChanged',
  widgets: 'log.widgetsOfRoomChanged',
};
const WHOLE_HOUSE = 'property';

/** Every field that the box compares; without a text for a new one this doesn't compile. */
export const FIELD_TEXTS: Readonly<Record<string, Texts>> = {
  property: {
    name: 'room.name',
    mainLanguage: 'property.mainLanguage',
    timezone: 'property.timezone',
    brandPrimary: 'greeting.primary',
    brandPrimaryDeep: 'greeting.primaryDeep',
    brandSecondary: 'greeting.secondary',
    defaultAppearance: 'start.appearance',
    logoAssetId: 'image.logo',
    artworkAssetId: 'image.artwork',
    defaultCheckInTime: 'log.arrivalTime',
    defaultCheckOutTime: 'log.departureTime',
    languages: 'log.languages',
    appearances: 'property.appearances',
    heroSubtitle: 'greeting.heroSubtitle',
    headline: 'greeting.headline',
    paragraph: 'log.paragraph',
    standbyHeadline: 'greeting.standbyHeadlineLong',
    standbyMessage: 'greeting.standbyMessageLong',
  } satisfies Record<keyof PropertyDto, TextKey>,
  room: {
    code: 'room.code',
    displayName: 'room.name',
    artworkAssetId: 'deviation.artwork',
    defaultLanguage: 'start.language',
    defaultAppearance: 'start.appearance',
  } satisfies Record<Exclude<keyof RoomDto, 'id'>, TextKey>,
  stay: {
    roomId: 'stays.room',
    displayName: 'stay.guest',
    checkIn: 'overview.arrival',
    checkOut: 'overview.departure',
    language: 'start.language',
    appearance: 'start.appearance',
    status: 'stays.state',
  } satisfies Record<Exclude<keyof StayDto, 'id'>, TextKey>,
  'update-settings': {
    autoUpdateEnabled: 'log.updateAutomatic',
    applyAt: 'log.updateTime',
  } satisfies Record<keyof UpdateSettingsRequest, TextKey>,
};

/** What an entry can be about, by its id, as it is called now. */
export type Names = Readonly<
  Record<'room' | 'stay' | 'asset' | 'device', ReadonlyMap<string, string>>
>;

export interface LogLine {
  readonly id: number;
  readonly at: Date;
  readonly what: string;
  /** What exactly changed, or where a login came from. */
  readonly details: string;
  readonly who: string;
}

/** An entry in words. What this app does not know is said to be so, with the name the box has for it. */
export function lineOf(
  entry: AuditEntryDto,
  names: Names,
  editors: readonly ModuleEditor[],
  { t, language }: { t: TextService['t']; language: Language },
): LogLine {
  const { id, occurredAt, entity, action, actor, address } = entry;
  const text = own(own(ACTION_TEXTS, entity), action);
  return {
    id,
    at: new Date(occurredAt),
    what: text ? about(entry, text, names, editors, { t, language }) : t('log.other'),
    details: text
      ? detailsOf(entry, editors, { t, language })
      : t('log.otherNamed', { name: `${entity} ${action}` }),
    who: actor ?? t(address === 'console' ? 'log.onTheBox' : 'log.nobody'),
  };
}

type Words = { t: TextService['t']; language: Language };

/** What happened to what. */
function about(
  { entity, entityId, action, actor }: AuditEntryDto,
  text: TextKey,
  names: Names,
  editors: readonly ModuleEditor[],
  { t, language }: Words,
): string {
  const named = (what: TextKey, name: string | undefined) =>
    name === undefined ? t('log.gone', { what: t(what) }) : t('log.of', { what: t(what), name });
  // the entry has only its id, and nothing has that any more
  if (entityId == null || action === 'delete' || entity === 'property') {
    return t(text);
  }
  if (entity === 'update-settings') {
    return t(text);
  }
  if (entity === 'update') {
    return named(text, entityId); // the version
  }
  if (entity === 'user') {
    return entityId === actor ? t(text) : named(text, entityId);
  }
  if (entity === 'module-content') {
    return named(text, editors.find(({ key }) => key === entityId)?.name[language] ?? entityId);
  }
  const ofRoom = own(OF_A_ROOM, entity);
  if (ofRoom) {
    return entityId === WHOLE_HOUSE ? t(text) : named(ofRoom, names.room.get(entityId));
  }
  return named(text, names[entity as keyof Names].get(entityId));
}

function detailsOf(
  { entity, entityId, fields, action, address, viaProxy }: AuditEntryDto,
  editors: readonly ModuleEditor[],
  { t, language }: Words,
): string {
  if (action === 'login-success' || action === 'login-failure') {
    return t(viaProxy ? 'log.addressOutside' : 'log.address', { address });
  }
  const contents = editors.find(({ key }) => key === entityId)?.contents;
  return fields
    .map((field) => {
      if (entity === 'module-content') {
        return own(contents, field)?.[language];
      }
      const text = own(FIELD_TEXTS[entity], field);
      return text && t(text);
    })
    .map((text, index) => text ?? t('log.otherField', { name: fields[index]! }))
    .join(', ');
}

/** The names come from the box, so `constructor` must not find anything either. */
function own<T>(texts: Readonly<Record<string, T>> | undefined, name: string): T | undefined {
  return texts && Object.hasOwn(texts, name) ? texts[name] : undefined;
}
