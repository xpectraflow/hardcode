import { mountMesh, parseStl } from "./mesh.js";

const workspace = document.querySelector("#workspace");
const notice = document.querySelector("#notice");
const params = new URLSearchParams(location.search);
const view = params.get("view") === "runs" ? "runs" : "brief";
document.querySelector(`#${view}-nav`).setAttribute("aria-current", "page");

function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(
    ...children
      .flat(Infinity)
      .filter(
        (value) => value !== null && value !== undefined && value !== false,
      ),
  );
  return node;
}

function button(text, action, className = "button") {
  const node = el("button", className, text);
  node.type = "button";
  if (action) node.addEventListener("click", action);
  return node;
}

function link(text, href, className) {
  const node = el("a", className, text);
  node.href = href;
  return node;
}

function heading(title, description, action) {
  return el(
    "div",
    "workspace-heading",
    el(
      "div",
      "",
      el("h1", "", title),
      typeof description === "string"
        ? description && el("p", "muted", description)
        : description,
    ),
    action,
  );
}

function panel(title, content, action, subtitle) {
  return el(
    "section",
    "panel",
    el(
      "div",
      "panel-header",
      el(
        "div",
        "",
        el("h2", "", title),
        subtitle && el("p", "muted", subtitle),
      ),
      action,
    ),
    content,
  );
}

function details(title, content) {
  return el("details", "", el("summary", "", title), content);
}

function badge(status) {
  const kind = typeof status === "string" ? status : "unknown";
  return el(
    "span",
    `badge ${kind.replace(/[^a-z_-]/gi, "")}`,
    statusLabel(kind),
  );
}

function statusLabel(kind) {
  const label = kind.replace(/[-_]/g, " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function words(name) {
  return statusLabel(
    String(name)
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .toLowerCase(),
  );
}

function showNotice(message) {
  notice.hidden = !message;
  notice.textContent = message || "";
}

function info(rows) {
  return el(
    "dl",
    "",
    rows.map(([label, value]) => [
      el("dt", "", label),
      el("dd", "", value ?? "—"),
    ]),
  );
}

function format(value, precision = 5) {
  return value === null || value === undefined
    ? "—"
    : typeof value === "number"
      ? new Intl.NumberFormat(undefined, {
          maximumSignificantDigits: precision,
        }).format(value)
      : String(value);
}

function date(value) {
  const timestamp = new Date(value);
  return value && Number.isFinite(timestamp.getTime())
    ? timestamp.toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";
}

async function request(path, input) {
  const response = await fetch(
    path,
    input === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        },
  );
  const data = await response.json();
  if (!response.ok)
    throw Object.assign(new Error(data.error ?? "Request failed."), {
      status: response.status,
    });
  return data;
}

function setQuery(key, value) {
  if (value === null) params.delete(key);
  else params.set(key, value);
  history.replaceState(null, "", `?${params.toString()}`);
}

function fieldLabel(text, input) {
  return el("label", "stack-tight", text, input);
}

function textArea(rows, maxlength, placeholder = "") {
  const node = el("textarea");
  Object.assign(node, { rows, maxLength: maxlength, placeholder });
  return node;
}

function fromLocal(key) {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function toLocal(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Storage may be unavailable in private browsing. */
  }
}

