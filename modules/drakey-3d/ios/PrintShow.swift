import RealityKit
import UIKit

/// A model as it prints, worked out from its triangles (DrakeyPrint.cpp). Everything's in the file's own millimetres.
final class PrintJob: @unchecked Sendable {
  final class Sheet: @unchecked Sendable { var raw = dk_mesh(); deinit { dk_free(&raw) } }
  final class Lines: @unchecked Sendable { var raw = dk_layer(); deinit { dk_layer_free(&raw) } }
  struct Frame: Sendable { let shell: [(whole: Int, cut: Sheet)], floor: Sheet, lines: [(layer: Int, lines: Lines)] }

  private let job: OpaquePointer
  let parts: Int

  init?(_ all: [(vertices: [Float], corners: [UInt32])]) {
    guard let job = dk_print_new() else { return nil }
    self.job = job
    parts = all.count
    for p in all where dk_print_add(job, p.vertices, p.vertices.count / 6, p.corners, p.corners.count) != 0 { return nil }
    guard dk_print_ready(job) == 0 else { return nil }
  }
  deinit { dk_print_free(job) }

  func order(_ part: Int) -> UnsafePointer<UInt32>? { dk_print_order(job, part) }

  /// How much of the printing is done by each of `count` heights up it.
  func work(_ wide: Float, _ count: Int) -> [Float] {
    var out = [Float](repeating: 1, count: count)
    return dk_print_work(job, wide, count, &out) == 0 ? out : (1...count).map { Float($0) / Float(count) }
  }

  /// Solid up to `under`, and the lines of the layers on top of that.
  func frame(_ under: Float, _ layers: [Int], _ low: Float, _ tall: Float, _ wide: Float) -> Frame {
    let first = under <= low + tall * 0.01   // nothing under the first layer
    let shell: [(whole: Int, cut: Sheet)] = (0..<parts).map { n in
      let cut = Sheet()
      if first { return (0, cut) }
      var whole = 0
      _ = dk_print_upto(job, n, under, &whole, &cut.raw)
      return (whole, cut)
    }
    let floor = Sheet()
    if !first { _ = dk_print_floor(job, under, wide, &floor.raw) }
    return Frame(shell: shell, floor: floor, lines: layers.map { k in
      let l = Lines()
      _ = dk_print_layer(job, low + Float(k) * tall, tall, wide, 120_000, &l.raw)
      return (k, l)
    })
  }
}

/// A mesh that's filled in again and again.
@MainActor private final class Filled {
  let entity = ModelEntity()
  var materials: [RealityKit.Material] = [] { didSet { entity.model?.materials = materials } }
  private let stride: Int
  private var mesh: LowLevelMesh?, room = (vertices: 0, corners: 0), box = BoundingBox()

  /// coloured: its vertices carry which part they are as well
  init(coloured: Bool = false) { stride = coloured ? 32 : 24 }

  func fill(_ v: UnsafePointer<Float>?, _ nv: Int, _ i: UnsafePointer<UInt32>?, _ ni: Int, _ box: BoundingBox) {
    guard let v, let i, nv > 0, ni > 0 else { draw(0); return }
    self.box = box
    if mesh == nil || nv > room.vertices || ni > room.corners {
      room = (max(nv * 3 / 2, 2048), max(ni * 3 / 2, 6144))
      var d = LowLevelMesh.Descriptor()
      d.vertexCapacity = room.vertices
      d.indexCapacity = room.corners
      d.indexType = .uint32
      d.vertexAttributes = [.init(semantic: .position, format: .float3, offset: 0), .init(semantic: .normal, format: .float3, offset: 12)]
        + (stride == 32 ? [.init(semantic: .uv0, format: .float2, offset: 24)] : [])
      d.vertexLayouts = [.init(bufferIndex: 0, bufferStride: stride)]
      mesh = try? LowLevelMesh(descriptor: d)
      entity.model = nil
    }
    guard let mesh else { return }
    mesh.replaceUnsafeMutableBytes(bufferIndex: 0) { $0.copyMemory(from: UnsafeRawBufferPointer(start: v, count: nv * stride)) }
    mesh.replaceUnsafeMutableIndices { $0.copyMemory(from: UnsafeRawBufferPointer(start: i, count: ni * 4)) }
    draw(ni)
    if entity.model == nil, let shape = try? MeshResource(from: mesh) { entity.model = ModelComponent(mesh: shape, materials: materials) }
  }

