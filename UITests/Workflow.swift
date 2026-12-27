import XCTest

final class Workflow: XCTestCase {
    @MainActor private func capture(_ name: String) {
        let image = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        image.name = name
        image.lifetime = .keepAlways
        add(image)
    }

    @MainActor func testPlayEditAndRelaunch() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments += ["--ui-test"]
        app.launch()
        XCTAssertTrue(app.buttons["pad-1"].waitForExistence(timeout: 10))
        let modes = app.segmentedControls.firstMatch
        XCTAssertTrue(modes.waitForExistence(timeout: 4))
        modes.buttons["Samples"].tap()
        app.segmentedControls.buttons["Chords"].tap()
        app.buttons["hold"].tap()
        app.buttons["chord-0"].tap()
        XCTAssertTrue(app.staticTexts["chord-readout"].waitForExistence(timeout: 3))
        capture("Chords")
        app.buttons["hold"].tap()
        XCTAssertFalse(app.staticTexts["chord-readout"].exists)
        app.segmentedControls.buttons["Keys"].tap()
        capture("Keyboard")
        app.segmentedControls.buttons["Pads"].tap()
        app.buttons["Start"].tap()
        modes.buttons["Layer"].tap()
        XCTAssertTrue(app.buttons["Stopp"].exists)
        modes.buttons["FM-1"].tap()
        app.buttons["pad-15"].tap()
        XCTAssertFalse(app.navigationBars["Pad 16 belegen"].exists)
        app.buttons["Timing & MIDI"].tap()
        XCTAssertTrue(app.navigationBars["Timing & MIDI"].waitForExistence(timeout: 3))
        app.buttons["Fertig"].tap()
        modes.buttons["Samples"].tap()
        app.buttons["Stopp"].tap()
        XCTAssertTrue(modes.buttons["Samples"].isSelected)
        capture("Pads")
        app.buttons["pad-15"].tap()
        XCTAssertTrue(app.navigationBars["Pad 16 belegen"].waitForExistence(timeout: 4))
        app.buttons["Schließen"].tap()
        app.buttons["pad-1"].tap()
        app.buttons["Sequencer"].tap()
        let step = app.buttons["step-0"]
        let previous = step.value as? String
        step.tap()
        XCTAssertNotEqual(step.value as? String, previous)
        app.buttons["length"].tap()
        app.buttons["32 Steps"].firstMatch.tap()
        app.segmentedControls.buttons["Takt 2"].tap()
        let next = app.buttons["step-16"]
        let original = next.value as? String
        next.tap()
        XCTAssertNotEqual(next.value as? String, original)
        next.tap()
        app.buttons["length"].tap()
        app.buttons["16 Steps"].firstMatch.tap()
        app.buttons["Pattern B"].tap()
        app.buttons["Pattern A"].tap()
        XCTAssertNotEqual(step.value as? String, previous)
        app.buttons["Start"].tap()
        XCTAssertTrue(app.buttons["Stopp"].waitForExistence(timeout: 5))
        capture("Sequencer")
        app.buttons["loop"].tap()
        app.buttons["loop"].tap()
        app.buttons["Mix"].tap()
        app.buttons["Solo Snare"].tap()
        XCTAssertEqual(app.buttons["Solo Snare"].value as? String, "Ein")
        capture("Mixer")
        app.buttons["Alle hörbar"].tap()
        app.buttons["Stopp"].tap()
        app.buttons["Takes"].tap()
        app.buttons.containing(NSPredicate(format: "label BEGINSWITH 'Kick'")).firstMatch.tap()
        XCTAssertTrue(app.navigationBars["Sample-Editor"].waitForExistence(timeout: 5))
        app.buttons["4"].firstMatch.tap()
        XCTAssertTrue(app.buttons["04"].waitForExistence(timeout: 3))
        app.buttons["Sichern"].tap()
        app.buttons["Aufnahme"].tap()
        XCTAssertTrue(app.buttons["Aktivieren"].exists)
        app.buttons["FM-1"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Verbinden"].waitForExistence(timeout: 12))
        app.terminate()
        app.launch()
        XCTAssertTrue(app.buttons["pad-1"].waitForExistence(timeout: 6))
        app.buttons["pad-1"].tap()
        app.buttons["Sequencer"].tap()
        XCTAssertNotEqual(step.value as? String, previous)
        step.tap()
    }
}
