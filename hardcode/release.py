"""Package a finished Hardcode shelf run as an engineering study."""

import argparse
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path
from zipfile import ZIP_DEFLATED, BadZipFile, ZipFile, ZipInfo

from .verify_release import (
    MANIFEST,
    SCOPE,
    digests,
    encode_json,
    replay_instructions,
    require,
    safe_parts,
    shelf_trace,
    verify,
    zip_members,
)

README = """# Hardcode engineering study

Engineering study only. Prototype readiness and production release are unestablished.

- shelf/ contains the original specification, exact requirements, run state, events,
  any human review decision, and evidence from every recorded candidate.
- trace-matrix.json maps each criterion to its requirement, inputs, CAD and raw result.
- rebuild.json gives the source checkout, setup, replay command and comparison criteria.
  replay-stock.json freezes observed catalog results for offline replay.
- study/ appears when additional material was supplied. Its contents are supplemental
  evidence. Their engineering conclusions and referenced source provenance are unverified.
- manifest.json lists SHA-256 checksums. Keep a trusted copy or externally recorded digest
  for origin assurance. The ZIP and its checksums are unsigned.

The shelf checks use an idealized static cantilever model and recorded stock observations.
Joint compliance, real load cases, supplier confirmation and physical tests remain open.
The historical run lacks full tool-version and generation-commit provenance. The rebuild
recipe specifies a source checkout for replay. Replay itself is a separate activity.

Prototype review remains blocked pending a supported design, manufacturing and supplier
evidence, applicable inspections and physical tests, and accountable engineering sign-off.
Run 'python -m hardcode.verify_release <zip> --extract <new-folder>' to check and unpack.
"""


def source_checkout():
    source = Path(__file__).resolve().parents[1]

    def git(*args):
        return subprocess.run(
            ["git", "-C", str(source), *args],
            check=True,
            capture_output=True,
            text=True,
        ).stdout.strip()

    commit = git("rev-parse", "HEAD")
    tracked = git("ls-tree", "-r", "--name-only", commit).splitlines()
    return commit, "node" if "src/main.ts" in tracked else "python"


def local_mode(path):
    info = path.lstat()
    require(
        not stat.S_ISLNK(info.st_mode)
        and not (
            getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
        )
        and (stat.S_ISDIR(info.st_mode) or stat.S_ISREG(info.st_mode)),
        f"Unsafe input path: {path}",
    )
    return info.st_mode


def add_tree(archive, root, prefix, preserve_empty=False):
    mode = local_mode(root)
    if stat.S_ISREG(mode):
        entry = ZipInfo(prefix)
        entry.compress_type = ZIP_DEFLATED
        with (
            root.open("rb") as source,
            archive.open(entry, "w", force_zip64=True) as target,
        ):
            shutil.copyfileobj(source, target)
        return
    children = sorted(root.iterdir())
    if not children and preserve_empty:
        archive.writestr(prefix + "/", b"")
    for child in children:
        if prefix == "shelf" and child.name == ".review.lock":
            # The older Python controller uses this coordination file during review.
            continue
        name = f"{prefix}/{child.name}"
        safe_parts(name)
        add_tree(archive, child, name, preserve_empty)


def package(shelf, output, study=None):
    inputs = [shelf] + ([study] if study is not None else [])
    for path in inputs:
        require(stat.S_ISDIR(local_mode(path)), f"Evidence folder required: {path}")
        require(
            not output.resolve().is_relative_to(path.resolve()),
            "ZIP destination must be outside the evidence folders",
        )
    require(
        not output.exists() and not output.is_symlink(), f"ZIP already exists: {output}"
    )
    commit, driver = source_checkout()
    with tempfile.TemporaryDirectory(
        prefix=".hardcode-release-", dir=output.parent
    ) as folder:
        staged = Path(folder) / "release.zip"
        with ZipFile(staged, "w", compression=ZIP_DEFLATED) as archive:
            add_tree(archive, shelf, "shelf")
            if study is not None:
                add_tree(archive, study, "study", preserve_empty=True)
            trace, stock, state = shelf_trace(
                archive, digests(archive, zip_members(archive))
            )
            archive.writestr("trace-matrix.json", encode_json(trace))
            archive.writestr("replay-stock.json", encode_json(stock))
            archive.writestr(
                "rebuild.json",
                encode_json(replay_instructions(commit, driver, state, archive)),
            )
            archive.writestr("README.md", README)
            manifest = {
                "format": 1,
                "scope": SCOPE,
                "sha256": digests(archive, zip_members(archive)),
            }
            archive.writestr(MANIFEST, encode_json(manifest))
        with ZipFile(staged) as archive:
            verify(archive)
        # Publish a complete file exclusively, including when another writer races us.
        os.link(staged, output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("shelf_run", type=Path)
    parser.add_argument("zip", type=Path)
    parser.add_argument("additional_study", type=Path, nargs="?")
    args = parser.parse_args()
    try:
        package(args.shelf_run, args.zip, args.additional_study)
    except (
        BadZipFile,
        OSError,
        ValueError,
        LookupError,
        AttributeError,
        TypeError,
        subprocess.CalledProcessError,
        RuntimeError,
        OverflowError,
        EOFError,
        zlib.error,
    ) as exc:
        print(f"Packaging failed: {exc}", file=sys.stderr)
        return 1
    print(f"Created {args.zip}. {SCOPE}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
