package uk.co.drakey.stage

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import com.google.android.filament.EntityManager
import com.google.android.filament.IndexBuffer
import com.google.android.filament.LightManager
import com.google.android.filament.Material
import com.google.android.filament.MaterialInstance
import com.google.android.filament.Scene
import com.google.android.filament.Texture
import com.google.android.filament.VertexBuffer
import com.google.android.filament.android.TextureHelper
import org.json.JSONArray
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** A room or an everyday object, from ios/Places/<name>.room (made by scripts/places from the website's own). Metres, y up. */
internal class PlaceKit(studio: Studio, file: File) {
  class Spot(val x: Float, val y: Float, val z: Float, val w: Float, val d: Float)
  class Hang(val x: Float, val y: Float, val z: Float, val min: Float, val top: Float)
  class Stuff(val color: String, val rough: Float, val metal: Float, val glow: String?, val glowBy: Float, val clear: Float, val map: Int, val unlit: Boolean, val both: Boolean)
  class Mesh(val name: String, val unit: Int, val stuff: Int, val points: Int, val box: Box3, val data: ByteBuffer, val corners: ByteBuffer)
  class Lamp(val at: V3, val color: String, val power: Float, val reach: Float)
  /** what's in the file, before the graphics chip has it */
  class File(val meshes: List<Mesh>, val stuff: List<Stuff>, val pictures: List<Bitmap>, val units: List<List<Box3>>, val lamps: List<Lamp>, val surface: Spot?, val floor: Spot?, val wallZ: Float,
             val hang: Hang?, val treeHang: Spot?, val treeTop: Spot?, val onFloor: Boolean, val turn: Float, val box: Box3)

  class Part(val name: String, val unit: Int, val points: VertexBuffer, val corners: IndexBuffer, val box: Box3, val stuff: MaterialInstance, val solid: Boolean)
  var users = 0
  val surface = file.surface
  val floor = file.floor
  val wallZ = file.wallZ
  val hang = file.hang
  val treeHang = file.treeHang
  val treeTop = file.treeTop
  val onFloor = file.onFloor
  val turn = file.turn
  val box = file.box
  val units = file.units
  val lamps = file.lamps
  private val textures = file.pictures.map { b ->
    val levels = 32 - Integer.numberOfLeadingZeros(maxOf(b.width, b.height))
    Texture.Builder().width(b.width).height(b.height).levels(levels).sampler(Texture.Sampler.SAMPLER_2D).format(Texture.InternalFormat.SRGB8_A8)
      .usage(Texture.Usage.DEFAULT or Texture.Usage.GEN_MIPMAPPABLE).build(studio.engine).also { TextureHelper.setBitmap(studio.engine, it, 0, b); it.generateMipmaps(studio.engine) }
  }
  private val stuff = file.stuff.map { s ->
    val c = colour(s.color)
    studio.material(if (s.unlit) "flat" else if (s.clear < 1) "clear" else "solid").createInstance().apply {
      setParameter("tint", c[0], c[1], c[2], s.clear)
      setParameter("map", if (s.map < 0) studio.white else textures[s.map], pictures)
      if (!s.unlit) {
        val g = s.glow?.let(::colour) ?: FloatArray(3)
        setParameter("glow", g[0] * s.glowBy, g[1] * s.glowBy, g[2] * s.glowBy)
        setParameter("finish", s.rough, s.metal)
        if (s.both) isDoubleSided = true
      }
      if (s.both) cullingMode = Material.CullingMode.NONE
    }
  }
  val parts = file.meshes.map { m ->
    val points = VertexBuffer.Builder().vertexCount(m.points).bufferCount(1)
      .attribute(VertexBuffer.VertexAttribute.POSITION, 0, VertexBuffer.AttributeType.FLOAT3, 0, 28)
      .attribute(VertexBuffer.VertexAttribute.TANGENTS, 0, VertexBuffer.AttributeType.SHORT4, 12, 28).normalized(VertexBuffer.VertexAttribute.TANGENTS)
      .attribute(VertexBuffer.VertexAttribute.UV0, 0, VertexBuffer.AttributeType.FLOAT2, 20, 28).build(studio.engine)
    points.setBufferAt(studio.engine, 0, m.data.order(ByteOrder.nativeOrder()), 0, 0, studio.main) { Native.free(m.data) }
    val corners = IndexBuffer.Builder().indexCount(m.corners.capacity() / 4).bufferType(IndexBuffer.Builder.IndexType.UINT).build(studio.engine)
    corners.setBuffer(studio.engine, m.corners)
    val s = file.stuff[m.stuff]
    Part(m.name, m.unit, points, corners, m.box, stuff[m.stuff], !s.unlit && s.clear == 1f)
  }

  fun drop(studio: Studio) {
    parts.forEach { studio.engine.destroyVertexBuffer(it.points); studio.engine.destroyIndexBuffer(it.corners) }
    stuff.forEach(studio.engine::destroyMaterialInstance)
    textures.forEach(studio.engine::destroyTexture)
  }

  companion object {
    fun read(app: Context, id: String, turn: Float): File {
      val b = app.assets.open("$id.room").use { it.readBytes() }
      val length = ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN).getInt(4)
      val j = JSONObject(String(b, 8, length))
      val base = 8 + length
      fun JSONObject.f(k: String, or: Float = 0f) = if (isNull(k)) or else getDouble(k).toFloat()
      fun spot(o: JSONObject?) = o?.let { Spot(it.f("x"), it.f("y"), it.f("z"), it.f("w", 1f), it.f("d", 0.4f)) }
      fun JSONArray.v(at: Int = 0) = V3(getDouble(at).toFloat(), getDouble(at + 1).toFloat(), getDouble(at + 2).toFloat())
      val box = floatArrayOf(Float.MAX_VALUE, Float.MAX_VALUE, Float.MAX_VALUE, -Float.MAX_VALUE, -Float.MAX_VALUE, -Float.MAX_VALUE)
      val pictures = j.getJSONArray("images").objects().map { BitmapFactory.decodeByteArray(b, base + it.getInt("at"), it.getInt("size")) ?: throw ModelError("failed") }
      val meshes = j.getJSONArray("meshes").objects().map { m ->
        val n = m.getInt("ni") * 4
        Mesh(m.getString("name"), m.getInt("unit"), m.getInt("material"), m.getInt("nv"), Box3(m.getJSONArray("low").v(), m.getJSONArray("high").v()),
          Native.room(b, base + m.getInt("verts"), m.getInt("nv"), turn, box) ?: throw ModelError("failed"),
          Studio.direct(n).put(b, base + m.getInt("index"), n).rewind() as ByteBuffer)
      }
      val stuff = j.getJSONArray("materials").objects().map {
        Stuff(it.getString("color"), it.f("rough"), it.f("metal"), if (it.isNull("glow")) null else it.getString("glow"), it.f("glowBy"), it.f("clear", 1f), it.getInt("map"), it.getBoolean("unlit"), it.getBoolean("both"))
      }
      val units = j.getJSONArray("units").let { u -> (0 until u.length()).map { i -> u.getJSONArray(i).let { a -> (0 until a.length()).map { k -> a.getJSONArray(k).let { x -> Box3(x.v(), x.v(3)) } } } } }
      val tree = j.optJSONObject("tree")
      return File(meshes, stuff, pictures, units, j.getJSONArray("lights").objects().map { Lamp(it.getJSONArray("at").v(), it.getString("color"), it.f("power"), it.f("reach")) },
        spot(j.optJSONObject("surface")), spot(j.optJSONObject("floor")), j.f("wallZ", -1e9f), j.optJSONObject("hang")?.let { Hang(it.f("x"), it.f("y"), it.f("z"), it.f("min"), it.f("top")) },
        spot(tree?.optJSONObject("hang")), spot(tree?.optJSONObject("top")), j.optBoolean("onFloor"), turn, Box3(V3(box[0], box[1], box[2]), V3(box[3], box[4], box[5])))
    }
  }
}

