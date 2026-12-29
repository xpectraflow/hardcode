import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, open, readFile, readdir, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  projectDetails,
  projectOptions,
  suggestProjects,
  type ProjectKind,
} from "./projects.ts";
const flight = [
  "architecture",
  "scenarios",
  "performance",
  "verification",
] as const;
const mechanical = ["geometry", "mass", "loads"] as const;
const sourcing = [
  "sourcing",
  "offers",
  "freight",
  "lead-time",
  "vendor-eligibility",
] as const;
const operations = [...flight, "atmosphere"] as const;
const mission = [...flight, ...mechanical, "stability"] as const;

type Dimension = "mass" | "distance" | "duration" | "height";
type Priority = "hard" | "preference" | "exclusion" | "context";
type Impact =
  | (typeof mission)[number]
  | (typeof operations)[number]
  | (typeof sourcing)[number];
type Definition = {
  prompt: string;
  why: string;
  method: string;
  impacts: readonly Impact[];
  priority: Priority;
  rank: number;
  blocker?: boolean;
  choices?: readonly string[];
  dimension?: Dimension;
};

function field(
  prompt: string,
  why: string,
  method: string,
  impacts: readonly Impact[],
  rank: number,
  options: Partial<
    Pick<Definition, "priority" | "blocker" | "choices" | "dimension">
  > = {},
): Definition {
  return { prompt, why, method, impacts, rank, priority: "hard", ...options };
}

const missionFields = {
  objective: field(
    "What are you trying to accomplish? Describe what a successful mission delivers.",
    "The mission determines which concepts and checks apply.",
    "Mission demonstration",
    mission,
    110,
    { blocker: true },
  ),
  payloadKind: field(
    "Is the payload for imaging, cargo, or another purpose?",
    "Different payloads need different interfaces and mission checks.",
    "Payload and interface review",
    mission,
    109,
    { blocker: true, choices: ["imaging", "cargo", "other"] },
  ),
  payloadMass: field(
    "How much payload must it carry? Give a mass or range with units.",
    "Payload mass changes useful capacity, energy and structural loads.",
    "Weigh the defined payload configuration",
    [...flight, ...mechanical],
    104,
    { blocker: true, dimension: "mass" },
  ),
  payloadBasis: field(
    "Does the payload mass include the mount, enclosure and payload power supply? State which items are included.",
    "An incomplete mass basis distorts the mass and energy budgets.",
    "Reconcile weighed items against the mass budget",
    [...flight, ...mechanical],
    108,
    { blocker: true },
  ),
  platform: field(
    "Is a platform prescribed, or should concepts be compared? Name any prescribed platform or say compare.",
    "A prescribed platform narrows the trade study.",
    "Concept eligibility review",
    mission,
    101,
    { blocker: true },
  ),
  imagingMode: field(
    "Must the sensor stay over a point, track a moving subject, or scan a corridor? Choose stationary, tracking, corridor or other.",
    "Station keeping and forward mapping admit different platform families.",
    "Review coverage and dwell in the mission profile",
    mission,
    106,
    { blocker: true, choices: ["stationary", "tracking", "corridor", "other"] },
  ),
  imagingGoal: field(
    "What features must the image show, and what resolution, coverage or usable image quality is required?",
    "Image acceptance drives coverage, sensor and verification choices.",
    "Inspect representative imagery against the specified target",
    ["architecture", "stability", "verification"],
    92,
    { blocker: true },
  ),
  imagingSensor: field(
    "Which sensor and lens are required, and what are the field of view, exposure, data rate and power needs?",
    "Optics, storage, electrical load and interfaces drive payload integration.",
    "Payload interface and data capture test",
    [...mission, ...sourcing],
    83,
  ),
  stationaryDwell: field(
    "How long must the sensor remain over each point, and what position error is acceptable during dwell?",
    "Dwell and drift shape platform eligibility and the energy budget.",
    "Measure dwell and position error over a point",
    mission,
    103,
    { blocker: true },
  ),
  corridorCoverage: field(
    "How wide is the corridor, what image overlap is required, and what gaps or repeat passes are acceptable?",
    "Swath and overlap set the flight path, pass count and capture rate.",
    "Measure corridor swath, overlap and coverage",
    mission,
    103,
    { blocker: true },
  ),
  trackingMotion: field(
    "How fast can the subject move, and what tracking error and duration are acceptable?",
    "Subject motion sets the tracking envelope and platform maneuvering needs.",
    "Measure tracking error on a representative trajectory",
    mission,
    103,
    { blocker: true },
  ),
  stability: field(
    "Which matters most: image sharpness, pointing, position hold, vibration or load motion? Give acceptable error, duration and wind, or request a comparison.",
    "Each stability goal requires different evidence and may change the architecture.",
    "Measure the selected errors during representative operation",
    ["architecture", "stability", "performance", "verification"],
    100,
    { blocker: true },
  ),
  cargoEnvelope: field(
    "What are the cargo dimensions, center of mass range, fragility, orientation and possible movement during travel?",
    "Cargo packaging and movement determine the envelope, attachment and loads.",
    "Measure the envelope and inspect loaded restraint",
    mission,
    100,
    { blocker: true },
  ),
  cargoHandling: field(
    "How should the cargo be loaded and unloaded, and what conditions apply at either end?",
    "Handling constraints affect interfaces and the mission sequence.",
    "Demonstrate loading and unloading under the specified conditions",
    mission,
    91,
  ),
  routeDistance: field(
    "What distance is required? Give a value or range with units, or say unknown.",
    "Distance drives phase speeds and energy.",
    "Measure distance on the specified route basis",
    flight,
    98,
    { blocker: true, dimension: "distance" },
  ),
  routeBasis: field(
    "Is the distance a radius, one-way distance or total route? Is the return leg loaded?",
    "A radius and a total route yield different energy and reserve cases.",
    "Review distance and loading for each route leg",
    flight,
    99,
    { blocker: true },
  ),
  duration: field(
    "What mission time is required? Give a value or range with units, or say unknown.",
    "Duration limits energy and time available to complete the work.",
    "Time the defined mission and applicable reserve case",
    flight,
    98,
    { blocker: true, dimension: "duration" },
  ),
  concurrency: field(
    "Must the full payload, distance and time targets all hold on one trip, or do they describe separate tests?",
    "Concurrent targets change the operating point and feasible trade-offs.",
    "Check all required simultaneous targets in their scenarios",
    flight,
    102,
    { blocker: true, choices: ["same-trip", "separate-tests"] },
  ),
  missionPhases: field(
    "How much time is transit, stationary work, reserve and turnaround? Give phase times or ranges.",
    "Phase allocation determines energy, reserve and turnaround cases.",
    "Review and time the phase sequence",
    flight,
    86,
  ),
  site: field(
    "Where does the mission start, operate and finish? Describe terrain and indoor or outdoor operation.",
    "The operating site affects scenarios and local conditions.",
    "Review the operating area and route",
    operations,
    94,
    { blocker: true, priority: "context" },
  ),
  siteElevation: field(
    "What is the operating-site elevation above mean sea level? Give a value or range with units.",
    "Elevation above mean sea level changes atmospheric inputs.",
    "Check operating elevation against site evidence in the MSL datum",
    operations,
    93,
    { blocker: true, dimension: "height", priority: "context" },
  ),
  operatingHeight: field(
    "What height above local ground is required during operation? Give a value or range with units.",
    "Above-ground height determines clearance and coverage over terrain.",
    "Measure clearance in the AGL datum along the operating path",
    operations,
    92,
    { blocker: true, dimension: "height" },
  ),
  weather: field(
    "Which temperature, wind and weather limits must the mission tolerate?",
    "Environmental limits define operating and verification cases.",
    "Check the specified environmental envelope",
    [...operations, "stability"],
    88,
    { blocker: true },
  ),
  infrastructure: field(
    "What launch, landing, road, runway, charging or support infrastructure is available?",
    "Infrastructure can eliminate otherwise feasible concepts.",
    "Review facilities against concept needs",
    flight,
    87,
  ),
  constraints: field(
    "Which hard limits apply to size, transport, noise, redundancy or other constraints?",
    "Hard constraints control concept eligibility.",
    "Review and measure the specified hard constraints",
    mission,
    85,
  ),
  preferences: field(
    "Which preferences can trade, and what matters most when comparing options?",
    "Preferences determine how eligible concepts are ranked.",
    "Compare eligible concepts against the stated priorities",
    ["architecture"],
    67,
    { priority: "preference" },
  ),
  exclusions: field(
    "Are any options explicitly excluded?",
    "Excluded options are omitted from the trade study.",
    "Check that screened concepts respect the exclusions",
    ["architecture"],
    65,
    { priority: "exclusion" },
  ),
  shipCity: field(
    "To which city should parts ship?",
    "Destination changes offers, freight, lead time and vendor eligibility.",
    "Validate destination against supplier shipping terms",
    sourcing,
    78,
    { priority: "context" },
  ),
  shipPin: field(
    "What is the shipping postal code or PIN?",
    "Postal codes affect delivery evidence and freight quotes.",
    "Check delivery and quotes for the shipping postal code",
    sourcing,
    77,
    { priority: "context" },
  ),
  assemblyCity: field(
    "Where will assembly take place?",
    "Assembly location affects shop access and logistics.",
    "Review assembly geography and logistics",
    sourcing,
    76,
    { priority: "context" },
  ),
  vendorRegion: field(
    "Where may vendors be located, and which import rules apply?",
    "Region and import constraints filter eligible offers.",
    "Check vendors and offers against the stated rules",
    sourcing,
    75,
    { priority: "context" },
  ),
  procurement: field(
    "What are the lot size, deadline, preferred processes and available equipment?",
    "Quantity, schedule and shop capability change viable offers and processes.",
    "Check offer quantities, lead times and shop capabilities",
    sourcing,
    74,
  ),
} satisfies Record<string, Definition>;

