import { parseInput } from "./json.ts";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const identities = new Map([
  [
    "raspberry-pi.SC0874",
    {
      manufacturer: "Raspberry Pi",
      mpn: "SC0874",
      model: "Camera Module 3 Wide",
      domains: [
        "www.raspberrypi.com",
        "pip.raspberrypi.com",
        "pip-assets.raspberrypi.com",
      ],
    },
  ],
  [
    "arducam.B031102",
    {
      manufacturer: "Arducam",
      mpn: "B031102",
      model: "12MP IMX708 120° Autofocus Camera Module",
      domains: ["www.arducam.com"],
    },
  ],
]);

type Source = {
  url: string;
  retrievedAt: string;
  locator: string;
  revision: string | null;
};
type Spec<T> = { value: T; evidence: Source } | { value: null; reason: string };
export type Part = {
  id: string;
  manufacturer: string;
  mpn: string;
  model: string;
  identityEvidence: Source;
  massG: Spec<number>;
  dataInterface: Spec<string>;
  supplyV: Spec<number>;
  maxPowerW: Spec<number>;
  stillResolutionPx: Spec<{ width: number; height: number }>;
  diagonalFovDeg: Spec<number>;
};

type City = "Delhi" | "Bengaluru";
type Destination = { city: City; pin: string };
type Profile = Destination & { deadlineAt: string | null };
type Mode = "fixture" | "live";
type Requirements = {
  partIds: string[];
  quantity: number;
  dataInterface: string;
  supplyV: number | null;
  maxMassG: number | null;
  maxPowerW: number | null;
};
type Request = {
  asOf: string;
  mode: Mode;
  requirements: Requirements;
  destinations: Profile[];
};

type Offer = {
  version: 1;
  id: string;
  partId: string;
  mode: Mode;
  vendor: string;
  evidence: Source;
  expiresAt: string;
  stock: number | null;
  stockObservedAt: string | null;
  shipTo: Destination;
  shipsToDestination: boolean | null;
  quotedQuantity: number;
  minQuantity: number;
  currency: "INR";
  unitPriceMinor: number | null;
  freightMinor: number | null;
  taxesMinor: number | null;
  leadTimeDays: number | null;
};

type Issue = { code: string; message: string; status: "rejected" | "unknown" };
type Evaluation = {
  offer: Offer;
  status: "eligible" | Issue["status"];
  issues: Issue[];
  landedCostMinor: number | null;
};
type Parser<T> = (value: unknown, field: string) => T;

function invalid(field: string, message: string): never {
  throw new Error(`${field}: ${message}`);
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    invalid(field, "expected an object");
  }
  return value as Record<string, unknown>;
}

function list(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) invalid(field, "expected an array");
  return value;
}

function string(value: unknown, field: string): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.trim() !== value
  ) {
    invalid(field, "expected nonempty text without surrounding whitespace");
  }
  return value;
}

function positive(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    invalid(field, "expected a positive finite number");
  }
  return value;
}

function count(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    invalid(field, "expected a nonnegative safe integer");
  }
  return value;
}

function quantity(value: unknown, field: string): number {
  const parsed = count(value, field);
  if (parsed === 0) invalid(field, "expected a positive integer");
  return parsed;
}

function timestamp(value: unknown, field: string): string {
  const parsed = string(value, field);
  const time = Date.parse(parsed);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== parsed) {
    invalid(
      field,
      "expected a UTC timestamp in YYYY-MM-DDTHH:mm:ss.sssZ format",
    );
  }
  return parsed;
}

function optional<T>(
  value: unknown,
  field: string,
  parse: Parser<T>,
): T | null {
  return value === null ? null : parse(value, field);
}

function evidence(value: unknown, field: string): Source {
  const entry = record(value, field);
  const parsed = URL.parse(string(entry.url, `${field}.url`));
  if (
    parsed?.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    parsed.port
  ) {
    invalid(
      field,
      "expected an HTTPS evidence URL without credentials or a custom port",
    );
  }
  return {
    url: parsed.href,
    retrievedAt: timestamp(entry.retrievedAt, `${field}.retrievedAt`),
    locator: string(entry.locator, `${field}.locator`),
    revision: optional(entry.revision, `${field}.revision`, string),
  };
}

