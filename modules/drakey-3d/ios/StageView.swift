import ARKit
import AVFoundation
import RealityKit
import UIKit

struct StageColour: Equatable { var hex = "#D1D3D5", finish = "basic" }

struct StageModel: Equatable {
  var slug = "", url: URL?
  /// metres in the room for one millimetre in the file
  var scale: Float = 0.001
  /// degrees the site turns it, and the angle past which an edge is sharp
  var turn: Float = 0, crease: Float = 32
  /// "wall" hangs on a wall, "tree" on the Christmas tree, "treetop" on top of it; anything else stands
  var mount = ""
  var keepsFront = false
  /// where the light goes in one made to be lit (mm in the file, up from its foot), and whether its clear plastic glows
  var lamps: [SIMD3<Float>] = []
  var glows = false
  var colours: [StageColour] = []
  /// how far each piece of a kit moves when it's taken apart (mm in the file)
  var pieces: [SIMD3<Float>] = []
}

/// A comment on a design: where it is (file millimetres), and whether it's been dealt with.
struct StagePin: Equatable { var id = "", label = "", closed = false, point = SIMD3<Float>.zero, normal = SIMD3<Float>(0, 0, 1) }

/// How bright each light is. One place, so the look can be tuned (test/look).
struct StageLook {
  var sun: Float = 2400, sky: Float = 0.4, fill: Float = 350, spot: Float = 18000, lamp: Float = 30000
  /// draws your room's soft shadow on the set as well, to look at it in a test
  var patch = false
  /// what the view is doing, for a test to write down
  var note: ((String) -> Void)?
  static var now = StageLook()
}

/// Models on a desk, a shelf, a mantelpiece... or in your own room, through the camera, at their real size.
/// The places, and where a model stands in them, follow the website (src/viewer.js: layout, frame, view, stepBlockers).
final class StageView: UIView, UIGestureRecognizerDelegate {
  var onState: (String) -> Void = { _ in }
  var models: [StageModel] = []
  var place = "living"
  var things: [String] = []
  var dark = false
  var camera = false
  /// comments on the first model; and whether the next tap picks a spot for a new one
  var pins: [StagePin] = []
  var picking = false
  /// what changed last time, lit up on the model
  var change: URL?
  /// its size, written beside it: "cm", "in", or "" for not
  var measure = "" {
    didSet { if oldValue.isEmpty, !measure.isEmpty, framed, !camera { fly(whole(from: heading)) } }   // up close there's nothing to put the sizes on
  }
  /// the edges drawn on it; and pulled apart into its pieces
  var lines = false, apart = false
  /// a slider up the side of a tall one, to look up and down it
  var rides = false
  /// being printed, line by line; and how many minutes a printer takes over it (0: we don't know)
  var prints = false, minutes: Float = 0
  var onPin: (String) -> Void = { _ in }
  /// they've had enough of watching it print
  var onStop: () -> Void = {}
  /// where they tapped, which way it faces, and where they were looking from: all in the file's own millimetres
  var onPick: (_ point: SIMD3<Float>, _ normal: SIMD3<Float>, _ from: SIMD3<Float>, _ at: SIMD3<Float>, _ area: Double) -> Void = { _, _, _, _, _ in }
  /// what VoiceOver calls it
  var name = "3D model"
  /// points at the bottom that buttons cover
  var covered: Float = 92
  /// How much of each side is out of sight or under something: iPhone Duo stands its clock and buttons over one side, and the page hides as much of the other (stage.tsx).
  var edge: CGFloat = 0 { didSet { if edge != oldValue { setNeedsLayout() } } }

  private struct Built { let parts: [(slot: Int, piece: Int?, mesh: MeshResource, raw: LowLevelMesh)]; let low, high: SIMD3<Float> }
  private final class Kept { let built: Built; init(_ b: Built) { built = b } }
  private struct Loaded {
    let slug: String, url: URL
    /// holder: where it stands (moved by hand in your room) > turner: which way it faces > body: its size
    let holder = ModelEntity(), turner = Entity(), body = Entity()
    let parts: [(slot: Int, piece: Int?, entity: ModelEntity, raw: LowLevelMesh)]
    let size: SIMD3<Float>
    /// what's under its middle in the file, and the lights inside it
    let middle: SIMD3<Float>
    let lamps: [PointLight]
    /// a soft shadow under it, for your room: the camera's picture can't catch a real one
    let patch: ModelEntity
  }

  private(set) var stage: ARView?
  private var stageIsCamera: Bool?
  private var loaded: [Loaded] = []
  private var loading: Task<Void, Never>?
  private var wanted: [URL] = []
  private static let kept: NSCache<NSURL, Kept> = { let c = NSCache<NSURL, Kept>(); c.countLimit = 8; c.totalCostLimit = 300_000_000; return c }()

  // the set
  private let world = AnchorEntity(world: .zero)
  private let eye = PerspectiveCamera(), sun = DirectionalLight(), fill = DirectionalLight(), spot = SpotLight()
  private var room: Place?, roomTask: Task<Void, Never>?
  /// the place asked for, and the one that's up: different while it loads
  private var roomID = "", roomShown = ""
  private var props: [(id: String, place: Place)] = [], propTask: Task<Void, Never>?, thingsAsked: [String] = []
  private static var sky: EnvironmentResource?
  /// the first model, the same with its pieces pulled apart, everything that's out, and only the models
  private var own = (low: SIMD3<Float>.zero, high: SIMD3<Float>.zero), box = (low: SIMD3<Float>.zero, high: SIMD3<Float>.zero), row = (low: SIMD3<Float>.zero, high: SIMD3<Float>.zero), all = (low: SIMD3<Float>.zero, high: SIMD3<Float>.zero)
  private var scales: [Float] = []
  private var home = SIMD3<Float>.zero, hanging = false, base: Float = 0

  // where you're looking from
  private var angle: Float = -0.46, tilt: Float = 0.3, distance: Float = 1, reach: ClosedRange<Float> = 0.05...4
  private var target = SIMD3<Float>.zero, framed = false, framedFor = CGSize.zero, framedEdge: CGFloat = 0, fitFor: (size: CGSize, edge: CGFloat)?
  private var drift = SIMD2<Float>.zero, flight: (from: Shot, to: Shot, start: CFTimeInterval, length: CFTimeInterval)?
  private var clock: CADisplayLink?
  private struct Shot { var angle, tilt, distance: Float; var target: SIMD3<Float> }

  // your room
  private var anchor: AnchorEntity?
  private var coaching: ARCoachingOverlayView?
  private var looking: Timer?
  /// the camera was refused; and its idea of where things are was thrown away
  private var refused = false, lost = false
  /// the camera's picture, when we have to draw it; and the looks taken to see whether we do (more than 0: it's fine, less: it's black)
  private var behind: CameraPicture?, watching: Timer?, looks = 0
  private var twisting: ModelEntity?
  private var onWall: Bool { models.count == 1 && models[0].mount == "wall" }

  override init(frame: CGRect) {
    super.init(frame: frame)
    clipsToBounds = true
    backgroundColor = UIColor(hex: "#1a1b1e")
    isAccessibilityElement = true
  }
  required init?(coder: NSCoder) { fatalError() }
  deinit {
    loading?.cancel(); roomTask?.cancel(); propTask?.cancel(); linesTask?.cancel()
    looking?.invalidate()
    watching?.invalidate()
    clock?.invalidate()
  }

  // MARK: VoiceOver

  override var accessibilityLabel: String? { get { name } set {} }
  override var accessibilityTraits: UIAccessibilityTraits { get { camera ? .image : [.image, .adjustable] } set {} }
  override var accessibilityHint: String? { get { camera ? nil : "Swipe up or down to turn it" } set {} }
  override var accessibilityValue: String? {
    get {
      if camera { return anchor == nil || lost ? "Looking for a surface. Move your phone slowly over \(onWall ? "a wall" : "a table or the floor")." : "Standing in your room" }
      let sides = ["Front", "Front right", "Right side", "Back right", "Back", "Back left", "Left side", "Front left"]
      let side = sides[((Int(((flight?.to.angle ?? angle) / (.pi / 4)).rounded()) % 8) + 8) % 8]
      return show.map { "\($0.words), \(side)" } ?? side
    }
    set {}
  }
  override var accessibilityCustomActions: [UIAccessibilityCustomAction]? {
    get {
      if camera {
        return [UIAccessibilityCustomAction(name: "Put it here") { [weak self] _ in self?.put(at: self?.middle ?? .zero); return true },
                UIAccessibilityCustomAction(name: "Turn it") { [weak self] _ in
                  self?.loaded.forEach { $0.holder.orientation *= simd_quatf(angle: .pi / 4, axis: [0, 1, 0]) }
                  return true
                }]
      }
      let print = show.map { show in
        [UIAccessibilityCustomAction(name: show.playing ? "Pause" : "Play") { [weak show] _ in show?.press(); return true },
         UIAccessibilityCustomAction(name: show.close ? "Whole print" : "Line by line") { [weak show] _ in show?.change(); return true },
         UIAccessibilityCustomAction(name: "Stop watching it print") { [weak self] _ in self?.onStop(); return true },
         UIAccessibilityCustomAction(name: "Up a tenth") { [weak show] _ in show.map { $0.go(to: min(Float($0.at) / Float($0.layers) + 0.1, 1)) }; return true }]
      } ?? []
      return print + [("Front", "front"), ("Side", "side"), ("Back", "back"), ("Top", "top"), ("Whole model", "whole")].map { name, side in
        UIAccessibilityCustomAction(name: name) { [weak self] _ in self?.look(side); return true }
      }
    }
    set {}
  }
  override func accessibilityIncrement() { quarter(1) }
  override func accessibilityDecrement() { quarter(-1) }
  private func quarter(_ way: Float) {
    guard !camera else { return }
    fly(Shot(angle: (flight?.to.angle ?? angle) + way * .pi / 4, tilt: tilt, distance: distance, target: target))
  }

  // MARK: what's asked for

  func refresh() {
    guard window != nil, !lent else { return }   // under another screen: it catches up when it's back (didMoveToWindow)
    if stageIsCamera != camera { buildStage() }
    let urls = models.compactMap(\.url)
    if urls != wanted { wanted = urls; load() }
    if !camera { setPlace(); setProps(); setLights(); setChange(); setLines() }
    picker?.isEnabled = picking
    zoomer?.isEnabled = !picking
    layPins()
    guard loaded.count == models.count else { return }
    let resized = framed && !camera && models.map(\.scale) != scales
    let far = flight?.to.distance ?? distance, fitted = resized && far >= whole(from: heading).distance * 0.97
    let before = (box.low + box.high) / 2, seen = flight?.to.target ?? target, grew = (models.first?.scale ?? 1) / (scales.first ?? models.first?.scale ?? 1)
    let turnout = (apart ? 1 : 0) != apartTo
    apartTo = apart ? 1 : 0
    show?.clear()
    dress()
    setPrint()
    if !camera {
      arrange()
      if resized {
        // keep the zoom, so a bigger size looks bigger; step back only if it no longer fits. Close in, stay on the same spot
        var to = whole(from: heading)
        if !fitted { to.target = (box.low + box.high) / 2 + (seen - before) * grew }
        if !fitted || to.distance < far { to.distance = far }
        fly(to)
      } else if turnout, framed { fly(whole(from: heading), 1.1) }   // the pieces, or the printer beside it, need the room
      if apartAt != apartTo { if UIAccessibility.isReduceMotionEnabled || clock == nil { apartAt = apartTo; spread(apartAt) } else { clock?.isPaused = false } }
    }
    scales = models.map(\.scale)
  }

