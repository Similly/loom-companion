// SPDX-License-Identifier: MPL-2.0
import SwiftUI
import AVFoundation
import LoomKit

private struct FactoryClip: Decodable, Identifiable, Sendable {
    let id, title, group, artist, original: String
    let url, license: URL
    let frames, bpm, bars: Int
    let peaks: [Int]
    static let directory = Bundle.main.bundleURL.appendingPathComponent("Crates.bundle")
    static let library: [Self] = {
        do {
            let data = try Data(contentsOf: directory.appendingPathComponent("index.json"))
            return try JSONDecoder().decode([Self].self, from: data)
        } catch { return [] }
    }()
    var detail: String {
        let duration = String(format: "%.1f s", Double(frames)/32000)
        return bpm > 0 ? "\(bpm) BPM · \(bars) \(bars == 1 ? "bar" : "bars") · \(duration)" : "\(group) · \(duration)"
    }

    func audio() throws -> [Float] {
        let file = try AVAudioFile(forReading: Self.directory.appendingPathComponent(id + ".wav"),
                                   commonFormat: .pcmFormatFloat32, interleaved: false)
        guard file.length == frames, file.processingFormat.sampleRate == 32000,
              let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(frames))
        else { throw StudioError("Invalid sample.") }
        try file.read(into: buffer)
        guard buffer.frameLength == frames, let samples = buffer.floatChannelData?[0] else {
            throw StudioError("Incomplete sample.")
        }
        return Array(UnsafeBufferPointer(start: samples, count: frames))
    }
}

struct SampleBrowserButton: View {
    @ObservedObject var studio: Studio
    @State private var show = false
    @State private var edit: Take?

    var body: some View {
        Button { show = true } label: {
            Label("Samples", systemImage: "square.stack.fill").font(.subheadline.bold()).lineLimit(1)
        }
        .sheet(isPresented: $show, onDismiss: {
            studio.player.silencePreview()
            if let edit { studio.editor = edit; self.edit = nil }
        }) {
            SampleBrowser(studio: studio, edit: $edit).modifier(Message(studio: studio))
        }
    }
}

private struct SampleBrowser: View {
    @ObservedObject var studio: Studio
    @Binding var edit: Take?
    @Environment(\.dismiss) private var dismiss
    @AppStorage("sampleStars") private var stars = ""
    @State private var group = "All"
    @State private var search = ""
    @State private var chosen: FactoryClip?
    @State private var playing: String?
    @State private var audio = [Float]()
    @State private var timer: Task<Void, Never>?
    private var favorites: Set<String> { Set(stars.components(separatedBy: ",").filter { !$0.isEmpty }) }
    private var target: Int? {
        let slot = studio.project.performance.offset + studio.selected
        if studio.project.performance.slots[slot].take == nil && !studio.pending.contains(slot) { return slot }
        return studio.sampling.firstFree()
    }
    private var clips: [FactoryClip] {
        let saved = favorites
        return FactoryClip.library.filter {
            (group == "All" || group == $0.group || (group == "★" && saved.contains($0.id))) &&
            (search.isEmpty || [$0.title,$0.artist,$0.original,$0.detail].joined(separator: " ").localizedCaseInsensitiveContains(search))
        }
    }
    private func stop() {
        timer?.cancel()
        studio.player.silencePreview()
        playing = nil
    }
    private func audition(_ clip: FactoryClip) {
        let pause = playing == clip.id
        stop()
        guard !pause else { return }
        do {
            let samples = try clip.audio()
            try studio.player.preview(samples[...], rate: 32000)
            chosen = clip
            audio = samples
            playing = clip.id
            timer = Task {
                try? await Task.sleep(for: .seconds(Double(clip.frames)/32000))
                if !Task.isCancelled { playing = nil }
            }
        } catch { studio.error = error.localizedDescription }
    }

