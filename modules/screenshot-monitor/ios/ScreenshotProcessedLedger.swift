import Foundation

/**
 Durable record of which PhotoKit assets Recall has already handled.

 iOS gives no promise of background execution, so every launch and every
 foreground has to be able to answer "what did I miss?" from persisted state.
 */
final class ScreenshotProcessedLedger {
  private let defaults = UserDefaults.standard

  private enum Key {
    static let processedIdentifiers = "recall.screenshotMonitor.processedIdentifiers"
    static let lastProcessedTimestamp = "recall.screenshotMonitor.lastProcessedTimestamp"
    static let seeded = "recall.screenshotMonitor.seeded"
  }

  private static let maxTrackedIdentifiers = 800

  /// Look slightly into the past when seeding so a screenshot taken during
  /// onboarding is not missed by clock rounding.
  private static let seedGrace: TimeInterval = 60

  var isSeeded: Bool {
    defaults.bool(forKey: Key.seeded)
  }

  var lastProcessedDate: Date {
    let stored = defaults.double(forKey: Key.lastProcessedTimestamp)
    return stored > 0 ? Date(timeIntervalSince1970: stored) : Date.distantPast
  }

  /// Recall organises what you capture from here on — it does not import history.
  func seed(now: Date = Date()) {
    defaults.set(now.timeIntervalSince1970 - Self.seedGrace, forKey: Key.lastProcessedTimestamp)
    defaults.set(true, forKey: Key.seeded)
  }

  func isProcessed(_ identifier: String) -> Bool {
    processedIdentifiers().contains(identifier)
  }

  func markProcessed(_ identifier: String, createdAt: Date?) {
    var identifiers = processedIdentifiers()
    identifiers.append(identifier)

    if identifiers.count > Self.maxTrackedIdentifiers {
      identifiers = Array(identifiers.suffix(Self.maxTrackedIdentifiers))
    }
    defaults.set(identifiers, forKey: Key.processedIdentifiers)

    if let createdAt, createdAt.timeIntervalSince1970 > defaults.double(forKey: Key.lastProcessedTimestamp) {
      defaults.set(createdAt.timeIntervalSince1970, forKey: Key.lastProcessedTimestamp)
    }
  }

  func reset() {
    defaults.removeObject(forKey: Key.processedIdentifiers)
    defaults.removeObject(forKey: Key.lastProcessedTimestamp)
    defaults.removeObject(forKey: Key.seeded)
  }

  /// Kept as an ordered array so trimming drops the oldest entries first.
  private func processedIdentifiers() -> [String] {
    defaults.stringArray(forKey: Key.processedIdentifiers) ?? []
  }
}