const part = (
  prompt: string,
  why: string,
  method: string,
  rank = 110,
  impacts: readonly Impact[] = [...mechanical, "verification"],
) => field(prompt, why, method, impacts, rank, { blocker: true });
const projectFields = {
  focus: field(
    "Which part of the project do you want to work on first?",
    "The other items may be existing equipment. Changing focus reopens the technical questions.",
    "Confirm the interview scope",
    mission,
    120,
    { priority: "context", blocker: true },
  ),
  datum: part(
    "Which face, hole or reference point locates the part or person?",
    "A common datum lets the setup be reproduced across variants.",
    "Compare the setup against the chosen datum",
  ),
  repeatability: part(
    "How much position error is acceptable after removing and refitting it? Give a tolerance.",
    "This sets the accuracy needed from the stops and clamps.",
    "Measure repeatability over multiple setups",
  ),
  measurementRange: part(
    "What are you measuring, over what range and at what resolution?",
    "This sets the minimum useful sensor performance.",
    "Verify range and resolution with known inputs",
  ),
  calibration: part(
    "What reference will you use to calibrate the readings and check zero?",
    "A known input helps distinguish drift from a real change.",
    "Compare readings to the reference",
  ),
  pinout: part(
    "Which connectors and pin assignments are fixed? Include signal names and electrical limits.",
    "A connector that fits can still have a different pin order.",
    "Check each pin and its electrical rating against the source drawings",
  ),
  routing: part(
    "What route and branch lengths should each cable follow? Include bend and service space.",
    "The routing determines cut lengths and whether connectors can be serviced.",
    "Check routes and lengths against the installation drawing",
  ),
  thermalTarget: part(
    "What temperature or measurement error is acceptable, and under what heat or sunlight exposure?",
    "The target separates heat removal from shielding a sensor.",
    "Measure temperatures against a reference across the specified conditions",
  ),
  airflow: part(
    "How much airflow is available? Include still air or pressure limits if relevant.",
    "A design that depends on a fan can fail in still air.",
    "Compare airflow and pressure conditions with the proposed design",
  ),
  attachment: part(
    "Where does the mount attach? Give the hole pattern, clamp size or interfaces that must stay fixed.",
    "Fixed interfaces determine which designs will fit without modifying the base.",
    "Check fit against the mating geometry",
  ),
  serviceLoads: part(
    "What loads or vibration must it withstand, and what adjustment or clearance is needed?",
    "Movement, vibration and handling forces can change how the mount performs.",
    "Check load cases, clearance and range of adjustment",
  ),
  envelope: part(
    "What must fit inside and what are the maximum outside dimensions? Include units or a drawing.",
    "Both sets of dimensions matter when checking the available space.",
    "Check dimensions against the available envelope",
  ),
  access: part(
    "Which connectors, tools or fingers need access? How much clearance do they need?",
    "An item can fit in place and still be impossible to insert or remove.",
    "Verify insertion, removal and service clearances",
  ),
  motionRange: part(
    "What motion and travel are required? Specify angles, pivot locations or a sketch of the geometry.",
    "End positions and pivot geometry constrain the moving parts.",
    "Check travel and interference throughout the motion",
  ),
  driveLoad: part(
    "What load, force or torque applies during motion? Include any limit on contact force.",
    "Peak loads can occur between the end positions.",
    "Compare required and available forces over the motion",
  ),
  supports: part(
    "How is the part supported or clamped? Give the free span and cross-section limits.",
    "The support condition determines which structural model applies.",
    "Verify support and section assumptions against the geometry",
  ),
  appliedLoads: part(
    "What load acts on it, where and in which direction? Include force units.",
    "A distributed load and a point load can give different results.",
    "Check deflection and stress for the specified load cases",
  ),
  interfaces: part(
    "What does this connect to, and which interfaces must stay unchanged?",
    "This determines what can be reused.",
    "Check mating interfaces against the original parts",
  ),
  acceptance: part(
    "How would you test the first prototype? Give one result that would count as a pass.",
    "A measurable target makes revisions comparable.",
    "Demonstrate the stated acceptance test",
    105,
    ["verification"],
  ),
  fabrication: field(
    "What tools, materials, budget and build deadline do you have?",
    "Available processes and time constrain what can be built.",
    "Check the proposed process against shop capabilities",
    ["geometry", ...sourcing],
    95,
    { priority: "context" },
  ),
};
const fields = { ...missionFields, ...projectFields };
export type IntakeField = keyof typeof fields;
export type Scope = Impact;
type Quantity = { unit: string; min?: number; max?: number };
type Scalar = string | Quantity | null;
type Source =
  | { kind: "raw-brief"; start: number; end: number; text: string }
  | { kind: "answer"; text: string; reference?: string; date?: string };
