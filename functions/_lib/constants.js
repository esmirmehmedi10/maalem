// Allowed values. The labels (FR / AR / EN) live in public/js/i18n.js.
// Order matters: the first trades are the ones shown first on the home screen.

export const TRADES = [
  'plumber', 'electrician', 'painter', 'mason', 'tiler', 'carpenter', 'ac', 'mechanic',
  'plasterer', 'aluminum', 'welder', 'appliance', 'phone', 'locksmith', 'gardener',
  'car_electric', 'cleaning', 'movers', 'solar', 'decorator', 'other',
];

export const CITIES = [
  'casablanca', 'rabat', 'marrakech', 'fes', 'tangier', 'agadir', 'meknes', 'oujda',
  'kenitra', 'tetouan', 'sale', 'mohammedia', 'eljadida', 'safi', 'essaouira', 'nador',
  'beni_mellal', 'laayoune', 'settat', 'taza', 'khouribga', 'ouarzazate', 'other',
];

export const PAGE_SIZE = 20;
export const MAX_UPLOAD_BYTES = 900_000; // photos are resized in the browser first; D1 rows are limited to 2 MB
export const SESSION_SECONDS = 60 * 60 * 24 * 30;