  /// Only the first n corners of it.
  func draw(_ n: Int) {
    entity.isEnabled = n > 0
    guard n > 0 else { return }
    mesh?.parts.replaceAll([.init(indexOffset: 0, indexCount: n, topology: .triangle, materialIndex: 0, bounds: box)])
  }
}

/// A model being printed: solid as far as it's got, the lines going down on top, and the nozzle drawing them. The whole print
/// in half a minute, or one line at a time.
@MainActor final class PrintShow {
  /// goes where the model's own parts are
  let body = Entity()
  let bar = PrintBar(), slider = Rider()
  /// it's going again, so the clock has to run
  var onWake: () -> Void = {}
  /// come in to see the lines, or step back
  var onClose: (Bool) -> Void = { _ in }

  private(set) var playing: Bool, close = false
  var ready: Bool { job != nil }
  /// how many layers it's worked out, and how long that took, for a test to write down
  private(set) var made = (layers: 0, seconds: 0.0)
  /// how many layers there are, and how many are done
  private(set) var layers = 1, at: Double = 0
  private let low: SIMD3<Float>, high: SIMD3<Float>
  private var real: Float = 1, tall: Float = 1, wide: Float = 1, minutes: Float = 0
  private var job: PrintJob?, making: Task<Void, Never>?, busy = false, stopped = false
  private var work: [Float] = [], pace: [Float] = [], time: Float = 0, turn: Float = 0
  /// the model itself, drawn only as far as it's been printed: its triangles are put in the order they're finished
  private let model: [(entity: ModelEntity, raw: LowLevelMesh, full: [LowLevelMesh.Part])]
  private var cuts: [Filled] = [], floor = Filled(), older: [Int: (drawn: Filled, lines: PrintJob.Lines)] = [:], spare: [Filled] = []
  private var shown = (layer: -1, deep: -1), building = false
  private let nozzle = Entity(), tip = ModelEntity(mesh: .generateBox(size: 1), materials: [SimpleMaterial()])
  private var paint: (parts: [RealityKit.Material], lines: RealityKit.Material, floor: RealityKit.Material)?
  private var box: BoundingBox { BoundingBox(min: low, max: high) }

  /// real: millimetres printed for each one in the file. minutes: how long it takes a printer; 0 when that isn't known.
  /// from: where to start, 0 to 1.
  init(_ parts: [(entity: ModelEntity, raw: LowLevelMesh)], low: SIMD3<Float>, high: SIMD3<Float>, real: Float, minutes: Float, from: Double? = nil) {
    (self.low, self.high) = (low, high)
    model = parts.map { ($0.entity, $0.raw, Array($0.raw.parts)) }
    playing = !UIAccessibility.isReduceMotionEnabled
    let all = parts.map { _, raw in
      var points: [Float] = [], corners: [UInt32] = []
      raw.withUnsafeBytes(bufferIndex: 0) { points = Array($0.bindMemory(to: Float.self).prefix(raw.descriptor.vertexCapacity * 6)) }
      raw.withUnsafeIndices { corners = Array($0.bindMemory(to: UInt32.self).prefix(raw.descriptor.indexCapacity)) }
      return (vertices: points, corners: corners)
    }
    resize(real, minutes)
    if from == nil, playing { deal() }
    if let from { at = Double(layers) * from; playing = false } else if !playing { at = Double(layers / 2) }
    makeNozzle()
    body.addChild(floor.entity)
    body.addChild(tip)
    tip.isEnabled = false
    bar.play.addAction(UIAction { [weak self] _ in self?.press() }, for: .touchUpInside)
    bar.speed.addAction(UIAction { [weak self] _ in self?.change() }, for: .touchUpInside)
    slider.onMove = { [weak self] to, _ in self?.go(to: to) }
    bar.say("Getting ready…", nil)
    making = Task { [weak self] in
      let made = await Task.detached(priority: .userInitiated) { PrintJob(all) }.value
      guard let self, !Task.isCancelled else { return }
      guard let made else { self.bar.say("This one won’t show", "Something’s up with its file"); self.playing = false; return }
      for (n, p) in self.model.enumerated() {
        if let order = made.order(n) { p.raw.replaceUnsafeMutableIndices { $0.copyMemory(from: UnsafeRawBufferPointer(start: order, count: all[n].corners.count * 4)) } }
        let cut = Filled()
        self.cuts.append(cut)
        self.body.addChild(cut.entity)
      }
      self.job = made
      self.measure()
      self.colour()
      self.ask()
      self.onWake()
    }
  }