type Status =
  "user-confirmed" | "derived" | "proposed" | "disputed" | "unknown";
export type RequirementCard = {
  field: IntakeField;
  value: Scalar;
  status: Status;
  priority: Priority;
  source: Source | null;
  uncertainty: string | null;
  revision: number;
  dependentChecks: readonly Scope[];
  verification: { method: string; passCriterion: string | null };
  datum?: "MSL" | "AGL";
};
type Conflict = { field: IntakeField; reason: string };
export type Amendment = {
  revision: number;
  field: IntakeField;
  previous: RequirementCard;
  answer: RequirementCard;
  attachments: string[];
  invalidated: Scope[];
  reopened: IntakeField[];
  at: string;
};
export type Confirmation = {
  digest: string;
  revision: number;
  mode: "confirmed" | "conditional" | "alternatives-only";
  unresolved: IntakeField[];
  at: string;
};
type Entry =
  | {
      kind: "new";
      version: 1;
      rawBrief: string;
      attachments: string[];
      projectKind?: ProjectKind;
      candidates?: ProjectKind[];
      proposals: RequirementCard[];
      at: string;
    }
  | { kind: "answer"; amendment: Amendment }
  | { kind: "confirm"; confirmation: Confirmation };
type Loaded = { entries: Entry[] };

function definition(key: IntakeField): Definition {
  return fields[key];
}

const units: Record<
  Dimension,
  { canonical: string; factors: Record<string, number> }
> = {
  mass: {
    canonical: "kg",
    factors: { kg: 1, g: 0.001, lb: 0.45359237, lbs: 0.45359237 },
  },
  distance: { canonical: "km", factors: { km: 1, m: 0.001, mi: 1.609344 } },
  duration: {
    canonical: "h",
    factors: {
      h: 1,
      hr: 1,
      hrs: 1,
      hour: 1,
      hours: 1,
      min: 1 / 60,
      minutes: 1 / 60,
      s: 1 / 3600,
      seconds: 1 / 3600,
    },
  },
  height: { canonical: "m", factors: { m: 1, km: 1000, ft: 0.3048 } },
};
const measures = ["payloadMass", "routeDistance", "duration"] as const;
const numberWords = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];
function measurement(s: string) {
  const word = numberWords.indexOf(s.toLowerCase());
  if (word >= 0) return word;
  const number = Number(s);
  if (number === 0 && /[1-9]/.test(s.split(/[eE]/)[0]))
    throw new IntakeError("Threshold is too small to represent");
  return number;
}
const numberPattern = "-?\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?";
const boundsPattern =
  "at\\s+least|at\\s+most|minimum(?:\\s+of)?|maximum(?:\\s+of)?|no\\s+more\\s+than|no\\s+less\\s+than|[<>]=";