function manufacturerEvidence(
  value: unknown,
  field: string,
  domains: string[],
): Source {
  const source = evidence(value, field);
  if (!domains.includes(new URL(source.url).hostname))
    invalid(field, "expected primary manufacturer evidence");
  return source;
}

function spec<T>(
  value: unknown,
  field: string,
  parse: Parser<T>,
  domains: string[],
): Spec<T> {
  const entry = record(value, field);
  if (entry.value === null)
    return { value: null, reason: string(entry.reason, `${field}.reason`) };
  return {
    value: parse(entry.value, `${field}.value`),
    evidence: manufacturerEvidence(
      entry.evidence,
      `${field}.evidence`,
      domains,
    ),
  };
}

function resolution(value: unknown, field: string) {
  const entry = record(value, field);
  return {
    width: quantity(entry.width, `${field}.width`),
    height: quantity(entry.height, `${field}.height`),
  };
}

/** Import a curated transcription of primary manufacturer specifications. */
export function importManufacturerData(input: unknown): {
  version: 1;
  kind: "manufacturer-snapshot";
  parts: Part[];
} {
  const catalog = record(input, "catalog");
  if (catalog.version !== 1 || catalog.kind !== "manufacturer-snapshot") {
    invalid("catalog", "expected a version 1 manufacturer-snapshot");
  }
  const seen = new Set<string>();
  const parts = list(catalog.parts, "catalog.parts").map((value, index) => {
    const field = `catalog.parts[${index}]`;
    const entry = record(value, field);
    const id = string(entry.id, `${field}.id`);
    const identity = identities.get(id);
    if (!identity) invalid(field, `unknown part ID ${id}`);
    if (seen.has(id)) invalid(field, `duplicate part ID ${id}`);
    seen.add(id);
    const { manufacturer, mpn, model, domains } = identity;
    return {
      id,
      manufacturer,
      mpn,
      model,
      identityEvidence: manufacturerEvidence(
        entry.identityEvidence,
        `${field}.identityEvidence`,
        domains,
      ),
      massG: spec(entry.massG, `${field}.massG`, positive, domains),
      dataInterface: spec(
        entry.dataInterface,
        `${field}.dataInterface`,
        string,
        domains,
      ),
      supplyV: spec(entry.supplyV, `${field}.supplyV`, positive, domains),
      maxPowerW: spec(entry.maxPowerW, `${field}.maxPowerW`, positive, domains),
      stillResolutionPx: spec(
        entry.stillResolutionPx,
        `${field}.stillResolutionPx`,
        resolution,
        domains,
      ),
      diagonalFovDeg: spec(
        entry.diagonalFovDeg,
        `${field}.diagonalFovDeg`,
        positive,
        domains,
      ),
    };
  });
  if (parts.length === 0)
    invalid("catalog.parts", "expected at least one part");
  return { version: 1, kind: "manufacturer-snapshot", parts };
}

function destination(value: unknown, field: string): Destination {
  const entry = record(value, field);
  if (entry.city !== "Delhi" && entry.city !== "Bengaluru")
    invalid(field, "expected Delhi or Bengaluru");
  const pin = string(entry.pin, `${field}.pin`);
  if (!/^[1-9][0-9]{5}$/.test(pin))
    invalid(field, "expected a six-digit Indian PIN");
  return { city: entry.city, pin };
}

function mode(value: unknown, field: string): Mode {
  if (value !== "fixture" && value !== "live")
    invalid(field, "expected fixture or live");
  return value;
}

