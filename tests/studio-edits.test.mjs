import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test, after } from "node:test";
const { intakeStore } = await import("../src/intake.ts");
const { startStudio } = await import("../src/studio.ts");
const root = await mkdtemp(join(tmpdir(), "hc-ui-"));
const { server, url } = await startStudio({
  port: 0,
  runs: root,
  intake: intakeStore(root),
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(root, { recursive: true, force: true });
});
const realFetch = globalThis.fetch;
async function local(path, options = {}) {
  return realFetch(url + path, {
    ...options,
    headers: {
      ...options.headers,
      ...(options.method === "POST" ? { origin: url } : {}),
    },
  });
}
function waitFor(predicate) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    function poll() {
      if (predicate()) resolve();
      else if (Date.now() - started > 5000) reject(Error("DOM did not settle"));
      else setTimeout(poll, 10);
    }
    poll();
  });
}

class Element {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.value = "";
    this.disabled = false;
    this.events = {};
  }
  get textContent() {
    return this.children
      .map((child) =>
        child instanceof Element ? child.textContent : String(child),
      )
      .join("");
  }
  set textContent(value) {
    this.children = [value];
  }
  append(...children) {
    this.children.push(...children);
  }
  replaceChildren(...children) {
    this.children = children;
  }
  add(option) {
    if (!this.children.length) this.value = option.value;
    this.append(option);
  }
  addEventListener(event, fn) {
    (this.events[event] ??= []).push(fn);
  }
  dispatch(event) {
    for (const fn of this.events[event] ?? []) fn({ preventDefault() {} });
  }
  focus() {}
  setAttribute() {}
  querySelector(query) {
    return this.querySelectorAll(query)[0] ?? null;
  }
  querySelectorAll(query) {
    const selectors = query.split(",").map((token) => token.trim());
    const found = [];
    const descend = (element) => {
      for (const child of element.children) {
        if (!(child instanceof Element)) continue;
        if (
          selectors.some((selector) =>
            selector.startsWith("#")
              ? child.id === selector.slice(1)
              : child.tag === selector,
          )
        )
          found.push(child);
        descend(child);
      }
    };
    descend(this);
    return found;
  }
}
const draftStorage = new Map();
function setupDOM(search, fixed, storage = draftStorage) {
  const documentRoot = new Element("document");
  for (const id of fixed) {
    const node = new Element(id);
    node.id = id;
    documentRoot.append(node);
  }
  Object.assign(globalThis, {
    document: {
      getElementById: (id) => documentRoot.querySelector("#" + id),
      querySelector: (selector) => documentRoot.querySelector(selector),
      createElement: (tag) => new Element(tag),
    },
    location: { search },
    history: {
      replaceState(_data, _unused, query) {
        location.search = query;
      },
    },
    localStorage: {
      getItem: (key) => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
    },
    Option: class extends Element {
      constructor(text, value) {
        super("option");
        this.textContent = text;
        this.value = value;
      }
    },
    fetch: local,
  });
  return documentRoot;
}
async function app(search, instance) {
  const dom = setupDOM(search, [
    "workspace",
    "notice",
    "brief-nav",
    "runs-nav",
  ]);
  await import("../studio/app.js?" + instance);
  return dom;
}
function labeled(dom, name, tag) {
  const node = dom
    .querySelectorAll("label")
    .find(
      (label) => label.textContent.startsWith(name) && label.querySelector(tag),
    );
  assert.ok(node, name);
  return node.querySelector(tag);
}
function parentForm(root, element) {
  const form = root
    .querySelectorAll("form")
    .find((item) => item.querySelectorAll(element.tag).includes(element));
  assert.ok(form);
  return form;
}

