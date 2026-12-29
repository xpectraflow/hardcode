# T05 sourcing evidence

Run from the checkout root with Node 22.18+.

```powershell
node src/sourcing.ts import examples/sourcing/manufacturer-snapshot.json
node src/sourcing.ts compare examples/sourcing/manufacturer-snapshot.json examples/sourcing/fixture-offers.json examples/sourcing/fixture-request.json
node src/sourcing.ts compare examples/sourcing/manufacturer-snapshot.json examples/sourcing/live-offers.json examples/sourcing/live-request.json
node --test tests/sourcing.test.mjs
```

Use `validate CATALOG OFFER REQUEST` with a single JSON offer shaped like an item from the offer set. The exported functions `importManufacturerData(catalog)`, `validateOffer(catalog, offer, request)`, and `compareCities(catalog, offerSet, request)` accept the parsed JSON files. The importer accepts curated version 1 snapshots for the two registered manufacturer IDs and returns normalized parts with provenance for each published value. Reviewers can check those values against the linked sections. The CLI performs local reads and writes results to stdout.

The eligibility checks use the requested data protocol, optional nominal supply voltage, maximum mass and maximum power. A protocol match leaves pinout, cable, mechanical fit and host support for integration checks. Use `null` for an unrequested numerical limit or a genuinely unknown commercial field. A missing catalog specification carries a reason. An unknown required value blocks eligibility.

The snapshot uses T02-compatible part IDs. Mapping a sourced part to the shared contract's mass quantity and tolerance, interface references, and job evidence is an integration step.

## Manufacturer snapshot

Sources were checked on 29 December 2026. The two visible-light wide autofocus modules both publish 4608 × 2592 still resolution and a 120° diagonal field of view. The mass values use the manufacturers' published descriptions. Arducam's scope for its net weight is unspecified. Physical measurement of the integrated payload remains open.

- Raspberry Pi Camera Module 3 Wide, SC0874. Published mass 4 g, CSI-2 and a nominal 3.3 V host supply. Whole-camera maximum power is unavailable in the cited documents. [Raspberry Pi hardware specifications](https://www.raspberrypi.com/documentation/accessories/camera.html) · [Manufacturer product brief](https://pip-assets.raspberrypi.com/categories/786-raspberry-pi-camera-module-3/documents/RP-008151-DS-1-camera-module-3-product-brief.pdf#page=3) · [Manufacturer reference schematic, sheet 2](https://pip-assets.raspberrypi.com/categories/1207-design-files/documents/RP-008969-SD-3-Raspberry%20Pi%20Camera%20Module%203%20Reference%20Schematic.pdf#page=2). The manufacturer portal lists the SKU in the family. Farnell links the individual SKU to the Wide variant. [Manufacturer SKU list](https://pip.raspberrypi.com/categories/786-raspberry-pi-camera-module-3) · [Farnell SKU-to-variant listing](https://export.farnell.com/raspberry-pi/sc0874/rpi-wide-camera-mod-3-wide-lens/dp/4132320)
- Arducam B031102. Published net mass 13 g, two-lane MIPI CSI-2, nominal 3.3 V and 1.1 W maximum. The vendor gives no operating mode for that maximum. [Manufacturer product specifications](https://www.arducam.com/arducam-12mp-imx708-autofocus-120-dfov-camera-module-3-with-hdr-mode-and-pdaf-function-for-raspberry-pi.html)

## Offer evidence and retries

The fixture compares two units to Delhi PIN 110001 and Bengaluru PIN 560001. Its price, stock, delivery dates and supplier are synthetic. Live mode accepts recorded supplier evidence for the exact ship-to PIN and order quantity. The live example has an empty offer set because destination-specific stock, freight, taxes and lead time were unverified. The validator checks the supplied records and their dates. Fetching supplier evidence and authenticating the quote remain external.

Offer expiry is exclusive. Record the validity end for all quoted terms, including the dated stock observation. Costs are integer paise with separate unit price, order freight and order taxes. Lead time is in calendar days from the evaluation time. Complete eligible offers are compared by landed cost within each destination. Where evidence is missing, the offer remains unknown and the city remains unresolved if it has no eligible offer.

The commands exit with `0` for a valid import, an eligible offer, or a comparison with eligible offers in both cities. Exit `1` reports a rejected or unknown offer or an unresolved city. Exit `2` reports invalid input or missing required evidence fields. To retry, keep the prior inputs, capture a refreshed or replacement offer, and rerun with an updated offer set and evaluation time. Expired or unavailable offers retained in that set remain visible with their rejection reasons.
