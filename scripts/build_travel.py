#!/usr/bin/env python3
# SPDX-License-Identifier: MPL-2.0
"""Bundle the studio as one portable page for MIDIWeb's Saved Pages.
No package manager, native code, external fonts or network reads at runtime.
"""
import base64
import json
from pathlib import Path
import re

app = Path(__file__).resolve().parents[1] / "docs/app"
def read(path):
    return (app / path).read_text()

def inline(path):
    text = read(path)
    text = re.sub(r"^import .*?;\n|^export \{.*?\};\n", "", text, flags=re.M)
    return re.sub(r"^export ", "", text, flags=re.M)

def module(name, source, exports):
    return f"const {name}=(()=>{{\n{source}\nreturn {{{exports}}};\n}})();"

def exported(path):
    return ",".join(re.findall(r"^export (?:async )?(?:class|const|function) (\w+)", read(path), re.M))

catalog = json.loads(read("samples/index.json"))
catalog = [t for t in catalog if t.get("travel")]
assert len(catalog)==400
sounds = {}
for clip in catalog:
    raw = (app / "samples" / (clip["id"]+".wav")).read_bytes()
    assert len(raw) >= clip["frames"]*2+44
    sounds[clip["id"]] = base64.b64encode(raw).decode("ascii")

preview_worker = "\n".join([
    module("{sendBank,BANK_HDR}", inline("lib/fm1ports.js") + "\n" + inline("lib/loom_samples.js"), "sendBank,BANK_HDR"),
    inline("preview/render.js"),
    inline("preview/worker.js"),
])
preview_wasm = base64.b64encode((app / "preview/app.wasm").read_bytes()).decode("ascii")

source = "\n".join([
    "window.travelPreview="+json.dumps({"worker":preview_worker,"wasm":preview_wasm})+";",
    "window.travelCatalog="+json.dumps(catalog)+";",
    "window.travelSounds="+json.dumps(sounds)+";",
    "window.travelEngine=URL.createObjectURL(new Blob(["+json.dumps(read("engine.js"))+"],{type:'text/javascript'}));",
    module("dsp", inline("lib/dsp.js"), exported("lib/dsp.js")),
    module("{PB,projectSlots,projectImage}", inline("lib/backup.js"), exported("lib/backup.js")),
    module("model", inline("lib/model.js"), exported("lib/model.js")),
    module("db", inline("lib/idb.js"), exported("lib/idb.js")),
    module("L", inline("lib/fm1ports.js")+"\n"+inline("lib/loom_samples.js"),
           "noteName,noteFromName,cleanName,readWav,seekLink,notFound,keptOf,isFactory,readBank,build,sendBank,backupBank,factoryOf,makeRoom,pack7,unpack7,crc32,parseHeader,wavetableOf,isWt,imaDecode,lengthAt,LOOP_ROOT,CUT_MAX,BANK_HDR,BANK_N,BANK_MAX_DATA,sampleBytes,RATES,E_WT,WT_RATE"),
    module("library", inline("lib/library.js"),exported("lib/library.js")),
    module("{crates}",inline("lib/crates.js"),"crates"),
    module("wire", inline("lib/device.js"), exported("lib/device.js")),
    module("{projectEditor}", "const device=wire;\n"+inline("lib/editor.js"), "projectEditor"),
    module("{WaveView}", "const {envelope}=dsp;\n"+inline("lib/waveform.js"),"WaveView"),
    module("{Bank}", inline("lib/fm1.js"), "Bank"),
    module("{Engine}", inline("engine.js"), "Engine"),
    inline("studio.js")
])
assert "</script" not in source.lower()
html = read("index.html")
html = re.sub(r'<link rel="manifest".*?\n', '', html)
html = html.replace('<link rel="stylesheet" href="style.css">','<style>'+read("style.css")+'</style>')
html = html.replace('<script type="module" src="studio.js"></script>','<script type="module">\n'+source+'\n</script>')
html = html.replace("LOOM-8 · Studio","LOOM-8 · Travel")
(app/"travel.html").write_text(html)