test("Studio restores an explicit interview type through refresh and clears it after creation", async () => {
  const initial = await app("?view=brief", "draft-before-refresh");
  const draft = labeled(initial, "Project in your own words", "textarea");
  draft.value = "Design a bracket for a sensor.";
  draft.dispatch("input");
  const type = labeled(initial, "Interview type", "select");
  type.value = "thermal";
  type.dispatch("change");
  const reloaded = await app("?view=brief", "draft-after-refresh");
  const draftAfter = labeled(reloaded, "Project in your own words", "textarea");
  assert.equal(draftAfter.value, draft.value);
  const afterType = labeled(reloaded, "Interview type", "select").value;
  assert.equal(afterType, "thermal");
  parentForm(reloaded, draftAfter).dispatch("submit");
  await waitFor(() => location.search.includes("intake="));
  const id = new URLSearchParams(location.search).get("intake");
  const actual = await (await local("/api/intake/" + id)).json();
  assert.equal(actual.project.kind, "thermal");
  const fresh = await app("?view=brief", "new-brief");
  assert.equal(labeled(fresh, "Interview type", "select").value, "");
});

test("M5 lets the user remove and restore the last datum", async () => {
  const studyDOM = setupDOM("?project=M5", [
    "project",
    "fields",
    "results",
    "run",
    "reset",
    "decision",
    "status",
    "basis",
    "title",
    "brief",
    "output",
    "change",
    "draft",
  ]);
  await import("../studio/studies.js");
  const studyFieldset = studyDOM.querySelector("#fields");
  const datums = () =>
    studyFieldset
      .querySelectorAll("fieldset")
      .find((item) => item.children[0].textContent === "datums");
  const remove = () =>
    datums()
      .querySelectorAll("button")
      .find((item) => item.textContent === "Remove last");
  remove().onclick();
  remove().onclick();
  assert.ok(remove());
  remove().onclick();
  assert.equal(remove(), undefined);
  assert.equal(datums().querySelectorAll("input").length, 0);
  const controls = studyDOM.querySelector("#draft");
  await controls.onsubmit({ preventDefault() {} });
  assert.equal(studyDOM.querySelector("#decision").textContent, "rework");
  const uiResultId = studyDOM
    .querySelector("#results")
    .querySelector("code").textContent;
  const uiResult = await (
    await local("/api/studies/" + uiResultId + "/result.json")
  ).json();
  assert.deepEqual(uiResult.values.missing, ["base", "front", "left"]);
  datums()
    .querySelectorAll("button")
    .find((b) => b.textContent === "Add item")
    .onclick();
  const restored = datums().querySelector("input");
  assert.equal(restored.type, "text");
  restored.value = "base";
  restored.oninput();
  await controls.onsubmit({ preventDefault() {} });
  const id = studyDOM
    .querySelector("#results")
    .querySelector("code").textContent;
  const retry = await (
    await local("/api/studies/" + id + "/result.json")
  ).json();
  assert.deepEqual(retry.values.missing, ["front", "left"]);
});

async function post(path, input, status = 201) {
  const response = await local(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const result = await response.json();
  assert.equal(response.status, status, JSON.stringify(result));
  return result;
}
test("Studio can resubmit the scientific notation it displays", async () => {
  const mission = await post("/api/intake", {
    brief: "A drone mission carrying a sensor.",
    projectKind: "mission",
  });
  const path = "/api/intake/" + mission.id;
  const small = await post(
    path + "/answer",
    { field: "operatingHeight", value: "0.0000001 m", digest: mission.digest },
    200,
  );
  const smallDOM = await app("?intake=" + small.id, "quantity");
  const smallArea = labeled(smallDOM, "Edit operating height", "textarea");
  assert.equal(smallArea.value, "1e-7 m");
  parentForm(smallDOM, smallArea).dispatch("submit");
  await waitFor(
    () =>
      smallDOM.querySelector("#notice").textContent ||
      !smallDOM.querySelectorAll("textarea").includes(smallArea),
  );
  assert.equal(smallDOM.querySelector("#notice").textContent, "");
  assert.equal((await (await local(path)).json()).digest, small.digest);
  for (const value of ["1e999 m", "1e-999 m", "1e+ m"])
    await post(
      path + "/answer",
      { field: "operatingHeight", value, digest: small.digest },
      400,
    );
});
