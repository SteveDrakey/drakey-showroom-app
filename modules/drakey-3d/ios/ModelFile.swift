import CryptoKit
import Foundation
import Security
import simd

/// One colour's worth of a model, in file millimetres, Y up.
struct Part: @unchecked Sendable {
  let slot: Int
  /// which piece of a kit it belongs to
  let piece: Int?
  let mesh: MeshData
}

/// Owns the memory DrakeyMesh.cpp hands back.
final class MeshData: @unchecked Sendable {
  var raw: dk_mesh
  let low: SIMD3<Float>, high: SIMD3<Float>
  init(_ raw: dk_mesh) {
    self.raw = raw
    var lo = SIMD3<Float>(repeating: .infinity), hi = -lo
    for i in 0..<raw.vertexCount {
      let p = SIMD3(raw.vertices[i * 6], raw.vertices[i * 6 + 1], raw.vertices[i * 6 + 2])
      lo = simd_min(lo, p)
      hi = simd_max(hi, p)
    }
    low = lo
    high = hi
  }
  deinit { dk_free(&raw) }
}

struct ModelFile: Sendable {
  let parts: [Part]
  let low: SIMD3<Float>, high: SIMD3<Float>
}

enum ModelError: Error { case missing, offline, damaged }

/// Fetches a model from the website and unpacks it. The file is kept, as it came, in the caches folder.
enum ModelLoader {
  static func load(url: URL, slug: String, crease: Float) async throws -> ModelFile {
    let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("models", isDirectory: true)
    let kept = folder.appendingPathComponent(url.lastPathComponent)
    if let data = try? Data(contentsOf: kept), let open = try? await unlock(data, from: url), let model = try? unpack(open, slug: slug, crease: crease) { return model }

    let data: Data, response: URLResponse
    do { (data, response) = try await URLSession.shared.data(from: url) } catch {
      if Task.isCancelled { throw CancellationError() }
      throw ModelError.offline
    }
    guard let status = (response as? HTTPURLResponse)?.statusCode, status == 200 else { throw ModelError.missing }
    let model = try unpack(try await unlock(data, from: url), slug: slug, crease: crease)
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    try? data.write(to: kept, options: .atomic)
    return model
  }

  /// The site locks its model files (its api/_lock.js) and gives out one file's key at a time. The key is kept in the
  /// phone's keychain, so a model that's been opened still opens with no signal.
  private static func unlock(_ data: Data, from url: URL) async throws -> Data {
    guard data.starts(with: Array("DRK2".utf8)) else { return data }
    let file = String(url.path.dropFirst())
    guard let box = try? AES.GCM.SealedBox(combined: Data(data.dropFirst(4))) else { throw ModelError.damaged }
    if let key = keptKey(file), let plain = try? AES.GCM.open(box, using: SymmetricKey(data: key)) { return plain }

    guard let ask = URL(string: "/api/keys", relativeTo: url) else { throw ModelError.missing }
    var request = URLRequest(url: ask)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.setValue(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0.0", forHTTPHeaderField: "X-Drakey-App")
    request.httpBody = try JSONEncoder().encode(["file": file])
    let answer: Data, response: URLResponse
    do { (answer, response) = try await URLSession.shared.data(for: request) } catch {
      if Task.isCancelled { throw CancellationError() }
      throw ModelError.offline
    }
    guard (response as? HTTPURLResponse)?.statusCode == 200, let words = try? JSONDecoder().decode([String: String].self, from: answer),
          let key = words["key"].flatMap({ Data(base64Encoded: $0) }) else { throw ModelError.missing }
    guard let plain = try? AES.GCM.open(box, using: SymmetricKey(data: key)) else { throw ModelError.damaged }
    keep(key, file)
    return plain
  }

  private static func item(_ file: String) -> [CFString: Any] {
    [kSecClass: kSecClassGenericPassword, kSecAttrService: "uk.co.drakey.models", kSecAttrAccount: file]
  }
  private static func keptKey(_ file: String) -> Data? {
    var found: CFTypeRef?
    let ask = item(file).merging([kSecReturnData: true, kSecMatchLimit: kSecMatchLimitOne]) { $1 }
    return SecItemCopyMatching(ask as CFDictionary, &found) == errSecSuccess ? found as? Data : nil
  }
  private static func keep(_ key: Data, _ file: String) {
    SecItemDelete(item(file) as CFDictionary)
    SecItemAdd(item(file).merging([kSecValueData: key, kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]) { $1 } as CFDictionary, nil)
  }

  private struct GLTF: Decodable {
    struct Scene: Decodable { let nodes: [Int]? }
    struct Node: Decodable { let name: String?; let mesh: Int?; let children: [Int]?; let translation, rotation, scale, matrix: [Float]? }
    struct Mesh: Decodable { let primitives: [Primitive] }
    struct Primitive: Decodable { let attributes: [String: Int]; let indices: Int? }
    struct Accessor: Decodable { let bufferView: Int?; let byteOffset: Int?; let componentType: Int; let count: Int }
    struct View: Decodable { let extensions: Extensions? }
    struct Extensions: Decodable { let EXT_meshopt_compression: Packed? }
    struct Packed: Decodable { let byteOffset: Int?; let byteLength, byteStride, count: Int; let mode: String; let filter: String? }
    let scene: Int?, scenes: [Scene]?, nodes: [Node], meshes: [Mesh], accessors: [Accessor], bufferViews: [View]
  }

  /// What a change added and took away: triangles in file millimetres, nine numbers each.
  static func change(url: URL, slug: String) async throws -> (added: [Float], removed: [Float]) {
    let (data, response) = try await URLSession.shared.data(from: url)
    guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw ModelError.missing }
    let bytes = clear(try await unlock(data, from: url), slug)
    return try bytes.withUnsafeBytes { raw in
      guard raw.count >= 8 else { throw ModelError.damaged }
      let added = Int(raw.loadUnaligned(as: UInt32.self)) * 9, removed = Int(raw.loadUnaligned(fromByteOffset: 4, as: UInt32.self)) * 9
      guard added + removed <= (raw.count - 8) / 4 else { throw ModelError.damaged }
      let all = (0..<added + removed).map { raw.loadUnaligned(fromByteOffset: 8 + $0 * 4, as: Float.self) }
      return (Array(all[..<added]), Array(all[added...]))
    }
  }