const unknownText = /^(?:unknown|i\s+don['’]?t\s+know|unsure|tbd)\.?$/i;
const notApplicable = /^not applicable\.?$/i;

class IntakeError extends Error {
  readonly exitCode: number;

  constructor(message: string, exitCode = 2) {
    super(message);
    this.exitCode = exitCode;
  }
}

function quantity(
  dimension: Dimension,
  unit: string,
  min?: number,
  max?: number,
): Quantity {
  const config = units[dimension];
  const key = unit.toLowerCase();
  if (!Object.hasOwn(config.factors, key))
    throw new IntakeError(`Invalid ${dimension} unit: ${unit}`);
  const factor = config.factors[key];
  const result: Quantity = { unit: config.canonical };
  for (const [side, value] of [
    ["min", min],
    ["max", max],
  ] as const) {
    if (value === undefined) continue;
    const converted = value * factor;
    if (
      !Number.isFinite(converted) ||
      (converted === 0 && value !== 0) ||
      (converted < 0 && dimension !== "height")
    ) {
      throw new IntakeError(`Invalid ${dimension} threshold`);
    }
    result[side] = converted === 0 ? 0 : Number(converted.toPrecision(15));
  }
  return result;
}

function thresholds(dimension: Dimension, input: string, embedded: boolean) {
  // Metres in an unstructured brief often describe clearance or elevation rather than route distance.
  const rawUnits = Object.keys(units[dimension].factors).filter(
    (unit) => dimension !== "distance" || unit !== "m",
  );
  const unitPattern = embedded ? rawUnits.join("|") : "[a-z]+";
  const expression = `(?:(?<bound>${boundsPattern})\\s*)?(?<first>${numberPattern}|${numberWords.join("|")})(?:\\s*(?:–|—|to|-)\\s*(?<last>${numberPattern}|${numberWords.join("|")}))?\\s*(?<unit>${unitPattern})\\b`;
  const pattern = embedded
    ? new RegExp(`(?<![\\w.\\-])${expression}`, "gi")
    : new RegExp(`^\\s*${expression}\\s*$`, "gi");
  return [...input.matchAll(pattern)].map((match) => {
    const { bound, first, last, unit } = match.groups!;
    const number = measurement(first);
    if (bound && last)
      throw new IntakeError("Use one bound or one range per threshold");
    const upper = /^(?:at\s+most|maximum|no\s+more|<=)/i.test(bound ?? "");
    const value = quantity(
      dimension,
      unit,
      upper ? undefined : number,
      last ? measurement(last) : !bound || upper ? number : undefined,
    );
    return {
      value,
      explicit: Boolean(bound || last),
      start: match.index,
      text: match[0],
    };
  });
}

function quantityLabel({ min, max, unit }: Quantity): string {
  if (min === max) return `${min} ${unit}`;
  if (min === undefined) return `at most ${max} ${unit}`;
  if (max === undefined) return `at least ${min} ${unit}`;
  return `between ${min} and ${max} ${unit}`;
}

function makeCard(
  key: IntakeField,
  value: Scalar,
  status: Status,
  source: Source | null,
  revision: number,
  priority = definition(key).priority,
  uncertainty: string | null = null,
): RequirementCard {
  const { impacts, method } = definition(key);
  const datum =
    key === "siteElevation"
      ? "MSL"
      : key === "operatingHeight"
        ? "AGL"
        : undefined;
  return {
    field: key,
    value,
    status,
    priority,
    source,
    uncertainty,
    revision,
    dependentChecks: impacts,
    verification: {
      method,
      passCriterion:
        value === null ||
        value === "not applicable" ||
        status === "disputed" ||
        priority === "context" ||
        priority === "preference"
          ? null
          : `${priority === "exclusion" ? "Exclude" : "Meet"} ${typeof value === "string" ? value : quantityLabel(value)}${datum ? ` (${datum})` : ""}`,
    },
    ...(datum ? { datum } : {}),
  };
}

function payloadThresholds(
  brief: string,
  matches: ReturnType<typeof thresholds>,
) {
  const separator = /[.;,\n]|\b(?:and|but|while|with)\b/i;
  let previousWasPayload = false;
  return matches.filter(({ start, text, explicit }, i) => {
    const previous = matches[i - 1];
    const between = brief.slice(
      previous ? previous.start + previous.text.length : 0,
      start,
    );
    const left = between.split(separator).at(-1)!.trim();
    const right = brief
      .slice(start + text.length, matches[i + 1]?.start)
      .split(separator)[0]
      .trim();
    const context = left + " " + right;
    const component =
      /\b(?:mount|bracket|battery|frame|chassis|enclosure|airframe|adapter)\b/i.test(
        context,
      );
    const payload = /\b(?:payload|cargo)\b/i.test(context);
    const carry = /\b(?:carry|carrying|transport|deliver|lift|haul)\s*$/i.test(
      left,
    );
    // A second bare bound may continue "carry at least 2 kg, at most 3 kg".
    const continuation =
      previousWasPayload &&
      explicit &&
      !left &&
      !right &&
      !/[.;\n]/.test(between);
    previousWasPayload = component
      ? payload && /\b(?:including|includes|inclusive)\b/i.test(context)
      : payload || carry || continuation;
    return previousWasPayload;
  });
}

function rawCards(brief: string): RequirementCard[] {
  return measures.flatMap((key) => {
    const dimension = definition(key).dimension!;
    let matches: ReturnType<typeof thresholds>;
    try {
      matches = thresholds(dimension, brief, true);
      if (key === "payloadMass") matches = payloadThresholds(brief, matches);
    } catch (error) {
      if (error instanceof IntakeError) return [];
      throw error;
    }
    const first = matches[0];
    if (!first) return [];
    const explicit = matches.filter((match) => match.explicit);
    const constraints = explicit.length ? explicit : [first];
    const lower = constraints.flatMap(({ value }) =>
      value.min === undefined ? [] : [value.min],
    );
    const upper = constraints.flatMap(({ value }) =>
      value.max === undefined ? [] : [value.max],
    );
    const value = quantity(
      dimension,
      first.value.unit,
      lower.length ? Math.max(...lower) : undefined,
      upper.length ? Math.min(...upper) : undefined,
    );
    const end =
      matches[matches.length - 1].start +
      matches[matches.length - 1].text.length;
    const conflicting =
      value.min !== undefined &&
      value.max !== undefined &&
      value.min > value.max;
    // A generic brief can contain multiple scenarios. Keep repeated targets unresolved until scoped by the user.
    const ambiguous = matches.length > 1 && explicit.length !== matches.length;
    return [
      makeCard(
        key,
        value,
        conflicting ? "disputed" : "proposed",
        {
          kind: "raw-brief",
          start: first.start,
          end,
          text: brief.slice(first.start, end),
        },
        1,
        definition(key).priority,
        conflicting
          ? "The lower threshold exceeds the upper threshold. Clarify or assign separate scenarios."
          : ambiguous
            ? "Several measurements appear in the brief. Identify the relevant threshold and scenario."
            : "Candidate threshold extracted from the brief. Confirm the threshold and what it measures.",
      ),
    ];
  });
}

const keys = Object.keys(fields) as IntakeField[];
const priorities = ["hard", "preference", "exclusion", "context"] as const;

export type AnswerInput =
  | string
  | {
      value: Scalar;
      priority?: Priority;
      uncertainty?: string;
      reference?: string;
      date?: string;
      attachments?: string[];
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function strings(value: unknown, label: string): string[] {
  if (
    !Array.isArray(value) ||
    value.some((item: unknown) => typeof item !== "string" || !item.trim())
  ) {
    throw new IntakeError(`${label} must be an array of nonblank strings`);
  }
  return [...new Set(value as string[])];
}

function parseAnswer(
  key: IntakeField,
  input: unknown,
  revision: number,
  previous: RequirementCard,
) {
  const data: Record<string, unknown> =
    typeof input === "string"
      ? { value: input }
      : (input as Record<string, unknown>);
  const allowed = [
    "value",
    "priority",
    "uncertainty",
    "reference",
    "date",
    "attachments",
  ];
  if (
    !isRecord(data) ||
    !Object.hasOwn(data, "value") ||
    Object.keys(data).some((property) => !allowed.includes(property))
  ) {
    throw new IntakeError(
      "Supply a text answer or an answer object with a value and optional metadata",
    );
  }
  for (const name of ["uncertainty", "reference", "date"] as const) {
    const item = data[name];
    if (item !== undefined && (typeof item !== "string" || !item.trim())) {
      throw new IntakeError(`${name} must be nonblank text`);
    }
  }
  if (
    data.priority !== undefined &&
    !priorities.includes(data.priority as Priority)
  ) {
    throw new IntakeError(`Priority must be one of ${priorities.join(", ")}`);
  }
  const priority = (data.priority as Priority | undefined) ?? previous.priority;
  const attachments =
    data.attachments === undefined
      ? []
      : strings(data.attachments, "attachments");
  const { dimension, choices } = definition(key);
  const raw = data.value;
  const source: Source = {
    kind: "answer",
    text: typeof raw === "string" ? raw : JSON.stringify(raw),
    ...(typeof data.reference === "string"
      ? { reference: data.reference }
      : {}),
    ...(typeof data.date === "string" ? { date: data.date } : {}),
  };
  let value: Scalar;
  if (
    raw === null ||
    (typeof raw === "string" && unknownText.test(raw.trim()))
  ) {
    value = null;
  } else if (
    typeof raw === "string" &&
    notApplicable.test(raw.trim()) &&
    key !== "objective"
  ) {
    value = "not applicable";
  } else if (dimension) {
    if (typeof raw === "string") {
      const explicitDatum =
        dimension === "height" ? /\s+(AMSL|MSL|AGL)\s*$/i.exec(raw) : null;
      if (explicitDatum) {
        const isAgl = explicitDatum[1].toUpperCase() === "AGL";
        if (isAgl !== (key === "operatingHeight"))
          throw new IntakeError(
            `Use the ${key === "operatingHeight" ? "AGL" : "MSL"} datum for ${key}`,
          );
      }
      const measure = explicitDatum ? raw.slice(0, explicitDatum.index) : raw;
      const [match] = thresholds(dimension, measure, false);
      if (!match)
        throw new IntakeError(
          "Give a threshold with units, a range such as 10–20 kg, or unknown",
        );
      value = match.value;
    } else {
      if (
        !isRecord(raw) ||
        typeof raw.unit !== "string" ||
        (raw.min === undefined && raw.max === undefined) ||
        (raw.min !== undefined && typeof raw.min !== "number") ||
        (raw.max !== undefined && typeof raw.max !== "number") ||
        Object.keys(raw).some(
          (property) => !["unit", "min", "max"].includes(property),
        )
      ) {
        throw new IntakeError(
          "A structured threshold needs a unit and numeric min or max",
        );
      }
      value = quantity(dimension, raw.unit, raw.min, raw.max);
    }
    if (
      key === "operatingHeight" &&
      ((value.min ?? 0) < 0 || (value.max ?? 0) < 0)
    ) {
      throw new IntakeError(
        "Operating height above ground must be nonnegative",
      );
    }
  } else {
    if (typeof raw !== "string" || !raw.trim())
      throw new IntakeError("Give nonblank text or unknown");
    value = raw.trim();
    if (choices) {
      value = value.toLowerCase();
      if (!choices.includes(value))
        throw new IntakeError(`Choose ${choices.join(", ")} or unknown`);
    }
  }

  const disputed =
    value !== null &&
    typeof value !== "string" &&
    value.min !== undefined &&
    value.max !== undefined &&
    value.min > value.max;
  const unchanged =
    previous.status === "user-confirmed" &&
    previous.source?.kind === "answer" &&
    digest(previous.value) === digest(value);
  const uncertainty =
    typeof data.uncertainty === "string"
      ? data.uncertainty
      : unchanged
        ? previous.uncertainty
        : null;
  const reason = "The lower threshold exceeds the upper threshold.";
  const compareStability =
    key === "stability" &&
    typeof value === "string" &&
    /^(?:compare|request a comparison)\.?$/i.test(value);
  return {
    card: makeCard(
      key,
      compareStability ? null : value,
      disputed
        ? "disputed"
        : value === null || compareStability
          ? "unknown"
          : "user-confirmed",
      unchanged
        ? {
            ...previous.source,
            ...source,
            text: previous.source?.text ?? source.text,
          }
        : source,
      revision,
      priority,
      disputed
        ? [reason, uncertainty].filter(Boolean).join(" ")
        : compareStability
          ? "Comparison requested before setting a stability criterion."
          : uncertainty,
    ),
    attachments,
  };
}

function activeFields(
  cards: Record<IntakeField, RequirementCard>,
): IntakeField[] {
  const kind = cards.payloadKind.value;
  const mode = cards.imagingMode.value;
  return keys.filter((key) => {
    if (!Object.hasOwn(missionFields, key)) return false;
    switch (key) {
      case "imagingMode":
      case "imagingGoal":
      case "imagingSensor":
        return kind === "imaging";
      case "stationaryDwell":
        return kind === "imaging" && mode === "stationary";
      case "corridorCoverage":
        return kind === "imaging" && mode === "corridor";
      case "trackingMotion":
        return kind === "imaging" && mode === "tracking";
      case "cargoEnvelope":
      case "cargoHandling":
        return kind === "cargo";
      default:
        return true;
    }
  });
}

const branches: Partial<Record<IntakeField, IntakeField[]>> = {
  objective: [
    "payloadKind",
    "platform",
    "concurrency",
    "routeBasis",
    "missionPhases",
    "imagingMode",
    "imagingGoal",
    "imagingSensor",
    "stability",
    "stationaryDwell",
    "corridorCoverage",
    "trackingMotion",
    "cargoEnvelope",
    "cargoHandling",
  ],
  payloadKind: [
    "platform",
    "payloadBasis",
    "imagingMode",
    "imagingGoal",
    "imagingSensor",
    "stability",
    "stationaryDwell",
    "corridorCoverage",
    "trackingMotion",
    "cargoEnvelope",
    "cargoHandling",
  ],
  imagingMode: [
    "platform",
    "stability",
    "stationaryDwell",
    "corridorCoverage",
    "trackingMotion",
  ],
  site: ["siteElevation", "operatingHeight", "weather", "infrastructure"],
};

function prescribedComparison(
  cards: Record<IntakeField, RequirementCard>,
): string[] {
  if (
    cards.payloadKind.value === "imaging" &&
    cards.imagingMode.value === "stationary"
  ) {
    return [
      "If the platform itself must hold position, screen out conventional fixed-wing-only flight for that phase. Confirm dwell and allowable drift.",
    ];
  }
  if (
    cards.payloadKind.value === "imaging" &&
    cards.imagingMode.value === "corridor"
  ) {
    return [
      "Include forward-flight concepts in the comparison, subject to corridor coverage and launch or landing constraints.",
    ];
  }
  return [];
}

function derivedAverageSpeed(cards: Record<IntakeField, RequirementCard>) {
  const { routeDistance, duration, routeBasis, concurrency } = cards;
  if (
    routeDistance.status !== "user-confirmed" ||
    duration.status !== "user-confirmed" ||
    concurrency.value !== "same-trip" ||
    typeof routeBasis.value !== "string" ||
    !/^total[ -]route\b/i.test(routeBasis.value)
  )
    return null;
  const distance = routeDistance.value;
  const time = duration.value;
  if (
    !distance ||
    typeof distance === "string" ||
    !time ||
    typeof time === "string" ||
    distance.min === undefined ||
    distance.min !== distance.max ||
    time.min === undefined ||
    time.min !== time.max ||
    time.min <= 0
  )
    return null;
  const value = distance.min / time.min;
  if (!Number.isFinite(value)) return null;
  return {
    status: "derived" as const,
    value,
    unit: "km/h",
    includesStops: true,
    sources: [
      "routeDistance",
      "duration",
      "routeBasis",
      "concurrency",
    ] as const,
  };
}

function digest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function projectView(id: string, entries: Entry[]) {
  const first = entries[0];
  if (first?.kind !== "new" || first.version !== 1)
    throw new Error("Invalid or unsupported intake history");
  const cards = Object.fromEntries(
    keys.map((key) => [key, makeCard(key, null, "unknown", null, 1)]),
  ) as Record<IntakeField, RequirementCard>;
  for (const card of first.proposals) cards[card.field] = card;
  const attachments = [...first.attachments];
  const answers: Amendment[] = [];
  const confirmations: Confirmation[] = [];
  let revision = 1;
  for (const entry of entries.slice(1)) {
    if (entry.kind === "confirm") confirmations.push(entry.confirmation);
    if (entry.kind !== "answer") continue;
    const { amendment } = entry;
    revision = amendment.revision;
    cards[amendment.field] = amendment.answer;
    for (const key of amendment.reopened) {
      cards[key] = makeCard(
        key,
        null,
        "unknown",
        null,
        revision,
        cards[key].priority,
        `Reopened after ${amendment.field} changed.`,
      );
    }
    answers.push(amendment);
    attachments.push(...amendment.attachments);
  }
  const kind =
    first.candidates?.find((k) => k === cards.focus.value) ?? first.projectKind;
  const active: IntakeField[] = kind
    ? [
        ...(first.candidates ? ["focus" as const] : []),
        ...projectDetails(kind).inputs,
        "acceptance",
        "fabrication",
        "constraints",
        "preferences",
        "exclusions",
        "shipCity",
        "shipPin",
        "assemblyCity",
        "vendorRegion",
        "procurement",
      ]
    : activeFields(cards);
  const dwell = cards.stationaryDwell.value;
  const total = cards.duration.value;
  if (
    active.includes("stationaryDwell") &&
    typeof dwell === "string" &&
    cards.concurrency.value === "same-trip" &&
    total &&
    typeof total !== "string" &&
    total.max !== undefined
  ) {
    const intervals = thresholds("duration", dwell, true);
    const route = cards.routeDistance.value;
    const needsTransit =
      route && typeof route !== "string" && (route.min ?? 0) > 0;
    if (
      intervals.some(
        ({ value: { min } }) =>
          min !== undefined &&
          (min > total.max! || (needsTransit && min === total.max)),
      )
    ) {
      cards.stationaryDwell = {
        ...cards.stationaryDwell,
        status: "disputed",
        uncertainty:
          "Stationary dwell exceeds the time available for this trip including travel. Revise dwell or mission duration.",
      };
    }
  }
  const unresolved = active.filter(
    (key) =>
      cards[key].status !== "user-confirmed" && cards[key].status !== "derived",
  );
  const blockers = unresolved.filter((key) => definition(key).blocker);
  const conflicts: Conflict[] = active
    .filter((key) => cards[key].status === "disputed")
    .map((key) => ({
      field: key,
      reason: cards[key].uncertainty ?? "Conflicting thresholds",
    }));
  const questions = unresolved
    .filter(
      (key) => cards[key].status !== "unknown" || cards[key].source === null,
    )
    .sort(
      (a, b) =>
        Number(cards[b].status === "disputed") -
          Number(cards[a].status === "disputed") ||
        questionRank(b) - questionRank(a),
    )
    .slice(0, 3)
    .map((key) => {
      const { prompt, why, choices } = definition(key);
      return {
        field: key,
        prompt,
        why,
        ...(key === "focus"
          ? { choices: first.candidates }
          : choices
            ? { choices }
            : {}),
        allowsUnknown: true,
      };
    });
  const activeCards = active.map((key) => cards[key]);
  const scenario = {
    pairTargets: cards.concurrency.value,
    routeBasis: cards.routeBasis.value,
    phases: cards.missionPhases.value,
    imagingMode:
      cards.payloadKind.value === "imaging" ? cards.imagingMode.value : null,
    averageSpeed: derivedAverageSpeed(cards),
  };
  const brief = {
    version: first.version,
    id,
    revision,
    rawBrief: first.rawBrief,
    ...(kind ? { projectKind: kind } : {}),
    attachments: [...new Set(attachments)],
    cards: activeCards,
    hardRequirements: activeCards.filter(
      (card) =>
        card.priority === "hard" &&
        card.status === "user-confirmed" &&
        card.verification.passCriterion !== null,
    ),
    preferences: activeCards.filter(
      (card) =>
        card.priority === "preference" && card.status === "user-confirmed",
    ),
    exclusions: activeCards.filter(
      (card) =>
        card.priority === "exclusion" && card.status === "user-confirmed",
    ),
    scenario,
    provisionalAssumptions: activeCards.filter(
      (card) => card.status === "proposed",
    ),
    unresolved,
    blockers,
    conflicts,
    comparisonNotes: prescribedComparison(cards),
  };
  const currentDigest = digest(brief);
  const confirmation =
    confirmations.findLast((item) => item.digest === currentDigest) ?? null;
  const previousReview = confirmations.at(-1);
  const pending = answers.filter(
    (answer) => answer.revision > (previousReview?.revision ?? revision),
  );
  return {
    ...brief,
    digest: currentDigest,
    questions,
    confirmation,
    answers,
    confirmations,
    changePreview: {
      latest: answers.at(-1) ?? null,
      sinceLastReview: pending.map((answer) => answer.field),
      invalidatedSinceLastReview: [
        ...new Set(pending.flatMap((answer) => answer.invalidated)),
      ],
    },
    ...(kind
      ? {
          project: {
            kind,
            label: projectDetails(kind).label,
            scope:
              "This interview records requirements for export. CAD generation and simulation are unavailable from this brief.",
          },
        }
      : {}),
    actions: ["confirm", "edit", "explore-alternatives-only"] as const,
  };

  function questionRank(key: IntakeField) {
    if (key === "payloadMass" && cards.payloadMass.source === null) return 108;
    if (key === "payloadBasis" && cards.payloadMass.value === null) return 104;
    return definition(key).rank;
  }
}

export type IntakeView = ReturnType<typeof projectView>;

const idPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const entryPattern = /^\d{10}\.json$/;

/** Immutable journal stored under `<root>/intake/<id>`. Read or mutate through these functions. */
export function intakeStore(root = process.env.HARDCODE_RUNS || "runs") {
  const base = resolve(root, "intake");

  function directory(id: string) {
    if (!idPattern.test(id)) throw new IntakeError("Invalid intake ID");
    return resolve(base, id);
  }

  function filename(sequence: number) {
    return `${String(sequence).padStart(10, "0")}.json`;
  }

  async function load(id: string): Promise<Loaded> {
    const path = directory(id);
    let names: string[];
    try {
      names = (await readdir(path))
        .filter((name) => entryPattern.test(name))
        .sort();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        throw new IntakeError(`Unknown intake: ${id}`, 3);
      throw error;
    }
    if (names.length === 0) throw new IntakeError(`Unknown intake: ${id}`, 3);
    const entries: Entry[] = [];
    for (const [index, name] of names.entries()) {
      if (name !== filename(index + 1))
        throw new Error("Intake journal has a missing entry");
      entries.push(
        JSON.parse(await readFile(resolve(path, name), "utf8")) as Entry,
      );
    }
    return { entries };
  }

  async function append(id: string, sequence: number, entry: Entry) {
    const path = directory(id);
    const temporary = resolve(path, `.pending-${randomUUID()}`);
    const handle = await open(temporary, "wx", 0o600);
    try {
      try {
        await handle.writeFile(`${JSON.stringify(entry)}\n`, "utf8");
        await handle.sync();
      } finally {
        await handle.close();
      }
      // Publishing via a hard link makes the event visible in one step and refuses to overwrite a concurrent event.
      await link(temporary, resolve(path, filename(sequence)));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") {
        throw new IntakeError(
          "Intake changed concurrently. Show it and retry against the current revision.",
          4,
        );
      }
      throw error;
    } finally {
      await unlink(temporary);
    }
  }

  async function create(
    rawBrief: string,
    providedAttachments: string[] = [],
    requestedKind?: string,
  ): Promise<IntakeView> {
    if (typeof rawBrief !== "string" || !rawBrief.trim())
      throw new IntakeError("A nonblank raw brief is required");
    if (
      requestedKind !== undefined &&
      (typeof requestedKind !== "string" ||
        !Object.hasOwn(projectOptions, requestedKind))
    )
      throw new IntakeError("Unknown project type");
    const candidates =
      requestedKind === undefined
        ? suggestProjects(rawBrief)
        : requestedKind === "mission"
          ? []
          : [requestedKind as ProjectKind];
    const projectKind = candidates[0];
    const attachments = strings(providedAttachments, "attachments");
    const id = randomUUID();
    const entry: Entry = {
      kind: "new",
      version: 1,
      rawBrief,
      attachments,
      ...(projectKind ? { projectKind } : {}),
      ...(candidates.length > 1 ? { candidates } : {}),
      proposals: projectKind ? [] : rawCards(rawBrief),
      at: new Date().toISOString(),
    };
    const view = projectView(id, [entry]);
    await mkdir(base, { recursive: true });
    await mkdir(directory(id), { mode: 0o700 });
    await append(id, 1, entry);
    return view;
  }

  async function show(id: string): Promise<IntakeView> {
    return projectView(id, (await load(id)).entries);
  }

  async function answer(
    id: string,
    key: IntakeField,
    input: AnswerInput,
    expectedDigest?: string,
  ): Promise<IntakeView> {
    if (!Object.hasOwn(fields, key))
      throw new IntakeError(`Unknown intake field: ${key}`);
    const { entries } = await load(id);
    const current = projectView(id, entries);
    if (expectedDigest !== undefined) requireDigest(current, expectedDigest);
    const previous = current.cards.find((card) => card.field === key);
    if (!previous)
      throw new IntakeError(
        `${key} is unavailable for the current interview branch`,
      );
    const revision = current.revision + 1;
    const { card, attachments } = parseAnswer(key, input, revision, previous);
    const first = entries[0];
    if (
      key === "focus" &&
      card.value !== null &&
      (first.kind !== "new" || !first.candidates?.some((k) => k === card.value))
    )
      throw new IntakeError("Choose one of the suggested interview types");
    if (
      current.project &&
      definition(key).blocker &&
      (card.value === "not applicable" || card.priority !== previous.priority)
    )
      throw new IntakeError(
        "Give the required input or answer unknown to leave it open",
      );
    const freshAttachments = attachments.filter(
      (attachment) => !current.attachments.includes(attachment),
    );
    if (
      digest(card) === digest({ ...previous, revision }) &&
      freshAttachments.length === 0
    )
      return current;
    const interpretationChanged =
      digest([previous.value, previous.status]) !==
      digest([card.value, card.status]);
    const reopened =
      key === "focus" &&
      current.project &&
      first.kind === "new" &&
      (card.value ?? first.projectKind) !== current.project.kind
        ? current.cards
            .filter(
              (c) =>
                c.source !== null &&
                (c.field === "acceptance" ||
                  projectDetails(current.project!.kind).inputs.some(
                    (input) => input === c.field,
                  )),
            )
            .map((c) => c.field)
        : interpretationChanged && previous.source !== null
          ? (branches[key] ?? []).filter((dependent) =>
              current.cards.some(
                (candidate) =>
                  candidate.field === dependent && candidate.source !== null,
              ),
            )
          : [];
    const amendment: Amendment = {
      revision,
      field: key,
      previous,
      answer: card,
      attachments,
      invalidated: [
        ...new Set([
          ...card.dependentChecks,
          ...reopened.flatMap((name) => definition(name).impacts),
        ]),
      ],
      reopened,
      at: new Date().toISOString(),
    };
    const entry: Entry = { kind: "answer", amendment };
    await append(id, entries.length + 1, entry);
    return projectView(id, [...entries, entry]);
  }

  async function confirm(
    id: string,
    expectedDigest: string,
    explore = false,
  ): Promise<IntakeView> {
    const { entries } = await load(id);
    const view = projectView(id, entries);
    requireDigest(view, expectedDigest);
    if (view.conflicts.length && !explore)
      throw new IntakeError(
        "Resolve disputed thresholds before confirming, or choose alternatives-only",
        5,
      );
    const mode = explore
      ? "alternatives-only"
      : view.blockers.length
        ? "conditional"
        : "confirmed";
    if (view.confirmation?.mode === mode) return view;
    const entry: Entry = {
      kind: "confirm",
      confirmation: {
        digest: view.digest,
        revision: view.revision,
        mode,
        unresolved: view.unresolved,
        at: new Date().toISOString(),
      },
    };
    await append(id, entries.length + 1, entry);
    return projectView(id, [...entries, entry]);
  }

  return {
    projectOptions,
    create,
    show,
    answer,
    confirm,
    exportStrictDoc: async (id: string) => renderStrictDoc(await show(id)),
  };
}

function requireDigest(view: IntakeView, expected: string) {
  if (expected !== view.digest)
    throw new IntakeError(
      `Brief digest mismatch. Current digest: ${view.digest}`,
      4,
    );
}

function strictDocLiteral(value: unknown): string {
  return JSON.stringify(value).replace(
    /[\u007f-\u009f\u2028\u2029<>&`]/gu,
    (character) =>
      `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

/** Render a revision snapshot. User data is represented as JSON literals on physical single lines. */
export function renderStrictDoc(view: IntakeView): string {
  const document = [
    "[DOCUMENT]",
    "TITLE: Hardcode intake",
    "",
    "[TEXT]",
    "STATEMENT: >>>",
    `Intake ${view.id}, revision ${view.revision}, digest ${view.digest}`,
    `Decision: ${view.confirmation?.mode ?? "unconfirmed"}`,
    ...(view.project
      ? [`Project: ${view.project.label}`, view.project.scope]
      : []),
    `Raw brief: ${strictDocLiteral(view.rawBrief)}`,
    `Attachments: ${strictDocLiteral(view.attachments)}`,
    `Scenario inputs: ${strictDocLiteral(view.scenario)}`,
    `Unresolved fields: ${strictDocLiteral(view.unresolved)}`,
    `Unresolved blockers: ${strictDocLiteral(view.blockers)}`,
    `Disputes: ${strictDocLiteral(view.conflicts)}`,
    "<<<",
    "",
  ];
  for (const card of view.cards) {
    const title = `${card.field} (${card.priority}, ${card.status})`;
    const statement = `Value: ${strictDocLiteral(card.value)}${card.datum ? ` (${card.datum})` : ""}`;
    const evidence = [
      `Verification method: ${card.verification.method}`,
      `Pass criterion: ${strictDocLiteral(card.verification.passCriterion)}`,
      `Source: ${strictDocLiteral(card.source)}`,
      `Uncertainty: ${strictDocLiteral(card.uncertainty)}`,
      `Revision: ${card.revision}`,
      `Dependent checks: ${strictDocLiteral(card.dependentChecks)}`,
    ];
    if (
      card.status === "user-confirmed" &&
      card.verification.passCriterion !== null
    ) {
      document.push(
        "[REQUIREMENT]",
        `UID: INTAKE-${view.id}-${card.field}`,
        `TITLE: ${title}`,
        `STATEMENT: ${statement}`,
        "COMMENT: >>>",
        ...evidence,
        "<<<",
        "",
      );
    } else {
      document.push(
        "[TEXT]",
        "STATEMENT: >>>",
        title,
        statement,
        ...evidence,
        "<<<",
        "",
      );
    }
  }
  return `${document.join("\n")}\n`;
}

const usage = `Usage:
  node src/intake.ts new <brief> [--attach <reference>]...
  node src/intake.ts new --file <brief-file> [--attach <reference>]...
  node src/intake.ts show <id>
  node src/intake.ts answer <id> <field> <text> [--expected <digest>]
  node src/intake.ts answer <id> <field> --json <answer-object> [--expected <digest>]
  node src/intake.ts answer <id> <field> --file <answer-json-file> [--expected <digest>]
  node src/intake.ts confirm <id> <expected-digest> [--explore]
  node src/intake.ts export <id>

For new briefs use --type followed by one of: ${Object.keys(projectOptions).join(", ")} or omit for automatic selection.
Answer unknown to skip a question, not applicable when it does not apply, or use a range such as "10 to 20 kg".
An answer object accepts value, priority, uncertainty, reference, date and attachments.
Export writes StrictDoc to stdout. Other commands write JSON to stdout.`;

function required(input: string | undefined): string {
  if (input === undefined) throw new IntakeError(usage);
  return input;
}

function parseJsonAnswer(source: string): AnswerInput {
  try {
    return JSON.parse(source) as AnswerInput;
  } catch {
    throw new IntakeError("Invalid answer JSON");
  }
}

async function main(args: string[]) {
  const [command, ...rest] = args;
  const store = intakeStore();
  let view: IntakeView;
  switch (command) {
    case "--help":
    case "-h":
      process.stdout.write(`${usage}\n`);
      return;
    case "new": {
      const brief =
        rest[0] === "--file"
          ? await readFile(required(rest[1]), "utf8")
          : required(rest[0]);
      const attachments: string[] = [];
      let requestedKind: string | undefined;
      for (
        let index = rest[0] === "--file" ? 2 : 1;
        index < rest.length;
        index += 2
      ) {
        if (rest[index] === "--type" && !requestedKind) {
          requestedKind = required(rest[index + 1]);
          continue;
        }
        if (rest[index] !== "--attach") throw new IntakeError(usage);
        attachments.push(required(rest[index + 1]));
      }
      view = await store.create(brief, attachments, requestedKind);
      break;
    }
    case "show":
      if (rest.length !== 1) throw new IntakeError(usage);
      view = await store.show(rest[0]);
      break;
    case "answer": {
      const [id, key, token] = rest;
      const flagged = token === "--json" || token === "--file";
      const options = rest.slice(flagged ? 4 : 3);
      if (
        options.length &&
        (options.length !== 2 || options[0] !== "--expected")
      )
        throw new IntakeError(usage);
      const answer =
        token === "--file"
          ? parseJsonAnswer(await readFile(required(rest[3]), "utf8"))
          : token === "--json"
            ? parseJsonAnswer(required(rest[3]))
            : required(token);
      view = await store.answer(
        required(id),
        required(key) as IntakeField,
        answer,
        options[1],
      );
      break;
    }
    case "confirm":
      if (rest.length !== 2 && !(rest.length === 3 && rest[2] === "--explore"))
        throw new IntakeError(usage);
      view = await store.confirm(rest[0], rest[1], rest[2] === "--explore");
      break;
    case "export":
      if (rest.length !== 1) throw new IntakeError(usage);
      process.stdout.write(await store.exportStrictDoc(rest[0]));
      return;
    default:
      throw new IntakeError(usage);
  }
  process.stdout.write(`${JSON.stringify(view, null, 2)}\n`);
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = error instanceof IntakeError ? error.exitCode : 1;
  });
}
