// Dev-only checks for the dealer-site parser and its distance exemption.
// Run from the repo root: node --experimental-strip-types --no-warnings dev/scripts/check-dealersite.ts
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dsIsChallenge, dsTotalFromText, dsVehicleCount, dsVinFromHref, parseDealerVehicles } from '../src/browser/parse-dealersite.ts';
import { checkListing } from '../src/lib/criteria.ts';
import { loadDealers } from '../src/lib/dealers.ts';
import type { Dealer, IncomingRecord } from '../src/types.ts';

const mountain: Dealer = { key: 'mountain', name: 'Mountain Hyundai', city: 'Denver', site: 'https://www.themountainhyundai.com', usedUrl: 'https://www.themountainhyundai.com/search/used/', distanceMiles: 40 }; // made up
const phil: Dealer = { key: 'phillong-motorcity', name: 'Phil Long Hyundai of Motor City', city: 'Colorado Springs', site: 'https://www.hyundaicoloradosprings.com', usedUrl: 'https://www.hyundaicoloradosprings.com/used-inventory/index.htm', distanceMiles: null, skipDistanceCheck: true };
const page = 'https://www.themountainhyundai.com/search/used/';
const ld = (o: object) => JSON.stringify(o);
const vehicle = (over: object = {}) => ld({
  '@type': 'Vehicle', url: 'https://www.themountainhyundai.com/viewdetails/used/km8krddf7ru298228/2024-hyundai-ioniq-5-limited?x=1',
  name: 'Used 2024 Hyundai IONIQ 5 Limited AWD', model: 'IONIQ 5', vehicleConfiguration: 'Limited AWD', vehicleModelDate: '2024',
  vehicleIdentificationNumber: 'KM8KRDDF7RU298228', color: 'Abyss Black', itemCondition: 'https://schema.org/UsedCondition',
  offers: [{ '@type': 'Offer', price: '$31,798' }], description: 'Used 2024 Hyundai IONIQ 5. Limited time offer.', ...over,
});

// 1. JSON-LD Vehicle: price string with $ and commas, miles from the card whose link holds the VIN.
const cards = [{ text: 'Used 2024 Hyundai IONIQ 5 Limited Mileage 12,596 mi', href: '/viewdetails/used/km8krddf7ru298228/2024-hyundai-ioniq-5-limited' }];
let r = parseDealerVehicles([vehicle()], cards, mountain, page);
assert.equal(r.length, 1);
assert.equal(r[0].price, 31798);
assert.equal(r[0].miles, 12596);
assert.equal(r[0].trim, 'Limited');
assert.equal(r[0].vin, 'KM8KRDDF7RU298228');
assert.equal(r[0].source, 'dealersite');
assert.equal(r[0].seller, 'Mountain Hyundai');
assert.equal(r[0].distanceMiles, 40); // made up
assert.equal(r[0].url, 'https://www.themountainhyundai.com/viewdetails/used/km8krddf7ru298228/2024-hyundai-ioniq-5-limited');
assert.deepEqual(r[0].notes, []);

// 2. Same VIN twice (featured + grid), also inside @graph: one record.
r = parseDealerVehicles([vehicle(), ld({ '@graph': [JSON.parse(vehicle())] })], [], mountain, page);
assert.equal(r.length, 1);
assert.equal(r[0].miles, null); // no card: miles stay null so the page says "verify miles"

// 3. An SEL whose description says "limited time" is not a Limited.
assert.equal(parseDealerVehicles([vehicle({ name: 'Used 2024 Hyundai IONIQ 5 SEL', vehicleConfiguration: 'SEL' })], [], mountain, page).length, 0);
// ...and other models are dropped.
assert.equal(parseDealerVehicles([vehicle({ name: 'Used 2024 Hyundai Palisade Limited', model: 'Palisade', vehicleConfiguration: 'Limited' })], [], mountain, page).length, 0);