  func stop() {
    clear()
    stopped = true
    making?.cancel()
    body.removeFromParent()
    bar.removeFromSuperview()
    slider.removeFromSuperview()
    whole()
  }

  /// All of the model again.
  private func whole() {
    building = false
    body.isEnabled = false
    for p in model { p.raw.parts.replaceAll(p.full); p.entity.isEnabled = true }
  }

  /// A size picked while it's going: the same way up it, in that size's layers.
  func resize(_ real: Float, _ minutes: Float) {
    self.minutes = minutes
    guard real > 0, real != self.real || work.isEmpty else { return }
    let share = at / Double(layers)
    self.real = real
    // our printers' everyday settings: 0.2 mm layers, lines 0.42 mm wide
    layers = max(1, Int((Float(high.y - low.y) * real / 0.2).rounded()))
    tall = (high.y - low.y) / Float(layers)
    wide = 0.42 / real
    at = share * Double(layers)
    nozzle.scale = SIMD3(repeating: 1000 / real)
    shown = (-1, -1)
    for (_, l) in older { l.drawn.draw(0); spare.append(l.drawn) }
    older = [:]
    measure()
    ask()
  }

  private func measure() {
    guard let job else { return }
    work = job.work(wide, 200)
    // half by how long it takes and half by how high it is, or a tower on a big base would be all base
    pace = work.enumerated().map { ($1 + Float($0 + 1) / 200) / 2 }
    time = Self.read(pace, Float(at) / Float(layers))
  }

  /// A list of 200 steps from 0 to 1, read at t; and the other way about.
  private static func read(_ list: [Float], _ t: Float) -> Float {
    let x = min(max(t, 0), 1) * Float(list.count), i = min(Int(x), list.count - 1)
    guard i >= 0 else { return t }
    let a = i > 0 ? list[i - 1] : 0
    return a + (list[i] - a) * min(x - Float(i), 1)
  }
  private static func find(_ list: [Float], _ v: Float) -> Float {
    guard let i = list.firstIndex(where: { $0 >= v }) else { return 1 }
    let a = i > 0 ? list[i - 1] : 0
    return (Float(i) + (list[i] > a ? (v - a) / (list[i] - a) : 0)) / Float(list.count)
  }

  func colour(_ parts: [RealityKit.Material], lines: RealityKit.Material, floor: RealityKit.Material) {
    paint = (parts, lines, floor)
    colour()
  }
  private func colour() {
    guard let paint else { return }
    for (c, m) in zip(cuts, paint.parts) { c.materials = [m] }
    for l in older.values { l.drawn.materials = [paint.lines] }
    spare.forEach { $0.materials = [paint.lines] }
    floor.materials = [paint.floor]
    tip.model?.materials = [paint.parts.first ?? paint.lines]
  }