function parseRequest(value: unknown, catalog: Part[]): Request {
  const entry = record(value, "request");
  if (entry.version !== 1) invalid("request.version", "expected version 1");
  const input = record(entry.requirements, "request.requirements");
  const partIds = list(input.partIds, "requirements.partIds").map((value) => {
    const id = string(value, "requirements.partIds[]");
    if (!catalog.some((part) => part.id === id))
      invalid("requirements.partIds", `unknown part ID ${id}`);
    return id;
  });
  if (!partIds.length || new Set(partIds).size !== partIds.length) {
    invalid(
      "requirements.partIds",
      "expected a nonempty list of unique part IDs",
    );
  }
  const destinations = list(entry.destinations, "request.destinations").map(
    (value, index) => {
      const field = `request.destinations[${index}]`;
      return {
        ...destination(value, field),
        deadlineAt: optional(
          record(value, field).deadlineAt,
          `${field}.deadlineAt`,
          timestamp,
        ),
      };
    },
  );
  if (
    destinations.length !== 2 ||
    destinations[0].city === destinations[1].city ||
    destinations[0].pin === destinations[1].pin
  ) {
    invalid(
      "request.destinations",
      "expected one distinct PIN for each of Delhi and Bengaluru",
    );
  }
  return {
    asOf: timestamp(entry.asOf, "request.asOf"),
    mode: mode(entry.mode, "request.mode"),
    requirements: {
      partIds,
      quantity: quantity(input.quantity, "requirements.quantity"),
      dataInterface: string(input.dataInterface, "requirements.dataInterface"),
      supplyV: optional(input.supplyV, "requirements.supplyV", positive),
      maxMassG: optional(input.maxMassG, "requirements.maxMassG", positive),
      maxPowerW: optional(input.maxPowerW, "requirements.maxPowerW", positive),
    },
    destinations,
  };
}

function boolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") invalid(field, "expected true or false");
  return value;
}

function parseOffer(value: unknown): Offer {
  const entry = record(value, "offer");
  if (entry.version !== 1) invalid("offer.version", "expected version 1");
  if (entry.currency !== "INR") invalid("offer.currency", "expected INR");
  const stock = optional(entry.stock, "offer.stock", count);
  const stockObservedAt = optional(
    entry.stockObservedAt,
    "offer.stockObservedAt",
    timestamp,
  );
  const source = evidence(entry.evidence, "offer.evidence");
  const expiresAt = timestamp(entry.expiresAt, "offer.expiresAt");
  const quotedQuantity = quantity(entry.quotedQuantity, "offer.quotedQuantity");
  const minQuantity = quantity(entry.minQuantity, "offer.minQuantity");
  const origin = mode(entry.mode, "offer.mode");
  const hostname = new URL(source.url).hostname.replace(/\.$/, "");
  if (
    origin === "live" &&
    (/(^|\.)(example\.(com|net|org)|test|example|localhost)$/.test(hostname) ||
      /\b(synthetic|fixture|replay|mock)\b/i.test(
        [entry.vendor, source.locator, source.revision].join(" "),
      ))
  )
    invalid(
      "offer.evidence",
      "live evidence must use a supplier URL and cannot be marked synthetic",
    );
  if (hostname.endsWith(".invalid") !== (origin === "fixture")) {
    invalid(
      "offer.evidence",
      "fixture evidence must use a .invalid hostname, and live evidence must use a supplier URL",
    );
  }
  if (
    (stock === null) !== (stockObservedAt === null) ||
    (stockObservedAt !== null && stockObservedAt > source.retrievedAt)
  ) {
    invalid(
      "offer.stockObservedAt",
      "known stock requires an observation at or before retrieval",
    );
  }
  if (expiresAt <= source.retrievedAt)
    invalid("offer.expiresAt", "expiry must follow retrieval");
  if (quotedQuantity < minQuantity)
    invalid("offer.quotedQuantity", "quantity is below the offer break");
  return {
    version: 1,
    id: string(entry.id, "offer.id"),
    partId: string(entry.partId, "offer.partId"),
    mode: origin,
    vendor: string(entry.vendor, "offer.vendor"),
    evidence: source,
    expiresAt,
    stock,
    stockObservedAt,
    shipTo: destination(entry.shipTo, "offer.shipTo"),
    shipsToDestination: optional(
      entry.shipsToDestination,
      "offer.shipsToDestination",
      boolean,
    ),
    quotedQuantity,
    minQuantity,
    currency: entry.currency,
    unitPriceMinor: optional(
      entry.unitPriceMinor,
      "offer.unitPriceMinor",
      count,
    ),
    freightMinor: optional(entry.freightMinor, "offer.freightMinor", count),
    taxesMinor: optional(entry.taxesMinor, "offer.taxesMinor", count),
    leadTimeDays: optional(entry.leadTimeDays, "offer.leadTimeDays", count),
  };
}