function valueLabel(value) {
  if (value === null || value === undefined) return "Unspecified";
  if (typeof value === "object" && "unit" in value) {
    const { min, max, unit } = value;
    if (min !== undefined && max !== undefined && min !== max)
      return `${min}–${max} ${unit}`;
    if (min === undefined && max !== undefined) return `≤ ${max} ${unit}`;
    if (max === undefined && min !== undefined) return `≥ ${min} ${unit}`;
    if (min !== undefined) return `${min} ${unit}`;
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

const references = (text) =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
let intake;
let intakeEnabled;
let projectOptions;
let examples = [];
let pendingIntake = false;

async function intakeMutation(path, input, focusId) {
  if (pendingIntake) return;
  showNotice();
  pendingIntake = true;
  const forms = workspace.querySelectorAll("button, textarea, select");
  const previouslyEnabled = [...forms].filter((item) => !item.disabled);
  previouslyEnabled.forEach((item) => {
    item.disabled = true;
  });
  try {
    intake = await request(path, input);
    if (path === "/api/intake") {
      toLocal("studio.rawBrief", "");
      toLocal("studio.projectKind", "");
      toLocal("studio.references", "");
    }
    setQuery("intake", intake.id);
    renderIntake();
    document.getElementById(focusId ?? "interview-title")?.focus();
  } catch (error) {
    if (error.status === 409 && intake) {
      try {
        intake = await request(`/api/intake/${intake.id}`);
        renderIntake();
      } catch {
        /* The original error remains visible and the page can be reloaded. */
      }
    }
    showNotice(error.message);
  } finally {
    pendingIntake = false;
    previouslyEnabled.forEach((item) => {
      item.disabled = false;
    });
  }
}

function renderStart() {
  const type = el("select", "", new Option("Suggest from my brief", ""));
  for (const [key, label] of Object.entries(projectOptions ?? {}))
    type.add(new Option(label, key));
  const example = el("select", "", new Option("Choose an example to edit", ""));
  for (const item of examples) example.add(new Option(item.title, item.id));
  const draft = textArea(
    9,
    16_000,
    "What do you want to build or change? Include the part, the problem and any limits you already know.",
  );
  const attached = textArea(2, 10_240, "One reference per line");
  draft.value = fromLocal("studio.rawBrief");
  const savedKind = fromLocal("studio.projectKind");
  if (Object.hasOwn(projectOptions ?? {}, savedKind)) type.value = savedKind;
  type.addEventListener("change", () =>
    toLocal("studio.projectKind", type.value),
  );
  attached.value = fromLocal("studio.references");
  const studyLink = el("a", "");
  function updateStudyLink() {
    const match = examples.find(
      (p) => p.id !== "M4" && p.brief === draft.value,
    );
    studyLink.hidden = !match;
    if (match) {
      studyLink.href = "/studies.html?project=" + match.id;
      studyLink.textContent = "Open " + match.title + " with example inputs";
    }
  }
  updateStudyLink();
  draft.addEventListener("input", updateStudyLink);
  example.addEventListener("change", () => {
    const selected = examples.find((item) => item.id === example.value);
    example.value = "";
    if (!selected) return;
    if (
      (draft.value || attached.value) &&
      !window.confirm(
        "Replace the current draft and its references with this example?",
      )
    )
      return;
    draft.value = selected.brief;
    updateStudyLink();
    attached.value = "";
    type.value = "";
    toLocal("studio.projectKind", "");
    toLocal("studio.rawBrief", draft.value);
    toLocal("studio.references", "");
    draft.focus();
  });
  draft.addEventListener("input", () =>
    toLocal("studio.rawBrief", draft.value),
  );
  attached.addEventListener("input", () =>
    toLocal("studio.references", attached.value),
  );
  const submit = el("button", "button primary", "Start interview");
  submit.type = "submit";
  submit.disabled = !intakeEnabled;
  draft.required = true;
  const form = el(
    "form",
    "panel-body stack",
    examples.length > 0 && fieldLabel("Try a project idea", example),
    studyLink,
    fieldLabel("Project in your own words", draft),
    projectOptions && fieldLabel("Interview type", type),
    fieldLabel("Attachment references (optional)", attached),
    el(
      "div",
      "actions",
      submit,
      el("small", "muted", "Draft saved in this browser."),
    ),
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void intakeMutation("/api/intake", {
      brief: draft.value,
      ...(type.value ? { projectKind: type.value } : {}),
      attachments: references(attached.value),
    });
  });

  const side = el(
    "aside",
    "stack",
    panel(
      "Interview and confirmation",
      el(
        "div",
        "panel-body stack",
        info([
          [
            "Clarify",
            "Answer up to three questions at a time. Give a range or say you don’t know.",
          ],
          [
            "Review",
            "Inspect the proposed requirements, scenarios and verification methods.",
          ],
          [
            "Decide",
            "Confirm the displayed revision or choose a conditional comparison.",
          ],
        ]),
        !intakeEnabled &&
          el(
            "div",
            "inset warn",
            "Intake is awaiting T04 integration. You can save a draft here or review an existing shelf run.",
          ),
      ),
    ),
    panel(
      "Saved shelf designs",
      el(
        "div",
        "panel-body stack-tight",
        el(
          "p",
          "muted",
          "Compare revisions and inspect their engineering evidence.",
        ),
        el("div", "", link("Open shelf reviews", "?view=runs", "button")),
      ),
    ),
  );

  workspace.replaceChildren(
    heading(
      "Project brief",
      "Describe the job and turn it into a brief you can review.",
    ),
    el("div", "layout", panel("Describe your project", form), side),
  );
}

function answerForm(field, question, card) {
  const area = textArea(2, 4_000, "Enter an answer or a range");
  area.required = true;
  if (!question) {
    area.value =
      typeof card.value === "string"
        ? card.value
        : card.value === null
          ? ""
          : valueLabel(card.value)
              .replace("–", " to ")
              .replace("≤ ", "at most ")
              .replace("≥ ", "at least ");
  }
  const save = el("button", "button primary small", "Save answer");
  save.type = "submit";
  const attachment = textArea(2, 10_240, "One reference per line");
  const form = el(
    "form",
    "stack-tight",
    fieldLabel(
      question ? "Your answer" : `Edit ${words(field).toLowerCase()}`,
      area,
    ),
    details("Attach a reference", fieldLabel("References", attachment)),
    el(
      "div",
      "actions",
      save,
      question?.allowsUnknown &&
        button("I don’t know", () => send("unknown"), "button small"),
      question?.choices?.map((choice) =>
        button(
          field === "focus" ? projectOptions[choice] : words(choice),
          () => send(choice),
          "button small",
        ),
      ),
    ),
  );
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    send(area.value);
  });
  return form;

  function send(value) {
    void intakeMutation(
      `/api/intake/${intake.id}/answer`,
      {
        field,
        value,
        digest: intake.digest,
        attachments: references(attachment.value),
      },
      question ? undefined : "requirements-title",
    );
  }
}