    private func use(_ clip: FactoryClip, chop: Bool) {
        stop()
        let slot = target
        guard chop || slot != nil, !studio.sampling.capturing, !studio.sampling.busy,
              var take = studio.addAudio(audio, rate: 32000, name: clip.title, edit: false) else { return }
        if clip.bars > 0 {
            take.loop = true
            take.bars = clip.bars
            take.markers = SliceGrid.markers(take.bounds,rate:take.rate,bpm:Double(clip.bpm),beats:clip.bars == 1 ? 0.25 : 1)
        } else if chop {
            take.markers = Array(EditorDSP.onsets(audio, in: take.bounds, rate: take.rate, sensitivity: 0.42).prefix(15))
        }
        studio.update(take)
        if chop { edit = take }
        else if let slot {
            studio.changeBank(slot/16)
            studio.assign(take, to: slot%16)
            if clip.bars > 0 {
                var sound = Sound()
                sound.mode = .loop
                sound.sync = true
                sound.bpm = Double(clip.bpm)
                studio.project.performance.slots[slot].settings = sound
                studio.patternChanged()
            }
            studio.sampling.status = "\(SamplingSession.label(slot)) · \(clip.title)"
        }
        dismiss()
        if !chop { studio.fullPlay = false; studio.page = .sampler }
    }

    private func row(_ clip: FactoryClip) -> some View {
        let selected = chosen?.id == clip.id
        let saved = favorites.contains(clip.id)
        return HStack(spacing: 8) {
            Button { audition(clip) } label: {
                HStack(spacing: 12) {
                    Image(systemName: playing == clip.id ? "stop.fill" : "play.fill")
                        .frame(width: 40,height: 40).foregroundStyle(selected ? Color.black : Color.ember)
                        .background(selected ? Color.ember : Color.ember.opacity(0.13), in: Circle())
                    VStack(alignment: .leading, spacing: 5) {
                        Text(clip.title).font(.headline).lineLimit(1)
                        Text(clip.detail).mono(11).foregroundStyle(.secondary)
                    }.frame(maxWidth: .infinity,alignment: .leading)
                    Canvas { context,size in
                        let step = size.width / CGFloat(clip.peaks.count)
                        for (i,p) in clip.peaks.enumerated() {
                            let h = max(1,CGFloat(p)*size.height/100)
                            context.fill(Path(CGRect(x:CGFloat(i)*step,y:(size.height-h)/2,width:step*0.75,height:h)),
                                         with:.color(selected ? .ember : .secondary))
                        }
                    }.frame(width: 72,height: 32)
                }.contentShape(Rectangle())
            }.foregroundStyle(.primary).accessibilityIdentifier("sample-"+clip.id)
            Button {
                var set = favorites
                if saved { set.remove(clip.id) } else { set.insert(clip.id) }
                stars = set.sorted().joined(separator:",")
            } label: {
                Image(systemName:saved ? "star.fill" : "star").foregroundStyle(saved ? Color.ember : .secondary)
                    .frame(width:40,height:44)
            }.accessibilityLabel(saved ? "Remove favorite" : "Add to favorites")
        }.buttonStyle(.plain)
    }

    private func selection(_ clip: FactoryClip) -> some View {
        VStack(spacing: 12) {
            HStack {
                Text(clip.title).font(.headline).lineLimit(1)
                Spacer()
                Menu {
                    Link(clip.original + " · Freesound",destination:clip.url)
                    Link("CC0 1.0",destination:clip.license)
                } label: { Text(clip.artist+" · CC0 ↗").font(.caption).lineLimit(1) }
            }
            HStack {
                Button { use(clip,chop:true) } label: { Label("Chop",systemImage:"scissors").action(.jade) }
                Button { use(clip,chop:false) } label: {
                    Text(target.map { "To pad " + SamplingSession.label($0) } ?? "Pads full").action()
                }.disabled(target == nil).accessibilityIdentifier("sample-load")
            }.disabled(studio.sampling.capturing || studio.sampling.busy)
        }.padding().background(.bar)
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                Picker("Category",selection:$group) {
                    ForEach(["All","Soul","Scat","Preach","Breaks","★"],id:\.self) { Text($0) }
                }.pickerStyle(.segmented).padding(.horizontal).padding(.vertical,8)
                List(clips) { clip in
                    row(clip).listRowBackground(Color.panel)
                }.listStyle(.plain).overlay {
                    if clips.isEmpty {
                        ContentUnavailableView(FactoryClip.library.isEmpty ? "Library unavailable" : "No matches", systemImage:"waveform")
                    }
                }
                if let chosen { selection(chosen) }
                else { Text("Tap to preview · ★ to save favorites").font(.footnote).foregroundStyle(.secondary).padding() }
            }
            .navigationTitle("Samples · \(clips.count)").navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done") { dismiss() } }
            .searchable(text:$search,prompt:"Sound, voice or BPM")
            .onChange(of: group) { _,_ in stop(); chosen = nil; audio = [] }
            .onDisappear { stop() }
        }
    }
}
