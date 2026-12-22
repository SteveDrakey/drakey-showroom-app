import ExpoModulesCore
import UIKit

/// Apple's segmented control.
public class DrakeySegmentsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DrakeySegments")
    View(SegmentsView.self) {
      Events("onPick")
      Prop("names") { (view: SegmentsView, names: [String]) in view.names = names }
      Prop("at") { (view: SegmentsView, at: Int) in view.at = at }
      OnViewDidUpdateProps { (view: SegmentsView) in view.refresh() }
    }
  }
}

final class SegmentsView: ExpoView {
  let onPick = EventDispatcher()
  var names: [String] = [], at = 0
  private let control = UISegmentedControl()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    control.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    control.frame = bounds
    control.addAction(UIAction { [weak self] _ in
      guard let self else { return }
      self.onPick(["at": self.control.selectedSegmentIndex])
    }, for: .valueChanged)
    addSubview(control)
  }

  func refresh() {
    if (0..<control.numberOfSegments).map({ control.titleForSegment(at: $0) ?? "" }) != names {
      control.removeAllSegments()
      for (i, name) in names.enumerated() { control.insertSegment(withTitle: name, at: i, animated: false) }
    }
    if control.selectedSegmentIndex != at { control.selectedSegmentIndex = at }
  }
}
