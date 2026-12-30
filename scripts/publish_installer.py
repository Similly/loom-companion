#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
"""Generate the standard FM-1 installer from a clean usb-monitor checkout.
Run with Python 3.11+ after preparing build/usb-monitor as in USB-MONITOR.md.
Publish the verified Companion release at the stable /install/ URL.
"""
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tomllib

root = Path(__file__).resolve().parents[1]
src = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root / "fm1-loom"
web = src / "base/web"
out = root / "docs/install"
dest = root / "docs/firmware"
revisions = {
    ".": ("Similly/fm1-loom", "6ffb4dfe38b0c1a218818a73a6441b8992f9e465"),
    "base": ("charlesvestal/fm1-base", "c4dfa209dc90a267d1a7e52da5721777d9329ea6"),
    "base/bsp": ("hugelton/felucca-bsp", "5e54988edf17cb2c189de1c1abbfcbbc92541824"),
}
version = "0.44-USB6"
prefix = "loom-" + version.lower()
pins = {
    prefix + ".fwsc": "3f046d09152bd1666bf379326107e0068fa3e3e38358b41cca3bbc9b5216b9de",
    prefix + "-res.bin": "bca1106259abaddc0f97450e56596026bb41a8b3c325b98817ec04edff58b1eb",
}

sources = []
for directory, (repo, rev) in revisions.items():
    def git(*args):
        return subprocess.check_output(["git", "-C", src / directory, *args], text=True).strip()
    if git("rev-parse", "HEAD") != rev or git("status", "--porcelain", "--untracked-files=no"):
        raise SystemExit(f"Unexpected revision or changes in {directory}")
    sources.append(f'<a href="https://github.com/{repo}/archive/{rev}.zip">{repo} ({directory})</a>')
pkg, res = pins
files = src / "build/usb-monitor"
for name, digest in pins.items():
    if hashlib.sha256((files / name).read_bytes()).hexdigest() != digest:
        raise SystemExit(f"Unexpected release file: {name}")

config = tomllib.loads((src / "app/fm1.toml").read_text())
repo = "https://github.com/Similly/fm1-loom/tree/" + revisions["."][1]
page = (web / "installer.html").read_text()

def replace(old, new):
    global page
    if page.count(old) != 1:
        raise SystemExit(f"Review installer template near {old[:70]}")
    page = page.replace(old, new)

def section(start, end, new):
    global page
    a = page.index(start)
    b = page.index(end, a)
    page = page[:a] + new + page[b:]

# Keep fm1-base's OTA, model checks, backup dialog, port selection and recovery.
# No optional bootloader download or factory sample-bank write.
meta = dict(version=version, product="FM-1_10004400", backup=True,
            pkg="../firmware/"+pkg, res="../firmware/"+res,
            pkgHash=pins[pkg], resHash=pins[res])
replace("/*META*/", json.dumps(meta))
replace("/*APP*/", "null")
replace("const APP = null;", '$("release").textContent = "Current release · LOOM-8 " + meta.version;\nconst APP = null;')
section('  ja: {', '  en: {', '')
section('  <button type="button" class="lang"', '  <h1>', '''  <a href="../">← LOOM-8 Companion</a>
  <p class="notice"><b>Standard FM-1 running LOOM-8.</b> <a href="../app/guide.html#install">Read the update guide</a>.
  For LOOM-8 SD, use the installer for the SD model.
  Save your project, set USB PORT to standard and back up all projects and samples.
  Close the backup tab and other MIDI apps. Use desktop Chrome or Edge over USB.</p>
''')
replace('<h1>Install {{NAME}}</h1>', '<h1>Install Companion firmware</h1>')
replace('</style>', '''.notice {border-left:4px solid #ff7139;padding:12px;line-height:1.55;margin-top:24px}
  summary {cursor:pointer;font-weight:600;margin:18px 0}
  main,footer {max-width:660px}
  h1 {font-size:clamp(26px,5vw,40px);line-height:1.1;letter-spacing:-.04em}
  #go {background:#ff7139;color:#181815;font-weight:700}
  #go:disabled {opacity:.55}
  dialog {max-height:85vh;overflow:auto}
  footer, .small {overflow-wrap:anywhere}
  </style>''')