function requirementCard(card) {
  return el(
    "article",
    "card stack-tight",
    el(
      "div",
      "row between",
      el("h3", "", words(card.field)),
      badge(card.status),
    ),
    el("p", "", valueLabel(card.value), card.datum ? ` (${card.datum})` : ""),
    details(
      "Verification and edits",
      el(
        "div",
        "stack",
        info([
          ["Priority", words(card.priority)],
          ["Source", card.source?.text],
          ...(card.source?.reference
            ? [["Reference", card.source.reference]]
            : []),
          ...(card.source?.date ? [["Source date", card.source.date]] : []),
          ["Uncertainty", card.uncertainty],
          ["Method", card.verification?.method],
          ["Pass criterion", card.verification?.passCriterion],
          ["Revision", card.revision],
          ["Dependent checks", card.dependentChecks?.join(", ")],
        ]),
        answerForm(card.field, null, card),
      ),
    ),
  );
}

function renderIntake() {
  const confirmation =
    intake.confirmation?.digest === intake.digest ? intake.confirmation : null;
  const questions = intake.questions ?? [];
  const blockers = intake.blockers ?? [];
  const conflicts = intake.conflicts ?? [];
  const unresolved = intake.unresolved ?? [];
  const cards = intake.cards ?? [];
  const proposed = cards.filter((item) => item.status === "proposed");
  const resolved = cards.filter(
    (item) => item.status !== "proposed" && item.status !== "unknown",
  );
  const pending = cards.filter((item) => item.status === "unknown");
  const amendment = intake.changePreview;
  const scenario = Object.entries(intake.scenario ?? {}).filter(
    ([, value]) => value !== null,
  );
  const questionsPanel = panel(
    "Questions",
    el(
      "div",
      "panel-body stack",
      questions.length
        ? questions.map((question) =>
            el(
              "article",
              "card stack-tight",
              el("h3", "", question.prompt),
              el("p", "muted", question.why),
              answerForm(question.field, question),
            ),
          )
        : el(
            "p",
            "muted",
            "No further questions are queued for this revision.",
          ),
    ),
    el("span", "mono muted", `Revision ${intake.revision}`),
  );
  const requirements = panel(
    "Living brief",
    el(
      "div",
      "panel-body stack",
      proposed.length > 0 &&
        el(
          "div",
          "field-list",
          el("h3", "", "Proposed assumptions"),
          proposed.map(requirementCard),
        ),
      ...["hard", "preference", "exclusion", "context"]
        .map((priority) => {
          const list = resolved.filter((card) => card.priority === priority);
          const titles = {
            hard: "Hard requirements",
            preference: "Preferences",
            exclusion: "Exclusions",
            context: "Operating context",
          };
          return (
            list.length &&
            el(
              "div",
              "field-list",
              el("h3", "", titles[priority]),
              list.map(requirementCard),
            )
          );
        })
        .filter(Boolean),
      scenario.length > 0 &&
        details(
          "Scenario inputs",
          info(scenario.map(([key, value]) => [words(key), valueLabel(value)])),
        ),
      intake.comparisonNotes?.length > 0 &&
        details(
          "Comparison notes",
          el(
            "ul",
            "",
            intake.comparisonNotes.map((item) =>
              el("li", "", valueLabel(item)),
            ),
          ),
        ),
      pending.length > 0 &&
        details(
          `Unresolved cards (${pending.length})`,
          el("div", "field-list", pending.map(requirementCard)),
        ),
    ),
  );
  requirements.querySelector("h2").id = "requirements-title";
  requirements.querySelector("h2").tabIndex = -1;

  const confirm = button(
    "Confirm this brief",
    () => accept("confirm"),
    "button primary",
  );
  confirm.disabled = conflicts.length > 0;
  const decisionPanel = panel(
    "Brief confirmation",
    el(
      "div",
      "panel-body stack",
      info([
        ["Revision", intake.revision],
        ["Digest", el("code", "", intake.digest)],
        ["Unresolved", unresolved.length],
      ]),
      conflicts.map((conflict) => el("p", "inset warn", conflict.reason)),
      blockers.length > 0 &&
        el(
          "div",
          "inset warn stack-tight",
          el("strong", "", "Conditional comparisons only"),
          el("p", "", blockers.map(words).join(", ")),
        ),
      confirmation
        ? el(
            "div",
            "stack-tight",
            badge(confirmation.mode),
            el(
              "small",
              "muted",
              `Recorded ${date(confirmation.at)} against this digest.`,
            ),
          )
        : el("p", "muted", "Waiting for your decision on this revision."),
      amendment?.latest &&
        details(
          "Change preview",
          info([
            ["Edited", words(amendment.latest.field)],
            ["Before", valueLabel(amendment.latest.previous?.value)],
            ["After", valueLabel(amendment.latest.answer?.value)],
            [
              "Reopened",
              amendment.latest.reopened?.map(words).join(", ") || "—",
            ],
            [
              "Invalidated",
              (amendment.invalidatedSinceLastReview?.length
                ? amendment.invalidatedSinceLastReview
                : amendment.latest.invalidated
              )?.join(", ") || "—",
            ],
          ]),
        ),
      el(
        "div",
        "actions",
        confirm,
        button("Edit", () =>
          document.querySelector("#requirements-title").focus(),
        ),
        button("Explore alternatives only", () => accept("explore")),
      ),
    ),
  );
  decisionPanel.querySelector("h2").id = "confirmation-title";
  decisionPanel.querySelector("h2").tabIndex = -1;

  const raw = panel(
    "Original brief",
    el(
      "div",
      "panel-body stack",
      el("p", "raw-brief", intake.rawBrief),
      intake.attachments?.length > 0 &&
        details(
          "Attachment references",
          el(
            "ul",
            "",
            intake.attachments.map((item) => el("li", "", item)),
          ),
        ),
      intake.answers?.length > 0 &&
        details(
          "Answer history",
          el(
            "ol",
            "timeline",
            intake.answers
              .toReversed()
              .map((item) =>
                el(
                  "li",
                  "",
                  el("strong", "", words(item.field)),
                  el(
                    "p",
                    "",
                    item.answer?.source?.text ?? valueLabel(item.answer?.value),
                  ),
                  el(
                    "small",
                    "muted",
                    `Revision ${item.revision} · ${date(item.at)}`,
                  ),
                ),
              ),
          ),
        ),
      intake.confirmations?.length > 0 &&
        details(
          "Confirmation history",
          el(
            "ol",
            "timeline",
            intake.confirmations
              .toReversed()
              .map((item) =>
                el(
                  "li",
                  "",
                  badge(item.mode),
                  el("p", "mono", item.digest),
                  el(
                    "small",
                    "muted",
                    `Revision ${item.revision} · ${date(item.at)}`,
                  ),
                ),
              ),
          ),
        ),
    ),
  );

  const title = heading(
    intake.project?.label ?? "Mission brief",
    intake.project?.scope ??
      "Review the interpreted requirements and resolve the questions that affect the design.",
    el(
      "div",
      "actions",
      link(
        "Export requirements",
        "/api/intake/" + intake.id + "/requirements.sdoc",
        "button",
      ),
      button("Change interview type", () => {
        if (
          !window.confirm(
            "Start a separate interview with the original text and references? This revision and its answers will remain saved.",
          )
        )
          return;
        toLocal("studio.rawBrief", intake.rawBrief);
        toLocal("studio.projectKind", "");
        toLocal("studio.references", intake.attachments.join("\n"));
        location.href = "?view=brief";
      }),
      link("New brief", "?view=brief", "button"),
    ),
  );
  title.querySelector("h1").id = "interview-title";
  title.querySelector("h1").tabIndex = -1;
  workspace.replaceChildren(
    title,
    el(
      "div",
      "layout",
      el("div", "columns", questionsPanel, requirements),
      el("aside", "stack", decisionPanel, raw),
    ),
  );

  function accept(mode) {
    void intakeMutation(
      `/api/intake/${intake.id}/confirm`,
      { digest: intake.digest, mode },
      "confirmation-title",
    );
  }
}

