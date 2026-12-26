import XCTest

final class Workflow: XCTestCase {
    @MainActor func testPlayEditAndRelaunch() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments += ["--ui-test"]
        app.launch()
        XCTAssertTrue(app.buttons["pad-1"].waitForExistence(timeout: 10))
        let modes = app.segmentedControls.firstMatch
        XCTAssertTrue(modes.waitForExistence(timeout: 4))
        modes.buttons["MIDI → App"].tap()
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'FM-1 MIDI'")).firstMatch.waitForExistence(timeout: 3))
        app.buttons["Start"].tap()
        modes.buttons["App → FM-1"].tap()
        XCTAssertTrue(app.buttons["Stopp"].exists)
        app.buttons["pad-15"].tap()
        XCTAssertFalse(app.navigationBars["Pad 16 belegen"].exists)
        app.buttons["Ziel & Noten"].tap()
        XCTAssertTrue(app.navigationBars["Timing & MIDI"].waitForExistence(timeout: 3))
        app.buttons["Fertig"].tap()
        modes.buttons["Nur Clock"].tap()
        app.buttons["Stopp"].tap()
        app.buttons["pad-15"].tap()
        XCTAssertTrue(app.navigationBars["Pad 16 belegen"].waitForExistence(timeout: 4))
        app.buttons["Schließen"].tap()
        app.buttons["pad-1"].tap()
        XCTAssertTrue(app.buttons["Snare"].exists)
        let step = app.buttons["step-0"]
        let previous = step.value as? String
        step.tap()
        XCTAssertNotEqual(step.value as? String, previous)
        app.buttons["Start"].tap()
        XCTAssertTrue(app.buttons["Stopp"].waitForExistence(timeout: 5))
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
        XCTAssertTrue(app.buttons["Verbinden"].exists)
        app.terminate()
        app.launch()
        XCTAssertTrue(app.buttons["pad-1"].waitForExistence(timeout: 6))
        app.buttons["pad-1"].tap()
        XCTAssertNotEqual(step.value as? String, previous)
        step.tap()
    }
}