/** One of those, put out on a page. */
internal class Place(private val studio: Studio, val id: String, val kit: PlaceKit, private val scene: Scene) {
  /** Furniture that hides together when it's between you and the model. */
  class Unit(val parts: List<Int>, val boxes: List<Box3>) { var shown = true }
  // nothing's behind the studio's paper for it to shade, and it'd stripe itself
  private val all = kit.parts.map { it to studio.draw(it.points, it.corners, it.box, it.stuff, it.solid && (id != "studio" || it.name.isNotEmpty())) }
  private val named = all.filter { it.first.name.isNotEmpty() }.groupBy({ it.first.name }, { it.second })
  private val hidden = mutableSetOf<String>()
  val units = kit.units.mapIndexed { i, boxes -> Unit(all.filter { it.first.name.isEmpty() && it.first.unit == i }.map { it.second }, boxes) }
  private val lamps = kit.lamps.map { l ->
    val e = EntityManager.get().create()
    val c = colour(l.color)
    LightManager.Builder(LightManager.Type.POINT).position(l.at.x, l.at.y, l.at.z).color(c[0], c[1], c[2]).intensity(l.power * 2500 * StageLook.PLAIN).falloff(l.reach).build(studio.engine, e)
    e
  }
  /** The pictures on its wall, each with its frame. */
  class Art(var box: Box3, val parts: MutableList<Int>) { var shown = true }
  val art = mutableListOf<Art>()
  var at = V3.ZERO
    set(v) { field = v; val m = placed(v, kit.turn, 1f, V3.ZERO); all.forEach { studio.put(it.second, m) } }
  val box get() = Box3(at + kit.box.low, at + kit.box.high)
  var shown = true
    private set

  init {
    at = V3.ZERO
    all.forEach { scene.addEntity(it.second) }
    lamps.forEach(scene::addEntity)
    group("board", false)
    group("thread", false)
    for ((p, e) in all) if (p.name == "hide") {
      val b = p.box
      val same = art.find { b.low.x < it.box.high.x && b.high.x > it.box.low.x && b.low.y < it.box.high.y && b.high.y > it.box.low.y }
      if (same != null) { same.box = same.box + b; same.parts += e } else art += Art(b, mutableListOf(e))
    }
  }

  fun group(name: String, on: Boolean) {
    if (on == name !in hidden) return
    if (on) hidden -= name else hidden += name
    named[name]?.forEach { studio.show(it, on) }
  }
  fun unit(u: Unit, on: Boolean) { if (u.shown != on) { u.shown = on; u.parts.forEach { studio.show(it, on) } } }
  fun art(a: Art, on: Boolean) { if (a.shown != on) { a.shown = on; a.parts.forEach { studio.show(it, on) } } }
  fun show(on: Boolean) { if (shown != on) { shown = on; all.forEach { studio.show(it.second, on) } } }

  fun drop() {
    all.forEach { scene.remove(it.second); studio.drop(it.second) }
    lamps.forEach { scene.remove(it); studio.drop(it) }
    studio.leave(kit)
  }
}
