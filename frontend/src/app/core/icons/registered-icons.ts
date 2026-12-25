import {
  phosphorArrowLeft,
  phosphorArrowRight,
  phosphorBalloon,
  phosphorBasket,
  phosphorBoat,
  phosphorBus,
  phosphorCableCar,
  phosphorCar,
  phosphorCaretDown,
  phosphorCaretRight,
  phosphorCastleTurret,
  phosphorCheck,
  phosphorCheckSquare,
  phosphorCircle,
  phosphorCircleDashed,
  phosphorClock,
  phosphorCloudSlash,
  phosphorCloudSun,
  phosphorCoffee,
  phosphorDotsThree,
  phosphorFileText,
  phosphorFirstAid,
  phosphorForkKnife,
  phosphorGearSix,
  phosphorGlobe,
  phosphorHandshake,
  phosphorHeart,
  phosphorHouse,
  phosphorInfo,
  phosphorKey,
  phosphorLightbulbFilament,
  phosphorMapPin,
  phosphorMartini,
  phosphorMaskHappy,
  phosphorMoon,
  phosphorPercent,
  phosphorPersonSimpleHike,
  phosphorPersonSimpleSki,
  phosphorPersonSimpleSwim,
  phosphorPhone,
  phosphorQuotes,
  phosphorRadioButton,
  phosphorRecycle,
  phosphorShoppingBag,
  phosphorSquare,
  phosphorSquaresFour,
  phosphorSubway,
  phosphorSun,
  phosphorTrain,
  phosphorTram,
  phosphorWarning,
  phosphorWifiHigh,
  phosphorWifiSlash,
  phosphorX,
} from '@ng-icons/phosphor-icons/regular';
// Bold is the tick of a chosen tile, which is small. Two glyphs are rendered in the
// `fill` weight, every other one is `regular`: the heading sparkle, which the
// reference render shows solid and gradient-filled (docs/design/screens/home.md ->
// Heading block), and the heart of a recommendation.
import { phosphorCheckBold } from '@ng-icons/phosphor-icons/bold';
import { phosphorHeartFill, phosphorSparkleFill } from '@ng-icons/phosphor-icons/fill';

/**
 * Every Phosphor glyph the bundle ships (offline principle: nothing is ever
 * fetched). One registry, two consumers:
 *
 *   - `app.config.ts` hands it to `provideIcons()` so `NgIcon` can resolve
 *     each name;
 *   - `guest-content.mapper.ts` validates icon names ARRIVING FROM THE WIRE
 *     against exactly this set — an unknown name renders
 *     `CONTENT_FALLBACK_ICON` instead of a blank glyph or a crash.
 *
 * Deriving the validation set from the registration map is what keeps the two
 * from drifting: registering a glyph makes it valid wire content in the same
 * line.
 *
 * `phosphorCircleHalf` — the natural icon for the `system` appearance — stays
 * deliberately unregistered: decision #4 (2026-08-18) keeps `system` out of
 * the shipped option list. A property that ever configures `system` adds it
 * here.
 *
 * Additions for guest-frontend-integration:
 *   - `phosphorWifiSlash` — the offline glyph of everything specified in
 *     docs/design/screens-inhouse/connection.md, now in three places: the
 *     connection screen, the escalated staleness banner and, since
 *     the owner's decision of 2026-08-29, the staleness pill, whose
 *     decorative dot it replaced.
 *   - `phosphorCircle` — the neutral fallback for unknown wire icon names.
 *
 * Additions for the full section catalogue:
 *   - the `default_icon` of every row `V10__catalogue_expansion.sql` adds —
 *     `phosphorWifiHigh`, `phosphorClock`, `phosphorRecycle`,
 *     `phosphorFirstAid`, `phosphorCar`, `phosphorForkKnife`,
 *     `phosphorPersonSimpleHike` (`phosphorFileText` was already here).
 *     Registering them is what makes those names valid WIRE content: an
 *     unregistered name renders `CONTENT_FALLBACK_ICON` rather than failing,
 *     so a popover full of identical neutral glyphs would look like a design
 *     problem instead of a missing registration. Those rows are disposable
 *     fixtures — removing them is that migration reversed plus these seven
 *     lines, and nothing else.
 *   - `phosphorDotsThree` — the sidebar's overflow trigger, app chrome rather
 *     than wire content.
 *
 * `phosphorCloudSun` is the weather section's `default_icon` and its widget's.
 *
 * `phosphorX` removes a filter on a module screen; `phosphorCloudSlash` stands
 * where a module has nothing to show right now, `phosphorCircleDashed` where a
 * widget's section has nothing set up yet. The radio, square and warning glyphs
 * belong to a widget's settings.
 *
 * Which glyph stands for which category, stop and badge of the surroundings is in
 * docs/design/screens-inhouse/surroundings.md.
 *
 * `phosphorWifiSlash` is deliberately NOT reused for the WLAN fixture: it is
 * the connection screen's offline glyph, and a Wi-Fi page marked with a
 * struck-out Wi-Fi symbol reads as "no connection".
 */
export const REGISTERED_ICONS = {
  phosphorArrowLeft,
  phosphorArrowRight,
  phosphorBalloon,
  phosphorBasket,
  phosphorBoat,
  phosphorBus,
  phosphorCableCar,
  phosphorCar,
  phosphorCaretDown,
  phosphorCaretRight,
  phosphorCastleTurret,
  phosphorCheck,
  phosphorCheckBold,
  phosphorCheckSquare,
  phosphorCircle,
  phosphorCircleDashed,
  phosphorClock,
  phosphorCloudSlash,
  phosphorCloudSun,
  phosphorCoffee,
  phosphorDotsThree,
  phosphorFileText,
  phosphorFirstAid,
  phosphorForkKnife,
  phosphorGearSix,
  phosphorGlobe,
  phosphorHandshake,
  phosphorHeart,
  phosphorHeartFill,
  phosphorHouse,
  phosphorInfo,
  phosphorKey,
  phosphorLightbulbFilament,
  phosphorMapPin,
  phosphorMartini,
  phosphorMaskHappy,
  phosphorMoon,
  phosphorPercent,
  phosphorPersonSimpleHike,
  phosphorPersonSimpleSki,
  phosphorPersonSimpleSwim,
  phosphorPhone,
  phosphorQuotes,
  phosphorRadioButton,
  phosphorRecycle,
  phosphorShoppingBag,
  phosphorSparkleFill,
  phosphorSquare,
  phosphorSquaresFour,
  phosphorSubway,
  phosphorSun,
  phosphorTrain,
  phosphorTram,
  phosphorWarning,
  phosphorWifiHigh,
  phosphorWifiSlash,
  phosphorX,
};

/** What an unknown wire icon name renders as — neutral, never a crash. */
export const CONTENT_FALLBACK_ICON = 'phosphorCircle';

export function isRegisteredIcon(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(REGISTERED_ICONS, name);
}
