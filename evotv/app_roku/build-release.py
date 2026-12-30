"""Build a Roku sideload ZIP and synchronize its backend release code."""

from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile
import json
import os
import re


ROOT = Path(__file__).resolve().parent
SCENE = ROOT / "components" / "MainScene.brs"
MANIFEST = ROOT / "manifest"
RELEASE = ROOT / "release-config.json"
OUTPUT = ROOT / "EVOTV-Roku-1.0-sideload.zip"
CODE_PATTERN = re.compile(r'(function appVersionCode\(\) as String\s+return ")[0-9a-f]{64}("\s+end function)')


def main() -> None:
    scene = SCENE.read_text(encoding="utf-8")
    normalized, count = CODE_PATTERN.subn(r"\g<1>TO_BE_GENERATED\g<2>", scene)
    if count != 1:
        raise RuntimeError("Could not locate the single Roku release code")
    version_code = sha256(normalized.encode("utf-8")).hexdigest()
    updated = normalized.replace("TO_BE_GENERATED", version_code, 1)
    SCENE.write_text(updated, encoding="utf-8", newline="")

    release = json.loads(RELEASE.read_text(encoding="utf-8"))
    release["app_roku_cod_versao"] = version_code
    RELEASE.write_text(json.dumps(release, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    manifest = MANIFEST.read_text(encoding="utf-8")
    match = re.search(r"(?m)^build_version=(\d+)$", manifest)
    if not match:
        raise RuntimeError("build_version missing from manifest")
    manifest = manifest[:match.start(1)] + str(int(match.group(1)) + 1) + manifest[match.end(1):]
    MANIFEST.write_text(manifest, encoding="utf-8", newline="")

    temporary = OUTPUT.with_suffix(".tmp")
    files = [MANIFEST, *sorted((ROOT / "source").glob("*.brs")),
             *sorted((ROOT / "components").glob("*.brs")),
             *sorted((ROOT / "components").glob("*.xml")),
             *sorted(path for path in (ROOT / "images").glob("*.png") if path.name != "splash.png")]
    with ZipFile(temporary, "w", compression=ZIP_DEFLATED) as archive:
        for path in files:
            archive.write(path, path.relative_to(ROOT).as_posix())
    os.replace(temporary, OUTPUT)
    with ZipFile(OUTPUT) as archive:
        if archive.testzip() is not None:
            raise RuntimeError("ZIP verification failed")
    print(f"ZIP: {OUTPUT}")
    print(f"app_roku: {release['app_roku']}")
    print(f"app_roku_cod_versao: {version_code}")


if __name__ == "__main__":
    main()
