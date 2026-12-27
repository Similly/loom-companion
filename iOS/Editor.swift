// SPDX-License-Identifier: MPL-2.0
import SwiftUI
import LoomKit

struct Editor: View {
    @EnvironmentObject var studio: Studio
    @Environment(\.dismiss) var dismiss
    @State var take: Take
    @State private var audio = [Float]()
    @State private var peaks = [Float]()
    @State private var sensitivity = 0.5
    @State private var replace = false
    @State private var split = false
    @State private var detecting = false
    @State private var firstSlice = 0
    @State private var pad = 0
    @State private var selectedMarker: Int?
    @State private var previewLoop = false
    @State private var previewRange: Range<Int>?
    @State private var repeating = false
    @State private var cursor: Int?
    @State private var tempo = 120.0
    @State private var zoom: CGFloat = 1
    @State private var scroll = 0.0

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    TextField("Name", text: $take.name).font(.title2.bold())
                    if audio.isEmpty { ProgressView() }
                    else {
                        waveform
                        slicing
                        properties
                        targets
                    }
                }.padding()
            }.background(Color.deck)
                .navigationTitle("Sample-Editor").navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Abbrechen") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) { Button("Sichern") { save(); dismiss() } }
                }
        }
        .task {
            pad = studio.selected
            tempo = studio.bpm ?? Double(studio.project.performance.tempo)
            let current = take
            do {
                let (samples, envelope) = try await Task.detached {
                    let data = try StudioFiles.read(current)
                    let bin = max(1, data.count / 6400)
                    let envelope = stride(from: 0, to: data.count, by: bin).map { i in
                        data[i..<min(i+bin, data.count)].reduce(Float.zero) { max($0, abs($1)) }
                    }
                    return (data, envelope)
                }.value
                audio = samples
                peaks = envelope
            } catch { studio.error = error.localizedDescription }
        }
        .task {
            while !Task.isCancelled {
                try? await Task.sleep(for:.milliseconds(33))
                cursor = playhead()
            }
        }
        .confirmationDialog("Belegungen auf Pads 1–\(min(16, take.starts.count - firstSlice)) ersetzen?",
                            isPresented: $replace, titleVisibility: .visible) {
            Button("Slices verteilen") {
                save()
                for k in firstSlice..<min(firstSlice+16, take.starts.count) {
                    studio.assign(take, to: k-firstSlice, slice: k)
                }
                studio.selected = 0
                studio.page = .sampler
                dismiss()
            }
        }
        .confirmationDialog("\(take.starts.count) neue Takes erstellen?", isPresented: $split, titleVisibility: .visible) {
            Button("Aufteilen") {
                save()
                for (i, range) in take.slices.enumerated().reversed() {
                    let name = String(take.name.prefix(8)) + String(format: " %02d", i+1)
                    studio.addAudio(Array(audio[range]), rate: take.rate, name: name, edit: false)
                }
                studio.page = .library
                dismiss()
            }
        }
        .onChange(of: take.markers.count) { _, _ in firstSlice = 0; selectedMarker = nil }
        .onChange(of: take.bounds) { _, _ in firstSlice = 0; selectedMarker = nil }
    }

    private func save() {
        if take.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { take.name = "Sample" }
        studio.update(take)
    }

    private func playhead() -> Int? {
        guard let range = previewRange, let t = studio.player.previewTime(), !range.isEmpty else { return nil }
        let n = Int(t*Double(take.rate))
        guard repeating || n < range.count else { return nil }
        return range.lowerBound + n%range.count
    }

    private func preview(_ range: Range<Int>, loop: Bool = false) {
        previewRange = range; repeating = loop
        do { try studio.player.preview(audio[range], rate: take.rate, loop: loop) }
        catch { studio.error = error.localizedDescription }
    }

    private var waveform: some View {
        VStack(spacing: 12) {
            HStack {
                Caption("Trim")
                Spacer()
                Text(String(format: "%.3f s  /  %d Hz", take.duration, take.rate)).mono()
            }
            Wave(take:$take,peaks:peaks,zoom:$zoom,scroll:scroll,cursor:cursor)
            if zoom > 1 {
                HStack {
                    Button("1×") { zoom = 1; scroll = 0 }
                    Slider(value:$scroll,in:0...1)
                    Text(String(format:"%.1f×",zoom)).mono()
                }
            }
            HStack {
                Button { preview(take.bounds, loop: previewLoop) } label: { Image(systemName: "play.fill").frame(width: 38, height: 36) }
                Button { studio.player.silencePreview() } label: { Image(systemName: "stop.fill").frame(width: 34, height: 36) }
                Button { previewLoop.toggle(); if !previewLoop { studio.player.silencePreview() } } label: {
                    Image(systemName: "repeat").frame(width: 36, height: 34).background(previewLoop ? Color.ember.opacity(0.25) : .clear, in: Capsule())
                }
                Spacer()
                Button("Stille kürzen") {
                    let bounds = EditorDSP.trim(audio, rate: take.rate)
                    take.start = bounds.lowerBound; take.end = bounds.upperBound
                }.font(.subheadline)
            }
            DisclosureGroup("Feinschnitt") {
                Stepper("Start \(take.start)", value: $take.start, in: 0...(take.end-1))
                Stepper("Ende \(take.end)", value: $take.end, in: (take.start+1)...take.count)
                Button("Ganze Aufnahme") { take.start = 0; take.end = take.count }
            }.font(.subheadline)
        }.panel()
    }

    private var slicing: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack { Caption("Chop  /  \(take.starts.count)"); Spacer(); Button("Zurücksetzen") { take.markers = [] }.font(.caption) }
            HStack {
                ForEach([4,8,16,32], id: \.self) { n in
                    Button("\(n)") { take.markers = (1..<n).map { take.start + $0 * take.bounds.count / n } }
                        .buttonStyle(.bordered).disabled(take.bounds.count < n * 64)
                }
                Spacer()
                Button("Auto") { analyze(pitch: false) }.buttonStyle(.borderedProminent).foregroundStyle(.black).disabled(detecting)
            }
            HStack {
                Menu {
                    ForEach([0.25,0.5,1.0,2.0,4.0],id:\.self) { beat in
                        Button(beat == 4 ? "1 Takt" : "1/\(Int(4/beat))") {
                            take.markers = SliceGrid.markers(take.bounds,rate:take.rate,bpm:tempo,beats:beat)
                        }
                    }
                } label: { Label("Grid",systemImage:"square.grid.3x3") }
                Stepper("\(Int(tempo.rounded())) BPM",value:$tempo,in:30...300).font(.caption)
                Button(cursor == nil ? "Tap ▶" : "Tap +") {
                    if let frame = playhead(), frame > take.start && frame < take.end {
                        var points = Array(take.starts.dropFirst())
                        if points.count < 31 && !points.contains(frame) { points.append(frame); take.markers = points.sorted() }
                    } else { preview(take.bounds) }
                }.buttonStyle(.bordered).frame(minWidth:76)
            }
            HStack { Text("Sensitivität").font(.caption); Slider(value: $sensitivity) }
            Text("In die Wellenform tippen, um einen Schnitt zu setzen oder zu entfernen. Mit zwei Fingern zoomen. Marker verschieben oder bei laufender Vorschau mit Tap schneiden.").font(.caption).foregroundStyle(.secondary)
            if take.starts.count > 1 {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 4)) {
                    ForEach(take.starts.indices, id: \.self) { k in
                        Button {
                            preview(take.slices[k])
                            selectedMarker = k
                        } label: {
                            Text(String(format: "%02d", k+1)).mono(14).frame(maxWidth: .infinity, minHeight: 44)
                                .background(Color.jade.opacity(selectedMarker == k ? 0.48 : 0.16), in: RoundedRectangle(cornerRadius: 9))
                        }.foregroundStyle(.primary)
                    }
                }
                if let k = selectedMarker, k > 0, take.starts.indices.contains(k),
                   let i = take.markers.firstIndex(of: take.starts[k]) {
                    let low = take.starts[k-1]+1
                    let high = take.slices[k].upperBound-1
                    if high > low {
                        HStack {
                            Text("SL \(k+1)").mono()
                            Slider(value: Binding(get: { Double(take.markers.indices.contains(i) ? take.markers[i] : low) },
                                                  set: { v in if take.markers.indices.contains(i) { take.markers[i] = Int(v) } }),
                                   in: Double(low)...Double(high), step: 1)
                        }
                    }
                }
                Button("In einzelne Takes teilen") { split = true }
            }
        }.panel()
    }

    private func analyze(pitch: Bool) {
        detecting = true
        let source = audio, clip = take, value = sensitivity
        Task {
            defer { detecting = false }
            if pitch {
                let note = await Task.detached { EditorDSP.root(source[clip.bounds], rate: clip.rate) }.value
                if let note { take.root = note } else { studio.error = "Kein eindeutiger Grundton erkannt." }
            } else {
                let points = await Task.detached { EditorDSP.onsets(source, in: clip.bounds, rate: clip.rate, sensitivity: value) }.value
                if points.isEmpty { studio.error = "Keine weiteren Anschläge erkannt." }
                else { take.markers = points }
            }
        }
    }

    private var properties: some View {
        VStack(alignment: .leading, spacing: 12) {
            Caption("FM-1  /  " + SampleNames.clean(take.name))
            if take.starts.count == 1 {
                Stepper("Grundton · \(SampleNames.noteName(take.root))", value: $take.root, in: 0...127)
                Button("Grundton erkennen") { analyze(pitch: true) }.disabled(detecting)
            } else { Text("Slice 1 beginnt auf F3.").font(.subheadline) }
            Toggle("Sample loopen", isOn: $take.loop)
            Stepper("Takte · \(take.bars)", value: $take.bars, in: 0...16)
        }.panel()
    }

    private var targets: some View {
        VStack(spacing: 12) {
            HStack {
                Picker("Pad", selection: $pad) { ForEach(0..<16, id: \.self) { Text("Pad \($0+1)").tag($0) } }
                Button("Sample zuweisen") {
                    save(); studio.assign(take, to: pad); studio.page = .sampler; dismiss()
                }
            }
            if take.starts.count > 1 {
                if take.starts.count > 16 {
                    Picker("Gruppe", selection: $firstSlice) {
                        Text("1–16").tag(0)
                        Text("17–\(take.starts.count)").tag(16)
                    }.pickerStyle(.segmented)
                }
                Button { replace = true } label: { Text("Slices auf Pads verteilen").action(.jade) }
            }
            Button {
                save()
                let clip = take
                Task {
                    if studio.bank.firmware == nil { await studio.bank.connect() }
                    if !studio.bank.readOK { await studio.bank.read() }
                    if studio.bank.readOK {
                        if studio.bank.slots.count >= 32 { studio.error = "Bank voll. Bitte einen Slot freimachen." }
                        else { studio.bank.add(clip) }
                    }
                }
                studio.page = .device
                dismiss()
            } label: {
                Label(studio.bank.readOK ? "Zur Bank hinzufügen" : "Zum FM-1", systemImage: "cable.connector").action()
            }.disabled(studio.bank.busy || (studio.bank.readOK && studio.bank.slots.count >= 32))
        }
    }
}