let run;
let shownRevision;
let comparisonRevision;
let selectedCheck;
let releaseMesh = () => {};

function artifactList(files) {
  return files.length
    ? el(
        "ul",
        "artifacts",
        files.map((file) => {
          const item = ["missing", "changed"].includes(file.integrity)
            ? el("code", "", file.path)
            : link(file.path, file.url);
          if (item instanceof HTMLAnchorElement) {
            item.target = "_blank";
            item.rel = "noopener";
            if (file.integrity === "verified")
              item.onclick = async (event) => {
                event.preventDefault();
                const response = await fetch(file.url, {
                  cache: "no-store",
                }).catch(() => null);
                if (!response?.ok) {
                  location.reload();
                  return;
                }
                const download = document.createElement("a");
                download.href = URL.createObjectURL(await response.blob());
                download.download = file.path.split("/").at(-1);
                download.click();
                setTimeout(() => URL.revokeObjectURL(download.href), 30000);
              };
          }
          return el("li", "", item, badge(file.integrity));
        }),
      )
    : el("p", "muted", "No artifacts were recorded.");
}

function runLink(id) {
  return `?view=runs&run=${encodeURIComponent(id)}`;
}

function overall(attempt) {
  const statuses = attempt.checks.map((check) => check.verdict);
  return (
    ["stale", "fail", "unknown"].find((status) => statuses.includes(status)) ??
    "pass"
  );
}