  /// In brass, as big as a real one beside what it's printing, in metres.
  private func makeNozzle() {
    var brass = PhysicallyBasedMaterial()
    brass.baseColor = .init(tint: UIColor(hex: "#c9a24a"))
    brass.metallic = 0.85
    brass.roughness = 0.3
    var dark = PhysicallyBasedMaterial()
    dark.baseColor = .init(tint: UIColor(hex: "#26282c"))
    dark.roughness = 0.7
    let point = ModelEntity(mesh: .generateCone(height: 0.0045, radius: 0.0032), materials: [brass])
    point.orientation = simd_quatf(angle: .pi, axis: [1, 0, 0])
    point.position.y = 0.00225
    let nut = ModelEntity(mesh: .generateCylinder(height: 0.003, radius: 0.0038), materials: [brass])
    nut.position.y = 0.006
    let hot = ModelEntity(mesh: .generateCylinder(height: 0.009, radius: 0.0055), materials: [dark])
    hot.position.y = 0.012
    for e in [point, nut, hot] { nozzle.addChild(e) }
    nozzle.isEnabled = false
    body.addChild(nozzle)
  }

  // MARK: when it goes wrong

  /// Now and then a print fails, as they do: it topples over, or comes out as spaghetti. We just send it again, and that one works.
  enum Fail { case topples, spaghetti }
  var failing: Bool { since != nil }
  /// a test can ask for one
  static var next: Fail?
  private static var failed = false
  private var trip: (at: Double, how: Fail?)?, since: Float?, mess = Entity(), strands = Filled(), corners = 0, home: Transform?, falls = SIMD3<Float>(-1, 0, 0)
  /// the way it should fall over, in the file's own directions: across the screen, where you can see it
  var fall: () -> SIMD3<Float> = { [-1, 0, 0] }

  /// A new print: will this one fail? One in six does, never two in a row, and none at all if you've asked for less movement.
  private func deal() {
    trip = nil
    if let how = Self.next { trip = (0.45, how); Self.next = nil }
    else if !Self.failed, !UIAccessibility.isReduceMotionEnabled, Int.random(in: 0..<6) == 0 { trip = (.random(in: 0.3...0.7), nil) }
    Self.failed = false
  }

  private func trips() {
    guard let how = trip?.how ?? Optional(Bool.random() ? .topples : .spaghetti), let parent = body.parent else { return }
    trip = nil
    Self.failed = true
    since = 0
    let up = Float(at) * tall, wide = max(high.x - low.x, high.z - low.z), topples = how == .topples && up > wide * 1.1
    home = topples ? parent.transform : nil
    let way = fall()
    falls = simd_length(SIMD2(way.x, way.z)) > 0.01 ? simd_normalize([way.x, 0, way.z]) : [-1, 0, 0]
    // the nozzle stays where it is, still printing
    mess.transform = parent.transform
    parent.parent?.addChild(mess)
    mess.addChild(nozzle)
    mess.addChild(strands.entity)
    if let paint { strands.materials = [paint.parts.first ?? paint.lines] }
    tangle(from: nozzle.position, drop: topples ? min(up * 0.5, 60 / real) : 0)
    bar.fails(true)
    bar.say("Oh no, it’s failed!", "Don’t worry, we’ll just send it again")
    UINotificationFeedbackGenerator().notificationOccurred(.warning)
    UIAccessibility.post(notification: .announcement, argument: "Oh no, it’s failed! Don’t worry, we’ll just send it again.")
  }

  /// How far round the walls of the layer it's on, 0 to 1.
  private func wall(_ share: Float) -> SIMD2<Float>? {
    guard let l = older[shown.layer]?.lines.raw, let path = l.path, l.walls > 0 else { return nil }
    let s = share.truncatingRemainder(dividingBy: 1) * path[(l.walls - 1) * 6 + 5]
    var a = 0, b = l.walls - 1
    while a < b { let m = (a + b + 1) / 2; if path[m * 6 + 4] <= s { a = m } else { b = m - 1 } }
    let from = SIMD2(path[a * 6], path[a * 6 + 1]), to = SIMD2(path[a * 6 + 2], path[a * 6 + 3]), long = path[a * 6 + 5] - path[a * 6 + 4]
    return from + (to - from) * min(max((s - path[a * 6 + 4]) / max(long, 1e-6), 0), 1)
  }
  /// where the nozzle is, that long into it going wrong
  private static let lap: Float = 0.45, spill: Float = 4