  private func load() {
    loading?.cancel()
    stopPrint()
    loaded.forEach { $0.holder.removeFromParent() }
    loaded = []
    if let anchor { stage?.scene.removeAnchor(anchor) }
    anchor = nil
    framed = false
    onState("loading")
    let models = models
    loading = Task { @MainActor [weak self] in
      do {
        var all: [Loaded] = []
        for m in models {
          guard let url = m.url else { continue }
          all.append(Self.stand(try await Self.fetch(m, url), m, url))
          try Task.checkCancellation()
        }
        if self?.camera == false { await self?.roomTask?.value }   // it appears on its shelf, not in mid-air
        guard let self, !Task.isCancelled else { return }
        self.loaded = all
        self.scales = self.models.map(\.scale)
        self.apartTo = self.apart ? 1 : 0
        self.apartAt = self.apartTo
        self.spread(self.apartAt)
        self.dress()
        if self.camera { self.search() } else { self.arrange(); self.arrive() }
        self.onState(self.camera && self.refused ? "camera" : "ready")
        self.changeShown = nil
        self.linesShown = false
        if !self.camera { self.setChange(); self.setLines(); self.setPrint(); self.layPins() }
      } catch is CancellationError {
      } catch {
        guard !Task.isCancelled else { return }
        self?.onState(error as? ModelError == .offline ? "offline" : error as? ModelError == .missing ? "missing" : "failed")
      }
    }
  }

  private static func fetch(_ m: StageModel, _ url: URL) async throws -> Built {
    if let k = kept.object(forKey: url as NSURL) { return k.built }
    let slug = m.slug, crease = m.crease
    let work = Task.detached(priority: .userInitiated) { try await ModelLoader.load(url: url, slug: slug, crease: crease) }
    let file = try await withTaskCancellationHandler { try await work.value } onCancel: { work.cancel() }
    try Task.checkCancellation()
    var parts: [(slot: Int, piece: Int?, mesh: MeshResource, raw: LowLevelMesh)] = []
    for part in file.parts {
      let raw = part.mesh.raw
      var d = LowLevelMesh.Descriptor()
      d.vertexCapacity = raw.vertexCount
      d.indexCapacity = raw.indexCount
      d.indexType = .uint32
      d.vertexAttributes = [.init(semantic: .position, format: .float3, offset: 0), .init(semantic: .normal, format: .float3, offset: 12)]
      d.vertexLayouts = [.init(bufferIndex: 0, bufferStride: 24)]
      let mesh = try LowLevelMesh(descriptor: d)
      mesh.withUnsafeMutableBytes(bufferIndex: 0) { $0.copyMemory(from: UnsafeRawBufferPointer(start: raw.vertices, count: raw.vertexCount * 24)) }
      mesh.withUnsafeMutableIndices { $0.copyMemory(from: UnsafeRawBufferPointer(start: raw.indices, count: raw.indexCount * 4)) }
      mesh.parts.replaceAll([.init(indexOffset: 0, indexCount: raw.indexCount, topology: .triangle, materialIndex: 0,
                                   bounds: BoundingBox(min: part.mesh.low, max: part.mesh.high))])
      parts.append((part.slot, part.piece, try await MeshResource(from: mesh), mesh))
    }
    let built = Built(parts: parts, low: file.low, high: file.high)
    kept.setObject(Kept(built), forKey: url as NSURL, cost: file.parts.reduce(0) { $0 + $1.mesh.raw.vertexCount * 24 + $1.mesh.raw.indexCount * 4 })
    return built
  }

  private static func stand(_ b: Built, _ m: StageModel, _ url: URL) -> Loaded {
    let parts = b.parts.map { (slot: $0.slot, piece: $0.piece, entity: ModelEntity(mesh: $0.mesh, materials: [SimpleMaterial()]), raw: $0.raw) }
    let centre = SIMD3((b.low.x + b.high.x) / 2, b.low.y, (b.low.z + b.high.z) / 2)
    let model = Loaded(slug: m.slug, url: url, parts: parts, size: b.high - b.low, middle: centre, lamps: m.lamps.map { _ in PointLight() }, patch: softShadow())
    for l in model.lamps { l.light.color = UIColor(hex: "#ffc98a"); l.isEnabled = false; model.turner.addChild(l) }
    model.patch.position.y = 0.002
    model.holder.addChild(model.patch)
    // the middle of its footprint on the floor
    let middle = Entity()
    middle.position = -centre
    for p in parts { p.entity.components.set(GroundingShadowComponent(castsShadow: true)); middle.addChild(p.entity) }
    model.body.addChild(middle)
    model.turner.addChild(model.body)
    model.holder.addChild(model.turner)
    return model
  }

  private static let blot: TextureResource? = {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    let picture = UIGraphicsImageRenderer(size: CGSize(width: 128, height: 128), format: format).image { c in
      c.cgContext.setShadow(offset: .zero, blur: 44, color: UIColor.black.cgColor)
      UIColor.black.setFill()
      c.fill(CGRect(x: 34, y: 34, width: 60, height: 60))
    }.cgImage
    return picture.flatMap { try? TextureResource(image: $0, withName: "blot", options: .init(semantic: .color)) }
  }()

  /// Black, darkest under the model and gone at twice its width.
  private static func softShadow() -> ModelEntity {
    var m = UnlitMaterial(color: .black)
    if let blot { m.color = .init(tint: .white, texture: .init(blot)) }
    m.blending = .transparent(opacity: .init(floatLiteral: blot == nil ? 0 : 0.5))
    return ModelEntity(mesh: .generatePlane(width: 1, depth: 1), materials: [m])
  }

  /// Sizes and colours. In your room, also the box your finger can catch.
  private func dress() {
    for (l, m) in zip(loaded, models) {
      l.body.scale = SIMD3(repeating: m.scale)
      for p in l.parts {
        p.entity.model?.materials = [Self.plastic(m.colours.indices.contains(p.slot) ? m.colours[p.slot] : m.colours.first ?? StageColour(), glows: m.glows && dark && !camera)]
        if camera != p.entity.components.has(GroundingShadowComponent.self) {   // the sun casts them on the set
          if camera { p.entity.components.set(GroundingShadowComponent(castsShadow: true)) } else { p.entity.components.remove(GroundingShadowComponent.self) }
        }
      }
      if camera { l.turner.orientation = simd_quatf(angle: m.turn * .pi / 180, axis: [0, 1, 0]) }
      let f = foot(l, m, turned: false)
      // its own light, when the room's are off: no shadows, so the walls glow from inside
      for (lamp, at) in zip(l.lamps, m.lamps) {
        let reach = f.y * 0.12
        lamp.isEnabled = dark && !camera
        lamp.position = (at - [l.middle.x, 0, l.middle.z]) * m.scale
        lamp.light.intensity = StageLook.now.lamp * reach * reach
        lamp.light.attenuationRadius = max(reach * 6, 0.12)
      }
      // a finger's width bigger all round: some towers are 2 cm across
      let grip = camera ? f + [0.06, 0.02, 0.06] : simd_max(f, SIMD3(repeating: 0.001))
      l.holder.collision = CollisionComponent(shapes: [.generateBox(size: grip).offsetBy(translation: [0, f.y / 2, 0])])
      l.patch.isEnabled = camera && !onWall || StageLook.now.patch
      l.patch.scale = [f.x * 2, 1, f.z * 2]
    }
    #if !targetEnvironment(simulator)
    // on phones with lidar, furniture hides what's behind it; its scan is too rough to stand a small model on
    if camera, let stage {
      let tall = zip(loaded, models).map { foot($0, $1, turned: false).y }.max() ?? 0
      if tall > 0.4, behind == nil { stage.environment.sceneUnderstanding.options.insert(.occlusion) } else { stage.environment.sceneUnderstanding.options.remove(.occlusion) }
    }
    #endif
    if camera, !loaded.contains(where: { $0.holder.parent != nil }) {
      let widths = zip(loaded, models).map { foot($0, $1, turned: false).x }, gap: Float = 0.08
      var x = -(widths.reduce(0, +) + gap * Float(max(widths.count - 1, 0))) / 2
      for (l, w) in zip(loaded, widths) { l.holder.position = [x + w / 2, 0, 0]; l.holder.orientation = .init(ix: 0, iy: 0, iz: 0, r: 1); x += w + gap }
    }
  }

  /// The space a model takes up, in metres: side-on if turned, and all it sweeps if the site turns it.
  private func foot(_ l: Loaded, _ m: StageModel, turned: Bool) -> SIMD3<Float> {
    var s = l.size * m.scale
    if turned { s = [s.z, s.y, s.x] }
    let c = abs(cos(m.turn * .pi / 180)), n = abs(sin(m.turn * .pi / 180))
    return [s.x * c + s.z * n, s.y, s.x * n + s.z * c]
  }

  /// The same finishes as the website (src/materials.js).
  static func plastic(_ c: StageColour, glows: Bool = false) -> RealityKit.Material {
    var m = PhysicallyBasedMaterial()
    var tint = UIColor(hex: c.hex == "#000000" ? "#4a4a4a" : c.hex)   // real black plastic still reflects a little
    if c.finish == "clear" {   // printed with infill: frosted, not glass, and it glows a little
      m.emissiveColor = .init(color: tint)
      m.emissiveIntensity = glows ? 1.4 : 0.1
      tint = tint.mixed(with: .black, 0.12)
    }
    if c.finish == "pla-metal" { tint = tint.mixed(with: UIColor(hex: "#8f8c88"), 0.3) }   // as a metal, its own colour goes near black
    m.baseColor = .init(tint: tint)
    let (rough, metal, coat): (Float, Float, Float) = switch c.finish {
      case "matte": (0.88, 0, 0)
      case "metal": (0.38, 0.45, 0.2)
      case "pla-metal": (0.3, 0.55, 0.15)
      case "silk": (0.22, 0.5, 0.3)
      case "clear": (0.6, 0, 0.3)
      default: (0.42, 0, 0.15)
    }
    m.roughness = .init(floatLiteral: rough)
    m.metallic = .init(floatLiteral: metal)
    m.clearcoat = .init(floatLiteral: coat)
    m.clearcoatRoughness = .init(floatLiteral: 0.4)
    return m
  }

  // MARK: the stage

  private func buildStage() {
    tearDown()
    StageLook.now.note?("\(models.first?.slug ?? "?") builds its 3D")
    stageIsCamera = camera
    loaded.forEach { $0.holder.removeFromParent() }
    let view = Self.view(camera, bounds)
    view.frame = bounds
    view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    insertSubview(view, at: 0)
    stage = view
    if let old = still {   // the picture it left behind, until it's drawing again
      still = nil
      UIView.animate(withDuration: 0.25, delay: 0.15, options: .curveEaseOut) { old.alpha = 0 } completion: { _ in old.removeFromSuperview() }
    }
    if camera { startCamera(view) } else { startSet(view) }
    if camera, !loaded.isEmpty { dress(); search() }
  }

  private func tearDown() {
    if let show { printed = show.at / Double(show.layers); stopPrint() }   // the model's own shape is shared with the next page
    if stageIsCamera == true { UIApplication.shared.isIdleTimerDisabled = false }
    looking?.invalidate()
    looking = nil
    watching?.invalidate()
    watching = nil
    clock?.invalidate()
    clock = nil
    coaching?.removeFromSuperview()
    coaching = nil
    anchor = nil
    buttons.values.forEach { $0.removeFromSuperview() }
    buttons = [:]
    world.removeFromParent()
    if let stage {   // as it was made, for the next page
      #if !targetEnvironment(simulator)
      if stageIsCamera == true { stage.session.pause(); stage.session.delegate = nil }
      #endif
      stage.scene.anchors.removeAll()
      for g in stage.gestureRecognizers ?? [] where !Self.theirs.contains(g) { stage.removeGestureRecognizer(g) }
      stage.removeFromSuperview()
      if behind != nil { Self.clear(stage, false) }
    }
    behind?.removeFromSuperview()
    behind = nil
    stage = nil
    stageIsCamera = nil
  }

  /// One 3D view does for every page, your room included. It's handed from page to page and never let go of: when RealityKit loses one,
  /// whichever's on the screen goes dark, or stops drawing altogether (iOS 27; test/look, ONLY=4). And if the camera has a second one
  /// to itself, its picture stays black behind the models: people who switched the first one over got it back (Apple's forums, 745632).
  private(set) static var one: ARView?
  /// it was the camera's last
  private static var wasCamera = false
  /// the gestures RealityKit puts on it itself
  private static var theirs: Set<UIGestureRecognizer> = []
  private static func view(_ camera: Bool, _ size: CGRect) -> ARView {
    let view: ARView
    if let one {
      (one.superview as? StageView)?.lend()
      view = one
    } else {
      #if targetEnvironment(simulator)
      view = ARView(frame: size)
      #else
      view = ARView(frame: size, cameraMode: camera ? .ar : .nonAR, automaticallyConfigureSession: false)
      #endif
      StageLook.now.note?("made a 3D view")
      one = view
    }
    turn(view, to: camera)
    theirs.formUnion(view.gestureRecognizers ?? [])
    return view
  }