section('let lang = "en";', 'const t =', 'const lang = "en";\n')
section('  $("lang").textContent', '  show();', '')
section('$("lang").addEventListener', '\napplyLang();', '')
replace('install: "Install", other: "日本語",', 'install: "Install firmware",')
replace("Before you install", "Confirm your FM-1 update")
replace("I've backed up, or have nothing to keep.", "I have backed up my standard FM-1 and verified it is not the SD model.")
replace('  $("confirmboot").hidden = !withBoot;', '  $("confirmboot").hidden = !withBoot;\n  document.querySelector(\'[for="bakok"]\').textContent = isStock ? "I have backed up and want to restore the stock firmware." : t("bakok");')
replace("function confirmed(withBoot)", "function confirmed(withBoot, isStock)")
replace("await confirmed(withBoot)", "await confirmed(withBoot, isStock)")
replace("d.returnValue === \"go\"","d.returnValue === \"go\" && $(\"bakok\").checked")
replace('done: "Done", stopped:', 'done: "Firmware installed. Keep USB connected while resources are transferred.", stopped:')
replace('This browser cannot do it. Open the page in Chrome or Edge.', 'Web MIDI is unavailable. Use Chrome or Edge on a desktop computer with a USB data cable.')
replace('Install · {{NAME}}', 'Firmware installer · {{NAME}} Companion')
section('  <p class="small" data-t="direct">', '  <div id="mbootopt"', '')
replace('  <h2 data-t="stockh">', '  <details><summary>Recovery and stock firmware</summary>\n  <p class="small"><span data-t="brick"></span> <a href="https://github.com/hugelton/felucca-bsp/tree/main/tools" data-t="bricklink"></a></p>\n  <h2 data-t="stockh">')
replace('  <h2 data-t="reporth">','  </details>\n  <h2 data-t="reporth">')
replace('  <p id="status"', '''  <p class="small">Wait for the restart and resource transfer to finish. Under SETTINGS, compare VERSION with the release shown here and check USB RETURN.
  <a href="../#usb">Set up iPhone audio and sync</a></p>
  <p class="small" id="release"></p>
  <p id="status"''')
page = page.replace('href="../backup/"', 'href="https://charlesvestal.github.io/fm1-loom/backup/"')
replace('</footer>', '''<p class="small">Companion firmware installer · <a href="../firmware/SHA256SUMS.txt">SHA-256</a> ·
  <a href="../firmware/GPL-3.0.txt">GPLv3</a> · <a href="../firmware/MPL-2.0.txt">MPL 2.0</a> ·
  <a href="../firmware/Apache-2.0.txt">Apache 2.0</a> · <a href="../firmware/BSD-2-Clause-micro-ecc.txt">BSD</a></p>
  <p class="small">Corresponding source including both submodules (ZIP) · ''' + ' · '.join(sources) +
  '''. Place the submodules in the directories shown. <a href="https://github.com/Similly/fm1-loom/blob/{{REV}}/BUILDING.md">Build instructions</a></p>
</footer>''')
# Refuse to start if either release asset is missing or damaged.
section('    const r = await fetch(meta.pkg);', '    say(\x60{{NAME}}', '''    async function checkedFile(url, digest) {
      const response = await fetch(url, { cache: "no-cache" });
      if (!response.ok) throw new Error(url + " returned HTTP " + response.status);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (await sha256hex(bytes) !== digest) throw new Error("Checksum mismatch for " + url);
      return bytes;
    }
    const [pkg, resources] = await Promise.all([
      checkedFile(meta.pkg, meta.pkgHash), checkedFile(meta.res, meta.resHash)
    ]);
    if (productOf(pkg) !== meta.product) { sayK("badpkg"); return; }
    const candidate = logicalImage(pkg);
    checkUfw(candidate);
    resPayload(resources);
    res = resources;
    image = candidate;
''')
section('  /* m-bootloader: offered only', '/* stock firmware:', '})();\n\n')
for key, value in dict(NAME="LOOM-8", REPO=repo, REV=revisions["."][1], REPO_SHORT="Similly/fm1-loom",
                       RES=config["resources_what"], CREDITS=" "+config["credits"].split("Instruments). ",1)[-1],
                       LICENSE=config["licence"]).items():
    page = page.replace("{{"+key+"}}",value)
if re.search(r"\{\{[A-Z_]+\}\}",page):
    raise SystemExit("Unfilled template")
# Use the same module composition as fm1-base/tools/make_site.py.
modules = []
for name in ("fm1ports.js","fm1pkg.js","fm1ota.js"):
    js = (web / name).read_text()
    modules.append(re.sub(r"^export\s+|^import .*?;\n", "", js, flags=re.M))
replace("/*LIB*/", "\n".join(modules))
out.mkdir(exist_ok=True)
dest.mkdir(exist_ok=True)
for name in pins:
    shutil.copyfile(files / name, dest / name)
for path in (src / "base/LICENSES").glob("*.txt"):
    shutil.copyfile(path, dest / path.name)
(dest / "MPL-2.0.txt").write_text("\n".join(line.rstrip() for line in (src / "LICENSE").read_text().splitlines())+"\n")
(dest / "SHA256SUMS.txt").write_text("".join(f"{h}  {n}\n" for n,h in pins.items()))
(out / "index.html").write_text('\n'.join(line.rstrip() for line in page.splitlines())+'\n')