  /// Loose plastic, in curls: hanging from the nozzle, or thrown wherever it goes. Thicker than real, or you'd not see it.
  private func tangle(from p: SIMD3<Float>, drop: Float) {
    let heap = drop == 0, count = heap ? 2200 : 900, thick = max(1.2 / real, (high.y - low.y) / 220), curl = thick * (heap ? 7 : 5)
    var v: [Float] = [], ix: [UInt32] = [], at = p, angle = Float.random(in: 0...6), middle = SIMD2(p.x, p.z), bend = Float(0.5)
    for n in 0..<count {
      let t = Float(n) / Float(count)
      if n % 24 == 0 { bend = .random(in: 0.25...0.7) * (Bool.random() ? 1 : -1) }
      angle += bend
      middle += SIMD2(.random(in: -1...1), .random(in: -1...1)) * thick * 1.6
      if heap, let on = wall(t * Self.spill * Self.lap) { middle += (on - middle) * 0.25 }   // after the nozzle, never quite where it is
      var y = p.y + Float.random(in: 0...1) * thick
      if heap { let up: Float = 9 * (0.35 + t * 0.65); y += abs(sin(t * 70)) * thick * up } else { y -= drop * t }
      let to = SIMD3(middle.x + cos(angle) * curl, y, middle.y + sin(angle) * curl), along = simd_normalize(to - at)
      let side = simd_normalize(simd_cross(along, abs(along.y) > 0.9 ? [1, 0, 0] : [0, 1, 0])), top = simd_cross(side, along)
      for (a, b) in [(side, top), (top, -side), (-side, -top), (-top, side)] {
        let first = UInt32(v.count / 6)
        for (end, s) in [(at, Float(1)), (to, 1), (to, -1), (at, -1)] {
          let q = end + (a + b * s) * thick / 2
          v += [q.x, q.y, q.z, a.x, a.y, a.z]
        }
        ix += [first, first + 1, first + 2, first, first + 2, first + 3, first, first + 2, first + 1, first, first + 3, first + 2]
      }
      at = to
    }
    corners = ix.count
    let reach = SIMD3<Float>(repeating: max(high.x - low.x, high.y - low.y, high.z - low.z))
    strands.fill(v, v.count / 6, ix, ix.count, BoundingBox(min: low - reach, max: high + reach))
    strands.draw(0)
  }

  /// Another moment of it going wrong; then it's all cleared off and sent again.
  private func fails(_ t: Float) {
    since = t
    guard t < 5 else { clear(); (at, time) = (0, 0); say(); ask(); return }
    strands.draw(min(Int(t / Self.spill * Float(corners / 48)), corners / 48) * 48)
    if let home, let parent = body.parent {
      // over the edge of its foot, faster as it goes, with a bounce at the end
      let c = (low + high) / 2, half = (high - low) / 2, foot = SIMD3(c.x, low.y, c.z) + falls * (abs(falls.x) * half.x + abs(falls.z) * half.z)
      let go = min(max(t - 0.35, 0) / 1.1, 1), rest = max(t - 1.45, 0)
      let lean = go < 1 ? go * go * .pi / 2 : .pi / 2 - abs(sin(rest * 9)) * 0.07 * exp(-rest * 4)
      let turn = float4x4(simd_quatf(angle: lean, axis: simd_cross([0, 1, 0], falls)))
      var to = matrix_identity_float4x4, back = to
      to.columns.3 = [foot.x, foot.y, foot.z, 1]
      back.columns.3 = [-foot.x, -foot.y, -foot.z, 1]
      parent.transform = Transform(matrix: home.matrix * to * turn * back)
    } else if let on = wall(min(t, Self.spill) * Self.lap) {   // it hasn't noticed
      nozzle.position = [on.x, low.y + Float(shown.layer) * tall + max(1.2 / real, (high.y - low.y) / 220) * 8, on.y]
    }
  }

  /// Everything back as it was.
  func clear() {
    guard since != nil else { return }
    since = nil
    if let home { body.parent?.transform = home }
    home = nil
    body.addChild(nozzle)
    mess.removeFromParent()
    bar.fails(false)
  }

