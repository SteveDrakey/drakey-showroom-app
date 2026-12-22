import Metal
import RealityKit
import UIKit

/// A room or an everyday object, from Places/*.room (made by scripts/places from the website's own). Metres, Y up.
@MainActor final class Place {
  struct Spot: Decodable { let x: Float; let y: Float?; let z: Float; let w, d: Float?; let round: Bool? }
  struct Hang: Decodable { let x, y, z, min, top: Float; let floor: Spot? }
  struct Tree: Decodable { let hang, top: Spot }
  private struct Info: Decodable {
    struct Material: Decodable { let color: String; let rough, metal, glowBy, clear: Float; let map: Int; let glow: String?; let unlit, both: Bool }
    struct Image: Decodable { let at, size: Int }
    struct Mesh: Decodable { let name: String; let unit, material, verts, nv, index, ni: Int; let low, high: [Float] }
    struct Light: Decodable { let at: [Float]; let color: String; let power, reach: Float }
    let surface, floor: Spot?
    let wallZ: Float?
    let hang: Hang?
    let tree: Tree?
    let onFloor: Bool?
    let materials: [Material]; let images: [Image]; let meshes: [Mesh]; let units: [[[Float]]]; let lights: [Light]
  }

  /// Furniture that hides together when it's between you and the model.
  struct Unit { let entity: Entity; let boxes: [(low: SIMD3<Float>, high: SIMD3<Float>)] }

  let root = Entity()
  private(set) var units: [Unit] = []
  private(set) var named: [String: Entity] = [:]
  private(set) var lamps: [Entity] = []
  let surface, floor: Spot?
  let wallZ: Float?
  let hang: Hang?
  let tree: Tree?
  let onFloor: Bool
  private(set) var low = SIMD3<Float>(repeating: .infinity), high = SIMD3<Float>(repeating: -.infinity)

