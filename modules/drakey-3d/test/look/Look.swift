import CoreVideo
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
  let measure: String?; let lines, apart, rides: Bool?; let ride: Float?
  /// push: opens as another page, sliding over the last as the app does. pop: goes back. Both are photographed off the screen, not by the 3D view
  let page: String?
  /// being printed: how far up it's got (less than 0: let it run), and close in on the lines
  let prints: Float?, close: Bool?
  /// how it goes wrong, and how long after that to look
  let fails: String?, after: Double?
}

extension Shot.Model {
  var stage: StageModel {
    StageModel(slug: slug, url: url, scale: scale, turn: turn, crease: crease, mount: mount, keepsFront: keepsFront, lamps: lamps.map { SIMD3($0[0], $0[1], $0[2]) }, glows: glows,
               colours: colours.map { StageColour(hex: $0[0], finish: $0[1]) }, pieces: (pieces ?? []).map { SIMD3($0[0], $0[1], $0[2]) })
  }
}

/// A page with the 3D at the top, put together as React Native does it: everything's asked for before it's on the screen.
final class Page: UIViewController {
  let stage = StageView(frame: .zero)
  var state = ""
  init(_ models: [StageModel], _ place: String) {
    super.init(nibName: nil, bundle: nil)
    stage.onState = { [weak self] in self?.state = $0 }
    stage.models = models
    stage.place = place
    stage.refresh()
  }
  required init?(coder: NSCoder) { fatalError() }
  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground
    view.addSubview(stage)
  }
  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    stage.frame = CGRect(x: 0, y: 0, width: view.bounds.width, height: view.bounds.height * 0.52)
  }
}