// 4. No JSON-LD: a card with a VIN still gives a record.
r = parseDealerVehicles([], [{ text: '2024 Hyundai IONIQ 5 Limited VIN KM8KRDDF1RU321373 5,945 miles $34,244', href: '/used/x?y=1' }], mountain, page);
assert.equal(r.length, 1);
assert.equal(r[0].miles, 5945);
assert.equal(r[0].price, 34244);
assert.equal(r[0].url, 'https://www.themountainhyundai.com/used/x');

// 4b. Cards whose VIN is in a data-vin attribute, not in the text (older Dealer.com pages).
r = parseDealerVehicles([], [
  { vin: 'KM8KRDDFXRU272433', text: 'Certified Explore All 2024 Hyundai IONIQ 5 Limited 34,932 miles Electric Pricing Motor City Price $33,389 Unlock Best Price', href: 'https://www.hyundaicoloradosprings.com/certified/Hyundai/2024-Hyundai-IONIQ-5-abc.htm' },
  { vin: 'KM8KRDDFXRU272433', text: 'duplicate link to the same card 2024 Hyundai IONIQ 5 Limited 34,932 miles $33,389', href: 'https://www.hyundaicoloradosprings.com/certified/Hyundai/2024-Hyundai-IONIQ-5-abc.htm' },
  { vin: 'KM8KRDDF7RU311592', text: 'Explore All 2024 Hyundai IONIQ 5 SEL 9,000 miles Price $30,000', href: '/x' },
], phil, 'https://www.hyundaicoloradosprings.com/used-inventory/index.htm?model=IONIQ+5');
assert.equal(r.length, 1);
assert.equal(r[0].vin, 'KM8KRDDFXRU272433');
assert.equal(r[0].miles, 34932);
assert.equal(r[0].price, 33389);
assert.equal(r[0].year, 2024);
assert.equal(r[0].certified, 'Hyundai Certified');

// 4c. Text with no spaces between fields (textContent of a card): "Limited34,932 milesElectric".
r = parseDealerVehicles([], [{ vin: 'KM8KRDDF7RU311592', text: '2024 Hyundai IONIQ 5 Limited24,836 milesElectricPricingQuick SpecsMotor City Price$32,494Other Engine', href: '/c' }], phil, 'https://www.hyundaicoloradosprings.com/used-inventory/index.htm');
assert.equal(r.length, 1);
assert.equal(r[0].trim, 'Limited');
assert.equal(r[0].miles, 24836);
assert.equal(r[0].price, 32494);

// 4d. A javascript: link on a card is never a listing URL; a later real link for the same VIN is used.
r = parseDealerVehicles([], [
  { vin: 'KM8KRDDF7RU311592', text: '2024 Hyundai IONIQ 5 Limited 24,836 miles Price $32,494', href: 'javascript: void(0);' },
  { vin: 'KM8KRDDF7RU311592', text: '2024 Hyundai IONIQ 5 Limited 24,836 miles Price $32,494', href: 'https://www.hyundaicoloradosprings.com/used/Hyundai/2024-abc.htm?x=1' },
], phil, 'https://www.hyundaicoloradosprings.com/used-inventory/index.htm');
assert.equal(r.length, 1);
assert.equal(r[0].url, 'https://www.hyundaicoloradosprings.com/used/Hyundai/2024-abc.htm');
assert.equal(r[0].sources[0].url, r[0].url);

// 4e. Cars nested in an ItemList (Schomp-style): itemListElement[].item is the Vehicle.
r = parseDealerVehicles([ld({ '@type': 'ItemList', itemListElement: [{ '@type': 'ListItem', position: 1, item: JSON.parse(vehicle()) }, { '@type': 'ListItem', position: 2, item: { '@type': 'Vehicle', name: 'Used 2023 Hyundai Elantra' } }] })], [], mountain, page);
assert.equal(r.length, 1);
assert.equal(r[0].vin, 'KM8KRDDF7RU298228');

// 5. Certified and new conditions.
r = parseDealerVehicles([vehicle({ name: 'Certified 2024 Hyundai IONIQ 5 Limited' })], [], mountain, page);
assert.equal(r[0].certified, 'Hyundai Certified');
r = parseDealerVehicles([vehicle({ itemCondition: 'https://schema.org/NewCondition' })], [], mountain, page);
assert.equal(r[0].condition, 'new');