  /// Over to the camera, or back to a set of our own, with nothing left from the other.
  private static func turn(_ view: ARView, to camera: Bool) {
    guard camera || wasCamera else { return }
    wasCamera = camera
    view.environment.lighting.resource = camera ? nil : sky   // your room lights them itself
    view.environment.lighting.intensityExponent = 0
    #if targetEnvironment(simulator)
    view.environment.background = .color(camera ? .black : UIColor(hex: "#1a1b1e"))
    #else
    view.environment.sceneUnderstanding.options = []
    view.session.pause()
    let mode: ARView.CameraMode = camera ? .ar : .nonAR
    if view.cameraMode != mode { view.cameraMode = mode }
    view.environment.background = camera ? .cameraFeed() : .color(UIColor(hex: "#1a1b1e"))
    #endif
  }

  /// Nothing behind the models, to see what's under the 3D view; or as it was.
  private static func clear(_ view: ARView, _ on: Bool) {
    func each(_ l: CALayer) {
      if l is CAMetalLayer { l.isOpaque = !on }
      l.sublayers?.forEach(each)
    }
    view.isOpaque = !on
    view.backgroundColor = on ? .clear : .black
    if on { view.environment.background = .color(.clear) }
    each(view.layer)
  }

  /// on the screen, though another page may be sliding over them
  private static let showing = NSHashTable<StageView>.weakObjects()
  /// another page has the 3D view, and this has a picture in its place
  private var lent = false, still: UIView?

  private func lend() {
    let picture = (behind == nil ? stage : self)?.snapshotView(afterScreenUpdates: false)
    tearDown()
    lent = true
    still?.removeFromSuperview()
    still = picture
    guard let picture else { return }
    picture.isUserInteractionEnabled = false
    picture.frame = bounds
    picture.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    insertSubview(picture, at: 0)
  }

  /// Off the screen: nothing's drawn for it. If a page under it was waiting (you started to go back, and didn't), that has the view again.
  private func leave() {
    guard window == nil else { return }
    Self.showing.remove(self)
    lent = false
    guard stageIsCamera != nil else { return }
    tearDown()
    guard let next = Self.showing.allObjects.first(where: { $0.lent && $0.window != nil }) else { return }
    next.lent = false
    next.refresh()
  }

  /// How the 3D stands, in a line, for a test to write down.
  var health: String {
    guard let stage else { return "no 3D view, window \(window != nil)" }
    return "3D \(Int(stage.bounds.width))x\(Int(stage.bounds.height)), anchors \(stage.scene.anchors.count), world in it \(world.scene === stage.scene), room \(room?.root.scene === stage.scene), models \(loaded.filter { $0.holder.scene === stage.scene }.count) of \(models.count), eye \(eye.scene === stage.scene), light \(stage.environment.lighting.resource != nil), framed \(framed), from \(distance)"
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    StageLook.now.note?("\(models.first?.slug ?? "?") \(window == nil ? "leaves" : "joins") the window")
    guard window != nil else {
      DispatchQueue.main.async { self.leave() }   // a page that slides is taken off the screen and put straight back
      return
    }
    Self.showing.add(self)
    if stage == nil, !models.isEmpty { refresh() }
  }

  // MARK: the set

