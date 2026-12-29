// Classify the work requested, never the vehicle or the user's intent to approve it.
// Rules apply only when creating a new brief. The journal pins the selected family.
const families = {
  fixture: {
    label: "Jig or fixture",
    match: /\b(jigs?|fixtures?|mock[- ]?ups?|locating nests?|workholding)\b/i,
    inputs: ["datum", "repeatability"],
  },
  test: {
    label: "Measurement or test rig",
    match:
      /\b(test (rig|bench|stand)|wind tunnel balance|load cell|dynamometer|measurement bench|calibration rig)\b/i,
    inputs: ["measurementRange", "calibration"],
  },
  wiring: {
    label: "Wiring or cables",
    match: /\b(harness(es)?|pinouts?|cable (assembly|loom)|wiring)\b/i,
    inputs: ["pinout", "routing"],
  },
  thermal: {
    label: "Thermal management",
    match:
      /\b(heat sink|heatsink|thermal management|radiation shield|radiator|cooling duct|air duct|cooling fan)s?\b/i,
    inputs: ["thermalTarget", "airflow"],
  },
  mount: {
    label: "Mount or bracket",
    match:
      /\b(mount|mounting (plate|bracket)|bracket|holder|isolator|adapter plate)s?\b/i,
    inputs: ["attachment", "serviceLoads"],
  },
  enclosure: {
    label: "Enclosure or packaging",
    match:
      /\b(enclosure|housing|tray|organizer|bezel|case for|tool insert|battery box|electronics box|chassis)s?\b/i,
    inputs: ["envelope", "access"],
  },
  motion: {
    label: "Moving mechanism",
    match:
      /\b(gripper|wishbone|suspension|linkage|gearbox|actuator|tracker|gimbal|servo|robot arm|mechanism|pan.tilt)s?\b/i,
    inputs: ["motionRange", "driveLoad"],
  },
  structure: {
    label: "Structural part",
    match:
      /\b(cantilever|shelf|shelves|beam|truss|load.bearing|deflection|spar)s?\b/i,
    inputs: ["supports", "appliedLoads"],
  },
  hardware: {
    label: "Other hardware",
    match:
      /\b(prototype|hardware|3d.print\w*|pcb|motor|sensor|mechanical|machine|robot|device)s?\b/i,
    inputs: ["envelope", "interfaces"],
  },
} as const;
export type ProjectKind = keyof typeof families;
export const projectOptions = {
  mission: "Vehicle or payload mission",
  ...Object.fromEntries(
    Object.entries(families).map(([name, info]) => [name, info.label]),
  ),
};
export const projectDetails = (kind: ProjectKind) => families[kind];
export function suggestProjects(brief: string): ProjectKind[] {
  if (
    /\b(?:design|build|make|create|need|want|replace|develop|only)\s+(?:(?:an?|the|new|custom|mounting|payload)\s+)*brackets?\b/i.test(
      brief,
    )
  )
    return ["mount"];
  // Preserve the mission interview for a trip that mentions components in passing.
  if (
    /\b(?:fly|carry|deliver|transport|survey|map)\b.*\b(?:km|kilomet(?:er|re)s?|route|corridor|payload)\b/is.test(
      brief,
    )
  )
    return [];
  const matches = (text: string) =>
    (Object.keys(families) as ProjectKind[])
      .filter((k) => k !== "hardware" && families[k].match.test(text))
      .sort(
        (a, b) =>
          text.search(families[a].match) - text.search(families[b].match),
      );
  // Give the requested object precedence over equipment named in the background.
  const task = brief.match(
    /\b(?:build|design|make|create|need|want|replace|develop)\b[^.!?\n]*/i,
  )?.[0];
  const candidates = [
    ...new Set([...(task ? matches(task) : []), ...matches(brief)]),
  ];
  if (candidates.length) return candidates;
  if (/\b(payload|endurance|flight|mission|aircraft|drone)\b/i.test(brief))
    return [];
  return families.hardware.match.test(brief) || task ? ["hardware"] : [];
}
