// SPDX-License-Identifier: MPL-2.0
import SwiftUI
import LoomKit
import UniformTypeIdentifiers
import AVFoundation

extension Color {
    static let ember = Color(red: 1, green: 0.49, blue: 0.27)
    static let jade = Color(red: 0.33, green: 0.78, blue: 0.65)
    static let deck = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark ? UIColor(white: 0.075, alpha: 1) : UIColor(white: 0.946, alpha: 1)
    })
    static let panel = Color(uiColor: UIColor { traits in
        traits.userInterfaceStyle == .dark ? UIColor(white: 0.132, alpha: 1) : .white
    })
}

extension View {
    func panel() -> some View {
        padding(14).background(Color.panel, in: RoundedRectangle(cornerRadius: 18))
    }
    func mono(_ size: CGFloat = 12) -> some View {
        font(.system(size: size, weight: .semibold, design: .monospaced))
    }
    func action(_ color: Color = .ember) -> some View {
        font(.headline).frame(maxWidth: .infinity, minHeight: 48)
            .foregroundStyle(.black).background(color, in: RoundedRectangle(cornerRadius: 14))
    }
}

struct Caption: View {
    let title: String
    init(_ title: String) { self.title = title }
    var body: some View {
        Text(title.uppercased()).mono(11).tracking(1.35).foregroundStyle(.secondary)
    }
}

struct Share: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [url], applicationActivities: nil)
    }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

struct Message: ViewModifier {
    @ObservedObject var studio: Studio
    func body(content: Content) -> some View {
        content.alert("LOOM-8", isPresented: Binding(get: { studio.error != nil }, set: { if !$0 { studio.error = nil } })) {
            Button("OK") { studio.error = nil }
        } message: { Text(studio.error ?? "") }
    }
}

@main struct LoomApp: App {
    @StateObject private var studio = Studio()
    @AppStorage("look") var look = 2
    var body: some Scene {
        WindowGroup {
            Desk(studio: studio, bank: studio.bank, recorder: studio.recorder)
                .environmentObject(studio)
                .tint(.ember)
                .preferredColorScheme(look == 0 ? nil : look == 1 ? .light : .dark)
        }
    }
}

struct Desk: View {
    @ObservedObject var studio: Studio
    @ObservedObject var bank: DeviceBank
    @ObservedObject var recorder: Recorder
    @Environment(\.verticalSizeClass) var vertical
    @Environment(\.scenePhase) var phase
    @AppStorage("look") var look = 2

