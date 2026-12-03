#!/usr/bin/env bash
set -euo pipefail
legacy="$1"
dist="$2"
test -d "$legacy/images" && test -f "$dist/index.html"
if [[ -f "$legacy/CNAME" ]]; then
  echo 'Legacy custom domain exists. Review the intended Pages hostname before deploying.' >&2
  exit 1
fi
# The older Hugo version named processed images differently. Preserve their existing URLs,
# but deliberately do not copy old HTML (which can include obsolete comment settings).
mkdir -p "$dist/images"
rsync -a --ignore-existing "$legacy/images/" "$dist/images/"
python3 - "$legacy" "$dist" <<'PY'
from pathlib import Path
import subprocess
import sys
a, b = map(Path, sys.argv[1:])
old = subprocess.check_output(["git", "-C", str(a), "ls-files", "-z"]).decode().split("\x00")
missing = [x for x in old if x.endswith(".html") and not (b / x).is_file()]
print(f"{sum(x.endswith('.html') for x in old)} legacy HTML routes checked.")
if missing:
    sys.exit("Missing legacy routes (add a redirect or review the removal):\n" + "\n".join(missing))
PY