private struct Wave: View {
    @Binding var take: Take
    let peaks: [Float]
    @Binding var zoom: CGFloat
    let scroll: Double
    let cursor: Int?
    @State private var startZoom: CGFloat?
    @State private var handle: Int?
    var body: some View {
        GeometryReader { geo in
            let w = geo.size.width
            let scale = w * zoom / CGFloat(take.count)
            let offset = CGFloat(scroll) * w * (zoom-1)
            let left = CGFloat(take.start)*scale-offset, right = CGFloat(take.end)*scale-offset
            Canvas { ctx, size in
                let h = size.height
                let maximum = max(peaks.max() ?? 1, 0.001)
                let dx = size.width * zoom / CGFloat(max(peaks.count, 1))
                for (i,p) in peaks.enumerated() {
                    let x = CGFloat(i) * dx-offset
                    if x < -dx || x > size.width { continue }
                    let dy = max(0.5, CGFloat(p/maximum)*h*0.43)
                    ctx.fill(Path(CGRect(x: x, y: h/2-dy, width: max(dx,1), height: dy*2)),
                             with: .color(x >= left && x <= right ? .ember : .secondary.opacity(0.35)))
                }
                for mark in take.starts.dropFirst() {
                    ctx.fill(Path(CGRect(x: CGFloat(mark)*scale-offset, y: 0, width: 1.5, height: h)), with: .color(.jade))
                }
                if let cursor {
                    ctx.fill(Path(CGRect(x:CGFloat(cursor)*scale-offset,y:0,width:2,height:h)),with:.color(.white))
                }
                for x in [left,right] {
                    ctx.fill(Path(CGRect(x: x-1, y: 0, width: 2, height: h)), with: .color(.primary))
                    ctx.fill(Path(roundedRect: CGRect(x: x-5, y: h/2-14, width: 10, height: 28), cornerRadius: 4), with: .color(.primary))
                }
            }.clipped().background(.primary.opacity(0.04)).contentShape(Rectangle())
                .simultaneousGesture(MagnifyGesture().onChanged { v in
                    if startZoom == nil { startZoom = zoom }
                    zoom = min(24,max(1,(startZoom ?? 1)*v.magnification))
                }.onEnded { _ in startZoom = nil })
                .gesture(DragGesture(minimumDistance: 0).onChanged { g in
                    let a = abs(g.startLocation.x-left), b = abs(g.startLocation.x-right)
                    guard startZoom == nil else { handle = nil; return }
                    if handle == nil {
                        handle = min(a,b) < 16 ? (a < b ? 0 : 1) : 2
                        if handle == 2, let i = take.markers.firstIndex(where:{ abs(CGFloat($0)*scale-offset-g.startLocation.x)<10 && take.bounds.contains($0) }) { handle = i+3 }
                    }
                    let f = Int((g.location.x+offset) / max(scale, 0.0000001))
                    if let handle, handle >= 3, abs(g.translation.width) > 3, take.markers.indices.contains(handle-3) {
                        let j = handle-3
                        let lo = j == 0 ? take.start : max(take.start,take.markers[j-1])
                        let hi = j+1 == take.markers.count ? take.end : min(take.end,take.markers[j+1])
                        if hi > lo+1 { take.markers[j] = max(lo+1,min(hi-1,f)) }
                    }
                    if handle == 0 { take.start = min(take.end-1, max(0,f)) }
                    if handle == 1 { take.end = max(take.start+1, min(take.count,f)) }
                }.onEnded { g in
                    defer { handle = nil }
                    guard startZoom == nil, let handle, handle >= 2, abs(g.translation.width) <= 3 else { return }
                    let f = Int((g.location.x+offset) / max(scale, 0.0000001))
                    guard take.bounds.contains(f) else { return }
                    var points = Array(take.starts.dropFirst())
                    if let nearest = points.min(by: { abs($0-f) < abs($1-f) }), CGFloat(abs(nearest-f))*scale < 7 {
                        points.removeAll { $0 == nearest }
                    } else if points.count < 31 { points.append(f) }
                    take.markers = points.sorted()
                })
        }.frame(height: 154).padding(.horizontal, 4)
    }
}