/// As the camera gives them: on its side, brightness first and colour after.
func room() -> CVPixelBuffer {
  let w = 960, h = 720
  var made: CVPixelBuffer?
  CVPixelBufferCreate(nil, w, h, kCVPixelFormatType_420YpCbCr8BiPlanarFullRange, [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary, &made)
  let p = made!
  CVPixelBufferLockBaseAddress(p, [])
  let light = CVPixelBufferGetBaseAddressOfPlane(p, 0)!.assumingMemoryBound(to: UInt8.self), a = CVPixelBufferGetBytesPerRowOfPlane(p, 0)
  let tint = CVPixelBufferGetBaseAddressOfPlane(p, 1)!.assumingMemoryBound(to: UInt8.self), b = CVPixelBufferGetBytesPerRowOfPlane(p, 1)
  for y in 0..<h { for x in 0..<w { light[y * a + x] = UInt8(60 + 160 * x / w) } }
  for y in 0..<h / 2 { for x in 0..<w / 2 { tint[y * b + x * 2] = y < h / 4 ? 170 : 110; tint[y * b + x * 2 + 1] = y < h / 4 ? 110 : 170 } }
  CVPixelBufferUnlockBaseAddress(p, [])
  return p
}

final class LookScene: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?
  var pages: UINavigationController?

  /// Tabs with pages in them, as the app has.
  func tabs() -> UIViewController {
    let first = UIViewController(), nav = UINavigationController(rootViewController: first), all = UITabBarController()
    first.view.backgroundColor = .systemBackground
    nav.tabBarItem = UITabBarItem(title: "Browse", image: nil, tag: 0)
    let other = UIViewController()
    other.tabBarItem = UITabBarItem(title: "Search", image: nil, tag: 1)
    all.viewControllers = [nav, other]
    pages = nav
    return all
  }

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
        let stage = StageView(frame: .zero)
        var state = ""
        stage.onState = { state = $0 }
        page.view.addSubview(stage)
        for s in shots {
          let start = Date()
          if let l = s.look { StageLook.now = StageLook(sun: l[0], sky: l[1], fill: l[2], spot: l[3], lamp: l[4]) } else { StageLook.now = StageLook() }
          if let way = s.page {
            if pages == nil { stage.removeFromSuperview(); w.rootViewController = tabs(); try await Task.sleep(for: .seconds(1)) }
            StageLook.now.note = { log += "  \($0)\n" }
            @MainActor func ready() async throws {
              for _ in 0..<150 { if let p = pages!.topViewController as? Page, p.state == "loading" || p.state == "" { try await Task.sleep(for: .milliseconds(200)) } else { break } }
              try await Task.sleep(for: .seconds(3))
            }
            let new = Page(s.models.map(\.stage), s.place)
            switch way {
            case "push": pages!.pushViewController(new, animated: true)
            case "pop": pages!.popViewController(animated: true)
            case "room":   // the camera's picture, drawn by us: grey, darkest at the top, bluer to the right and redder to the left
              new.stage.camera = true
              pages!.pushViewController(new, animated: true)
              try await ready()
              log += "  \(await new.stage.pretend(room()))\n"
              let shared = await withCheckedContinuation { c in new.stage.picture { c.resume(returning: $0) } }
              if let shared { try? FileManager.default.copyItem(at: shared, to: docs.appendingPathComponent("shared.jpg")) }
            case "camera":   // a simulator has none, but the 3D view's handed over all the same
              new.stage.camera = true
              pages!.pushViewController(new, animated: true)
              try await ready()
              log += "  camera: \(new.stage.health)\n"
              pages!.popViewController(animated: true)
            case "list":   // a page with no 3D: nothing should be drawn while it's up
              pages!.pushViewController(UIViewController(), animated: true)
              try await Task.sleep(for: .seconds(2))
              var frames = 0
              let count = StageView.one!.scene.subscribe(to: SceneEvents.Update.self) { _ in frames += 1 }
              try await Task.sleep(for: .seconds(2))
              count.cancel()
              log += "  frames in 2 s with no 3D on the screen: \(frames)\n"
              pages!.popViewController(animated: true)
            case "cover":   // started to go back, and didn't
              let top = pages!.topViewController!.view!
              new.stage.frame = top.bounds.offsetBy(dx: top.bounds.width * 0.6, dy: 0)
              top.addSubview(new.stage)
              try await Task.sleep(for: .seconds(1))
              new.stage.removeFromSuperview()
            default: break
            }
            try await ready()
            log += "\(s.name): \((pages!.topViewController as? Page)?.stage.health ?? "the first page")\n"
            // build.sh takes the picture
            try s.name.write(to: docs.appendingPathComponent("want"), atomically: true, encoding: .utf8)
            try log.write(to: docs.appendingPathComponent("log.txt"), atomically: true, encoding: .utf8)
            for _ in 0..<400 where (try? String(contentsOf: docs.appendingPathComponent("got"), encoding: .utf8)) != s.name { try await Task.sleep(for: .milliseconds(200)) }
            continue
          }
          stage.frame = CGRect(x: 0, y: 60, width: page.view.bounds.width, height: s.wide == true ? 260 : 500)
          stage.models = s.models.map(\.stage)
          stage.place = s.place; stage.things = s.things ?? []; stage.dark = s.dark ?? false
          stage.pins = (s.pins ?? []).enumerated().map { StagePin(id: "\($0.offset)", label: $0.element.label, closed: $0.element.closed, point: SIMD3($0.element.point[0], $0.element.point[1], $0.element.point[2]), normal: SIMD3($0.element.normal[0], $0.element.normal[1], $0.element.normal[2])) }
          stage.change = s.change
          stage.picking = s.picking ?? false
          stage.measure = s.measure ?? ""; stage.lines = s.lines ?? false; stage.apart = false; stage.rides = s.rides ?? false; stage.prints = false
          stage.onPick = { p, n, from, _, area in log += "  tapped \(p) facing \(n) from \(from), face \(area) mm2\n" }
          stage.refresh()
          for _ in 0..<150 where state == "loading" || state == "" { try await Task.sleep(for: .milliseconds(200)) }
          let took = Date().timeIntervalSince(start)
          try await Task.sleep(for: .milliseconds(2200))
          if let p = s.prints {
            let begin = Date()
            stage.minutes = 754
            PrintShow.next = s.fails == nil ? nil : s.fails == "topples" ? .topples : .spaghetti
            stage.prints = true
            stage.refresh()
            for _ in 0..<200 where stage.show?.ready != true { try await Task.sleep(for: .milliseconds(100)) }
            let ready = Date().timeIntervalSince(begin)
            if let after = s.after {
              for _ in 0..<600 where stage.show?.failing != true { try await Task.sleep(for: .milliseconds(100)) }
              try await Task.sleep(for: .seconds(after))
            } else if p >= 0 {
              stage.show?.go(to: p)
              try await Task.sleep(for: .milliseconds(1200))
              if s.close == true { stage.show?.change(); try await Task.sleep(for: .milliseconds(p < 0.01 ? 2600 : 4200)); if stage.show?.playing == true { stage.show?.press() } }
              try await Task.sleep(for: .milliseconds(1200))
            } else { try await Task.sleep(for: .seconds(12)) }
            let made = stage.show?.made ?? (layers: 0, seconds: 0)
            log += "\(s.name): ready in \(String(format: "%.1f", ready)) s, \(stage.show?.words ?? "nothing"), \(made.layers) worked out, \(String(format: "%.0f", made.seconds * 1000 / Double(max(made.layers, 1)))) ms each\n"
            try log.write(to: docs.appendingPathComponent("log.txt"), atomically: true, encoding: .utf8)
            try s.name.write(to: docs.appendingPathComponent("want"), atomically: true, encoding: .utf8)
            for _ in 0..<400 where (try? String(contentsOf: docs.appendingPathComponent("got"), encoding: .utf8)) != s.name { try await Task.sleep(for: .milliseconds(200)) }
            stage.prints = false
            stage.refresh()
            continue
          }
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
