import ARKit
import ExpoModulesCore

struct ColourSpec: Record {
  @Field var hex: String = "#D1D3D5"
  @Field var finish: String = "basic"
}

struct ModelSpec: Record {
  @Field var slug: String = ""
  @Field var url: URL?
  @Field var scale: Double = 0.001
  @Field var turn: Double = 0
  @Field var crease: Double = 32
  @Field var mount: String = ""
  @Field var keepsFront: Bool = false
  @Field var lamps: [[Double]] = []
  @Field var glows: Bool = false
  @Field var colours: [ColourSpec] = []
  @Field var pieces: [[Double]] = []

  var stage: StageModel {
    StageModel(slug: slug, url: url, scale: Float(scale), turn: Float(turn), crease: Float(crease), mount: mount, keepsFront: keepsFront,
               lamps: lamps.filter { $0.count == 3 }.map(\.vector), glows: glows,
               colours: colours.map { StageColour(hex: $0.hex, finish: $0.finish) }, pieces: pieces.map(\.vector))
  }
}

struct PinSpec: Record {
  @Field var id: String = ""
  @Field var label: String = ""
  @Field var closed: Bool = false
  @Field var point: [Double] = []
  @Field var normal: [Double] = []

  var stage: StagePin? {
    guard point.count == 3, normal.count == 3 else { return nil }
    return StagePin(id: id, label: label, closed: closed, point: point.vector, normal: normal.vector)
  }
}

private extension Array where Element == Double {
  /// three numbers, as the site sends them
  var vector: SIMD3<Float> { count == 3 ? SIMD3(Float(self[0]), Float(self[1]), Float(self[2])) : .zero }
}

public class Drakey3DModule: Module {
  public func definition() -> ModuleDefinition {
    Name("Drakey3D")

    // the simulator has no camera, and neither did iPhones too old for ARKit
    Function("roomSupported") { () -> Bool in
      #if targetEnvironment(simulator)
      return false
      #else
      return ARWorldTrackingConfiguration.isSupported
      #endif
    }

    // a picture made by a web page, as a file: the share sheet can then save or print it
    AsyncFunction("keep") { (picture: String, name: String) -> String? in
      let file = FileManager.default.temporaryDirectory.appendingPathComponent(name.replacingOccurrences(of: "/", with: "-") + ".jpg")
      guard let data = Data(base64Encoded: picture), (try? data.write(to: file)) != nil else { return nil }
      return file.absoluteString
    }

    View(Drakey3DView.self) {
      Events("onState", "onPin", "onPick", "onStop")
      Prop("models") { (view: Drakey3DView, models: [ModelSpec]) in view.stage.models = models.map(\.stage) }
      Prop("label") { (view: Drakey3DView, label: String) in view.stage.name = label }
      Prop("place") { (view: Drakey3DView, place: String) in view.stage.place = place }
      Prop("things") { (view: Drakey3DView, things: [String]) in view.stage.things = things }
      Prop("dark") { (view: Drakey3DView, dark: Bool) in view.stage.dark = dark }
      Prop("camera") { (view: Drakey3DView, camera: Bool) in view.stage.camera = camera }
      Prop("pins") { (view: Drakey3DView, pins: [PinSpec]) in view.stage.pins = pins.compactMap(\.stage) }
      Prop("picking") { (view: Drakey3DView, picking: Bool) in view.stage.picking = picking }
      Prop("change") { (view: Drakey3DView, change: URL?) in view.stage.change = change }
      Prop("measure") { (view: Drakey3DView, unit: String) in view.stage.measure = unit }
      Prop("lines") { (view: Drakey3DView, lines: Bool) in view.stage.lines = lines }
      Prop("apart") { (view: Drakey3DView, apart: Bool) in view.stage.apart = apart }
      Prop("prints") { (view: Drakey3DView, prints: Bool) in view.stage.prints = prints }
      Prop("minutes") { (view: Drakey3DView, minutes: Double) in view.stage.minutes = Float(minutes) }
      Prop("rides") { (view: Drakey3DView, rides: Bool) in view.stage.rides = rides }
      Prop("covered") { (view: Drakey3DView, covered: Double?) in view.stage.covered = Float(covered ?? 92) }
      Prop("edge") { (view: Drakey3DView, edge: Double?) in view.stage.edge = CGFloat(edge ?? 0) }
      OnViewDidUpdateProps { (view: Drakey3DView) in view.stage.refresh() }
      AsyncFunction("look") { (view: Drakey3DView, name: String) in view.stage.look(name) }
      AsyncFunction("show") { (view: Drakey3DView, point: [Double], normal: [Double]) in view.stage.show(point.vector, normal.vector) }
      AsyncFunction("face") { (view: Drakey3DView, way: [Double]) in view.stage.face(way.vector) }
      AsyncFunction("top") { (view: Drakey3DView) -> [String: [Double]]? in view.stage.top().map { Drakey3DView.spot($0.point, $0.normal, $0.from, $0.at) } }
      AsyncFunction("bearing") { (view: Drakey3DView) -> [Double]? in view.stage.bearing().map { [Double($0.x), Double($0.y), Double($0.z)] } }
      AsyncFunction("picture") { (view: Drakey3DView, promise: Promise) in view.stage.picture { promise.resolve($0?.absoluteString) } }
    }
  }
}