  // MARK: the buttons

  func press() {
    if since != nil { clear(); (at, time) = (0, 0); playing = true; say(); ask(); onWake(); return }   // no need to wait: send it now
    if at >= Double(layers) || at == 0 { deal() }
    if at >= Double(layers) { (at, time) = (0, 0) ; playing = true } else { playing.toggle() }
    say()
    ask()
    onWake()
  }

  func change() {
    clear()
    close.toggle()
    if at >= Double(layers) { at = Double(layers) * 0.3 }
    at = at.rounded(.down)
    if !close { time = Self.read(pace, Float(at) / Float(layers)) }
    playing = true
    say()
    ask()
    onClose(close)
    onWake()
  }

  func go(to share: Float) {
    clear()
    trip = nil
    playing = false
    at = (Double(share) * Double(layers)).rounded(.down)
    time = Self.read(pace, share)
    say()
    ask()
    place()
    if close { onClose(true) }
  }

  /// "Layer 812 of 2,208", for the bar and for VoiceOver.
  var words: String { "Layer \(min(Int(at) + 1, layers).formatted()) of \(layers.formatted())" }
  private func say() {
    let share = Self.read(work.isEmpty ? [1] : work, Float(at) / Float(layers))
    func hours(_ m: Float) -> String { let n = Int(m.rounded()); return n >= 60 ? "\(n / 60)h \(n % 60)m" : "\(n)m" }
    bar.say(words, minutes > 0 ? "\(hours(minutes * share)) of \(hours(minutes))" : nil)
    bar.set(playing: playing, done: at >= Double(layers), close: close)
    if !slider.isTracking { slider.at = Float(at) / Float(layers) }
  }

  // MARK: going up

  /// Another moment of it. False when nothing's moving.
  func step(_ dt: Float) -> Bool {
    guard job != nil else { return false }   // it wakes the clock when it's ready
    guard playing else { return false }
    if let since { fails(since + dt); return true }
    turn += dt
    if close {
      let k = Int(at) + 1
      if shown.layer == k, let l = older[k]?.lines.raw {   // or it's still being worked out
        // as fast as the printer goes, but nobody waits a minute for a layer
        let takes = min(max(Double(l.length * real) / 250, 2.5), 15), next = at + Double(dt) / takes
        at = min(next, Double(k))
      }
    } else {
      time += dt / 34
      at = Double(Self.find(pace, time)) * Double(layers)
      if let trip, at >= trip.at * Double(layers), shown.layer > 0 { trips(); return true }
    }
    if at >= Double(layers) { at = Double(layers); playing = false }
    say()
    ask()
    place()
    return true
  }

  /// Works out what's wanted now, one at a time; whatever's wanted by the time it's done comes next.
  private func ask() {
    if at >= Double(layers) { if building { whole() }; return }
    let k = Int(at) + 1, deep = close ? 3 : 0
    guard let job, !busy, shown != (k, deep) else { return }
    busy = true
    let first = max(k - deep, 1), want = (first...k).filter { older[$0] == nil }, under = low.y + Float(first - 1) * tall, (l, t, w) = (low.y, tall, wide)
    let start = CACurrentMediaTime()
    Task { [weak self] in
      let f = await Task.detached(priority: .userInitiated) { job.frame(under, want, l, t, w) }.value
      guard let self else { return }
      self.busy = false
      guard !self.stopped else { return }
      guard t == self.tall else { self.ask(); return }   // another size since
      self.show(f, first, k)
      self.shown = (k, deep)
      self.made = (self.made.layers + 1, self.made.seconds + CACurrentMediaTime() - start)
      self.place()
      self.ask()
    }
  }