function setRevision(value, focus) {
  shownRevision = value;
  if (comparisonRevision === value) {
    const earlier = run.attempts.findLast(
      (attempt) => attempt.revision < value,
    );
    comparisonRevision =
      earlier?.revision ??
      run.attempts.find((attempt) => attempt.revision !== value)?.revision;
  }
  setQuery("revision", shownRevision);
  setQuery("compare", comparisonRevision ?? null);
  renderRun();
  document.getElementById(focus)?.focus();
}

function scene(attempt) {
  const controls = [
    button("−", null, "button small"),
    button("+", null, "button small"),
    button("Wireframe", null, "button small"),
    button("Reset", null, "button small"),
  ];
  controls[0].setAttribute("aria-label", "Zoom out");
  controls[1].setAttribute("aria-label", "Zoom in");
  controls[2].setAttribute("aria-pressed", "false");
  controls.forEach((control) => {
    control.disabled = true;
  });
  const canvas = el("canvas", "", "STL mesh preview");
  canvas.tabIndex = 0;
  canvas.hidden = true;
  canvas.setAttribute(
    "aria-label",
    "STL mesh. Drag or use arrow keys to orbit. Use plus and minus to zoom.",
  );
  const message = el(
    "div",
    "mesh-message muted",
    attempt.preview
      ? "Loading STL…"
      : "No current STL preview for this revision.",
  );
  message.setAttribute("role", "status");
  const overlay = el("span", "mono mesh-overlay");
  const dimensions = el("small", "mono");
  const element = el(
    "section",
    "panel viewport",
    el(
      "div",
      "panel-header",
      el(
        "div",
        "",
        el("h2", "", "Model preview"),
        el("p", "muted", attempt.sku ?? `Revision ${attempt.revision}`),
      ),
      el("div", "row", controls),
    ),
    el("div", "mesh", canvas, overlay, message),
    el(
      "div",
      "mesh-footer",
      el(
        "small",
        "muted",
        "Drag or use arrow keys to orbit. Focus the model to zoom with the wheel.",
      ),
      dimensions,
    ),
  );
  if (!attempt.preview) return element;
  const controller = new AbortController();
  let mesh;
  releaseMesh = () => {
    controller.abort();
    mesh?.dispose();
  };
  void (async () => {
    try {
      const response = await fetch(attempt.preview.url, {
        signal: controller.signal,
      });
      if (response.status === 409) {
        location.reload();
        return;
      }
      if (!response.ok) throw new Error("The STL file could not be opened.");
      const vertices = parseStl(await response.arrayBuffer());
      if (controller.signal.aborted) return;
      canvas.hidden = false;
      mesh = mountMesh(
        canvas,
        vertices,
        ({ zoom, wire, extent, triangles }) => {
          overlay.textContent = `${Math.round(zoom * 100)}% · ${triangles} triangles`;
          dimensions.textContent = `${extent.map((dimension) => format(dimension)).join(" × ")} mm`;
          controls[2].setAttribute("aria-pressed", String(wire));
        },
      );
      message.hidden = true;
      controls.forEach((control) => {
        control.disabled = false;
      });
      controls[0].onclick = mesh.zoomOut;
      controls[1].onclick = mesh.zoomIn;
      controls[2].onclick = mesh.toggleWire;
      controls[3].onclick = mesh.reset;
    } catch (error) {
      if (controller.signal.aborted) return;
      canvas.hidden = true;
      message.textContent = error.message;
    }
  })();
  return element;
}

