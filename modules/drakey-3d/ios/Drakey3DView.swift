import ExpoModulesCore

/// The stage, for React Native.
final class Drakey3DView: ExpoView {
  let onState = EventDispatcher(), onPin = EventDispatcher(), onPick = EventDispatcher(), onStop = EventDispatcher()
  let stage = StageView(frame: .zero)

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    stage.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    stage.frame = bounds
    addSubview(stage)
    stage.onState = { [weak self] in self?.onState(["state": $0]) }
    stage.onStop = { [weak self] in self?.onStop([:]) }
    stage.onPin = { [weak self] in self?.onPin(["id": $0]) }
    stage.onPick = { [weak self] point, normal, from, at, area in
      var spot = Self.spot(point, normal, from, at)
      spot["area"] = [area]
      self?.onPick(spot)
    }
  }

  static func spot(_ point: SIMD3<Float>, _ normal: SIMD3<Float>, _ from: SIMD3<Float>, _ at: SIMD3<Float>) -> [String: [Double]] {
    func list(_ v: SIMD3<Float>) -> [Double] { [Double(v.x), Double(v.y), Double(v.z)] }
    return ["point": list(point), "normal": list(normal), "cam": list(from), "target": list(at)]
  }
}