  private func show(_ f: PrintJob.Frame, _ first: Int, _ k: Int) {
    for ((p, cut), new) in zip(zip(model, cuts), f.shell) {
      p.entity.isEnabled = new.whole > 0
      if new.whole > 0, let one = p.full.first { p.raw.parts.replaceAll([.init(indexOffset: 0, indexCount: new.whole, topology: .triangle, materialIndex: one.materialIndex, bounds: one.bounds)]) }
      cut.fill(new.cut.raw.vertices, new.cut.raw.vertexCount, new.cut.raw.indices, new.cut.raw.indexCount, box)
    }
    floor.fill(f.floor.raw.vertices, f.floor.raw.vertexCount, f.floor.raw.indices, f.floor.raw.indexCount, box)
    for (n, l) in older where n < first || n > k { l.drawn.draw(0); spare.append(l.drawn); older[n] = nil }
    for (n, l) in f.lines {
      let d = spare.popLast() ?? { let d = Filled(coloured: true); if let paint { d.materials = [paint.lines] }; body.addChild(d.entity); return d }()
      d.fill(l.raw.vertices, l.raw.vertexCount, l.raw.indices, l.raw.indexCount, box)
      older[n] = (d, l)
    }
    for (n, l) in older where n < k { l.drawn.draw(l.lines.raw.indexCount) }
    (building, body.isEnabled) = (true, true)
  }

  /// The nozzle, and the line it's half way along.
  private func place() {
    tip.isEnabled = false
    guard building, let l = older[shown.layer]?.lines.raw, let path = l.path, l.lines > 0 else { nozzle.isEnabled = false; return }
    func value(_ line: Int, _ n: Int) -> Float { path[line * 6 + n] }
    // the whole print: round the walls about once a second. Line by line: as far as it's got
    let end = close ? l.length : value(max(l.walls, 1) - 1, 5), s = close ? Float(min(max(at - Double(shown.layer - 1), 0), 1)) * l.length : (turn * 0.8).truncatingRemainder(dividingBy: 1) * end
    var a = 0, b = l.lines - 1
    while a < b { let m = (a + b + 1) / 2; if value(m, 4) <= s { a = m } else { b = m - 1 } }
    let from = SIMD2(value(a, 0), value(a, 1)), to = SIMD2(value(a, 2), value(a, 3)), start = value(a, 4), stop = value(a, 5)
    var p = to
    if s < stop { p = from + (to - from) * max(s - start, 0) / max(stop - start, 1e-6) }
    else if a + 1 < l.lines {   // on its way to the next one
      let next = SIMD2(value(a + 1, 0), value(a + 1, 1))
      p = to + (next - to) * min((s - stop) / max(value(a + 1, 4) - stop, 1e-6), 1)
    }
    let y = low.y + Float(shown.layer) * tall
    nozzle.isEnabled = true
    nozzle.position = [p.x, y, p.y]
    guard close, let d = older[shown.layer]?.drawn else { return }
    d.draw((s < stop ? a : a + 1) * 18)
    let long = simd_length(p - from)
    if s < stop, long > wide * 0.1 {
      let mid = (p + from) / 2
      tip.isEnabled = true
      tip.position = [mid.x, y - tall / 2, mid.y]
      tip.scale = [long, tall * 0.98, wide * 0.95]
      tip.orientation = simd_quatf(angle: -atan2(p.y - from.y, p.x - from.x), axis: [0, 1, 0])
    }
  }

  /// The middle of the layer it's on, and how far it goes from there, in the file's millimetres.
  var layer: (middle: SIMD3<Float>, reach: Float) {
    let y = low.y + Float(at) * tall, c = (low + high) / 2
    guard let l = older[shown.layer]?.lines.raw, let path = l.path, l.lines > 0 else { return ([c.x, y, c.z], simd_length(high - low) / 4) }
    var a = SIMD2<Float>(repeating: .infinity), b = -a
    for n in 0..<l.lines { let p = SIMD2(path[n * 6], path[n * 6 + 1]); a = simd_min(a, p); b = simd_max(b, p) }
    return ([(a.x + b.x) / 2, y, (a.y + b.y) / 2], max(simd_length(b - a) / 2, 8 / real))
  }
}

/// Play, how far it's got, and how close to look.
final class PrintBar: UIView {
  let play = UIButton(type: .system), speed = UIButton(type: .system), stop = UIButton(type: .system)
  private let words = UILabel(), more = UILabel(), glass = UIVisualEffectView()