function sameDestination(first: Destination, second: Destination): boolean {
  return first.city === second.city && first.pin === second.pin;
}

function evaluateOffer(
  parts: Part[],
  offer: Offer,
  request: Request,
): Evaluation {
  const { asOf, requirements, destinations } = request;
  const profile = destinations.find((candidate) =>
    sameDestination(candidate, offer.shipTo),
  );
  const part = parts.find((candidate) => candidate.id === offer.partId);
  const issues: Issue[] = [];
  const reject = (code: string, message: string) =>
    issues.push({ code, message, status: "rejected" });
  const unknown = (code: string, message: string) =>
    issues.push({ code, message, status: "unknown" });

  if (offer.mode !== request.mode)
    reject(
      "mode-mismatch",
      "Offer origin differs from the requested comparison mode",
    );
  if (!part) reject("unknown-part", `Unknown part ID ${offer.partId}`);
  else if (!requirements.partIds.includes(part.id))
    reject("part-not-requested", `Part ${part.id} is outside the comparison`);
  if (!profile)
    reject(
      "destination-mismatch",
      "The offer must match a requested city and PIN",
    );
  if (offer.evidence.retrievedAt > asOf)
    reject(
      "future-evidence",
      "Evidence was retrieved after the comparison time",
    );
  if (offer.expiresAt <= asOf) reject("expired", "The offer has expired");
  if (offer.quotedQuantity !== requirements.quantity)
    reject(
      "quantity-mismatch",
      "The offer must cover the exact order quantity",
    );
  if (offer.stock === null)
    unknown("unknown-stock", "Available quantity is unknown");
  else if (offer.stock < requirements.quantity)
    reject(
      "out-of-stock",
      "Available quantity is below the requested quantity",
    );
  if (offer.shipsToDestination === null)
    unknown("unknown-shipping", "Delivery eligibility is unknown");
  else if (!offer.shipsToDestination)
    reject("shipping-unavailable", "The supplier does not ship to this PIN");

  if (part) {
    const specs = [
      part.massG,
      part.dataInterface,
      part.supplyV,
      part.maxPowerW,
      part.stillResolutionPx,
      part.diagonalFovDeg,
    ];
    if (
      part.identityEvidence.retrievedAt > asOf ||
      specs.some(
        (spec) => spec.value !== null && spec.evidence.retrievedAt > asOf,
      )
    ) {
      reject(
        "future-manufacturer-evidence",
        "The catalog contains evidence retrieved after the comparison time",
      );
    }
    const checks = [
      {
        field: "data interface",
        actual: part.dataInterface.value,
        required: requirements.dataInterface,
        isLimit: false,
      },
      {
        field: "supply voltage",
        actual: part.supplyV.value,
        required: requirements.supplyV,
        isLimit: false,
      },
      {
        field: "mass",
        actual: part.massG.value,
        required: requirements.maxMassG,
        isLimit: true,
      },
      {
        field: "maximum power",
        actual: part.maxPowerW.value,
        required: requirements.maxPowerW,
        isLimit: true,
      },
    ];
    for (const { field, actual, required, isLimit } of checks) {
      if (required === null) continue;
      if (actual === null)
        unknown(
          "missing-specification",
          `Manufacturer evidence for ${field} is unavailable`,
        );
      else if (
        isLimit && typeof actual === "number" && typeof required === "number"
          ? actual > required
          : actual !== required
      ) {
        reject(
          "incompatible",
          `${field}: catalog value ${actual}, requirement ${required}`,
        );
      }
    }
  }

  if (offer.leadTimeDays === null)
    unknown("unknown-lead-time", "Delivery lead time is unknown");
  else if (
    profile?.deadlineAt &&
    Date.parse(asOf) + offer.leadTimeDays * 86_400_000 >
      Date.parse(profile.deadlineAt)
  ) {
    reject("late-delivery", "The delivery lead time exceeds the deadline");
  }

  let landedCostMinor = null;
  if (
    offer.unitPriceMinor === null ||
    offer.freightMinor === null ||
    offer.taxesMinor === null
  ) {
    unknown(
      "unknown-cost",
      "Unit price, freight and taxes are required to calculate landed cost",
    );
  } else {
    landedCostMinor =
      offer.unitPriceMinor * offer.quotedQuantity +
      offer.freightMinor +
      offer.taxesMinor;
    if (!Number.isSafeInteger(landedCostMinor))
      invalid("offer", "landed cost exceeds the supported integer range");
  }
  const status = issues.some((issue) => issue.status === "rejected")
    ? "rejected"
    : issues.length
      ? "unknown"
      : "eligible";
  return { offer, status, issues, landedCostMinor };
}

