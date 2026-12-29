import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  lstatSync,
  renameSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";

const home = resolve(import.meta.dirname, "..");
const read = (file: string) => readFileSync(file, "utf8");
const digest = (file: string) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
export const catalogue: {
  id: string;
  title: string;
  brief: string;
  output: string;
  change: string;
}[] = JSON.parse(read(join(home, "examples/engineers/projects.json"))).filter(
  (p: { id: string }) => p.id !== "M4",
);
export function example(id: string) {
  if (!catalogue.some((p) => p.id === id))
    throw Error("Choose a listed engineering example");
  return read(join(home, "examples/studies", id + ".json"));
}
function index(folder: string) {
  const hashes: Record<string, string> = Object.create(null);
  for (const name of readdirSync(folder).sort()) {
    if (!lstatSync(join(folder, name)).isFile())
      throw Error("Unexpected entry in study");
    if (name !== "manifest.json") hashes[name] = digest(join(folder, name));
  }
  return hashes;
}
export function inspect(folder: string, source?: string) {
  const expected = JSON.parse(read(join(folder, "manifest.json"))).files;
  const actual = index(folder);
  const changed = [
    ...new Set([...Object.keys(expected), ...Object.keys(actual)]),
  ].filter((n) => expected[n] !== actual[n]);
  if (source && digest(source) !== expected["input.json"])
    changed.push("source");
  return { status: changed.length ? "stale" : "current", changed };
}
export async function runStudy(
  input: string,
  root = process.env.HARDCODE_RUNS ?? "runs",
) {
  if (Buffer.byteLength(input) > 65536) throw Error("Input exceeds 64 KiB");
  const id = randomUUID(),
    folder = resolve(root, "projects", id);
  const work = folder + ".pending";
  const parent = resolve(root, "projects");
  mkdirSync(parent, { recursive: true });
  if (!lstatSync(parent).isDirectory()) throw Error("Invalid study directory");
  mkdirSync(work);
  try {
    writeFileSync(join(work, "input.json"), input, { flag: "wx" });
    const python = join(
      home,
      ".venv",
      process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
    );
    const child = spawn(python, ["-m", "hardcode.studies", work], {
      cwd: home,
      windowsHide: true,
      timeout: 180000,
    });
    let err = "";
    child.stderr.setEncoding("utf8").on("data", (s) => (err += s));
    child.stdout.resume();
    const code = await new Promise<number | null>((ok, fail) => {
      child.on("error", fail);
      child.on("close", ok);
    });
    if (code !== 0) {
      throw Error(err.slice(-1200) || "Worker interrupted");
    }
    const result = JSON.parse(read(join(work, "result.json")));
    const files = index(work);
    writeFileSync(
      join(work, "manifest.json"),
      JSON.stringify({ id, files }, null, 2),
    );
    renameSync(work, folder);
    return { id, folder, files: Object.keys(files), result };
  } finally {
    // Clean only this invocation's newly created, unpublished staging folder.
    if (lstatSync(work, { throwIfNoEntry: false })?.isDirectory())
      rmSync(work, { recursive: true, force: true, maxRetries: 3 });
  }
}
if (import.meta.main) {
  const [cmd, arg, source] = process.argv.slice(2);
  try {
    if (cmd === "list") console.log(JSON.stringify(catalogue, null, 2));
    else if (cmd === "example") process.stdout.write(example(arg));
    else if (cmd === "run")
      console.log(JSON.stringify(await runStudy(read(arg)), null, 2));
    else if (cmd === "inspect") {
      const check = inspect(arg, source);
      console.log(JSON.stringify(check));
      if (check.changed.length) process.exitCode = 2;
    } else
      throw Error("Use list, example ID, run FILE or inspect FOLDER [FILE]");
  } catch (e) {
    console.error(String(e));
    process.exitCode = 1;
  }
}
