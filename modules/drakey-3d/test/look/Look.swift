import RealityKit
import UIKit

/// Photographs the stage without the rest of the app: the scenes in look.json, one picture each, into Documents.
@main final class Look: UIResponder, UIApplicationDelegate {
  func application(_ a: UIApplication, configurationForConnecting s: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
    let c = UISceneConfiguration(name: nil, sessionRole: s.role)
    c.delegateClass = LookScene.self
    return c
  }
}

struct Shot: Decodable {
  struct Model: Decodable { let slug: String; let url: URL; let scale, turn, crease: Float; let mount: String; let keepsFront: Bool; let lamps: [[Float]]; let glows: Bool; let colours: [[String]]; let pieces: [[Float]]? }
  struct Pin: Decodable { let label: String; let closed: Bool; let point, normal: [Float] }
  let name: String; let models: [Model]; let place: String; let things: [String]?; let dark: Bool?; let view: String?; let look: [Float]?; let wide: Bool?
  let pins: [Pin]?; let change: URL?; let turn: Float?; let tap: [CGFloat]?; let then: Float?; let picking: Bool?
  let measure: String?; let lines, apart, rides: Bool?; let plan: [Int]?; let ride: Float?
  /// over: opens as another page on top, as the app does. back: closes that page. relight: false to do without the fix for what that does to the light
  let over, back, relight: Bool?
}

final class LookScene: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
    let w = UIWindow(windowScene: scene as! UIWindowScene), page = UIViewController()
    page.view.backgroundColor = .systemBackground
    w.rootViewController = page
    w.makeKeyAndVisible()
    window = w
    Task { @MainActor in
      let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
      var log = ""
      do {
        let shots = try JSONDecoder().decode([Shot].self, from: Data(contentsOf: Bundle.main.url(forResource: "look", withExtension: "json")!))
        var stage = StageView(frame: .zero), under: [StageView] = []
        var state = ""
        stage.onState = { state = $0 }
        page.view.addSubview(stage)
        for s in shots {
          let start = Date()
          if let l = s.look { StageLook.now = StageLook(sun: l[0], sky: l[1], fill: l[2], spot: l[3], lamp: l[4]) } else { StageLook.now = StageLook() }
          StageLook.now.relight = s.relight ?? true
          var going: StageView?
          if s.over == true { going = stage; under.append(stage); stage = StageView(frame: .zero); state = ""; stage.onState = { state = $0 } }
          if s.back == true { going = stage; stage = under.removeLast(); state = "" }
          stage.frame = CGRect(x: 0, y: 60, width: page.view.bounds.width, height: s.wide == true ? 260 : 500)
          stage.models = s.models.map { m in
            StageModel(slug: m.slug, url: m.url, scale: m.scale, turn: m.turn, crease: m.crease, mount: m.mount, keepsFront: m.keepsFront, lamps: m.lamps.map { SIMD3($0[0], $0[1], $0[2]) }, glows: m.glows,
                       colours: m.colours.map { StageColour(hex: $0[0], finish: $0[1]) }, pieces: (m.pieces ?? []).map { SIMD3($0[0], $0[1], $0[2]) })
          }
          stage.place = s.place; stage.things = s.things ?? []; stage.dark = s.dark ?? false
          stage.pins = (s.pins ?? []).enumerated().map { StagePin(id: "\($0.offset)", label: $0.element.label, closed: $0.element.closed, point: SIMD3($0.element.point[0], $0.element.point[1], $0.element.point[2]), normal: SIMD3($0.element.normal[0], $0.element.normal[1], $0.element.normal[2])) }
          stage.change = s.change
          stage.picking = s.picking ?? false
          stage.measure = s.measure ?? ""; stage.lines = s.lines ?? false; stage.apart = false; stage.plan = s.plan ?? []; stage.rides = s.rides ?? false
          stage.onPick = { p, n, from, _, area in log += "  tapped \(p) facing \(n) from \(from), face \(area) mm2\n" }
          if stage.superview == nil { page.view.addSubview(stage) }
          stage.refresh()
          if let going { try await Task.sleep(for: .milliseconds(500)); going.removeFromSuperview() }   // when the new page has slid across
          for _ in 0..<150 where state == "loading" || state == "" { try await Task.sleep(for: .milliseconds(200)) }
          let took = Date().timeIntervalSince(start)
          try await Task.sleep(for: .milliseconds(2200))
          if let p = s.pins?.first, s.tap != nil { stage.show(SIMD3(p.point[0], p.point[1], p.point[2]), SIMD3(p.normal[0], p.normal[1], p.normal[2])); try await Task.sleep(for: .milliseconds(1200)) }
          if s.apart == true { stage.apart = true; stage.refresh(); try await Task.sleep(for: .milliseconds(1800)); log += "  looking \(stage.bearing() ?? .zero)\n" }
          if let r = s.ride { stage.rideTo(r, start: true); try await Task.sleep(for: .milliseconds(900)) }
          if s.lines == true { try await Task.sleep(for: .milliseconds(3000)) }
          if let v = s.view { stage.look(v); try await Task.sleep(for: .milliseconds(1200)) }
          if let t = s.tap { stage.tap(CGPoint(x: t[0] * stage.bounds.width, y: t[1] * stage.bounds.height)); try await Task.sleep(for: .milliseconds(900)) }
          if let k = s.then {   // the same model at another size: the zoom should stay
            stage.models[0].scale *= k
            stage.refresh()
            try await Task.sleep(for: .milliseconds(1200))
          }
          var picture = await withCheckedContinuation { c in stage.stage!.snapshot(saveToHDR: false) { c.resume(returning: $0) } }
          if s.pins != nil || s.measure != nil || s.rides == true, let flat = picture {   // the buttons and sizes aren't part of the 3D
            picture = UIGraphicsImageRenderer(bounds: stage.bounds).image { c in
              flat.draw(in: stage.bounds)
              for b in stage.subviews where b !== stage.stage && !b.isHidden {
                c.cgContext.saveGState()
                c.cgContext.translateBy(x: b.frame.minX, y: b.frame.minY)
                b.layer.render(in: c.cgContext)
                c.cgContext.restoreGState()
              }
            }
          }
          try picture?.pngData()?.write(to: docs.appendingPathComponent(s.name + ".png"))
          log += "\(s.name): \(state), \(String(format: "%.1f", took)) s\n"
          try log.write(to: docs.appendingPathComponent("log.txt"), atomically: true, encoding: .utf8)
        }
      } catch { log += "stopped: \(error)\n" }
      try? (log + "done\n").write(to: docs.appendingPathComponent("log.txt"), atomically: true, encoding: .utf8)
    }
  }
}
