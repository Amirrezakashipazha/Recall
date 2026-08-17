import ExpoModulesCore
import Photos
import UIKit

/**
 Automatic screenshot discovery on iOS.

 iOS will not let a React Native app stay alive in the background, so this
 module does not pretend to. Instead it takes every execution opportunity iOS
 *does* give:

 - `UIApplication.userDidTakeScreenshotNotification` while the app is running,
 - `PHPhotoLibraryChangeObserver` for library mutations, and
 - a catch-up sweep every time the app becomes active.

 Screenshots are identified by PhotoKit's own `photoScreenshot` media subtype,
 never by file name.
 */
public final class ScreenshotMonitorModule: Module {

  private let ledger = ScreenshotProcessedLedger()
  private var libraryObserver: PhotoLibraryScreenshotObserver?
  private var screenshotNotificationToken: NSObjectProtocol?
  private var pendingScan: DispatchWorkItem?
  private var isRunning = false

  private let scanQueue = DispatchQueue(label: "com.recallapp.screenshot-monitor.scan")
  private var emittedIdentifiers: [String] = []

  public func definition() -> ModuleDefinition {
    Name("ScreenshotMonitor")

    Events("onScreenshotDetected", "onStatusChanged")

    AsyncFunction("start") { [weak self] in
      guard let self else { return }
      guard self.hasLibraryAccess() else {
        self.emitStatus()
        return
      }

      if !self.ledger.isSeeded {
        self.ledger.seed()
      }

      self.registerObservers()
      self.isRunning = true
      self.emitStatus()
      self.scheduleScan(after: 0)
    }
    .runOnQueue(.main)

    AsyncFunction("stop") { [weak self] in
      guard let self else { return }
      self.isRunning = false
      self.pendingScan?.cancel()
      self.unregisterObservers()
      self.emitStatus()
    }
    .runOnQueue(.main)

    AsyncFunction("getStatus") { [weak self] () -> String in
      self?.currentStatus() ?? "paused"
    }
    .runOnQueue(.main)

    AsyncFunction("getRecentUnprocessedScreenshots") { [weak self] (limit: Int) -> [[String: Any?]] in
      guard let self, self.hasLibraryAccess() else { return [] }
      return self.unprocessedScreenshots(limit: max(1, min(limit, 200))).map { self.payload(for: $0) }
    }

    AsyncFunction("markProcessed") { [weak self] (id: String) in
      guard let self else { return }
      let asset = PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject
      self.ledger.markProcessed(id, createdAt: asset?.creationDate)
    }

    AsyncFunction("resetProcessedState") { [weak self] in
      self?.ledger.reset()
      self?.emittedIdentifiers.removeAll()
    }

    OnAppEntersForeground { [weak self] in
      guard let self, self.isRunning else { return }
      // Everything captured while Recall was suspended is discovered here.
      self.scheduleScan(after: 0.2)
    }

    OnDestroy { [weak self] in
      self?.isRunning = false
      self?.unregisterObservers()
    }
  }

  // MARK: - Observation

  private func registerObservers() {
    if libraryObserver == nil {
      let observer = PhotoLibraryScreenshotObserver { [weak self] in
        self?.scheduleScan(after: 0.4)
      }
      PHPhotoLibrary.shared().register(observer)
      libraryObserver = observer
    }

    if screenshotNotificationToken == nil {
      screenshotNotificationToken = NotificationCenter.default.addObserver(
        forName: UIApplication.userDidTakeScreenshotNotification,
        object: nil,
        queue: .main
      ) { [weak self] _ in
        // PhotoKit needs a beat to write the asset before it is fetchable.
        self?.scheduleScan(after: 1.2)
      }
    }
  }

  private func unregisterObservers() {
    if let libraryObserver {
      PHPhotoLibrary.shared().unregisterChangeObserver(libraryObserver)
      self.libraryObserver = nil
    }
    if let screenshotNotificationToken {
      NotificationCenter.default.removeObserver(screenshotNotificationToken)
      self.screenshotNotificationToken = nil
    }
  }

  private func scheduleScan(after delay: TimeInterval) {
    pendingScan?.cancel()

    let work = DispatchWorkItem { [weak self] in
      self?.scanAndEmit()
    }
    pendingScan = work
    scanQueue.asyncAfter(deadline: .now() + delay, execute: work)
  }