function metric(check) {
  return check?.observed === null || check?.observed === undefined
    ? "—"
    : `${format(check.observed)} ${check.unit}`;
}

function criterionDetail(check, attempt) {
  return el(
    "div",
    "panel-body stack",
    el(
      "div",
      "stack-tight",
      el("div", "row between", el("h3", "", check.title), badge(check.verdict)),
      el("span", "mono muted", check.id),
    ),
    info([
      ["Observed", metric(check)],
      [
        "Pass criterion",
        check.limit === null
          ? "—"
          : `${check.op} ${format(check.limit)} ${check.unit}`,
      ],
      ["Method", check.method],
      ["Tolerance", "Unspecified in the shelf record"],
      ["Revision", attempt.revision],
      [
        "Saved verdict",
        check.savedVerdict ? statusLabel(check.savedVerdict) : "—",
      ],
    ]),
    check.note && el("p", "inset warn", check.note),
    el(
      "div",
      "stack-tight",
      el("h3", "", "Criterion evidence"),
      artifactList(check.evidence),
    ),
  );
}

function comparison(attempt, baseline, detail) {
  const select = el("select");
  select.id = "baseline";
  const options = run.attempts.filter(
    (item) => item.revision !== attempt.revision,
  );
  if (options.length) {
    select.append(
      ...options.map((item) => {
        const option = el("option", "", `Revision ${item.revision}`);
        option.value = item.revision;
        return option;
      }),
    );
    select.value = baseline.revision;
    select.addEventListener("change", () => {
      comparisonRevision = Number(select.value);
      setQuery("compare", comparisonRevision);
      renderRun();
      document.querySelector("#baseline")?.focus();
    });
  }
  const tbody = el("tbody");
  const baselineThickness = baseline?.plate?.thickness;
  const thickness = attempt.plate?.thickness;
  const thicknessRow = el(
    "tr",
    "",
    el("th", "", "Plate thickness"),
    el("td", "numeric", "—"),
    el(
      "td",
      "numeric",
      thickness === undefined ? "—" : `${format(thickness)} mm`,
    ),
    baseline &&
      el(
        "td",
        "numeric",
        baselineThickness === undefined
          ? "—"
          : `${format(baselineThickness)} mm`,
      ),
    baseline && el("td", "numeric", delta(thickness, baselineThickness, "mm")),
  );
  thicknessRow.firstChild.scope = "row";
  tbody.append(thicknessRow);
  const rows = attempt.checks.map((check) => {
    const other = baseline?.checks.find((item) => item.id === check.id);
    const control = button(check.title, () => choose(check.id), "link-button");
    control.setAttribute("aria-controls", "criterion-body");
    const row = el(
      "tr",
      "",
      el("th", "", control),
      el(
        "td",
        "numeric",
        check.limit === null
          ? "—"
          : `${check.op} ${format(check.limit)} ${check.unit}`,
      ),
      el(
        "td",
        "",
        el(
          "div",
          "stack-tight",
          el("span", "numeric", metric(check)),
          badge(check.verdict),
        ),
      ),
      baseline &&
        el(
          "td",
          "",
          el(
            "div",
            "stack-tight",
            el("span", "numeric", metric(other)),
            badge(other?.verdict),
          ),
        ),
      baseline &&
        el("td", "numeric", delta(check.observed, other?.observed, check.unit)),
    );
    row.firstChild.scope = "row";
    return { row, check, control };
  });
  tbody.append(...rows.map(({ row }) => row));
  const titleRow = el(
    "tr",
    "",
    el("th", "", "Criterion"),
    el("th", "", "Limit"),
    el("th", "", `Revision ${attempt.revision}`),
    baseline && el("th", "", `Revision ${baseline.revision}`),
    baseline && el("th", "", "Difference"),
  );
  [...titleRow.children].forEach((column) => {
    column.scope = "col";
  });
  const element = panel(
    "Revision comparison",
    el(
      "div",
      "table-scroll",
      el("table", "", el("thead", "", titleRow), tbody),
    ),
    options.length > 0 && el("label", "row muted", "Compare with", select),
    baseline &&
      `Differences are revision ${attempt.revision} minus revision ${baseline.revision}.`,
  );
  choose(
    selectedCheck ??
      (
        attempt.checks.find((check) => check.verdict === "fail") ??
        attempt.checks[0]
      ).id,
    false,
  );
  return element;

  function choose(id, remember = true) {
    const active = rows.find(({ check }) => check.id === id) ?? rows[0];
    selectedCheck = active.check.id;
    if (remember) setQuery("check", selectedCheck);
    for (const { row, control, check } of rows) {
      const selected = check.id === selectedCheck;
      row.classList.toggle("active-row", selected);
      control.setAttribute("aria-pressed", String(selected));
    }
    detail.replaceChildren(criterionDetail(active.check, attempt));
  }

  function delta(current, previous, unit) {
    if (typeof current !== "number" || typeof previous !== "number") return "—";
    const difference = current - previous;
    return `${difference > 0 ? "+" : ""}${format(difference)} ${unit}`;
  }
}

