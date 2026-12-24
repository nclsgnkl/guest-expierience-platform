import type { Localized } from '../../core/modules/module-api';

/** The module's own UI texts (`docs/design/screens-inhouse/weather.md`). */
export const WEATHER_TEXTS = {
  /** `Intl` locale for names of days. */
  locale: { de: 'de-DE', en: 'en-GB' },

  clear: { de: 'Sonnig', en: 'Sunny' },
  'clear-night': { de: 'Klar', en: 'Clear' },
  'partly-cloudy': { de: 'Leicht bewölkt', en: 'Partly cloudy' },
  cloudy: { de: 'Stark bewölkt', en: 'Mostly cloudy' },
  overcast: { de: 'Bedeckt', en: 'Overcast' },
  fog: { de: 'Nebel', en: 'Fog' },
  drizzle: { de: 'Nieselregen', en: 'Drizzle' },
  rain: { de: 'Regen', en: 'Rain' },
  showers: { de: 'Schauer', en: 'Showers' },
  'heavy-rain': { de: 'Starker Regen', en: 'Heavy rain' },
  sleet: { de: 'Schneeregen', en: 'Sleet' },
  snow: { de: 'Schnee', en: 'Snow' },
  'freezing-rain': { de: 'Gefrierender Regen', en: 'Freezing rain' },
  thunderstorm: { de: 'Gewitter', en: 'Thunderstorm' },

  /** The hint. */
  startsAt: { de: '{condition} ab {time}', en: '{condition} from {time}' },
  dryFrom: { de: 'Trocken ab {time}', en: 'Dry from {time}' },
  continuing: { de: 'Weiter {condition}', en: '{condition} continuing' },
  /** Within `continuing`, where German writes the adjective small. */
  'heavy-rain-inline': { de: 'starker Regen', en: 'Heavy rain' },
  'freezing-rain-inline': { de: 'gefrierender Regen', en: 'Freezing rain' },
  staysDry: { de: 'Bleibt trocken', en: 'Staying dry' },

  /** A time within a sentence. */
  fullHour: { de: '{hour} Uhr', en: '{time}' },
  timeOfDay: { de: '{time} Uhr', en: '{time}' },
  percent: { de: '{n}\u202f%', en: '{n}%' },

  high: { de: 'Max. {temperature}', en: 'Max {temperature}' },
  low: { de: 'Min. {temperature}', en: 'Min {temperature}' },
  range: { de: 'Höchst / Tiefst', en: 'High / low' },
  wind: { de: 'Wind', en: 'Wind' },
  windSpeed: { de: '{n} km/h', en: '{n} km/h' },
  windWithGusts: { de: '{n} km/h, Böen {gust}', en: '{n} km/h, gusts {gust}' },
  /** Only heard: the days name their values for screen readers. */
  precipitation: { de: 'Niederschlag {n}', en: 'Precipitation {n}' },
  precipitationToday: { de: 'Niederschlag heute', en: 'Precipitation today' },
  sunset: { de: 'Sonnenuntergang', en: 'Sunset' },
  sunrise: { de: 'Sonnenaufgang', en: 'Sunrise' },

  now: { de: 'Jetzt', en: 'Now' },
  today: { de: 'Heute', en: 'Today' },
  next24Hours: { de: 'Nächste 24 Stunden', en: 'Next 24 hours' },
  windUpTo: { de: 'Wind bis {n} km/h', en: 'Wind up to {n} km/h' },
  sunFromTo: { de: 'Sonne {from} – {to}', en: 'Sun {from} – {to}' },

  /** In the widget, the second for a forecast older than 12 hours. */
  source: { de: 'Quelle: Deutscher Wetterdienst', en: 'Source: Deutscher Wetterdienst' },
  sourceIssued: {
    de: 'Quelle: Deutscher Wetterdienst, {weekday}., {time}',
    en: 'Source: Deutscher Wetterdienst, {weekday}, {time}',
  },
  /** In the section; the day is `todayInline` or a weekday. */
  sources: {
    de: 'Quelle: Deutscher Wetterdienst (CC BY 4.0), Werte zusammengefasst · Vorhersage von {day}, {time} Uhr',
    en: 'Source: Deutscher Wetterdienst (CC BY 4.0), values summarised · Forecast from {day}, {time}',
  },
  todayInline: { de: 'heute', en: 'today' },

  /** As the core's, for loading in place. */
  loading: { de: 'Wird geladen …', en: 'Loading …' },
  widgetUnavailable: { de: 'Gerade nicht verfügbar', en: 'Not available right now' },
  unavailable: {
    de: 'Wetter gerade nicht verfügbar',
    en: 'Weather is not available right now',
  },
} satisfies Record<string, Localized<string>>;

export type WeatherTexts = Record<keyof typeof WEATHER_TEXTS, string>;