  private func scanAndEmit() {
    guard isRunning, hasLibraryAccess() else { return }

    let fresh = unprocessedScreenshots(limit: 10).filter { markEmitted($0.localIdentifier) }
    for asset in fresh {
      sendEvent("onScreenshotDetected", payload(for: asset))
    }
  }

  private func markEmitted(_ identifier: String) -> Bool {
    if emittedIdentifiers.contains(identifier) { return false }
    emittedIdentifiers.append(identifier)
    if emittedIdentifiers.count > 300 {
      emittedIdentifiers = Array(emittedIdentifiers.suffix(300))
    }
    return true
  }

  // MARK: - PhotoKit

  /// Screenshots newer than the ledger marker that have not been processed, oldest first.
  ///
  /// Identification is metadata-driven: the system "Screenshots" smart album
  /// first, then PhotoKit's `photoScreenshot` subtype flag as a fallback for
  /// libraries where the smart album is unavailable. File names are never used.
  private func unprocessedScreenshots(limit: Int) -> [PHAsset] {
    let options = PHFetchOptions()
    options.predicate = NSPredicate(format: "creationDate > %@", ledger.lastProcessedDate as NSDate)
    options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: true)]
    options.fetchLimit = limit

    var candidates: [PHAsset] = []

    let screenshotAlbums = PHAssetCollection.fetchAssetCollections(
      with: .smartAlbum,
      subtype: .smartAlbumScreenshots,
      options: nil
    )
    screenshotAlbums.enumerateObjects { collection, _, _ in
      PHAsset.fetchAssets(in: collection, options: options).enumerateObjects { asset, _, _ in
        candidates.append(asset)
      }
    }

    if candidates.isEmpty {
      PHAsset.fetchAssets(with: .image, options: options).enumerateObjects { asset, _, _ in
        candidates.append(asset)
      }
    }

    var assets: [PHAsset] = []
    var seen = Set<String>()

    for asset in candidates {
      guard asset.mediaSubtypes.contains(.photoScreenshot) else { continue }
      guard !self.ledger.isProcessed(asset.localIdentifier) else { continue }
      guard seen.insert(asset.localIdentifier).inserted else { continue }
      assets.append(asset)
    }

    return assets
      .sorted { ($0.creationDate ?? .distantPast) < ($1.creationDate ?? .distantPast) }
      .prefix(limit)
      .map { $0 }
  }

  private func payload(for asset: PHAsset) -> [String: Any?] {
    let created = asset.creationDate ?? Date()
    return [
      "id": asset.localIdentifier,
      "uri": "ph://\(asset.localIdentifier)",
      "localUri": nil,
      "createdAt": created.timeIntervalSince1970 * 1000,
      "width": asset.pixelWidth,
      "height": asset.pixelHeight,
      "fileName": PHAssetResource.assetResources(for: asset).first?.originalFilename,
      "mimeType": "image/png",
      "byteSize": nil,
      "albumName": "Screenshots",
      "detectionConfidence": 1.0,
      "detectionSource": "metadata",
    ]
  }

  // MARK: - Status

  private func hasLibraryAccess() -> Bool {
    PHPhotoLibrary.authorizationStatus(for: .readWrite) == .authorized
  }

  private func currentStatus() -> String {
    // Limited access only surfaces user-picked assets, which cannot support
    // automatic discovery — report it as a permission problem, not as active.
    guard hasLibraryAccess() else { return "permission_required" }

    if UIApplication.shared.backgroundRefreshStatus != .available {
      return "background_restricted"
    }

    return isRunning ? "active" : "paused"
  }

  private func emitStatus() {
    sendEvent("onStatusChanged", ["status": currentStatus()])
  }
}

/// Bridges `PHPhotoLibraryChangeObserver` to a plain closure.
final class PhotoLibraryScreenshotObserver: NSObject, PHPhotoLibraryChangeObserver {
  private let onChange: () -> Void

  init(onChange: @escaping () -> Void) {
    self.onChange = onChange
    super.init()
  }

  func photoLibraryDidChange(_ changeInstance: PHChange) {
    onChange()
  }
}