  override init(frame: CGRect) {
    super.init(frame: frame)
    overrideUserInterfaceStyle = .dark
    // dark enough to read over a pale desk
    if #available(iOS 26, *) {
      let dark = UIGlassEffect()
      dark.tintColor = UIColor.black.withAlphaComponent(0.55)
      glass.effect = dark
    } else {
      glass.effect = UIBlurEffect(style: .systemThinMaterialDark)
      glass.contentView.backgroundColor = UIColor.black.withAlphaComponent(0.3)
    }
    glass.layer.cornerRadius = 26
    glass.layer.cornerCurve = .continuous
    glass.clipsToBounds = true
    addSubview(glass)
    words.font = .monospacedDigitSystemFont(ofSize: 15, weight: .semibold)
    more.font = .monospacedDigitSystemFont(ofSize: 12, weight: .regular)
    more.textColor = UIColor.white.withAlphaComponent(0.75)
    words.textColor = .white
    for l in [words, more] { l.textAlignment = .center; glass.contentView.addSubview(l) }
    play.tintColor = .white
    speed.tintColor = .white
    speed.titleLabel?.font = .systemFont(ofSize: 14, weight: .semibold)
    speed.backgroundColor = UIColor.white.withAlphaComponent(0.16)
    speed.layer.cornerRadius = 17
    stop.tintColor = UIColor.white.withAlphaComponent(0.85)
    stop.setImage(UIImage(systemName: "xmark", withConfiguration: UIImage.SymbolConfiguration(pointSize: 15, weight: .semibold)), for: .normal)
    stop.accessibilityLabel = "Stop watching it print"
    for b in [play, speed, stop] { glass.contentView.addSubview(b) }
    set(playing: true, done: false, close: false)
  }
  required init?(coder: NSCoder) { fatalError() }

  func say(_ first: String, _ second: String?) {
    guard words.text != first || more.text != second else { return }
    (words.text, more.text) = (first, second)
    more.isHidden = second == nil
    setNeedsLayout()
  }

  private var was = ""
  /// Room for the bad news.
  func fails(_ on: Bool) {
    speed.isHidden = on
    was = ""
    play.setImage(UIImage(systemName: on ? "arrow.counterclockwise" : "pause.fill", withConfiguration: UIImage.SymbolConfiguration(pointSize: 19, weight: .semibold)), for: .normal)
    setNeedsLayout()
  }

  func set(playing: Bool, done: Bool, close: Bool) {
    let now = "\(playing)\(done)\(close)"
    guard now != was else { return }
    was = now
    play.setImage(UIImage(systemName: done ? "arrow.counterclockwise" : playing ? "pause.fill" : "play.fill", withConfiguration: UIImage.SymbolConfiguration(pointSize: 19, weight: .semibold)), for: .normal)
    speed.setTitle(close ? "Whole Print" : "Line by Line", for: .normal)
  }

  override func sizeThatFits(_ size: CGSize) -> CGSize { CGSize(width: min(364, size.width), height: 52) }
  override func layoutSubviews() {
    super.layoutSubviews()
    glass.frame = bounds
    play.frame = CGRect(x: 4, y: 0, width: 48, height: bounds.height)
    let wide: CGFloat = 100
    stop.frame = CGRect(x: bounds.width - 46, y: 0, width: 44, height: bounds.height)
    speed.frame = CGRect(x: stop.frame.minX - wide - 2, y: (bounds.height - 34) / 2, width: wide, height: 34)
    let room = CGRect(x: play.frame.maxX, y: 0, width: (speed.isHidden ? stop.frame.minX - 4 : speed.frame.minX - 4) - play.frame.maxX, height: bounds.height)
    words.adjustsFontSizeToFitWidth = true
    more.adjustsFontSizeToFitWidth = true
    words.frame = CGRect(x: room.minX, y: more.isHidden ? 0 : 7, width: room.width, height: more.isHidden ? room.height : 20)
    more.frame = CGRect(x: room.minX, y: 27, width: room.width, height: 16)
  }
}
