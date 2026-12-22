import MapKit
import UIKit

/// The real building on Apple's 3D map, from the side the model was being looked at.
final class RealView: UIView {
  var at = CLLocationCoordinate2D()
  /// metres away, degrees from north, and degrees up from straight down
  var distance = 800.0, heading = 0.0, pitch = 60.0
  /// whether there's a view of it from the street
  var onStreet: (Bool) -> Void = { _ in }
  private let map = MKMapView()
  private var shown: CLLocationCoordinate2D?
  private(set) var street: MKLookAroundScene?

  override init(frame: CGRect) {
    super.init(frame: frame)
    map.preferredConfiguration = MKImageryMapConfiguration(elevationStyle: .realistic)
    map.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    map.frame = bounds
    addSubview(map)
  }
  required init?(coder: NSCoder) { fatalError() }

  func refresh() {
    guard at.latitude != shown?.latitude || at.longitude != shown?.longitude else { return }
    shown = at
    map.camera = MKMapCamera(lookingAtCenter: at, fromDistance: distance, pitch: pitch, heading: heading)
    let at = at, back = (heading + 180) * .pi / 180
    Task { @MainActor [weak self] in
      // the nearest street may be a little way off, on the side you're looking from
      for metres in [0.0, 80, 160] {
        let there = CLLocationCoordinate2D(latitude: at.latitude + metres * cos(back) / 111_320, longitude: at.longitude + metres * sin(back) / (111_320 * cos(at.latitude * .pi / 180)))
        guard let scene = try? await MKLookAroundSceneRequest(coordinate: there).scene else { continue }
        self?.street = scene
        self?.onStreet(true)
        return
      }
      self?.onStreet(false)
    }
  }
}