  init(_ id: String, turn: Float = 0) async throws {
    guard let url = Self.file(id) else { throw ModelError.missing }
    let data = try Data(contentsOf: url)
    let length = Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: 4, as: UInt32.self) })
    let info = try JSONDecoder().decode(Info.self, from: data.subdata(in: 8..<8 + length)), base = 8 + length
    surface = info.surface; floor = info.floor; wallZ = info.wallZ; hang = info.hang; tree = info.tree; onFloor = info.onFloor ?? false

    var pictures: [TextureResource] = []
    for i in info.images {
      guard let picture = UIImage(data: data.subdata(in: base + i.at..<base + i.at + i.size))?.cgImage else { throw ModelError.damaged }
      pictures.append(try await TextureResource(image: picture, options: .init(semantic: .color, mipmapsMode: .allocateAndGenerateAll)))
    }
    let materials = info.materials.map { Self.material($0, pictures) }
    let holders = info.units.map { _ in Entity() }
    holders.forEach { root.addChild($0) }
    let spin = simd_quatf(angle: turn, axis: [0, 1, 0])
    for m in info.meshes {
      var d = LowLevelMesh.Descriptor()
      d.vertexCapacity = m.nv
      d.indexCapacity = m.ni
      d.indexType = .uint32
      d.vertexAttributes = [.init(semantic: .position, format: .float3, offset: 0), .init(semantic: .normal, format: .float3, offset: 12), .init(semantic: .uv0, format: .float2, offset: 24)]
      d.vertexLayouts = [.init(bufferIndex: 0, bufferStride: 32)]
      let mesh = try LowLevelMesh(descriptor: d)
      data.withUnsafeBytes { file in
        let verts = UnsafeRawBufferPointer(rebasing: file[base + m.verts..<base + m.verts + m.nv * 32])
        mesh.withUnsafeMutableBytes(bufferIndex: 0) { $0.copyMemory(from: verts) }
        mesh.withUnsafeMutableIndices { $0.copyMemory(from: UnsafeRawBufferPointer(rebasing: file[base + m.index..<base + m.index + m.ni * 4])) }
        for i in 0..<m.nv {   // the exact box it fills once turned
          let p = spin.act(SIMD3(verts.loadUnaligned(fromByteOffset: i * 32, as: Float.self), verts.loadUnaligned(fromByteOffset: i * 32 + 4, as: Float.self), verts.loadUnaligned(fromByteOffset: i * 32 + 8, as: Float.self)))
          low = simd_min(low, p)
          high = simd_max(high, p)
        }
      }
      mesh.parts.replaceAll([.init(indexOffset: 0, indexCount: m.ni, topology: .triangle, materialIndex: 0,
                                   bounds: BoundingBox(min: SIMD3(m.low), max: SIMD3(m.high)))])
      let entity = ModelEntity(mesh: try await MeshResource(from: mesh), materials: [materials[m.material]])
      if m.name.isEmpty { (m.unit < 0 ? root : holders[m.unit]).addChild(entity) } else {
        let group = named[m.name] ?? Entity()
        if named[m.name] == nil { named[m.name] = group; root.addChild(group) }
        group.addChild(entity)
      }
    }
    named["board"]?.isEnabled = false
    named["thread"]?.isEnabled = false
    units = zip(holders, info.units).map { Unit(entity: $0, boxes: $1.map { (SIMD3($0[0], $0[1], $0[2]), SIMD3($0[3], $0[4], $0[5])) }) }
    for l in info.lights {
      let lamp = PointLight()
      lamp.light = PointLightComponent(color: UIColor(hex: l.color), intensity: l.power * 2500, attenuationRadius: l.reach)
      lamp.position = SIMD3(l.at)
      root.addChild(lamp)
      lamps.append(lamp)
    }
    root.orientation = spin
  }

  private static func file(_ id: String) -> URL? {
    let mine = Bundle(for: StageView.self)
    let places = mine.url(forResource: "Drakey3DPlaces", withExtension: "bundle") ?? Bundle.main.url(forResource: "Drakey3DPlaces", withExtension: "bundle")
    return places.flatMap(Bundle.init(url:))?.url(forResource: id, withExtension: "room") ?? mine.url(forResource: id, withExtension: "room")
  }

  private static func material(_ m: Info.Material, _ pictures: [TextureResource]) -> RealityKit.Material {
    let sampler = MTLSamplerDescriptor()
    sampler.sAddressMode = .repeat
    sampler.tAddressMode = .repeat
    sampler.minFilter = .linear
    sampler.magFilter = .linear
    sampler.mipFilter = .linear
    sampler.maxAnisotropy = 8
    let picture = m.map < 0 ? nil : MaterialParameters.Texture(pictures[m.map], sampler: .init(sampler)), tint = UIColor(hex: m.color)
    if m.unlit {
      var u = UnlitMaterial()
      u.color = .init(tint: tint, texture: picture)
      if m.both { u.faceCulling = .none }
      return u
    }
    var p = PhysicallyBasedMaterial()
    p.baseColor = .init(tint: tint, texture: picture)
    p.roughness = .init(floatLiteral: m.rough)
    p.metallic = .init(floatLiteral: m.metal)
    if let glow = m.glow {
      p.emissiveColor = .init(color: UIColor(hex: glow))
      p.emissiveIntensity = m.glowBy
    }
    if m.both { p.faceCulling = .none }
    if m.clear < 1 { p.blending = .transparent(opacity: .init(floatLiteral: m.clear)) }
    return p
  }
}

extension UIColor {
  convenience init(hex: String) {
    let n = Int(hex.hasPrefix("#") ? String(hex.dropFirst()) : hex, radix: 16) ?? 0xD1D3D5
    self.init(red: CGFloat(n >> 16 & 255) / 255, green: CGFloat(n >> 8 & 255) / 255, blue: CGFloat(n & 255) / 255, alpha: 1)
  }

  func mixed(with other: UIColor, _ k: CGFloat) -> UIColor {
    var a = (r: CGFloat(0), g: CGFloat(0), b: CGFloat(0)), b = a, x: CGFloat = 0
    getRed(&a.r, green: &a.g, blue: &a.b, alpha: &x)
    other.getRed(&b.r, green: &b.g, blue: &b.b, alpha: &x)
    return UIColor(red: a.r + (b.r - a.r) * k, green: a.g + (b.g - a.g) * k, blue: a.b + (b.b - a.b) * k, alpha: 1)
  }
}
