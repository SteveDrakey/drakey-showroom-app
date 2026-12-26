import ExpoModulesCore

public class DrakeyFoldModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DrakeyFold")
    View(FoldView.self) { Events("onFold") }
  }
}

/// Says where the fold is on the page while an iPhone Duo's part open. Flat, shut, or on anything else, there isn't one, and it's all noughts.
final class FoldView: ExpoView {
  let onFold = EventDispatcher()
  private var said: CGRect?

  override class var requiresConstraintBasedLayout: Bool { true }

  // UIKit runs this again whenever a region it's read changes
  override func updateConstraints() {
    look()
    super.updateConstraints()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    look()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    setNeedsUpdateConstraints()
  }

  private func look() {
    guard window != nil, bounds.width > 0, bounds.height > 0 else { return }
    var fold = CGRect.zero
    if #available(iOS 27.1, *) { fold = reservedRegions(kind: .division).first?.frame ?? .zero }
    guard fold != said else { return }
    said = fold
    onFold(["x": Double(fold.minX), "y": Double(fold.minY), "width": Double(fold.width), "height": Double(fold.height)])
  }
}