// 6. A hand-picked dealer (skipDistanceCheck) carries the note; Mountain does not.
r = parseDealerVehicles([vehicle()], [], phil, 'https://www.hyundaicoloradosprings.com/used-inventory/index.htm');
assert.deepEqual(r[0].notes, ['owner-picked dealer']);

// 7. Distance exemption: only dealersite rows with the note skip the 60-mile check.
const far = (over: Partial<IncomingRecord>): IncomingRecord => ({ ...r[0], distanceMiles: 62, miles: 9000, vhr: null, ...over }); // made up
assert.equal(checkListing(far({})).ok, true);
assert.equal(checkListing(far({ source: 'autotrader' })).reason, 'distance');
assert.equal(checkListing(far({ notes: [] })).reason, 'distance');

// 8. Review fixes.
// 8.1 Decimal values stay what they are (not x100).
r = parseDealerVehicles([vehicle({ offers: [{ price: '31798.00' }], mileageFromOdometer: { value: '12596.0' } })], [], mountain, page);
assert.equal(r[0].price, 31798);
assert.equal(r[0].miles, 12596);
// 8.2 A zero price ("call for price") or a savings amount is never the price.
assert.equal(parseDealerVehicles([vehicle({ offers: { price: 0 } })], [], mountain, page)[0].price, null);
r = parseDealerVehicles([], [{ vin: 'KM8KRDDF1RU321373', text: '2024 Hyundai IONIQ 5 Limited 9,000 miles Save $1,500 Price $33,000', href: 'https://x.test/a' }], mountain, page);
assert.equal(r[0].price, 33000);
r = parseDealerVehicles([], [{ vin: 'KM8KRDDF1RU321373', text: '2024 Hyundai IONIQ 5 Limited 9,000 miles Save $1,500', href: 'https://x.test/a' }], mountain, page);
assert.equal(r[0].price, null);
// 8.3 "Limited Time" on an SEL card is not a Limited.
assert.equal(parseDealerVehicles([], [{ vin: 'KM8KRDDF1RU321373', text: '2024 Hyundai IONIQ 5 SEL Limited Time Special 12,000 miles $30,000', href: 'https://x.test/a' }], mountain, page).length, 0);
// 8.4 A Limited whose name lacks the trim still gets it in the title (checkListing needs it).
r = parseDealerVehicles([vehicle({ name: 'Used 2024 Hyundai IONIQ 5', vehicleConfiguration: 'Limited' })], [], mountain, page);
assert.match(r[0].title ?? '', /limited/i);
assert.equal(checkListing({ ...r[0], miles: 9000, distanceMiles: 40 }).ok, true); // made up
// 8.5 "Like new" / "New Arrival" on a used card is not a new car.
r = parseDealerVehicles([], [{ vin: 'KM8KRDDF1RU321373', text: 'Certified 2024 Hyundai IONIQ 5 Limited 9,000 miles Like new New Arrival Price $30,000', href: 'https://x.test/a' }], mountain, page);
assert.equal(r[0].condition, 'used');
// 8.6 Vehicle count and results total.
assert.equal(dsVehicleCount([ld({ '@type': 'ItemList', itemListElement: [{ item: JSON.parse(vehicle()) }, { item: JSON.parse(vehicle({ vehicleIdentificationNumber: 'KM8KRDDF1RU321373', url: 'https://x.test/b' })) }] })]), 2);
assert.equal(dsTotalFromText('We have sold 5,000 cars and 10,000 vehicles sold since 1990. 13\nvehicles Results: 2 Vehicles'), 13);
assert.equal(dsTotalFromText('Over 5,000 cars sold'), 0);
// 8.7 Bot checks: body wording or the tab title; a long normal page that mentions reCAPTCHA is fine.
assert.equal(dsIsChallenge('Just a moment...', 'Checking'), true);
assert.equal(dsIsChallenge('McDonald Hyundai', 'Verifying you are human. This may take a few seconds.'), true);
assert.equal(dsIsChallenge('x', 'needs to review the security of your connection before proceeding'), true);
assert.equal(dsIsChallenge('Used cars', 'Search our inventory. This form is protected by reCAPTCHA. '.repeat(80)), false);
// 8.8 EV range is not mileage.
r = parseDealerVehicles([], [{ vin: 'KM8KRDDF1RU321373', text: '2024 Hyundai IONIQ 5 Limited 303 mi range 12,596 miles Price $30,000', href: 'https://x.test/a' }], mountain, page);
assert.equal(r[0].miles, 12596);