  private func startSet(_ view: ARView) {
    eye.camera.fieldOfViewInDegrees = 22
    sun.light.color = UIColor(hex: "#fff4e2")
    fill.light.color = UIColor(hex: "#dfe8ff")
    fill.look(at: .zero, from: [3, 2, 4], relativeTo: nil)
    spot.light.color = UIColor(hex: "#ffd9a8")
    for e in [eye, sun, fill, spot] as [Entity] where e.parent == nil { world.addChild(e) }
    view.scene.addAnchor(world)
    if let sky = Self.sky { view.environment.lighting.resource = sky } else {
      Task { @MainActor [weak self] in
        guard let picture = Self.softbox() else { return }
        Self.sky = try? await EnvironmentResource(equirectangular: picture, withName: "softbox")
        if let self, self.stageIsCamera == false { self.stage?.environment.lighting.resource = Self.sky }   // it may be the camera's by now
      }
    }
    let turn = UIPanGestureRecognizer(target: self, action: #selector(turned))
    turn.maximumNumberOfTouches = 1
    turn.delegate = self
    turner = turn
    let slide = UIPanGestureRecognizer(target: self, action: #selector(slid))
    slide.minimumNumberOfTouches = 2
    slide.delegate = self
    let pinch = UIPinchGestureRecognizer(target: self, action: #selector(pinched))
    pinch.delegate = self
    let tap = UITapGestureRecognizer(target: self, action: #selector(doubleTapped))
    tap.numberOfTapsRequired = 2
    let pick = UITapGestureRecognizer(target: self, action: #selector(picked))
    pick.isEnabled = picking
    tap.isEnabled = !picking
    (picker, zoomer) = (pick, tap)
    for g in [turn, slide, pinch, tap, pick] { view.addGestureRecognizer(g) }
    let clock = CADisplayLink(target: Beat(self), selector: #selector(Beat.tick))
    clock.add(to: .main, forMode: .common)
    self.clock = clock
  }

  /// A display link keeps hold of its target; this one doesn't keep hold of the view.
  private final class Beat: NSObject {
    weak var view: StageView?
    init(_ v: StageView) { view = v }
    @objc func tick(_ c: CADisplayLink) { if let view { MainActor.assumeIsolated { view.step(c) } } else { c.invalidate() } }
  }

  /// A pale room with a window, brightest at the sides (as the website's is, so shadows on a table stay dark): soft light,
  /// and something for shiny colours to reflect.
  private static func softbox() -> CGImage? {
    let size = CGSize(width: 512, height: 256), format = UIGraphicsImageRendererFormat()
    format.scale = 1
    return UIGraphicsImageRenderer(size: size, format: format).image { c in
      let colours = [UIColor(white: 0.55, alpha: 1), UIColor(white: 0.9, alpha: 1), UIColor(white: 0.5, alpha: 1)].map(\.cgColor)
      let sky = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colours as CFArray, locations: [0, 0.5, 1])!
      c.cgContext.drawLinearGradient(sky, start: .zero, end: CGPoint(x: 0, y: size.height), options: [])
      UIColor.white.setFill()
      c.fill(CGRect(x: 330, y: 60, width: 60, height: 80))
    }.cgImage
  }

  private func setPlace() {
    guard place != roomID else { return }
    roomID = place
    roomTask?.cancel()
    let id = place
    roomTask = Task { @MainActor [weak self] in
      guard let next = try? await Place(id), let self, !Task.isCancelled else { return }
      self.fade()
      self.room?.root.removeFromParent()
      self.room = next
      self.roomShown = id
      self.world.addChild(next.root)
      self.art = Self.pictures(next)
      self.setLights()
      let before = self.home
      if self.loaded.count == self.models.count, !self.loaded.isEmpty {
        // keep your angle and zoom: the view moves with the model to its new spot
        let was = self.framed, seen = self.target
        self.arrange()
        if was {
          let by = self.home - before
          self.target = seen + by
          self.flight?.from.target += by
          self.flight?.to.target += by
          self.aim()
        }
      }
    }
  }

  private struct Art { var low, high: SIMD3<Float>; var parts: [Entity] }
  private var art: [Art] = []
  /// The pictures on its wall, each with its frame.
  private static func pictures(_ room: Place) -> [Art] {
    (room.named["hide"]?.children.map { $0 } ?? []).reduce(into: []) { all, e in
      let b = e.visualBounds(relativeTo: nil)
      if let i = all.firstIndex(where: { b.min.x < $0.high.x && b.max.x > $0.low.x && b.min.y < $0.high.y && b.max.y > $0.low.y }) {
        all[i] = Art(low: simd_min(all[i].low, b.min), high: simd_max(all[i].high, b.max), parts: all[i].parts + [e])
      } else { all.append(Art(low: b.min, high: b.max, parts: [e])) }
    }
  }

  private func setProps() {
    guard things != thingsAsked else { return }
    thingsAsked = things
    propTask?.cancel()
    let ids = things
    propTask = Task { @MainActor [weak self] in
      var next: [(id: String, place: Place)] = []
      for id in ids {
        if let old = self?.props.first(where: { $0.id == id }) { next.append(old); continue }
        if let p = try? await Place(id, turn: id == "person" ? 0 : -0.4) { next.append((id, p)) }
      }
      guard let self, !Task.isCancelled else { return }
      self.props.filter { old in !next.contains { $0.id == old.id } }.forEach { $0.place.root.removeFromParent() }
      self.props = next
      if self.loaded.count == self.models.count, !self.loaded.isEmpty {
        self.arrange()
        self.fly(self.whole(from: self.heading))
      }
    }
  }

  /// Room lights on, or off with a warm spotlight on the model.
  private func setLights() {
    guard let stage, !camera else { return }
    let look = StageLook.now, k: Float = dark ? 0.06 : 1
    sun.light.intensity = look.sun * k
    fill.light.intensity = look.fill * k
    spot.light.intensity = dark ? look.spot : 0
    spot.isEnabled = dark
    stage.environment.lighting.intensityExponent = look.sky - (dark ? 3.4 : 0)
    stage.environment.background = .color(UIColor(hex: dark ? "#0b0b0d" : roomShown == "studio" ? "#e8e6e3" : "#1a1b1e"))
    if loaded.count == models.count, !loaded.isEmpty { light() }
  }

  /// A soft change from one picture to the next.
  private func fade() {
    guard window != nil, framed, let old = stage?.snapshotView(afterScreenUpdates: false) else { return }
    old.isUserInteractionEnabled = false
    addSubview(old)
    UIView.animate(withDuration: 0.35, delay: 0.05, options: .curveEaseOut) { old.alpha = 0 } completion: { _ in old.removeFromSuperview() }
  }

  /// Stands everything where the website does (viewer.js, layout).
  private func arrange() {
    guard let room, let surf = room.surface, let floor = room.floor, !loaded.isEmpty else { return }
    let top = surf.y ?? 0, sw = surf.w ?? 1, sd = surf.d ?? 0.4
    let turns = zip(loaded, models).map { l, m -> Bool in
      let f = foot(l, m, turned: false)
      return !m.keepsFront && f.z > f.x * 1.15 && (f.z > f.y * 0.3 || f.z > sd)
    }
    let feet = zip(zip(loaded, models), turns).map { foot($0.0, $0.1, turned: $1) }, gap: Float = loaded.count > 1 ? 0.03 : 0
    // a big collection stands in two rows, the tall ones behind; the first of each row goes in the middle
    let tallest = loaded.indices.sorted { feet[$0].y > feet[$1].y }, half = (loaded.count + 1) / 2
    let rows = loaded.count > 5 ? [Array(tallest[..<half]), Array(tallest[half...])] : [Array(loaded.indices)]
    let across = rows.map { r in r.reduce(Float(0)) { $0 + feet[$1].x } + gap * Float(r.count - 1) }, deep = rows.map { r in r.map { feet[$0].z }.max()! }
    let size = SIMD3(across.max()!, feet.map(\.y).max()!, deep.reduce(0, +) + (rows.count > 1 ? gap : 0))
    let single = loaded.count == 1 ? models[0].mount : ""
    let wall = single == "wall" ? room.hang : nil, tree = ["tree", "treetop"].contains(single) ? room.tree : nil
    hanging = wall != nil
    room.named["hide"]?.isEnabled = wall == nil
    room.named["star"]?.isEnabled = !(tree != nil && single == "treetop")
    room.named["thread"]?.isEnabled = tree != nil && single == "tree"

    // a little over the front edge is fine; more than that and it stands on the floor
    let onFloor = wall == nil && tree == nil && (size.y > (roomShown == "studio" ? 0.85 : 1) || size.x > sw + 0.05 || size.z > sd + 0.12)
    var at = onFloor ? SIMD3(roomShown == "studio" ? 0 : floor.x, 0, floor.z) : SIMD3(surf.x, top, surf.z)
    if let wall { at = [wall.x, size.y > wall.top - wall.min ? 0 : min(wall.y, wall.top - size.y), wall.z + 0.001] }
    if let tree { at = single == "tree" ? [tree.hang.x, (tree.hang.y ?? 0) - size.y, tree.hang.z] : [tree.top.x, tree.top.y ?? 0, tree.top.z] }
    room.named["plinth"]?.isEnabled = !onFloor
    // never into the wall behind
    let back = tree != nil ? -Float.infinity : wall != nil ? at.z : onFloor ? (room.wallZ ?? -.infinity) + 0.05 : surf.z - sd / 2 + 0.005
    let first = rows.count > 1 ? max(at.z - size.z / 2, back) + deep[0] / 2 : at.z
    for (n, row) in rows.enumerated() {
      var order: [Int] = []
      for (k, i) in row.enumerated() { if k % 2 == 0 { order.insert(i, at: 0) } else { order.append(i) } }
      var x = at.x - across[n] / 2
      let z = n == 0 ? first : first + (deep[0] + deep[1]) / 2 + gap
      for i in order {
        let l = loaded[i], f = feet[i]
        if l.holder.parent !== world { world.addChild(l.holder) }
        l.holder.orientation = .init(ix: 0, iy: 0, iz: 0, r: 1)
        l.turner.orientation = simd_quatf(angle: (turns[i] ? -.pi / 2 : 0) + models[i].turn * .pi / 180, axis: [0, 1, 0])
        l.holder.position = [x + f.x / 2, at.y, wall != nil ? at.z + f.z / 2 : max(z, back + f.z / 2)]
        x += f.x + gap
      }
    }
    home = loaded[0].holder.position
    base = at.y
    let side = feet[0] / 2
    own = (home - [side.x, 0, side.z], home + [side.x, feet[0].y, side.z])
    box = own
    if apartTo == 1 {   // room for the pieces where they're going
      spread(1)
      let b = loaded[0].body.visualBounds(relativeTo: nil)
      box = (simd_min(own.low, b.min), simd_max(own.high, b.max))
      spread(apartAt)
    }
    all = (low: zip(loaded, feet).reduce(box.low) { simd_min($0, $1.0.holder.position - [$1.1.x / 2, 0, $1.1.z / 2]) },
           high: zip(loaded, feet).reduce(box.high) { simd_max($0, $1.0.holder.position + [$1.1.x / 2, $1.1.y, $1.1.z / 2]) })
    row = all
    if rows.count > 1 { box = all }   // look at the lot, not at the first
    placeProps(at: hanging || tree != nil ? SIMD3(surf.x, top, surf.z) : at, size: hanging || tree != nil ? .zero : size, onFloor: onFloor, surf: surf)
    light()
    if !framed { frame() } else { limits() }
  }

  /// Either side of the model, then a second row in front; people stand on the floor.
  private func placeProps(at: SIMD3<Float>, size: SIMD3<Float>, onFloor: Bool, surf: Place.Spot) {
    let gap: Float = 0.03, lo = onFloor ? -Float.infinity : surf.x - (surf.w ?? 1) / 2, hi = onFloor ? Float.infinity : surf.x + (surf.w ?? 1) / 2
    var right = at.x + size.x / 2 + gap, left = at.x - size.x / 2 - gap, toRight = true
    var beside = onFloor ? at.x - size.x / 2 - 0.35 : surf.x - (surf.w ?? 1) / 2 - 0.55
    var front: [Place] = []
    func put(_ p: Place, _ x: Float, _ y: Float, _ z: Float) {
      p.root.position = [x - (p.low.x + p.high.x) / 2, y - p.low.y, z - (p.low.z + p.high.z) / 2]
      if p.root.parent !== world { world.addChild(p.root) }
      if !hanging { all.low = simd_min(all.low, p.root.position + p.low); all.high = simd_max(all.high, p.root.position + p.high) }
    }
    for (_, p) in props {
      let w = p.high.x - p.low.x
      if p.onFloor { put(p, beside - w / 2, 0, onFloor ? at.z : surf.z + 0.45); beside -= w + 0.2; continue }
      let fitsRight = right + w <= hi, fitsLeft = left - w >= lo
      guard fitsRight || fitsLeft else { front.append(p); continue }
      if toRight ? fitsRight || !fitsLeft : !fitsLeft { put(p, right + w / 2, at.y, at.z + (onFloor ? 0.1 : 0)); right += w + gap }
      else { put(p, left - w / 2, at.y, at.z + (onFloor ? 0.1 : 0)); left -= w + gap }
      toRight.toggle()
    }
    guard !front.isEmpty else { return }
    let deep = front.map { $0.high.z - $0.low.z }.max()!
    let z = onFloor ? at.z + size.z / 2 + deep / 2 + 0.1 : min(at.z + deep / 2 + gap + 0.05, surf.z + (surf.d ?? 0.4) / 2 - deep / 2)
    right = at.x + size.x / 2 + gap; left = at.x - size.x / 2 - gap; toRight = true
    for p in front {
      let w = p.high.x - p.low.x
      if toRight ? right + w <= hi || left - w < lo : left - w < lo { put(p, min(right + w / 2, hi - w / 2), at.y, z); right += w + gap }
      else { put(p, max(left - w / 2, lo + w / 2), at.y, z); left -= w + gap }
      toRight.toggle()
    }
  }

  private func light() {
    let size = all.high - all.low, middle = SIMD3((all.low.x + all.high.x) / 2, all.low.y, (all.low.z + all.high.z) / 2)
    let r = max(size.y, size.x, 0.4) * 1.6 + 0.5
    sun.look(at: middle, from: middle + [-r * 0.9, r * 1.4, r * 0.8], relativeTo: nil)
    sun.shadow = DirectionalLightComponent.Shadow(shadowProjection: .fixed(zNear: 0.05, zFar: r * 5, orthographicScale: r * 2), depthBias: 1)
    // the spotlight's on the models, not on whoever stands beside them
    let tall = row.high - row.low, far = max(tall.x, tall.y, tall.z), centre = (row.low + row.high) / 2
    let over = SIMD3(centre.x + far * 0.3, row.high.y + far * 1.1 + 0.3, centre.z + far * 0.9 + 0.3)
    spot.look(at: centre, from: over, relativeTo: nil)
    let d = simd_distance(over, centre), wide = min(atan((far * 0.75 + 0.05) / d), 1.2) * 360 / .pi   // the whole cone
    // ones made to be lit do it themselves: just enough to see their shape
    let lit = models.allSatisfy { $0.glows || !$0.lamps.isEmpty }
    spot.light.intensity = dark ? StageLook.now.spot * d * d * (lit ? 0.1 : 1) : 0
    spot.light.innerAngleInDegrees = wide * 0.4
    spot.light.outerAngleInDegrees = wide
    spot.light.attenuationRadius = d * 4
    spot.shadow = SpotLightComponent.Shadow()
  }

  // MARK: looking round it

  override func layoutSubviews() {
    super.layoutSubviews()
    if let stage { Self.fill(stage.layer) }
    guard bounds.size != framedFor || edge != framedEdge, !camera, !loaded.isEmpty, bounds.width > 0, bounds.height > 0 else { return }
    guard framed else { frame(); return }
    // showing all of it? still do, from the side they'd turned it to. Closer in, stay on what they're looking at
    fitFor = (framedFor, framedEdge)
    let all = (flight?.to.distance ?? distance) >= whole(from: heading).distance * 0.97
    fitFor = nil
    if all { jump(whole(from: heading)) } else { (framedFor, framedEdge) = (bounds.size, edge); limits(); layPins() }
  }

  /// A view that's growing shows the last picture until the next one's drawn. Left alone that sits in the middle with dark strips over and under it
  /// (the panel sliding away, split.tsx), so it fills the view instead.
  private static func fill(_ layer: CALayer) {
    if layer is CAMetalLayer { layer.contentsGravity = .resizeAspectFill }
    layer.sublayers?.forEach(fill)
  }

  private func frame() {
    guard bounds.width > 0, bounds.height > 0 else { return }
    jump(whole())
    framed = true
  }

  private func limits() {
    let far = simd_distance(all.low, all.high) / 2
    reach = max(far * 0.25, 0.03)...max(whole().distance * 2, 2)
  }

  /// How much of the width there's nothing over.
  private var openWidth: CGFloat { max(bounds.width - 2 * edge, 1) }

  /// Far enough back that every corner fits (viewer.js, fitDistance), clear of the bars over the top and bottom.
  private func fit(_ low: SIMD3<Float>, _ high: SIMD3<Float>, _ away: SIMD3<Float>, _ at: SIMD3<Float>) -> Float {
    let view = fitFor?.size ?? bounds.size, h = max(Float(view.height), 1), v = tan(eye.camera.fieldOfViewInDegrees * .pi / 360)
    var up = v * (1 - 2 * min(Float(safeAreaInsets.top) / h, 0.3)) * 0.92, down = v * (1 - 2 * min(covered / h, 0.3)) * 0.96
    let side = v * max(Float(view.width - 2 * (fitFor?.edge ?? edge)), 1) / h * 0.92
    if show != nil { up = v * max(1 - (Float(safeAreaInsets.top) + Self.bar) / h, 0.35) * 0.94; down = up }
    let right = simd_normalize(simd_cross(-away, [0, 1, 0])), over = simd_cross(right, -away)
    var d: Float = 0
    for x in [low.x, high.x] { for y in [low.y, high.y] { for z in [low.z, high.z] {
      let p = SIMD3(x, y, z) - at, near = simd_dot(p, away), u = simd_dot(p, over)
      d = max(d, near + abs(simd_dot(p, right)) / side, near + (u >= 0 ? u / up : -u / down))
    } } }
    return max(d, 0.08)
  }

  /// the room the printing buttons take, over the edge of the page's own. The buttons that are there otherwise make way (explore.tsx)
  private static let bar: Float = 94
  /// The same look, with what it's looking at in the middle of what's left above the printing buttons.
  private func raised(_ s: Shot) -> Shot {
    guard show != nil, bounds.height > 0 else { return s }
    let away = SIMD3(sin(s.angle) * cos(s.tilt), sin(s.tilt), cos(s.angle) * cos(s.tilt)), over = simd_cross(simd_normalize(simd_cross(-away, [0, 1, 0])), -away)
    let off = (Self.bar - Float(safeAreaInsets.top)) / Float(bounds.height)
    return Shot(angle: s.angle, tilt: s.tilt, distance: s.distance, target: s.target - over * off * s.distance * tan(eye.camera.fieldOfViewInDegrees * .pi / 360))
  }

  /// Three-quarters from the front left and a little above; flat models from higher up.
  private func whole(from side: SIMD3<Float>? = nil) -> Shot {
    let s = box.high - box.low, flat = min(max((0.5 - s.y / max(s.x, s.z)) / 0.4, 0), 1)
    let away = side ?? simd_normalize(hanging ? SIMD3<Float>(-0.3, 0.05, 1) : [-0.5, 0.34 + flat * 0.75, 1])
    var at = (box.low + box.high) / 2
    let right = simd_normalize(simd_cross(-away, [0, 1, 0]))
    func span(_ b: (low: SIMD3<Float>, high: SIMD3<Float>)) -> (Float, Float) {
      let t = [b.low.x, b.high.x].flatMap { x in [b.low.z, b.high.z].map { simd_dot(SIMD3(x, 0, $0), right) } }
      return (t.min()!, t.max()!)
    }
    let a = span(all), m = span(box), cap = (m.1 - m.0) / 3
    at += right * min(max((a.0 + a.1) / 2 - simd_dot(at, right), -cap), cap)
    return raised(Shot(angle: atan2(away.x, away.z), tilt: asin(away.y), distance: fit(all.low, all.high, away, at), target: at))
  }

  /// Named views, for the menu and VoiceOver.
  func look(_ name: String) {
    guard !loaded.isEmpty, !camera else { return }
    let s = box.high - box.low, c = (box.low + box.high) / 2, half = eye.camera.fieldOfViewInDegrees * .pi / 360
    let narrow = min(half, atan(tan(half) * Float(openWidth / max(bounds.height, 1))))
    var away: SIMD3<Float> = [0, 0.08, 1], at = c, d: Float?
    switch name {
      case "side": away = hanging ? [1, 0.08, 0.35] : [1, 0.08, 0.02]
      case "back": away = hanging ? [0.6, 0.12, 1] : [-0.3, 0.12, -1]
      case "top": away = [0.001, 1, 0.25]
      case "detail":
        at.y = box.high.y - s.y * 0.12
        away = [0.35, 0.15, 1]
        d = max(s.x, s.z, s.y * 0.25) * 0.8 / sin(narrow) * 1.1
      case "base":
        at.y = box.low.y + min(s.y, max(s.x, s.z)) * 0.3
        away = [-0.35, 0.25, 1]
        d = max(s.x, s.z) * 0.8 / sin(narrow) * 1.1
      case "room":
        away = [0.35, 0.3, 1]
        d = max(simd_length(s) / 2 / sin(narrow) * 2.7, 2.2)
      case "front": break
      default: fly(whole()); return
    }
    away = simd_normalize(away)
    fly(Shot(angle: atan2(away.x, away.z), tilt: asin(away.y), distance: d ?? fit(box.low, box.high, away, at), target: at))
  }

  /// What's on screen now, as a picture to share. In your room it has the room in it too.
  func picture(_ done: @escaping (URL?) -> Void) {
    guard let stage, !loaded.isEmpty else { done(nil); return }
    func save(_ picture: UIImage?) {
      let file = FileManager.default.temporaryDirectory.appendingPathComponent("Drakey model.jpg")
      guard let data = picture?.jpegData(compressionQuality: 0.92), (try? data.write(to: file)) != nil else { done(nil); return }
      done(file)
    }
    guard let behind else { stage.snapshot(saveToHDR: false) { save($0) }; return }
    save(UIGraphicsImageRenderer(bounds: bounds).image { _ in
      behind.draw()
      stage.drawHierarchy(in: bounds, afterScreenUpdates: false)
    })
  }

  /// The way you're looking from now.
  private var facing: SIMD3<Float> { [sin(angle) * cos(tilt), sin(tilt), cos(angle) * cos(tilt)] }

  /// The way you'll be looking once it stops moving.
  private var heading: SIMD3<Float> {
    let a = flight?.to.angle ?? angle, t = flight?.to.tilt ?? tilt
    return [sin(a) * cos(t), sin(t), cos(a) * cos(t)]
  }

  private func jump(_ s: Shot) {
    flight = nil
    (angle, tilt, distance, target) = (s.angle, s.tilt, s.distance, s.target)
    (framedFor, framedEdge) = (bounds.size, edge)
    limits()
    aim()
  }

  private func fly(_ to: Shot, _ length: CFTimeInterval = 0.6) {
    drift = .zero
    (framedFor, framedEdge) = (bounds.size, edge)
    if UIAccessibility.isReduceMotionEnabled || clock == nil { jump(to); return }
    var to = to
    to.angle = angle + remainder(to.angle - angle, 2 * .pi)   // the short way round
    flight = (Shot(angle: angle, tilt: tilt, distance: distance, target: target), to, CACurrentMediaTime(), length)
    clock?.isPaused = false
    limits()
  }

  /// The first sight of it: a slow quarter-step round to its best side.
  private func arrive() {
    guard !UIAccessibility.isReduceMotionEnabled else { return }
    let to = whole()
    (angle, tilt, distance, target) = (to.angle - 0.5, to.tilt, to.distance * 1.12, to.target)
    fly(to, 1.4)
  }

  fileprivate func step(_ c: CADisplayLink) {
    let dt = Float(min(c.targetTimestamp - c.timestamp, 0.05)), moving = apartAt != apartTo, printing = show?.step(dt) ?? false
    if moving {
      apartAt = apartTo > apartAt ? min(apartTo, apartAt + dt / 1.1) : max(apartTo, apartAt - dt / 1.1)
      spread(apartAt)
    }
    if let f = flight {
      let t = min((CACurrentMediaTime() - f.start) / f.length, 1), k = Float(1 - pow(1 - t, 3))
      func mix(_ a: Float, _ b: Float) -> Float { a + (b - a) * k }
      (angle, tilt, distance) = (mix(f.from.angle, f.to.angle), mix(f.from.tilt, f.to.tilt), mix(f.from.distance, f.to.distance))
      target = f.from.target + (f.to.target - f.from.target) * k
      if t >= 1 { flight = nil }
      aim()
    } else if simd_length(drift) > 0.02 {
      angle += drift.x * dt
      tilt += drift.y * dt
      drift *= pow(0.03, dt)   // dies away in under a second, like a list
      aim()
    } else if !moving, !printing {
      drift = .zero
      c.isPaused = true   // nothing's moving
    }
  }

  private func aim() {
    if hanging { angle = min(max(angle, -1.3), 1.3) }   // no way round behind a wall
    // never below what it stands on
    tilt = min(max(tilt, asin(min(max((base + 0.005 - target.y) / max(distance, 0.01), -1), 1))), 1.5)
    let from = target + facing * distance
    eye.camera.near = max(distance / 200, 0.002)
    eye.camera.far = 60
    eye.look(at: target, from: from, relativeTo: nil)
    clear(from)
    layPins()
    fadeLines()
  }

  /// Hides furniture that's between you and the model.
  private func clear(_ from: SIMD3<Float>) {
    guard let room else { return }
    let s = box.high - box.low
    var points: [SIMD3<Float>] = []
    for x: Float in [0.15, 0.5, 0.85] { for y: Float in [0.2, 0.55, 0.9] { for z: Float in [0.15, 0.5, 0.85] { points.append(box.low + s * [x, y, z]) } } }
    /// where the line to p goes into a box and comes out again, 0 to 1
    func through(_ low: SIMD3<Float>, _ high: SIMD3<Float>, _ p: SIMD3<Float>) -> (near: Float, far: Float)? {
      let d = p - from
      var near: Float = 0, far: Float = 1
      for i in 0..<3 {
        if abs(d[i]) < 1e-6 { if from[i] < low[i] || from[i] > high[i] { return nil } else { continue } }
        let a = (low[i] - from[i]) / d[i], b = (high[i] - from[i]) / d[i]
        near = max(near, min(a, b))
        far = min(far, max(a, b))
        if near > far { return nil }
      }
      return (near, far)
    }
    // only things wholly in front: a garland it stands in isn't in the way
    let front = points.map { through(box.low, box.high, $0)?.near ?? 1 }
    func blocks(_ low: SIMD3<Float>, _ high: SIMD3<Float>) -> Bool {
      zip(points, front).contains { p, model in through(low, high, p).map { $0.far < model } ?? false }
    }
    for u in room.units {
      let show = !u.boxes.contains { blocks($0.low, $0.high) }
      if u.entity.isEnabled != show { u.entity.isEnabled = show }
    }
    if !hanging {   // seen from behind, the wall's gone and the picture on it isn't
      for a in art {
        let show = !blocks(a.low, a.high)
        for e in a.parts where e.isEnabled != show { e.isEnabled = show }
      }
    }
    for (_, p) in props {
      let show = !blocks(p.root.position + p.low, p.root.position + p.high)
      if p.root.isEnabled != show { p.root.isEnabled = show }
    }
  }

  @objc private func turned(_ g: UIPanGestureRecognizer) {
    let d = g.translation(in: self), v = g.velocity(in: self)
    g.setTranslation(.zero, in: self)
    switch g.state {
      case .began: flight = nil; drift = .zero
      case .changed:
        angle -= Float(d.x) * 0.008
        tilt += Float(d.y) * 0.006
        aim()
      case .ended:
        guard !UIAccessibility.isReduceMotionEnabled else { return }
        drift = [min(max(Float(-v.x) * 0.008, -9), 9), min(max(Float(v.y) * 0.006, -4), 4)]
        clock?.isPaused = false
      default: break
    }
  }

  @objc private func slid(_ g: UIPanGestureRecognizer) {
    let d = g.translation(in: self), k = 2 * distance * tan(eye.camera.fieldOfViewInDegrees * .pi / 360) / Float(max(bounds.height, 1))
    g.setTranslation(.zero, in: self)
    if g.state == .began { flight = nil; drift = .zero }
    target += SIMD3(cos(angle), 0, -sin(angle)) * -Float(d.x) * k + [0, Float(d.y) * k, 0]
    let room = SIMD3<Float>(repeating: 0.3)
    target = simd_clamp(target, all.low - room, all.high + room)
    aim()
  }

  @objc private func pinched(_ g: UIPinchGestureRecognizer) {
    if g.state == .began { flight = nil; drift = .zero }
    distance = min(max(distance / Float(max(g.scale, 0.01)), reach.lowerBound), reach.upperBound)
    g.scale = 1
    aim()
  }

  /// In to where you tapped, or back out - as Photos does.
  @objc private func doubleTapped(_ g: UITapGestureRecognizer) {
    let out = whole()
    guard distance > out.distance * 0.7, let stage,
          let hit = stage.hitTest(g.location(in: stage), query: .nearest).first else { fly(out); return }
    fly(Shot(angle: angle, tilt: tilt, distance: max(distance * 0.42, reach.lowerBound), target: hit.position), 0.45)
  }

  func gestureRecognizer(_ a: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith b: UIGestureRecognizer) -> Bool {
    a !== turner && a.view === stage && b.view === stage
  }

  /// A finger that comes in from the very edge of the screen is going back, not turning the model. (In the room the page looks after that: edge-back.tsx.)
  func gestureRecognizer(_ ours: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    stageIsCamera == true || touch.location(in: nil).x > 24
  }

  /// A swipe across the page goes back as well, but on the 3D it turns the model: the page's own swipe waits for these, and gives way.
  func gestureRecognizer(_ ours: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
    other.goesBack
  }

  // MARK: comments on a design

  private var picker: UITapGestureRecognizer?, zoomer: UITapGestureRecognizer?, turner: UIPanGestureRecognizer?
  private var buttons: [String: UIButton] = [:]
  private var changeShown: URL?, changeTask: Task<Void, Never>?
  private let changed = Entity(), lit = Entity()
  private var litTask: Task<Void, Never>?

  /// The way across and up the picture, and how much of the room it shows at one metre.
  private var lens: (right: SIMD3<Float>, up: SIMD3<Float>, wide: Float, high: Float) {
    let right = simd_normalize(simd_cross(-facing, [0, 1, 0])), high = tan(eye.camera.fieldOfViewInDegrees * .pi / 360)
    return (right, simd_cross(right, -facing), high * Float(bounds.width / max(bounds.height, 1)), high)
  }

  @objc private func picked(_ g: UITapGestureRecognizer) { if picking { tap(g.location(in: self)) } }

  func tap(_ at: CGPoint) {
    guard !camera, let file = loaded.first?.parts.first?.entity else { return }
    let l = lens, from = target + facing * distance
    let across = (Float(at.x / bounds.width) * 2 - 1) * l.wide, over = (1 - Float(at.y / bounds.height) * 2) * l.high
    let toward = file.convert(position: from - facing + l.right * across + l.up * over, from: nil), start = file.convert(position: from, from: nil)
    var o = [start.x, start.y, start.z], d = [toward.x - start.x, toward.y - start.y, toward.z - start.z], t = Float.greatestFiniteMagnitude, n: [Float] = [0, 0, 0], which: UInt32 = 0, area = 0.0, hit: LowLevelMesh?, face: [Float] = []
    for p in loaded[0].parts {
      let vertices = p.raw.descriptor.vertexCapacity, indices = p.raw.descriptor.indexCapacity
      p.raw.withUnsafeBytes(bufferIndex: 0) { v in
        p.raw.withUnsafeIndices { i in
          if dk_ray(v.baseAddress!.assumingMemoryBound(to: Float.self), vertices, i.baseAddress!.assumingMemoryBound(to: UInt32.self), indices, &o, &d, &t, &n, &which) == 1 { hit = p.raw }
        }
      }
    }
    // the whole flat face round it, lit up while they write about it
    if let hit {
      hit.withUnsafeBytes(bufferIndex: 0) { v in
        hit.withUnsafeIndices { i in
          let points = v.baseAddress!.assumingMemoryBound(to: Float.self), corners = i.baseAddress!.assumingMemoryBound(to: UInt32.self)
          var tris = [UInt32](repeating: 0, count: 40_000)
          let n = dk_face(points, hit.descriptor.vertexCapacity, corners, hit.descriptor.indexCapacity, which, &tris, tris.count, &area)
          face.reserveCapacity(n * 9)
          for t in tris[..<n] { for c in 0..<3 { let at = Int(corners[Int(t) * 3 + c]) * 6; face += [points[at], points[at + 1], points[at + 2]] } }
        }
      }
    }
    guard hit != nil else { UINotificationFeedbackGenerator().notificationOccurred(.warning); return }
    UIImpactFeedbackGenerator(style: .light).impactOccurred()
    onPick(start + SIMD3(d[0], d[1], d[2]) * t, SIMD3(n[0], n[1], n[2]), start, file.convert(position: target, from: nil), area)
    let out = loaded[0].size.y * 0.0008
    litTask?.cancel()
    litTask = Task { @MainActor [weak self] in
      guard let skin = try? await Self.skin(face, out, "#ff9d1a", 0.6), let self, !Task.isCancelled else { return }
      self.lit.children.removeAll()
      self.lit.addChild(skin.entity)
      file.parent?.addChild(self.lit)
    }
  }

  /// The middle of the top of it, for something said about all of it. In the file's own millimetres, like a tap.
  func top() -> (point: SIMD3<Float>, normal: SIMD3<Float>, from: SIMD3<Float>, at: SIMD3<Float>)? {
    guard !camera, let file = loaded.first?.parts.first?.entity else { return nil }
    func local(_ p: SIMD3<Float>) -> SIMD3<Float> { file.convert(position: p, from: nil) }
    let peak = SIMD3((box.low.x + box.high.x) / 2, box.high.y, (box.low.z + box.high.z) / 2)
    return (local(peak), simd_normalize(file.convert(direction: [0, 1, 0], from: nil)), local(target + facing * distance), local(target))
  }

  /// Where something in the room is on the picture; nil when it's behind you.
  private func seen(_ p: SIMD3<Float>) -> CGPoint? {
    let l = lens, to = p - (target + facing * distance), deep = -simd_dot(to, facing)
    guard deep >= 0.01 else { return nil }
    return CGPoint(x: CGFloat(simd_dot(to, l.right) / (deep * l.wide) + 1) / 2 * bounds.width, y: CGFloat(1 - simd_dot(to, l.up) / (deep * l.high)) / 2 * bounds.height)
  }

  /// Everything drawn over the picture: the sizes, the slider, and numbered buttons where the comments are. The ones round the back fade.
  private func layPins() {
    layRuler()
    layRider()
    layPrint()
    guard !camera, let file = loaded.first?.parts.first?.entity, file.scene != nil, bounds.width > 0 else { buttons.values.forEach { $0.isHidden = true }; return }
    for (id, b) in buttons where !pins.contains(where: { $0.id == id }) { b.removeFromSuperview(); buttons[id] = nil }
    if !picking, !pins.contains(where: { $0.id == "new" }), !lit.children.isEmpty { litTask?.cancel(); lit.children.removeAll() }
    guard !pins.isEmpty else { return }
    let from = target + facing * distance
    for p in pins {
      let b = buttons[p.id] ?? pinButton(p.id), at = file.convert(position: p.point, to: nil), place = seen(at)
      b.setTitle(p.label, for: .normal)
      b.backgroundColor = p.closed ? .systemGray : p.id == "new" ? .black : UIColor(hex: "#f0b63f")
      b.alpha = simd_dot(file.convert(direction: p.normal, to: nil), at - from) < 0 ? 1 : 0.3
      b.isHidden = place == nil
      if let place { b.center = place }
    }
  }

  private func pinButton(_ id: String) -> UIButton {
    let b = UIButton(type: .custom, primaryAction: UIAction { [weak self] _ in self?.onPin(id) })
    b.frame = CGRect(x: 0, y: 0, width: 30, height: 30)
    b.layer.cornerRadius = 15
    b.layer.borderWidth = 2
    b.layer.borderColor = UIColor.white.cgColor
    b.layer.shadowOpacity = 0.35
    b.layer.shadowRadius = 3
    b.layer.shadowOffset = CGSize(width: 0, height: 1)
    b.titleLabel?.font = .systemFont(ofSize: 14, weight: .bold)
    b.setTitleColor(id == "new" ? .white : .black, for: .normal)   // where they just tapped: black shows on every colour we print
    b.isUserInteractionEnabled = id != "new"
    addSubview(b)
    buttons[id] = b
    return b
  }

  /// Goes to a spot on the model and looks straight at it, near enough.
  func show(_ point: SIMD3<Float>, _ normal: SIMD3<Float>) {
    guard !camera, let file = loaded.first?.parts.first?.entity else { return }
    let s = box.high - box.low, half = eye.camera.fieldOfViewInDegrees * .pi / 360, narrow = min(half, atan(tan(half) * Float(openWidth / max(bounds.height, 1))))
    let away = simd_normalize(simd_normalize(file.convert(direction: normal, to: nil)) * 0.8 + heading)
    let d = max(max(s.x, s.y, s.z) * 0.18, min(s.x, s.z) * 0.6) / sin(narrow)
    fly(Shot(angle: atan2(away.x, away.z), tilt: asin(min(max(away.y, -1), 1)), distance: min(max(d, reach.lowerBound), reach.upperBound), target: file.convert(position: point, to: nil)))
  }

  /// Turns to one side of it, with all of it in view: the side a photo was taken from. way: out from it, in the file's own directions.
  func face(_ way: SIMD3<Float>) {
    guard !camera, !hanging, let file = loaded.first?.parts.first?.entity else { return }
    let away = file.convert(direction: way, to: nil)
    guard simd_length(SIMD2(away.x, away.z)) > 0 else { return }
    fly(whole(from: simd_normalize(away)), 0.9)
  }

  /// Orange where it's new, faint red where something went.
  private func setChange() {
    guard change != changeShown else { return }
    changeShown = change
    changeTask?.cancel()
    changed.children.removeAll()
    guard let change, let slug = models.first?.slug else { return }
    changeTask = Task { @MainActor [weak self] in
      guard let what = try? await ModelLoader.change(url: change, slug: slug), let self, !Task.isCancelled, let file = self.loaded.first?.parts.first?.entity else { return }
      let out = self.loaded[0].size.y * 0.0008   // just clear of the model, or the two flicker
      var way = SIMD3<Float>.zero
      for (points, colour, clear) in [(what.added, "#ff9d1a", Float(0.65)), (what.removed, "#e0303a", 0.3)] where !points.isEmpty {
        guard let skin = try? await Self.skin(points, out, colour, clear) else { continue }
        guard !Task.isCancelled else { return }
        self.changed.addChild(skin.entity)
        if way == .zero { way = skin.way }
      }
      file.parent?.addChild(self.changed)
      self.find(way == .zero ? way : simd_normalize(file.convert(direction: way, to: nil)))
    }
  }

  /// Turns to the change, which may be tiny or round the back. way: the way most of it faces.
  private func find(_ way: SIMD3<Float>) {
    let b = changed.visualBounds(relativeTo: nil)
    guard !changed.children.isEmpty, !b.isEmpty else { return }
    let s = box.high - box.low, half = eye.camera.fieldOfViewInDegrees * .pi / 360, narrow = min(half, atan(tan(half) * Float(openWidth / max(bounds.height, 1))))
    let away = way != .zero ? simd_normalize(way + heading * 0.6) : heading
    let near = max(simd_length(b.extents) * 0.8, max(s.x, s.y, s.z) * 0.12) / sin(narrow), all = whole(from: away)
    if near >= all.distance * 0.9 { fly(all); return }
    fly(Shot(angle: atan2(away.x, away.z), tilt: asin(min(max(away.y, -1), 1)), distance: max(near, reach.lowerBound), target: b.center))
  }

  /// Loose triangles as a see-through skin, just clear of the model. way: which way they face, or zero when it's all ways.
  private static func skin(_ points: [Float], _ out: Float, _ colour: String, _ clear: Float) async throws -> (entity: ModelEntity, way: SIMD3<Float>) {
    let (all, way) = await Task.detached(priority: .userInitiated) { () -> ([SIMD3<Float>], SIMD3<Float>) in
      var all: [SIMD3<Float>] = [], way = SIMD3<Float>.zero, total: Float = 0
      all.reserveCapacity(points.count / 3)
      for i in stride(from: 0, to: points.count - 8, by: 9) {
        let a = SIMD3(points[i], points[i + 1], points[i + 2]), b = SIMD3(points[i + 3], points[i + 4], points[i + 5]), c = SIMD3(points[i + 6], points[i + 7], points[i + 8])
        let n = simd_cross(b - a, c - a), l = simd_length(n), step = l > 0 ? n / l * out : SIMD3<Float>.zero
        all.append(a + step); all.append(b + step); all.append(c + step)
        way += n
        total += l
      }
      let l = simd_length(way)
      return (all, l > total * 0.2 ? way / l : .zero)
    }.value
    var d = MeshDescriptor(name: "skin")
    d.positions = MeshBuffer(all)
    d.primitives = .triangles(Array(0..<UInt32(all.count)))
    var m = UnlitMaterial(color: UIColor(hex: colour))
    m.blending = .transparent(opacity: .init(floatLiteral: clear))
    m.faceCulling = .none
    return (ModelEntity(mesh: try await MeshResource(from: [d]), materials: [m]), way)
  }

  // MARK: the closer looks

  private var apartAt: Float = 0, apartTo: Float = 0
  private var linesShown = false, linesTask: Task<Void, Never>?, strips: [ModelEntity] = [], stripsClear: Float = -1
  private let ruler = UIView(), rules = CAShapeLayer(), tags = (0..<3).map { _ in Tag() }
  private let rider = Rider()

  /// The pieces of a kit, from together (0) to pulled apart (1).
  private func spread(_ t: Float) {
    guard let l = loaded.first, let away = models.first?.pieces, !away.isEmpty else { return }
    let k = t < 0.5 ? 4 * t * t * t : 1 - pow(2 - 2 * t, 3) / 2
    for p in l.parts { if let i = p.piece, away.indices.contains(i) { p.entity.position = away[i] * k } }
  }

  /// The edges of everything on it, as the website's Lines button draws them.
  private func setLines() {
    guard lines != linesShown, loaded.count == models.count, let l = loaded.first else { return }
    linesShown = lines
    linesTask?.cancel()
    strips.forEach { $0.removeFromParent() }
    strips = []
    guard lines else { return }
    let tall = max(l.size.x, l.size.y, l.size.z), degrees = max(40, models[0].crease + 10), total = l.parts.reduce(0) { $0 + $1.raw.descriptor.indexCapacity }
    linesTask = Task { @MainActor [weak self] in
      for p in l.parts {
        let nv = p.raw.descriptor.vertexCapacity, ni = p.raw.descriptor.indexCapacity
        var points: [Float] = [], corners: [UInt32] = []
        p.raw.withUnsafeBytes(bufferIndex: 0) { points = Array($0.bindMemory(to: Float.self).prefix(nv * 6)) }
        p.raw.withUnsafeIndices { corners = Array($0.bindMemory(to: UInt32.self).prefix(ni)) }
        // a phone draws a couple of hundred thousand of them easily; past that, the longest say the most
        let most = max(220_000 * ni / max(total, 1), 1000), input = (points, corners)
        let work = await Task.detached(priority: .userInitiated) { () -> Strips? in
          var out = dk_mesh()
          guard dk_edges(input.0, nv, input.1, ni, degrees, tall * 0.0004, tall * 0.0003, most, &out) == 0 else { return nil }
          return Strips(out)
        }.value
        guard let work, !Task.isCancelled else { continue }
        var d = LowLevelMesh.Descriptor()
        d.vertexCapacity = work.raw.vertexCount
        d.indexCapacity = work.raw.indexCount
        d.indexType = .uint32
        d.vertexAttributes = [.init(semantic: .position, format: .float3, offset: 0)]
        d.vertexLayouts = [.init(bufferIndex: 0, bufferStride: 12)]
        guard let mesh = try? LowLevelMesh(descriptor: d) else { continue }
        mesh.withUnsafeMutableBytes(bufferIndex: 0) { $0.copyMemory(from: UnsafeRawBufferPointer(start: work.raw.vertices, count: work.raw.vertexCount * 12)) }
        mesh.withUnsafeMutableIndices { $0.copyMemory(from: UnsafeRawBufferPointer(start: work.raw.indices, count: work.raw.indexCount * 4)) }
        mesh.parts.replaceAll([.init(indexOffset: 0, indexCount: work.raw.indexCount, topology: .triangle, materialIndex: 0, bounds: p.entity.model?.mesh.bounds ?? BoundingBox(min: -l.size, max: l.size))])
        guard let shape = try? await MeshResource(from: mesh), let self, !Task.isCancelled else { continue }
        let strip = ModelEntity(mesh: shape, materials: [UnlitMaterial(color: UIColor(hex: "#1f3373"))])
        p.entity.addChild(strip)
        self.strips.append(strip)
        self.stripsClear = -1
        self.fadeLines()
      }
    }
  }

  /// Owns the memory dk_edges hands back.
  private final class Strips: @unchecked Sendable {
    var raw: dk_mesh
    init(_ raw: dk_mesh) { self.raw = raw }
    deinit { dk_free(&raw) }
  }

  /// From far off, a grid of windows packs into solid blue and hides the shape, so they fade a little until a millimetre is 3 points wide.
  private func fadeLines() {
    guard !strips.isEmpty, let m = models.first else { return }
    let wide = Float(bounds.height) / (2 * tan(eye.camera.fieldOfViewInDegrees * .pi / 360) * max(distance, 0.01)) * m.scale
    let clear = (min(max(wide / 3, 0.7), 1) * 20).rounded() / 20
    guard clear != stripsClear else { return }
    stripsClear = clear
    var ink = UnlitMaterial(color: UIColor(hex: "#1f3373"))
    ink.blending = .transparent(opacity: .init(floatLiteral: clear))
    strips.forEach { $0.model?.materials = [ink] }
  }

  /// How tall, wide and deep it is, on lines beside it that stay on the side you're looking from.
  private func layRuler() {
    let on = !measure.isEmpty && !camera && framed && loaded.count == models.count && !loaded.isEmpty && bounds.width > 0
    ruler.isHidden = !on
    guard on else { return }
    if ruler.superview == nil {
      ruler.isUserInteractionEnabled = false
      rules.strokeColor = UIColor(hex: "#e8b04b").cgColor
      rules.fillColor = nil
      rules.lineWidth = 1.5
      rules.shadowOpacity = 0.6
      rules.shadowRadius = 1.5
      rules.shadowOffset = .zero
      ruler.layer.addSublayer(rules)
      for t in tags { ruler.addSubview(t) }
      insertSubview(ruler, at: 1)   // over the picture, under the pins
    }
    ruler.frame = bounds
    let low = own.low, high = own.high, s = high - low, gap = max(s.x, s.y, s.z) * 0.05 + 0.003, way = facing
    let near = SIMD3<Float>(way.x >= 0 ? high.x + gap : low.x - gap, low.y, way.z >= 0 ? high.z + gap : low.z - gap)
    let far = SIMD3<Float>(way.x >= 0 ? low.x - gap : high.x + gap, low.y, way.z >= 0 ? low.z - gap : high.z + gap)
    // up whichever outside corner is on the left; the slider's on the right
    let one = SIMD3<Float>(near.x, low.y, far.z), two = SIMD3<Float>(far.x, low.y, near.z), foot = (seen(one)?.x ?? 0) < (seen(two)?.x ?? 0) ? one : two
    let ends: [(from: SIMD3<Float>, to: SIMD3<Float>, size: Float)] = [
      (foot, SIMD3(foot.x, high.y, foot.z), s.y),
      (SIMD3(low.x, low.y, near.z), SIMD3(high.x, low.y, near.z), s.x),
      (SIMD3(near.x, low.y, low.z), SIMD3(near.x, low.y, high.z), s.z),
    ]
    let path = CGMutablePath(), room = bounds.inset(by: UIEdgeInsets(top: safeAreaInsets.top, left: edge, bottom: CGFloat(covered) - 60, right: edge))
    for (tag, end) in zip(tags, ends) {
      tag.isHidden = true
      guard let a = seen(end.from), let b = seen(end.to) else { continue }
      let long = hypot(b.x - a.x, b.y - a.y)
      guard long > 14 else { continue }   // end on
      let along = CGPoint(x: (b.x - a.x) / long, y: (b.y - a.y) / long), tick = CGPoint(x: -along.y * 5, y: along.x * 5)
      path.move(to: a)
      path.addLine(to: b)
      for p in [a, b] { path.move(to: CGPoint(x: p.x - tick.x, y: p.y - tick.y)); path.addLine(to: CGPoint(x: p.x + tick.x, y: p.y + tick.y)) }
      tag.say(measure == "in" ? String(format: "%.1f in", end.size * 39.3701) : String(format: "%.1f cm", end.size * 100))
      tag.center = CGPoint(x: (a.x + b.x) / 2, y: (a.y + b.y) / 2)
      tag.isHidden = !room.contains(tag.center)
    }
    // the two along the ground sit under their lines, and never on each other
    let floor = show.map { $0.bar.frame.minY > 0 ? $0.bar.frame.minY - 16 : .infinity } ?? .infinity   // clear of the printing buttons
    for t in tags[1...] { t.center.y = min(t.center.y + 16, floor) }
    if !tags[1].isHidden, !tags[2].isHidden, tags[1].frame.intersects(tags[2].frame) {
      let left = tags[1].center.x < tags[2].center.x ? tags[1] : tags[2], right = left === tags[1] ? tags[2] : tags[1], over = (left.frame.maxX - right.frame.minX + 6) / 2
      left.center.x -= over
      right.center.x += over
    }
    for t in tags where !t.isHidden { t.center.x = min(max(t.center.x, edge + t.bounds.width / 2 + 6), bounds.width - edge - t.bounds.width / 2 - 6) }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    rules.path = path
    CATransaction.commit()
  }

  /// A size, on a dark lozenge.
  private final class Tag: UILabel {
    func say(_ words: String) {
      guard text != words else { return }
      if text == nil {
        font = .monospacedDigitSystemFont(ofSize: 13, weight: .semibold)
        textColor = .white
        textAlignment = .center
        backgroundColor = UIColor.black.withAlphaComponent(0.65)
        layer.cornerRadius = 11
        clipsToBounds = true
      }
      text = words
      let s = intrinsicContentSize
      bounds.size = CGSize(width: s.width + 16, height: 22)
    }
  }

  /// Where the slider goes: from a fifth of the way up to a fifth from the top, so either end shows all of the crown or the entrance.
  private var ride: (low: Float, high: Float) { let h = own.high.y - own.low.y; return (own.low.y + h * 0.2, own.high.y - h * 0.2) }

  private func layRider() {
    let s = own.high - own.low, on = rides && !prints && !camera && framed && !hanging && !loaded.isEmpty && s.y > max(s.x, s.z) * 2.5 && apartTo == 0 && bounds.height > 0
    rider.isHidden = !on
    guard on else { return }
    if rider.superview == nil {
      rider.onMove = { [weak self] at, start in self?.rideTo(at, start: start) }
      addSubview(rider)
    }
    let top = safeAreaInsets.top + 16, bottom = bounds.height - CGFloat(covered) - 8, tall = min(max(bottom - top, 100), 260)
    rider.frame = CGRect(x: bounds.width - 46 - max(edge, safeAreaInsets.right), y: (top + bottom - tall) / 2, width: 44, height: tall)
    if !rider.isTracking { rider.at = min(max((target.y - ride.low) / max(ride.high - ride.low, 0.001), 0), 1) }
  }

  /// Up and down the tower. From a view of all of it, come in first, or it would only slide the picture about.
  func rideTo(_ t: Float, start: Bool = false) {
    let y = ride.low + min(max(t, 0), 1) * (ride.high - ride.low)
    // two fifths of it between the bars, so the very top and the very foot both show at the ends
    let open = max(1 - (Float(safeAreaInsets.top) + covered) / Float(max(bounds.height, 1)), 0.4), close = 0.42 * (own.high.y - own.low.y) / open / (2 * tan(eye.camera.fieldOfViewInDegrees * .pi / 360))
    if start {
      let c = (own.low + own.high) / 2, far = flight?.to.distance ?? distance
      fly(Shot(angle: angle, tilt: min(tilt, 0.3), distance: far > close * 1.25 ? max(close, reach.lowerBound) : far, target: far > close * 1.25 ? [c.x, y, c.z] : [target.x, y, target.z]), 0.4)
    } else if flight != nil { flight?.to.target.y = y } else { target.y = y; aim() }
  }

  // MARK: being printed

  private(set) var show: PrintShow?
  private var showColours: [StageColour] = []
  /// how far it had got when another page came over this one, to carry on from
  private var printed: Double?

  private func setPrint() {
    guard prints, !camera, loaded.count == models.count, let l = loaded.first, let m = models.first, let home = l.parts.first?.entity.parent else {
      let was = show != nil
      stopPrint()
      if !prints { printed = nil; if was, framed, !camera { fly(whole(from: heading)) } }
      return
    }
    guard stage != nil else { return }
    let half = l.size / 2, low = l.middle - [half.x, 0, half.z]
    if show == nil {
      let new = PrintShow(l.parts.map { ($0.entity, $0.raw) }, low: low, high: low + l.size, real: m.scale * 1000, minutes: minutes, from: printed)
      let back = printed != nil
      printed = nil
      home.addChild(new.body)
      new.fall = { [weak self] in self?.eye.convert(direction: [-1, 0, 0], to: home) ?? [-1, 0, 0] }
      new.onWake = { [weak self] in self?.clock?.isPaused = false }
      new.onClose = { [weak self] in self?.come(close: $0) }
      new.bar.stop.addAction(UIAction { [weak self] _ in self?.onStop() }, for: .touchUpInside)
      for v in [new.bar, new.slider] as [UIView] { addSubview(v) }
      show = new
      if framed, !back { fly(whole(from: heading)) }   // all of it, over the buttons
    }
    show?.resize(m.scale * 1000, minutes)
    let colours = l.parts.map { m.colours.indices.contains($0.slot) ? m.colours[$0.slot] : m.colours.first ?? StageColour() }, main = colours.first ?? StageColour()
    guard colours != showColours else { layPrint(); return }
    showColours = colours
    // one mesh for all the lines, so each colour is a square of a picture
    var lines = Self.plastic(main) as? PhysicallyBasedMaterial ?? PhysicallyBasedMaterial()
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    let picture = UIGraphicsImageRenderer(size: CGSize(width: colours.count * 8, height: 8), format: format).image { c in
      for (n, colour) in colours.enumerated() {
        ((Self.plastic(colour) as? PhysicallyBasedMaterial)?.baseColor.tint ?? UIColor(hex: colour.hex)).setFill()
        c.fill(CGRect(x: n * 8, y: 0, width: 8, height: 8))
      }
    }.cgImage
    if let picture, let t = try? TextureResource(image: picture, withName: nil, options: .init(semantic: .color, mipmapsMode: .none)) { lines.baseColor = .init(tint: .white, texture: .init(t)) }
    // the way down inside it, between the lines
    var floor = Self.plastic(main) as? PhysicallyBasedMaterial ?? PhysicallyBasedMaterial()
    floor.baseColor = .init(tint: floor.baseColor.tint.mixed(with: .black, 0.5))
    floor.clearcoat = 0.0
    show?.colour(colours.map { Self.plastic($0) }, lines: lines, floor: floor)
    layPrint()
  }

  private func stopPrint() {
    show?.stop()
    show = nil
    showColours = []
  }

  private func layPrint() {
    guard let show else { return }
    let on = framed && !camera && bounds.height > 0
    show.bar.isHidden = !on
    show.slider.isHidden = !on
    guard on else { return }
    let size = show.bar.sizeThatFits(CGSize(width: openWidth - 32, height: 60)), foot = bounds.height - 36
    show.bar.frame = CGRect(x: (bounds.width - size.width) / 2, y: foot - size.height, width: size.width, height: size.height)
    let top = safeAreaInsets.top + 16, bottom = foot - size.height - 14, tall = min(max(bottom - top, 100), 260)
    show.slider.frame = CGRect(x: bounds.width - 46 - max(edge, safeAreaInsets.right), y: (top + bottom - tall) / 2, width: 44, height: tall)
  }

  /// Down to the layer it's on, from above, to see each line; or back to all of it.
  private func come(close: Bool) {
    guard let show, framed else { return }
    guard close else { fly(whole(from: heading)); return }
    let l = show.layer, at = show.body.convert(position: l.middle, to: nil), half = eye.camera.fieldOfViewInDegrees * .pi / 360
    let narrow = min(half, atan(tan(half) * Float(openWidth / max(bounds.height, 1))))
    let to = raised(Shot(angle: flight?.to.angle ?? angle, tilt: 0.8, distance: max(l.reach * (models.first?.scale ?? 0.001) / sin(narrow) * 1.15, reach.lowerBound), target: at))
    if show.slider.isTracking { jump(to) } else { fly(to, 0.9) }
  }

  /// The way you're looking, in the file's own directions: what the map needs to show the real one from the same side.
  func bearing() -> SIMD3<Float>? {
    guard !camera, let file = loaded.first?.parts.first?.entity else { return nil }
    return simd_normalize(file.convert(direction: -facing, from: nil))
  }

  // MARK: your room

  private var middle: CGPoint { CGPoint(x: bounds.midX, y: bounds.height * 0.6) }

  private func startCamera(_ view: ARView) {
    #if !targetEnvironment(simulator)
    AVCaptureDevice.requestAccess(for: .video) { [weak self, weak view] allowed in
      DispatchQueue.main.async {
        guard let self, let view, view === self.stage else { return }
        self.refused = !allowed
        guard allowed else { self.onState("camera"); return }
        let set = ARWorldTrackingConfiguration()
        set.planeDetection = self.onWall ? .vertical : .horizontal
        set.environmentTexturing = .automatic
        if ARWorldTrackingConfiguration.supportsFrameSemantics(.personSegmentationWithDepth) { set.frameSemantics.insert(.personSegmentationWithDepth) }
        if ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh) { set.sceneReconstruction = .mesh }
        view.session.delegate = self
        view.session.run(set, options: [.resetTracking, .removeExistingAnchors, .resetSceneReconstruction])   // it may have been in another room since
        UIApplication.shared.isIdleTimerDisabled = true   // walking round it isn't touching the screen
        let guide = ARCoachingOverlayView(frame: self.bounds)
        guide.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        guide.session = view.session
        guide.delegate = self
        guide.goal = self.onWall ? .verticalPlane : .horizontalPlane
        self.addSubview(guide)
        self.coaching = guide
        self.watch()
        view.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(self.tapped)))
        let twist = UIRotationGestureRecognizer(target: self, action: #selector(self.twisted))
        twist.delegate = self
        view.addGestureRecognizer(twist)
        self.dress()
        self.search()
      }
    }
    #endif
  }

  /// RealityKit sometimes leaves the camera's picture black, and doesn't say so. Look at the screen: black, when the camera can see, means it has.
  private func watch() {
    #if !targetEnvironment(simulator)
    looks = 0
    watching?.invalidate()
    watching = Timer.scheduledTimer(withTimeInterval: 0.4, repeats: true) { [weak self] _ in
      MainActor.assumeIsolated {
        guard let self else { return }
        guard let stage = self.stage, self.behind == nil, self.looks < 6 else { self.watching?.invalidate(); return }
        guard let dark = (stage.session.currentFrame?.capturedImage).map(CameraPicture.dark), dark < 0.5 else { return }   // a dark room's no guide
        self.looks = CameraPicture.black(stage) > dark + 0.35 ? min(self.looks, 0) - 1 : max(self.looks, 0) + 1
        if self.looks == -3 { self.drawCamera() }
      }
    }
    #endif
  }

  /// Puts up the camera's picture ourselves, under the models. Without RealityKit's, people and furniture can't stand in front of them.
  private func drawCamera() {
    guard let stage, behind == nil else { return }
    let picture = CameraPicture(frame: bounds)
    picture.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    insertSubview(picture, belowSubview: stage)
    behind = picture
    Self.clear(stage, true)
    #if !targetEnvironment(simulator)
    stage.environment.sceneUnderstanding.options.remove(.occlusion)
    if let set = stage.session.configuration as? ARWorldTrackingConfiguration, !set.frameSemantics.isEmpty {
      set.frameSemantics = []
      stage.session.run(set)
    }
    #endif
  }

  #if targetEnvironment(simulator)
  /// A simulator has no camera. For a test: the models in front of this picture, as if RealityKit had left it black.
  func pretend(_ frame: CVPixelBuffer) async -> String {
    guard let stage, !loaded.isEmpty else { return "nothing to look at" }
    let tall = zip(loaded, models).map { foot($0, $1, turned: false).y }.max() ?? 0
    let place = AnchorEntity(world: [0, -tall / 2, -tall * 4])
    loaded.forEach { place.addChild($0.holder) }
    eye.camera.fieldOfViewInDegrees = 22
    eye.transform = Transform()
    sun.light.intensity = 2400
    sun.look(at: .zero, from: [1, 2, 2], relativeTo: nil)
    let mine = AnchorEntity(world: .zero)
    mine.addChild(eye)
    mine.addChild(sun)
    for a in [place, mine] { stage.scene.addAnchor(a) }
    try? await Task.sleep(for: .seconds(1))
    let was = CameraPicture.black(stage)
    drawCamera()
    behind?.show(frame)
    try? await Task.sleep(for: .seconds(1))
    return "black before \(was), after \(CameraPicture.black(self)); the camera sees \(CameraPicture.dark(frame)) dark"
  }
  #endif

  /// Stands the models on the first surface in the middle of the view, without waiting to be told.
  private func search() {
    looking?.invalidate()
    guard camera, coaching != nil, !loaded.isEmpty, anchor == nil || lost else { return }
    looking = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
      MainActor.assumeIsolated {
        guard let self else { return }
        self.put(at: self.middle, alone: true)
      }
    }
  }

  @objc private func tapped(_ g: UITapGestureRecognizer) {
    guard let stage, stage.entity(at: g.location(in: stage)) == nil else { return }
    put(at: g.location(in: stage))
  }

  /// Two fingers anywhere turn the nearest model: they'd never both land on a thin one.
  @objc private func twisted(_ g: UIRotationGestureRecognizer) {
    guard let stage, anchor != nil, !onWall else { return }
    let p = g.location(in: stage)
    func far(_ e: Entity) -> CGFloat { stage.project(e.position(relativeTo: nil)).map { hypot($0.x - p.x, $0.y - p.y) } ?? .infinity }
    if g.state == .began { twisting = loaded.map(\.holder).min { far($0) < far($1) } }
    if let twisting { twisting.orientation *= simd_quatf(angle: -Float(g.rotation), axis: [0, 1, 0]) }
    g.rotation = 0
  }

  /// alone: nobody tapped, so only somewhere the phone is sure of, or the size would look wrong.
  private func put(at point: CGPoint, alone: Bool = false) {
    #if !targetEnvironment(simulator)
    guard let stage, !loaded.isEmpty, loaded.count == models.count else { return }
    if alone { guard coaching?.isActive != true, case .normal? = stage.session.currentFrame?.camera.trackingState else { return } }
    let way: ARRaycastQuery.TargetAlignment = onWall ? .vertical : .horizontal
    guard let hit = stage.raycast(from: point, allowing: .existingPlaneGeometry, alignment: way).first
      ?? (alone ? nil : stage.raycast(from: point, allowing: .estimatedPlane, alignment: way).first) else { return }
    let at = SIMD3(hit.worldTransform.columns.3.x, hit.worldTransform.columns.3.y, hit.worldTransform.columns.3.z)
    let from = stage.cameraTransform.translation, out = hit.worldTransform.columns.1, first = anchor == nil
    if alone, !onWall, at.y > from.y - 0.1 { return }   // never the ceiling
    looking?.invalidate()
    if let anchor { stage.scene.removeAnchor(anchor) }
    let place = AnchorEntity(world: at)
    if onWall {
      let f = foot(loaded[0], models[0], turned: false)
      loaded[0].holder.position = [0, -f.y / 2, f.z / 2]
      place.orientation = simd_quatf(angle: atan2(out.x, out.z), axis: [0, 1, 0])   // flat on the wall
    } else {
      // dragging moved them away from the old spot: bring them back to the middle of the new one, as they were arranged
      let mid = loaded.reduce(SIMD3<Float>.zero) { $0 + $1.holder.position } / Float(loaded.count)
      loaded.forEach { $0.holder.position -= [mid.x, 0, mid.z] }
      place.orientation = simd_quatf(angle: atan2(from.x - at.x, from.z - at.z), axis: [0, 1, 0])   // facing you
    }
    loaded.forEach { place.addChild($0.holder) }
    stage.scene.addAnchor(place)
    anchor = place
    lost = false
    // drag to move, no pinch: the point is its real size
    if first, !onWall { for l in loaded { stage.installGestures([.translation], for: l.holder) } }
    onState("placed")
    UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    UIAccessibility.post(notification: .announcement, argument: "\(name) is in front of you")
    #endif
  }
}

/// A slider that stands on its end: a line, and a knob to drag up it.
final class Rider: UIControl {
  /// 0 at the bottom, 1 at the top
  var at: Float = 0 { didSet { if at != oldValue { setNeedsLayout() } } }
  var onMove: (_ at: Float, _ start: Bool) -> Void = { _, _ in }
  private let line = UIView(), knob = UIView()

  override init(frame: CGRect) {
    super.init(frame: frame)
    line.backgroundColor = UIColor.white.withAlphaComponent(0.55)
    line.layer.cornerRadius = 2
    knob.backgroundColor = .white
    knob.layer.cornerRadius = 12
    for v in [line, knob] {
      v.isUserInteractionEnabled = false
      v.layer.shadowOpacity = 0.4
      v.layer.shadowRadius = 3
      v.layer.shadowOffset = CGSize(width: 0, height: 1)
      addSubview(v)
    }
  }
  required init?(coder: NSCoder) { fatalError() }

  override func layoutSubviews() {
    super.layoutSubviews()
    line.frame = CGRect(x: bounds.midX - 2, y: 0, width: 4, height: bounds.height)
    knob.frame = CGRect(x: bounds.midX - 12, y: (bounds.height - 24) * CGFloat(1 - at), width: 24, height: 24)
  }

  private func follow(_ t: UITouch) { at = min(max(1 - Float((t.location(in: self).y - 12) / max(bounds.height - 24, 1)), 0), 1) }
  override func beginTracking(_ touch: UITouch, with event: UIEvent?) -> Bool {
    follow(touch)
    UISelectionFeedbackGenerator().selectionChanged()
    onMove(at, true)
    return true
  }
  override func continueTracking(_ touch: UITouch, with event: UIEvent?) -> Bool { follow(touch); onMove(at, false); return true }
}

#if !targetEnvironment(simulator)
/// Losing its bearings (a call, a locked phone, the dark), and finding them again.
extension StageView: ARSessionDelegate, ARCoachingOverlayViewDelegate {
  func sessionShouldAttemptRelocalization(_ session: ARSession) -> Bool { true }   // the guide then offers Start Over

  func coachingOverlayViewDidRequestSessionReset(_ guide: ARCoachingOverlayView) {
    guard let session = stage?.session, let set = session.configuration else { return }
    session.run(set, options: [.resetTracking, .removeExistingAnchors])
    lost = true
    anchor?.isEnabled = false
    search()
  }

  func session(_ session: ARSession, didUpdate frame: ARFrame) { behind?.show(frame.capturedImage) }

  func session(_ session: ARSession, didFailWithError error: Error) { if !refused { onState("failed") } }

  func session(_ session: ARSession, cameraDidChangeTrackingState camera: ARCamera) {
    guard !loaded.isEmpty else { return }
    switch camera.trackingState {
      case .limited(.relocalizing): anchor?.isEnabled = false
      case .limited(.insufficientFeatures): onState("dim")
      case .normal:
        if !lost { anchor?.isEnabled = true }
        onState(anchor == nil || lost ? "ready" : "placed")
      default: break
    }
  }
}
#endif