function runTimeline() {
  const events = run.events.toReversed();
  return panel(
    "Run timeline and handoffs",
    el(
      "div",
      "panel-body",
      events.length
        ? el(
            "ol",
            "timeline",
            events.map((event) =>
              el(
                "li",
                "",
                el(
                  "div",
                  "row",
                  el("strong", "", words(event.action ?? "Event")),
                  event.revision &&
                    el("span", "mono muted", `Rev ${event.revision}`),
                ),
                el(
                  "p",
                  "muted",
                  [
                    event.from,
                    Array.isArray(event.to) ? event.to.join(", ") : event.to,
                  ]
                    .filter(Boolean)
                    .join(" → "),
                ),
                event.error && el("p", "", event.error),
                event.feedback?.length > 0 &&
                  el("p", "mono", event.feedback.join(", ")),
                el("small", "muted", date(event.time)),
              ),
            ),
          )
        : el("p", "muted", "No events have been recorded yet."),
    ),
  );
}

function renderRun() {
  releaseMesh();
  releaseMesh = () => {};
  const attempt = run.attempts.find((item) => item.revision === shownRevision);
  const baseline = run.attempts.find(
    (item) => item.revision === comparisonRevision,
  );
  const revisions = el(
    "div",
    "revision-list",
    run.attempts.map((item) => {
      const control = button(
        el(
          "div",
          "stack-tight",
          el("strong", "", `Revision ${item.revision}`),
          badge(overall(item)),
        ),
        () => setRevision(item.revision, `revision-${item.revision}`),
        "revision-button",
      );
      control.id = `revision-${item.revision}`;
      control.setAttribute("aria-pressed", String(item === attempt));
      return control;
    }),
  );
  const detail = el("div");
  detail.id = "criterion-body";
  detail.setAttribute("aria-live", "polite");
  const overview = el(
    "div",
    "stack",
    el("div", "row", badge(run.status), el("span", "mono muted", run.id)),
    run.changed.length > 0 &&
      el(
        "p",
        "inset warn",
        `Integrity changed for ${run.changed.length} recorded artifact(s).`,
      ),
    run.error && el("p", "inset warn", run.error),
  );
  const reviewInfo = panel(
    "Run context",
    el(
      "div",
      "panel-body stack",
      info([
        ["CAD", run.cad],
        ["Solver", run.solver],
        ["Inventory", run.inventory],
        [
          "Tip load",
          run.spec?.tip_load_n == null
            ? null
            : `${format(run.spec.tip_load_n)} N`,
        ],
        ["Updated", date(run.updated)],
      ]),
      run.decision?.reason && el("p", "inset", run.decision.reason),
      el(
        "p",
        "muted",
        "The shelf record uses an analytical beam model and a saved inventory snapshot.",
      ),
    ),
  );
  workspace.replaceChildren(
    heading(
      "Shelf review",
      overview,
      el(
        "div",
        "actions",
        link("All shelf runs", "?view=runs", "button"),
        button("Refresh", () => location.reload()),
      ),
    ),
    el(
      "div",
      "layout review-layout",
      el(
        "div",
        "columns",
        panel(
          "Revisions",
          el(
            "div",
            "panel-body",
            attempt
              ? revisions
              : el("p", "muted", "No revision artifacts have been saved yet."),
          ),
        ),
        attempt && scene(attempt),
        attempt && comparison(attempt, baseline, detail),
        runTimeline(),
      ),
      el(
        "aside",
        "review-sidebar",
        attempt && panel("Criterion detail", detail),
        attempt &&
          panel(
            `Revision ${attempt.revision} files`,
            el("div", "panel-body", artifactList(attempt.files)),
          ),
        reviewInfo,
        panel("Run files", el("div", "panel-body", artifactList(run.files))),
      ),
    ),
  );
}

