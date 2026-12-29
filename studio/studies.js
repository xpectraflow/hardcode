const byId = (id) => document.getElementById(id);
const node = (tag, text, style) => {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (style) el.className = style;
  return el;
};
const label = (key) => key.replaceAll("_", " ");
const project = byId("project"),
  fields = byId("fields"),
  results = byId("results"),
  run = byId("run"),
  reset = byId("reset");
let catalogue, inputs, current, dirty;
let displayed;
function clear(title, message) {
  displayed = undefined;
  byId("decision").textContent = title;
  byId("status").textContent = message;
  results.replaceChildren();
}
function changed() {
  dirty = true;
  byId("basis").textContent = "Edited · unverified";
  clear("Inputs changed", "Run again to refresh the evidence.");
}
function button(text, click) {
  const el = node("button", text, "button");
  el.type = "button";
  el.onclick = click;
  return el;
}
function controls(parent, model) {
  for (const [key, value] of Object.entries(model)) {
    const name = Array.isArray(model)
      ? "Item " + (Number(key) + 1)
      : label(key);
    if (typeof value === "object") {
      const box = node("fieldset");
      box.append(node("legend", name));
      controls(box, value);
      if (Array.isArray(value)) {
        const row = node("div", undefined, "pair");
        row.append(
          button("Add item", () => {
            value.push(structuredClone(value.at(-1) ?? ""));
            refresh();
            changed();
          }),
        );
        const minimum = current.id === "M5" && key === "datums" ? 0 : 1;
        if (value.length > minimum)
          row.append(
            button("Remove last", () => {
              value.pop();
              refresh();
              changed();
            }),
          );
        box.append(row);
      }
      parent.append(box);
    } else {
      const wrap = node("label"),
        input = node("input");
      input.type =
        typeof value === "boolean"
          ? "checkbox"
          : typeof value === "number"
            ? "number"
            : "text";
      if (input.type === "checkbox") input.checked = value;
      else {
        input.value = value;
        input.required = true;
        if (input.type === "number") input.step = "any";
      }
      input.oninput = () => {
        model[key] =
          input.type === "checkbox"
            ? input.checked
            : input.type === "number"
              ? input.valueAsNumber
              : input.value;
        changed();
      };
      wrap.append(node("span", name), input);
      parent.append(wrap);
    }
  }
}
function refresh() {
  fields.replaceChildren();
  controls(fields, inputs);
}
function choose() {
  current = catalogue.find((p) => p.id === project.value);
  inputs = structuredClone(current.inputs);
  dirty = false;
  byId("basis").textContent = "Example · synthetic data";
  byId("title").textContent = current.title;
  byId("brief").textContent = current.brief;
  byId("output").textContent = current.output;
  byId("change").textContent = "Try a change. " + current.change + ".";
  clear(
    "Results",
    "Review the values, then run the study. These inputs are separate from your project brief.",
  );
  refresh();
  history.replaceState(null, "", "?project=" + current.id);
}
function values(parent, data) {
  for (const [key, value] of Object.entries(data)) {
    const title = Array.isArray(data)
      ? "Item " + (Number(key) + 1)
      : label(key);
    if (
      value !== null &&
      typeof value === "object" &&
      Object.keys(value).length
    ) {
      const block = node("details");
      block.open = true;
      block.append(node("summary", title));
      values(block, value);
      parent.append(block);
    } else {
      const row = node("div", undefined, "pair");
      row.append(
        node("span", title),
        node(
          "strong",
          typeof value === "object"
            ? "None"
            : typeof value === "boolean"
              ? value
                ? "Yes"
                : "No"
              : String(value),
        ),
      );
      parent.append(row);
    }
  }
}
byId("draft").onsubmit = async (event) => {
  event.preventDefault();
  project.disabled = fields.disabled = reset.disabled = run.disabled = true;
  clear("Running study", "Calculating and checking local artifacts…");
  try {
    const response = await fetch("/api/studies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        project: current.id,
        basis: dirty ? "user-unverified" : "fixture",
        inputs,
      }),
    });
    const { error, result, id, files } = await response.json();
    if (!response.ok) throw Error(error);
    clear(result.decision, result.limitations);
    displayed = id;
    const stale = () => {
      if (displayed === id)
        clear(
          "Evidence unavailable",
          "The stored study has changed or cannot be read. Run again before using the results.",
        );
    };
    const links = node("div", undefined, "files");
    for (const name of [...files, "manifest.json"]) {
      const link = node("a", name);
      link.href = "/api/studies/" + id + "/" + name;
      link.download = name;
      link.onclick = async (event) => {
        event.preventDefault();
        try {
          const response = await fetch(link.href, { cache: "no-store" });
          if (!response.ok) return stale();
          const blob = await response.blob();
          if (displayed !== id) return;
          const download = node("a");
          download.href = URL.createObjectURL(blob);
          download.download = name;
          download.click();
          setTimeout(() => URL.revokeObjectURL(download.href), 30000);
        } catch {
          stale();
        }
      };
      links.append(link);
      if (name.endsWith(".svg")) {
        const img = node("img");
        img.onerror = stale;
        img.src = link.href;
        img.alt = current.title + " · " + name;
        results.append(img);
      }
    }
    results.append(
      node("h3", "Evidence"),
      links,
      node("code", id),
      node("h3", "Calculated values"),
    );
    values(results, result.values);
  } catch (error) {
    clear("Study could not run", error.message);
  } finally {
    project.disabled = fields.disabled = reset.disabled = run.disabled = false;
  }
};
try {
  catalogue = await (await fetch("/api/studies")).json();
  project.replaceChildren();
  for (const p of catalogue)
    project.add(new Option(p.id + " · " + p.title, p.id));
  const id = new URLSearchParams(location.search).get("project");
  if (catalogue.some((p) => p.id === id)) project.value = id;
  reset.onclick = project.onchange = choose;
  choose();
  project.disabled = run.disabled = false;
} catch (error) {
  clear("Studies unavailable", error.message);
}