  /// The site serves its files scrambled with the model's name.
  private static func clear(_ scrambled: Data, _ slug: String) -> [UInt8] {
    let key = Array(SHA256.hash(data: Data(slug.utf8)))
    var bytes = [UInt8](scrambled)
    bytes.withUnsafeMutableBufferPointer { b in
      for i in 0..<b.count { b[i] ^= key[i & 31] ^ UInt8(truncatingIfNeeded: i &* 131) }
    }
    return bytes
  }

  static func unpack(_ scrambled: Data, slug: String, crease: Float) throws -> ModelFile {
    let bytes = clear(scrambled, slug)
    func u32(_ at: Int) -> Int { (0..<4).reduce(0) { $0 | Int(bytes[at + $1]) << (8 * $1) } }
    guard bytes.count > 28, u32(0) == 0x4654_6C67 else { throw ModelError.damaged }
    let jsonEnd = 20 + u32(12)
    guard jsonEnd + 8 <= bytes.count else { throw ModelError.damaged }
    let gltf = try JSONDecoder().decode(GLTF.self, from: Data(bytes[20..<jsonEnd]))
    let bin = jsonEnd + 8

    func packed(_ accessor: Int, limit: Int) throws -> (GLTF.Accessor, GLTF.Packed) {
      guard gltf.accessors.indices.contains(accessor) else { throw ModelError.damaged }
      let a = gltf.accessors[accessor]
      guard let v = a.bufferView, gltf.bufferViews.indices.contains(v), let p = gltf.bufferViews[v].extensions?.EXT_meshopt_compression,
            p.filter == nil || p.filter == "NONE", p.byteStride > 0, p.count > 0, p.count < limit, a.count > 0, (a.byteOffset ?? 0) >= 0,
            (p.byteOffset ?? 0) >= 0, p.byteLength > 0, bin + (p.byteOffset ?? 0) + p.byteLength <= bytes.count,
            (a.byteOffset ?? 0) / p.byteStride + a.count <= p.count else { throw ModelError.damaged }
      return (a, p)
    }
    var vertexViews: [Int: [UInt8]] = [:], indexViews: [Int: [UInt32]] = [:]

    func positions(_ accessor: Int) throws -> [Float] {
      let (a, p) = try packed(accessor, limit: 20_000_000)
      let view = a.bufferView!
      if vertexViews[view] == nil {
        var out = [UInt8](repeating: 0, count: p.count * p.byteStride)
        let failed = bytes.withUnsafeBufferPointer { dk_vertices(&out, p.count, p.byteStride, $0.baseAddress! + bin + (p.byteOffset ?? 0), p.byteLength) }
        guard failed == 0 else { throw ModelError.damaged }
        vertexViews[view] = out
      }
      let wide = a.componentType == 5126
      guard wide || a.componentType == 5123 || a.componentType == 5122 else { throw ModelError.damaged }
      let start = a.byteOffset ?? 0, within = start % p.byteStride
      guard within + (wide ? 12 : 6) <= p.byteStride else { throw ModelError.damaged }
      return vertexViews[view]!.withUnsafeBytes { raw in
        [Float](unsafeUninitializedCapacity: a.count * 3) { out, n in
          for i in 0..<a.count {
            for c in 0..<3 {
              let at = start + i * p.byteStride
              out[i * 3 + c] = wide ? raw.loadUnaligned(fromByteOffset: at + c * 4, as: Float.self)
                : a.componentType == 5123 ? Float(raw.loadUnaligned(fromByteOffset: at + c * 2, as: UInt16.self))
                : Float(raw.loadUnaligned(fromByteOffset: at + c * 2, as: Int16.self))
            }
          }
          n = a.count * 3
        }
      }
    }

    func triangles(_ accessor: Int) throws -> ArraySlice<UInt32> {
      let (a, p) = try packed(accessor, limit: 60_000_000)
      let view = a.bufferView!
      if indexViews[view] == nil {
        var out = [UInt32](repeating: 0, count: p.count)
        let failed = bytes.withUnsafeBufferPointer { dk_triangles(&out, p.count, $0.baseAddress! + bin + (p.byteOffset ?? 0), p.byteLength) }
        guard failed == 0 else { throw ModelError.damaged }
        indexViews[view] = out
      }
      let first = (a.byteOffset ?? 0) / p.byteStride
      return indexViews[view]![first..<first + a.count]
    }

    var parts: [Part] = []
    /// "slot2-part1" is colour 2 of piece 1
    func number(_ word: String, _ name: String?) -> Int? {
      guard let name, let r = name.range(of: word + #"\d+"#, options: .regularExpression) else { return nil }
      return Int(name[r].dropFirst(word.count))
    }
    func visit(_ index: Int, _ parent: simd_float4x4, _ parentName: String?, _ depth: Int) throws {
      guard gltf.nodes.indices.contains(index), depth < 16 else { throw ModelError.damaged }
      let node = gltf.nodes[index]
      let world = parent * matrix(node)
      if let m = node.mesh {
        guard gltf.meshes.indices.contains(m) else { throw ModelError.damaged }
        let piece = number("part", node.name) ?? number("part", parentName)
        let slot = number("slot", node.name) ?? number("slot", parentName) ?? (parts.map(\.slot).max() ?? -1) + 1
        for primitive in gltf.meshes[m].primitives {
          try Task.checkCancellation()
          guard let position = primitive.attributes["POSITION"], let indices = primitive.indices else { continue }
          var xyz = try positions(position)
          for i in stride(from: 0, to: xyz.count, by: 3) {
            let p = world * SIMD4(xyz[i], xyz[i + 1], xyz[i + 2], 1)
            xyz[i] = p.x; xyz[i + 1] = p.y; xyz[i + 2] = p.z
          }
          var mesh = dk_mesh()
          let tris = try triangles(indices)
          let failed = tris.withUnsafeBufferPointer { dk_crease(xyz, xyz.count / 3, $0.baseAddress!, $0.count, crease, &mesh) }
          if failed == 3 { continue }   // nothing with any area in it
          guard failed == 0 else { throw ModelError.damaged }
          parts.append(Part(slot: slot, piece: piece, mesh: MeshData(mesh)))
        }
      }
      for child in node.children ?? [] { try visit(child, world, node.name, depth + 1) }
    }
    let roots: [Int]
    if let scenes = gltf.scenes, let nodes = scenes.indices.contains(gltf.scene ?? 0) ? scenes[gltf.scene ?? 0].nodes : nil { roots = nodes } else {
      let children = Set(gltf.nodes.flatMap { $0.children ?? [] })
      roots = gltf.nodes.indices.filter { !children.contains($0) }
    }
    for root in roots { try visit(root, matrix_identity_float4x4, nil, 0) }
    guard let first = parts.first else { throw ModelError.damaged }
    return ModelFile(parts: parts, low: parts.reduce(first.mesh.low) { simd_min($0, $1.mesh.low) }, high: parts.reduce(first.mesh.high) { simd_max($0, $1.mesh.high) })
  }

  private static func matrix(_ n: GLTF.Node) -> simd_float4x4 {
    if let m = n.matrix, m.count == 16 {
      return simd_float4x4(SIMD4(m[0], m[1], m[2], m[3]), SIMD4(m[4], m[5], m[6], m[7]), SIMD4(m[8], m[9], m[10], m[11]), SIMD4(m[12], m[13], m[14], m[15]))
    }
    var out = matrix_identity_float4x4
    if let r = n.rotation, r.count == 4 { out = simd_float4x4(simd_quatf(ix: r[0], iy: r[1], iz: r[2], r: r[3])) }
    if let s = n.scale, s.count == 3 { out = out * simd_float4x4(diagonal: SIMD4(s[0], s[1], s[2], 1)) }
    if let t = n.translation, t.count == 3 { out.columns.3 = SIMD4(t[0], t[1], t[2], 1) }
    return out
  }
}