// 9. McDonald (2026-12-24): the VIN is only in the link, in lowercase; the list page shows no miles.
const mcdText = 'Certified Used 2024 HYUNDAI IONIQ 5 LIMITED Pricing Details 2024 Hyundai IONIQ 5 Limited McDonald Price $29,476 D/H $799 Total Price $30,275 Check Availability';
const mcdUrl = 'https://www.mcdonaldhyundai.com/inventory/certified-used-2024-hyundai-ioniq-5-limited-awd-4d-sport-utility-km8krddf5ru294937/';
r = parseDealerVehicles([], [{ text: mcdText, href: 'https://www.mcdonaldhyundai.com/used-vehicles/?q=ioniq%205%20limited#gallery' }, { text: mcdText, href: mcdUrl }], mountain, 'https://www.mcdonaldhyundai.com/used-vehicles/');
assert.equal(r.length, 1);
assert.equal(r[0].vin, 'KM8KRDDF5RU294937');
assert.equal(r[0].price, 30275);
assert.equal(r[0].miles, null);
assert.equal(r[0].certified, 'Hyundai Certified');
assert.equal(r[0].url, mcdUrl);
// A 32-character page id or a long word in a link is not a VIN.
assert.equal(dsVinFromHref('https://x.test/2024-Hyundai-IONIQ-5-5f6ad9b0ac1857f472ee0864a0232380.htm'), null);
assert.equal(dsVinFromHref('https://x.test/certified-preownedvehicles/'), null);

// 10. Planet (2026-12-24): VIN and certified status ("/cpo/") are only in the link.
const planetText = '2024 Hyundai Ioniq 5 Limited Selling Price $30,750 Confirm Availability Location: Planet Hyundai';
r = parseDealerVehicles([], [{ text: planetText, href: 'https://www.planethyundai.com/viewdetails/cpo/km8krddf1ru298337/2024-hyundai-ioniq-5-sport-utility?type=finance' }], mountain, 'https://www.planethyundai.com/inventory/used/hyundai/ioniq-5');
assert.equal(r[0].vin, 'KM8KRDDF1RU298337');
assert.equal(r[0].price, 30750);
assert.equal(r[0].certified, 'Hyundai Certified');
r = parseDealerVehicles([], [{ text: planetText, href: 'https://www.planethyundai.com/viewdetails/used/km8krddf1ru298337/2024-hyundai-ioniq-5-sport-utility' }], mountain, page);
assert.equal(r[0].certified, 'Used');

// 11. Distances come only from the optional local file; a missing file, key or number means null.
const tmp = mkdtempSync(join(tmpdir(), 'jelly-dealers-'));
try {
  const local = join(tmp, 'dev', 'data', 'ioniq5');
  mkdirSync(local, { recursive: true });
  const { distanceMiles: _m, ...m } = mountain;
  const { distanceMiles: _p, ...p } = phil;
  writeFileSync(join(tmp, 'dev', 'dealers.json'), JSON.stringify([m, p]));
  assert.deepEqual(loadDealers(tmp).map((d) => d.distanceMiles), [null, null]);
  writeFileSync(join(local, 'dealer-distances.json'), JSON.stringify({ mountain: 40, 'phillong-motorcity': 'far' }));
  // Same text as when the distance sat in the dealer list, field order included.
  assert.equal(JSON.stringify(loadDealers(tmp)), JSON.stringify([mountain, phil]));
} finally { rmSync(tmp, { recursive: true, force: true }); }

console.log('dealersite parser OK');
