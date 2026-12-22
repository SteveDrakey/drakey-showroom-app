import ExpoModulesCore
import MapKit

public class DrakeyMapModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DrakeyMap")
    View(MapBox.self) {
      Events("onStreet")
      Prop("at") { (view: MapBox, at: [Double]) in if at.count == 2 { view.real.at = CLLocationCoordinate2D(latitude: at[0], longitude: at[1]) } }
      Prop("distance") { (view: MapBox, distance: Double) in view.real.distance = distance }
      Prop("heading") { (view: MapBox, heading: Double) in view.real.heading = heading }
      Prop("pitch") { (view: MapBox, pitch: Double) in view.real.pitch = pitch }
      OnViewDidUpdateProps { (view: MapBox) in view.real.refresh() }
      AsyncFunction("street") { (view: MapBox) in view.street() }
    }
  }
}

final class MapBox: ExpoView {
  let onStreet = EventDispatcher()
  let real = RealView(frame: .zero)

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    real.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    real.frame = bounds
    addSubview(real)
    real.onStreet = { [weak self] in self?.onStreet(["there": $0]) }
  }

  /// Apple's street view, over this screen.
  func street() {
    guard let scene = real.street else { return }
    appContext?.utilities?.currentViewController()?.present(MKLookAroundViewController(scene: scene), animated: true)
  }
}