export function validateOffer(
  catalogInput: unknown,
  offerInput: unknown,
  requestInput: unknown,
): Evaluation {
  const { parts } = importManufacturerData(catalogInput);
  return evaluateOffer(
    parts,
    parseOffer(offerInput),
    parseRequest(requestInput, parts),
  );
}

export function compareCities(
  catalogInput: unknown,
  offersInput: unknown,
  requestInput: unknown,
) {
  const { parts } = importManufacturerData(catalogInput);
  const request = parseRequest(requestInput, parts);
  const input = record(offersInput, "offers");
  if (input.version !== 1 || input.mode !== request.mode)
    invalid("offers", "expected a version 1 offer set in the requested mode");
  const seen = new Set<string>();
  const evaluations = list(input.offers, "offers.offers").map((value) => {
    const offer = parseOffer(value);
    if (seen.has(offer.id)) invalid("offers", `duplicate offer ID ${offer.id}`);
    seen.add(offer.id);
    return evaluateOffer(parts, offer, request);
  });
  const cities = request.destinations.map((destination) => {
    const offers = evaluations.filter(({ offer }) =>
      sameDestination(offer.shipTo, destination),
    );
    const eligible = offers.filter(
      (item) => item.status === "eligible" && item.landedCostMinor !== null,
    );
    const cheapestCost = eligible.reduce(
      (lowest, item) => Math.min(lowest, item.landedCostMinor ?? Infinity),
      Infinity,
    );
    const cheapestOfferIds = eligible
      .filter((item) => item.landedCostMinor === cheapestCost)
      .map((item) => item.offer.id);
    return {
      destination,
      status: cheapestOfferIds.length ? "eligible" : "unresolved",
      cheapestOfferIds,
      offers,
    };
  });
  return {
    asOf: request.asOf,
    mode: request.mode,
    requirements: request.requirements,
    cities,
    unmatchedOffers: evaluations.filter(
      ({ offer }) =>
        !request.destinations.some((profile) =>
          sameDestination(offer.shipTo, profile),
        ),
    ),
  };
}

async function main(args: string[]): Promise<number> {
  const [command, ...paths] = args;
  if (!(
    (command === "import" && paths.length === 1) ||
    ((command === "validate" || command === "compare") && paths.length === 3)
  )) {
    invalid(
      "usage",
      "sourcing.ts import CATALOG | validate CATALOG OFFER REQUEST | compare CATALOG OFFERS REQUEST",
    );
  }
  const [catalog, offers, request] = await Promise.all(
    paths.map(
      async (path) => parseInput(await readFile(path, "utf8")) as unknown,
    ),
  );
  if (command === "import") {
    console.log(JSON.stringify(importManufacturerData(catalog), null, 2));
    return 0;
  }
  if (command === "validate") {
    const result = validateOffer(catalog, offers, request);
    console.log(JSON.stringify(result, null, 2));
    return result.status === "eligible" ? 0 : 1;
  }
  const result = compareCities(catalog, offers, request);
  console.log(JSON.stringify(result, null, 2));
  return result.cities.every((city) => city.status === "eligible") ? 0 : 1;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