async function loadRuns() {
  const id = params.get("run");
  if (id) {
    run = await request(`/api/runs/${encodeURIComponent(id)}`);
    const requested = Number(params.get("revision"));
    shownRevision =
      run.attempts.find((item) => item.revision === requested)?.revision ??
      run.attempts.at(-1)?.revision;
    const requestedBaseline = Number(params.get("compare"));
    const alternatives = run.attempts.filter(
      (item) => item.revision !== shownRevision,
    );
    comparisonRevision =
      alternatives.find((item) => item.revision === requestedBaseline)
        ?.revision ??
      alternatives.findLast((item) => item.revision < shownRevision)
        ?.revision ??
      alternatives[0]?.revision;
    selectedCheck = params.get("check");
    renderRun();
    return;
  }
  const runs = await request("/api/runs");
  workspace.replaceChildren(
    heading(
      "Shelf reviews",
      "Open a saved cantilever shelf run to compare revisions and inspect evidence.",
      button("Refresh", () => location.reload()),
    ),
    panel(
      "Saved shelf runs",
      runs.length
        ? el(
            "ul",
            "run-list",
            runs.map((item) =>
              item.status === "unreadable"
                ? el(
                    "li",
                    "row between",
                    el("small", "mono", item.id),
                    badge(item.status),
                  )
                : el(
                    "li",
                    "",
                    link(
                      el(
                        "div",
                        "stack-tight",
                        el(
                          "div",
                          "row between",
                          el("strong", "", `Shelf · ${item.id.slice(0, 8)}`),
                          badge(item.status),
                        ),
                        el(
                          "div",
                          "row between",
                          el("small", "mono", item.id),
                          el(
                            "small",
                            "",
                            `${item.cad ?? "CAD unknown"} · ${item.attempts} ${item.attempts === 1 ? "revision" : "revisions"} · ${date(item.updated)}`,
                          ),
                        ),
                      ),
                      runLink(item.id),
                      "run-link",
                    ),
                  ),
            ),
          )
        : el(
            "p",
            "panel-body muted",
            "No shelf runs were found. Set HARDCODE_RUNS to the directory containing saved run folders and restart Studio.",
          ),
    ),
  );
}

try {
  if (view === "runs") await loadRuns();
  else {
    const config = await request("/api/config");
    intakeEnabled = config.intake;
    projectOptions = config.projectOptions;
    if (projectOptions && !params.get("intake"))
      examples = await request("/api/examples");
    if (intakeEnabled && params.get("intake")) {
      intake = await request(
        `/api/intake/${encodeURIComponent(params.get("intake"))}`,
      );
      renderIntake();
    } else renderStart();
  }
} catch (error) {
  showNotice(error.message);
  workspace.replaceChildren(
    heading(
      view === "runs" ? "Shelf reviews" : "Project brief",
      "",
      link("Back to workspace", `?view=${view}`, "button"),
    ),
  );
}
