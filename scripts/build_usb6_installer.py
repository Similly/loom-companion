#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
"""Package the verified experimental standard build for local use without a server."""
from pathlib import Path
import base64
import hashlib
import json
import re

root = Path(__file__).resolve().parents[1]
src = root / 'fm1-loom/app/build'
out = root / 'fm1-loom/build/usb-monitor'
out.mkdir(parents=True, exist_ok=True)
page = (root / 'docs/install/index.html').read_text()
match = re.search(r'const meta = (.+);', page)
meta = json.loads(match[1])
meta['version'] = '0.44-USB6'
for key, suffix, digest in [
    ('pkg', '.fwsc', '3f046d09152bd1666bf379326107e0068fa3e3e38358b41cca3bbc9b5216b9de'),
    ('res', '-res.bin', 'bca1106259abaddc0f97450e56596026bb41a8b3c325b98817ec04edff58b1eb'),
]:
    data = (src / ('loom-0.44-usb6' + suffix)).read_bytes()
    if hashlib.sha256(data).hexdigest() != digest:
        raise SystemExit('Unexpected USB6 build for ' + key)
    meta[key + 'Hash'] = digest
    meta[key] = 'data:application/octet-stream;base64,' + base64.b64encode(data).decode()
page = page.replace(match[1], json.dumps(meta)).replace('USB5', 'USB6')
page = page.replace('../app/guide.html', '../../../docs/app/guide.html').replace('../#rueckweg', '../../../docs/index.html#rueckweg')
page = page.replace('../firmware/SHA256SUMS.txt', 'USB6-SHA256SUMS.txt')
page = page.replace('Corresponding source including both submodules (ZIP)', 'Apply <a href="../../../web/studio/usb6.patch">USB6 patch</a> to these sources (ZIP)')
(out / 'USB6-SHA256SUMS.txt').write_text(''.join(f"{meta[k+'Hash']}  loom-0.44-usb6{s}\n" for k,s in [('pkg','.fwsc'),('res','-res.bin')]))
(out / 'Install-USB6.html').write_text(page)
