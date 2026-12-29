import { test } from "node:test";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { startStudio } from "../src/studio.ts";

// Script-level DOM harness with real local HTTP and Python workers.
test("Studies page clears rejected downloads and reruns edits", async () => {
  mkdirSync(".tools", { recursive: true });
  const root = await mkdtemp(join(import.meta.dirname, "../.tools/ui-"));
  const { server, url } = await startStudio({ port: 0, runs: root });
  const fetchLocal = globalThis.fetch;
  class Element {
    constructor(tag) {
      this.tag = tag;
      this.children = [];
      this.value = "";
      this.textContent = "";
    }
    append(...children) {
      this.children.push(...children);
    }
    replaceChildren(...children) {
      this.children = children;
    }
    add(option) {
      this.append(option);
    }
    set src(path) {
      this.load = fetchLocal(url + path).then(async (response) => {
        await response.arrayBuffer();
        if (!response.ok) this.onerror?.({ type: "error" });
        return response.status;
      });
    }
  }
  const ids = Object.fromEntries(
    [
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
    ].map((id) => [id, new Element(id)]),
  );
  Object.assign(globalThis, {
    document: {
      getElementById: (id) => ids[id],
      createElement: (tag) => new Element(tag),
    },
    location: { search: "?project=V1" },
    history: { replaceState() {} },
    Option: class {
      constructor(text, value) {
        Object.assign(this, { text, value });
      }
    },
    fetch: (path, options) =>
      fetchLocal(
        url + path,
        options?.method === "POST"
          ? { ...options, headers: { ...options.headers, origin: url } }
          : options,
      ),
  });

  try {
    await import("../studio/studies.js");
    const submit = () => ids.draft.onsubmit({ preventDefault() {} });
    await submit();
    assert.equal(ids.decision.textContent, "candidate");
    let image = ids.results.children.find((child) => child.tag === "img");
    assert.equal(await image.load, 200);
    const id = ids.results.children.find(
      (child) => child.tag === "code",
    ).textContent;
    const inputFile = join(root, "projects", id, "input.json");
    const original = JSON.parse(await readFile(inputFile, "utf8"));
    await writeFile(
      inputFile,
      JSON.stringify({
        ...original,
        inputs: { ...original.inputs, board_width_mm: 130 },
      }),
    );
    const [svg, manifest] = await Promise.all(
      ["clearance.svg", "manifest.json"].map((name) =>
        fetchLocal(url + "/api/studies/" + id + "/" + name),
      ),
    );
    assert.equal(svg.status, 409);
    assert.equal(manifest.status, 409);
    const links = ids.results.children.find((child) => child.tag === "div");
    await links.children[0].onclick({ preventDefault() {} });
    assert.equal(ids.decision.textContent, "Evidence unavailable");
    assert.equal(ids.results.children.length, 0);
    const board = ids.fields.children.find(
      (child) => child.children[0].textContent === "board width mm",
    ).children[1];
    board.valueAsNumber = 130;
    board.oninput();
    assert.equal(ids.decision.textContent, "Inputs changed");
    assert.equal(ids.results.children.length, 0);
    await submit();
    assert.equal(ids.decision.textContent, "rework");
    image = ids.results.children.find((child) => child.tag === "img");
    assert.equal(await image.load, 200);
    const files = ids.results.children
      .find((child) => child.tag === "div")
      .children.map((link) => link.textContent);
    console.log(
      JSON.stringify({
        afterFormEdit: ids.decision.textContent,
        basis: ids.basis.textContent,
        files,
      }),
    );
    assert.ok(!files.includes("bezel.step"));
    image.onerror();
    assert.equal(ids.decision.textContent, "Evidence unavailable");
  } finally {
    globalThis.fetch = fetchLocal;
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