    var body: some View {
        VStack(spacing: 0) {
            if !(studio.page == .live && studio.fullPlay) && !(vertical == .compact && [.live,.sampler,.perform].contains(studio.page)) {
                HStack(spacing: 10) {
                    Image(systemName: "waveform").font(.title2.bold()).foregroundStyle(Color.ember)
                    Text("LOOM-8").font(.system(size: 22, weight: .black, design: .rounded)).tracking(1)
                    Spacer()
                    if studio.page != .sampler && studio.page != .perform {
                        CaptureIndicator(session:studio.sampling,studio:studio)
                    }
                    if recorder.active {
                        Button { studio.page = .record } label: {
                            Image(systemName: recorder.recording ? "record.circle.fill" : "mic.fill").foregroundStyle(.red)
                        }
                    }
                    Button {
                        if bank.firmware == nil && !bank.busy {
                            Task {
                                await bank.connect()
                                if bank.firmware == nil { studio.page = .device }
                            }
                        } else { studio.page = .device }
                    } label: {
                        HStack(spacing: 6) {
                            Circle().fill(bank.firmware == nil ? Color.secondary : Color.jade).frame(width: 7, height: 7)
                            Text(bank.firmware == nil ? "FM-1 verbinden" : "FM-1").mono(11)
                        }.padding(9).background(.primary.opacity(0.07), in: Capsule())
                    }.foregroundStyle(.primary).accessibilityLabel("FM-1")
                    Menu {
                        Button("FM-1 & Samplebank") { studio.page = .device }
                        Picker("Anzeige", selection: $look) {
                            Text("System").tag(0)
                            Text("Hell").tag(1)
                            Text("Dunkel").tag(2)
                        }
                        Link("Handbuch", destination: URL(string: "https://github.com/charlesvestal/fm1-loom/blob/main/docs/MANUAL.md")!)
                        Link("Companion · MPL 2.0", destination: URL(string: "https://github.com/Similly/loom-companion")!)
                    } label: { Image(systemName: "ellipsis.circle").font(.title3).frame(width: 34, height: 44) }
                }.padding(.horizontal, 18).padding(.bottom, 4)
                if let operation = bank.operation {
                    VStack(spacing: 6) {
                        Text(operation).mono(11)
                        ProgressView(value: bank.progress)
                    }.padding(.horizontal).padding(.bottom, 8)
                }
                if [.live, .sampler, .sequence, .mix, .perform].contains(studio.page) {
                    Transport(studio: studio, bank: bank)
                }
            }
            Group {
                switch studio.page {
                case .live: Live(studio: studio, bank: bank)
                case .sampler: Sampler(studio:studio,session:studio.sampling,rec:recorder)
                case .perform: Perform(studio:studio,session:studio.sampling)
                case .sequence: StepGrid(studio: studio)
                case .mix: Mixer(studio: studio)
                case .record: Capture(rec: recorder)
                case .library: Library()
                case .device: Hardware(bank: bank)
                }
            }.frame(maxWidth: .infinity, maxHeight: .infinity)
            if !studio.fullPlay || studio.page != .live {
                Divider()
                HStack(spacing: 0) {
                    tab(.live, "Play", "square.grid.2x2.fill")
                    tab(.sampler, "Sampler", "waveform")
                    tab(.sequence, "Sequencer", "rectangle.grid.3x2.fill")
                    tab(.perform, "Perform", "dial.medium")
                    tab(.mix, "Mix", "slider.vertical.3")
                }.padding(.top, 8)
            }
        }
        .background(Color.deck.ignoresSafeArea())
        .overlay { if studio.working { ProgressView().panel() } }
        .onChange(of: bank.conductor != nil) { _, connected in
            if connected && studio.project.performance.destination == .samples {
                studio.project.performance.target = 16
                studio.project.performance.destination = .hardware
            }
        }
        .onChange(of: studio.project.performance) { old, new in
            if old.destination != new.destination || old.target != new.target || old.base != new.base { bank.releaseAll() }
            studio.patternChanged()
        }
        .onChange(of: studio.routing) { _, open in if open { bank.releaseAll() } }
        .sheet(isPresented: $studio.routing) { Routing(studio: studio, bank: bank) }
        .sheet(item: $studio.editor, onDismiss: { studio.player.silencePreview() }) { take in
            Editor(take: take).modifier(Message(studio: studio))
        }
        .sheet(isPresented: Binding(get: { studio.assignPad != nil }, set: { if !$0 { studio.assignPad = nil } })) {
            if let i = studio.assignPad { Assign(index: i) }
        }
        .sheet(isPresented: Binding(get: { studio.sharing != nil }, set: { if !$0 { studio.sharing = nil } })) {
            if let url = studio.sharing { Share(url: url) }
        }
        .fileImporter(isPresented: $studio.importing, allowedContentTypes: [.audio], allowsMultipleSelection: true,
                      onCompletion: studio.files)
        .modifier(Message(studio: studio))
        .task {
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(500))
                bank.poll()
            }
        }
        .onChange(of: studio.playing != nil || bank.busy || recorder.active) { _, busy in
            UIApplication.shared.isIdleTimerDisabled = busy
        }
        .onChange(of: phase) { _, next in
            if next != .active {
                bank.releaseAll()
                studio.player.rack.effect(nil)
                if studio.sampling.freezing { studio.sampling.cancel() } else { studio.sampling.finish() }
            }
            if next == .background { recorder.stop(); studio.player.stop(); studio.save() }
        }
        .onReceive(NotificationCenter.default.publisher(for: AVAudioSession.interruptionNotification)) { event in
            if event.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt == AVAudioSession.InterruptionType.began.rawValue {
                bank.releaseAll()
                recorder.stop()
                studio.player.stop()
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: AVAudioSession.routeChangeNotification)) { event in
            let reason = event.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
            if reason == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue {
                bank.releaseAll()
                recorder.stop()
                studio.player.stop()
                studio.player.reconfigure()
            } else {
                recorder.routeChanged(reason: reason)
            }
            studio.refreshRoute()
        }
    }

    private func tab(_ page: Studio.Page, _ text: String, _ symbol: String) -> some View {
        Button {
            studio.player.silencePreview()
            studio.page = page
        } label: {
            VStack(spacing: 5) {
                Image(systemName: symbol).font(.system(size: 19, weight: .semibold)).frame(height: 22)
                Text(text).font(.caption.weight(.medium))
            }.frame(maxWidth: .infinity, minHeight: 49).contentShape(Rectangle())
        }.foregroundStyle(studio.page == page ? Color.ember : .secondary)
    }
}

private struct CaptureIndicator: View {
    @ObservedObject var session: SamplingSession
    @ObservedObject var studio: Studio
    var body: some View {
        if let target = session.target {
            Button { studio.page = .sampler } label: {
                Label(SamplingSession.label(target),systemImage:"record.circle.fill").mono(11).foregroundStyle(.red)
            }
        } else if studio.page == .live && (studio.recorder.active || session.source == .app) {
            Menu {
                ForEach([1,2,4,8],id:\.self) { n in
                    Button(n == 1 ? "Letzten Takt sichern" : "Letzte \(n) Takte sichern") {
                        session.bars = n
                        session.skip()
                        studio.page = .sampler
                    }
                }
            } label: { Image(systemName:"gobackward").frame(width:30,height:38) }.accessibilityLabel("Skip Back")
        }
    }
}
