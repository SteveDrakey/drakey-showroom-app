package uk.co.drakey.stage

import android.app.ActivityManager
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.res.Configuration
import android.os.Handler
import android.os.Looper
import com.google.android.filament.Box
import com.google.android.filament.ColorGrading
import com.google.android.filament.Engine
import com.google.android.filament.EntityManager
import com.google.android.filament.Filament
import com.google.android.filament.IndexBuffer
import com.google.android.filament.IndirectLight
import com.google.android.filament.Material
import com.google.android.filament.MaterialInstance
import com.google.android.filament.RenderableManager
import com.google.android.filament.Renderer
import com.google.android.filament.Texture
import com.google.android.filament.TextureSampler
import com.google.android.filament.ToneMapper
import com.google.android.filament.VertexBuffer
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.Executors
import java.util.concurrent.Future
import kotlin.math.pow

/** How bright each light is, in the iPhone's own numbers (ios/StageView.swift, StageLook). */
class StageLook(val sun: Float = 2400f, val sky: Float = 0.4f, val fill: Float = 350f, val spot: Float = 18000f, val lamp: Float = 30000f) {
  companion object {
    @JvmStatic var now = StageLook()
    /** for a test to write down */
    @JvmStatic var note: ((String) -> Unit)? = null
    /** RealityKit counts light in lumens and this counts it plain: this many to one */
    const val PLAIN = 1 / 683f
    /** for a test: "linear" shows the light as it is, `exposure` darkens it so nothing's too bright to measure, and `without` leaves things out ("shadows", "smooth"), or keeps a slow phone from leaving any out itself ("pace") */
    @JvmStatic var tone = ""
    @JvmStatic var exposure = 1f
    @JvmStatic var without: Set<String> = emptySet()
  }
}

/** A model as it's drawn. The same one does for every page that shows it. */
internal class Built(val parts: List<Part>, val cost: Long) {
  class Part(val shape: Shape, val points: VertexBuffer, val corners: IndexBuffer)
  val box = parts.map { it.shape.box }.reduce { a, b -> a + b }
  var users = 0
  /** the graphics chip is still taking its corners */
  var taking = 0
  var gone = false
}

/** The one 3D engine, for every page: making another costs memory a cheap phone hasn't got. Everything here is for the main thread, except what `work` runs. */
internal class Studio private constructor(val app: Context) : ComponentCallbacks2 {
  val engine: Engine = Engine.Builder().backend(Engine.Backend.OPENGL).build()
  val renderer: Renderer = engine.createRenderer()
  val main = Handler(Looper.getMainLooper())
  private val workers = Executors.newFixedThreadPool(2)
  private val materials = mutableMapOf<String, Material>()
  private val loader = ModelLoader(app)
  val tones: ColorGrading = tone(engine)
  /** what this phone can take (Guard.kt) */
  val shadows = Guard.level(app) < Guard.NO_SHADOWS && "shadows" !in StageLook.without
  /** How much a slow phone leaves out: 1, the smoothest edges (cheaper ones instead); 2, one pixel in two as well. It finds out as it goes, from how long the pictures take. */
  var pace = 0
    private set
  /** never mind how slow, for a photograph: adb shell setprop log.tag.Drakey3D VERBOSE */
  private val best = "pace" in StageLook.without || android.util.Log.isLoggable("Drakey3D", android.util.Log.VERBOSE)
  private val took = ArrayDeque<Float>()
  /** ms between one picture and the next, when they're wanted as fast as they'll come */
  fun drew(ms: Float) {
    if (pace == 2 || best) return
    took += ms
    if (took.size > 12) took.removeFirst()
    // two in a row: the first after a change can be slow on any phone, while it gets ready
    if (!(took.size > 1 && took.takeLast(2).all { it > 250 }) && !(took.size == 12 && took.average() > 45)) return
    pace++
    StageLook.note?.invoke("slow here (${took.joinToString { it.toInt().toString() }} ms): step $pace")
    took.clear()
  }
  private val softbox: Texture = sky()
  /** nothing on it: for what has no picture */
  val white: Texture = Texture.Builder().width(1).height(1).levels(1).sampler(Texture.Sampler.SAMPLER_2D).format(Texture.InternalFormat.RGBA8).build(engine).also {
    it.setImage(engine, 0, Texture.PixelBufferDescriptor(direct(4).put(ByteArray(4) { -1 }).rewind() as ByteBuffer, Texture.Format.RGBA, Texture.Type.UBYTE))
  }
  private val models = LinkedHashMap<String, Built>(16, 0.75f, true)
  private val kits = LinkedHashMap<String, PlaceKit>(16, 0.75f, true)
  /** pages with 3D in them that are under other pages, oldest first */
  private val under = mutableListOf<StageView>()
  private val small = (app.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).isLowRamDevice
  /** how many of a model's edges it draws at most */
  val edges = if (small) 80_000L else 220_000L
  /** how much is kept of models nobody's looking at */
  private val room: Long = (app.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).let { if (small) 24L else (it.memoryClass / 3L).coerceIn(32, 128) } * 1_000_000

  init { app.registerComponentCallbacks(this) }

  fun material(name: String): Material = materials.getOrPut(name) {
    val b = app.assets.open("drakey3d/$name.filamat").use { it.readBytes() }
    Material.Builder().payload(direct(b.size).put(b).rewind(), b.size).build(engine)
  }

  /** The soft light of a pale room (materials/softbox.py), and with it the second light the iPhone has, from the front right: Filament has only the one sun. */
  fun soft(strength: Float, fill: Float): IndirectLight {
    val d = V3(3f, 2f, 4f).unit
    val c = colour("#dfe8ff")
    val all = FloatArray(27)
    val side = floatArrayOf(0.25f, 0.5f * d.y, 0.5f * d.z, 0.5f * d.x, 0.9375f * d.x * d.y, 0.9375f * d.y * d.z, 0.078125f * (3 * d.z * d.z - 1), 0.9375f * d.z * d.x, 0.234375f * (d.x * d.x - d.y * d.y))
    for (i in 0 until 9) for (k in 0..2) all[i * 3 + k] = SKY[i] + side[i] * c[k] * fill / Math.PI.toFloat() / strength
    return IndirectLight.Builder().reflections(softbox).irradiance(3, all).intensity(strength).build(engine)
  }

  private fun sky(): Texture {
    val grey = app.assets.open("drakey3d/softbox.sky").use { it.readBytes() }
    val t = Texture.Builder().width(64).height(64).levels(5).sampler(Texture.Sampler.SAMPLER_CUBEMAP).format(Texture.InternalFormat.SRGB8_A8).build(engine)
    var at = 0
    for (level in 0..4) {
      val size = 64 shr level
      val b = direct(size * size * 6 * 4)
      repeat(size * size * 6) { val g = grey[at++]; b.put(g).put(g).put(g).put(-1) }
      b.rewind()
      t.setImage(engine, level, 0, 0, 0, size, size, 6, Texture.PixelBufferDescriptor(b, Texture.Format.RGBA, Texture.Type.UBYTE))
    }
    return t
  }

  /** Runs `job` off the main thread and `then` back on it, unless it's been cancelled in between. */
  fun <T> work(job: () -> T, lost: (T) -> Unit, then: (Result<T>) -> Unit): Future<*> {
    lateinit var f: Future<*>
    val go = java.util.concurrent.CountDownLatch(1)
    f = workers.submit {
      go.await()
      val r = runCatching(job)
      main.post { if (f.isCancelled) r.getOrNull()?.let(lost) else then(r) }
    }
    go.countDown()
    return f
  }

  /** `then` gets the model, or what went wrong. Say `leave` when you've finished with it. Null: it was here already. */
  fun model(url: String, slug: String, crease: Float, then: (Result<Built>) -> Unit): Future<*>? {
    models[url]?.let { it.users++; then(Result.success(it)); return null }
    return work({ loader.load(url, slug, crease).map { it to (Native.vertices(it.raw) ?: throw ModelError("failed")) } },
      { all -> all.forEach { (s, v) -> Native.free(v); Native.drop(s.raw) } }) { r ->
      then(r.map { all ->
        models[url]?.also { all.forEach { (s, v) -> Native.free(v); Native.drop(s.raw) } } ?: build(all).also { models[url] = it }
      }.onSuccess { it.users++ })
      trim()
    }
  }

  private fun build(all: List<Pair<Shape, ByteBuffer>>): Built {
    lateinit var built: Built
    val parts = all.map { (s, v) ->
      val points = VertexBuffer.Builder().vertexCount(s.points).bufferCount(1)
        .attribute(VertexBuffer.VertexAttribute.POSITION, 0, VertexBuffer.AttributeType.FLOAT3, 0, 20)
        .attribute(VertexBuffer.VertexAttribute.TANGENTS, 0, VertexBuffer.AttributeType.SHORT4, 12, 20).normalized(VertexBuffer.VertexAttribute.TANGENTS)
        .build(engine)
      points.setBufferAt(engine, 0, v.order(ByteOrder.nativeOrder()), 0, 0, main) { Native.free(v) }
      Built.Part(s, points, IndexBuffer.Builder().indexCount(s.corners).bufferType(IndexBuffer.Builder.IndexType.UINT).build(engine))
    }
    built = Built(parts, all.sumOf { (s, _) -> s.points * 44L + s.corners * 8L })
    for (p in parts) {
      built.taking++
      p.corners.setBuffer(engine, Native.corners(p.shape.raw)!!.order(ByteOrder.nativeOrder()), 0, 0, main) { if (--built.taking == 0 && built.gone) drop(built) }
    }
    return built
  }

  /** the changes to a design aren't kept: they're looked at once in a while */
  fun change(url: String, slug: String, out: Float, then: (List<Pair<ByteBuffer, FloatArray>?>) -> Unit) =
    work({ loader.change(url, slug, out) }, { all -> all.forEach { it?.first?.let(Native::free) } }) { r -> r.getOrNull()?.let(then) }

  fun leave(b: Built) { b.users--; trim() }

  /** Lets go of models nobody's looking at, the longest ago first, until what's kept is small enough. */
  private fun trim(most: Long = room) {
    var left = models.values.sumOf { it.cost }
    val all = models.entries.iterator()
    while (left > most && all.hasNext()) {
      val b = all.next().value
      if (b.users > 0) continue
      all.remove()
      left -= b.cost
      b.parts.forEach { engine.destroyVertexBuffer(it.points); engine.destroyIndexBuffer(it.corners) }
      b.gone = true
      if (b.taking == 0) drop(b)
    }
  }
  private fun drop(b: Built) = b.parts.forEach { Native.drop(it.shape.raw) }

  /** A room or an object: the same one does for every page. */
  fun place(id: String, turn: Float, then: (PlaceKit) -> Unit): Future<*>? {
    kits[id]?.let { it.users++; then(it); return null }
    return work({ PlaceKit.read(app, id, turn) }, { it.meshes.forEach { m -> Native.free(m.data) } }) { r ->
      val file = r.getOrNull() ?: return@work
      val old = kits[id]
      if (old != null) file.meshes.forEach { Native.free(it.data) }
      then((old ?: PlaceKit(this, file).also { kits[id] = it }).also { it.users++ })
      trimKits(4)
    }
  }
  fun leave(k: PlaceKit) { k.users--; trimKits(4) }
  private fun trimKits(most: Int) {
    val all = kits.entries.iterator()
    var left = kits.values.count { it.users == 0 }
    while (left > most && all.hasNext()) { val k = all.next().value; if (k.users == 0) { all.remove(); k.drop(this); left-- } }
  }

  /** Something to draw: these points, in that stuff. */
  fun draw(points: VertexBuffer, corners: IndexBuffer, box: Box3, stuff: MaterialInstance, shadow: Boolean = true): Int {
    val e = EntityManager.get().create()
    val m = box.middle
    val h = box.size * 0.5f
    RenderableManager.Builder(1).boundingBox(Box(m.x, m.y, m.z, h.x, h.y, h.z)).geometry(0, RenderableManager.PrimitiveType.TRIANGLES, points, corners)
      .material(0, stuff).castShadows(shadow).receiveShadows(true).build(engine, e)
    engine.transformManager.apply { if (!hasComponent(e)) create(e) }
    return e
  }
  fun put(entity: Int, at: FloatArray) = engine.transformManager.run { setTransform(getInstance(entity), at) }
  fun show(entity: Int, on: Boolean) = engine.renderableManager.run { setLayerMask(getInstance(entity), 0xff, if (on) 1 else 0) }
  fun drop(entity: Int) { engine.destroyEntity(entity); EntityManager.get().destroy(entity) }

  /** Another page is over this one. It keeps its place, but only the last few keep their models. */
  fun under(v: StageView) { under.remove(v); under += v; while (under.size > 3) under.removeAt(0).sleep() }
  fun over(v: StageView) { under.remove(v) }

  override fun onTrimMemory(level: Int) {
    if (level < ComponentCallbacks2.TRIM_MEMORY_BACKGROUND && level != ComponentCallbacks2.TRIM_MEMORY_RUNNING_CRITICAL) return
    under.toList().forEach { it.sleep() }
    under.clear()
    trim(0)
    trimKits(0)
    renderer.skipFrame(0, Renderer.SkipFrameHint.RECLAIM_MEMORY)
    engine.flush()
  }
  @Deprecated("for older phones") override fun onLowMemory() = onTrimMemory(ComponentCallbacks2.TRIM_MEMORY_COMPLETE)
  override fun onConfigurationChanged(c: Configuration) {}

  /** what's held, in a line, for a test to write down */
  val held get() = "${models.size} models (${models.values.sumOf { it.cost } / 1_000_000} MB, ${models.values.sumOf { it.users }} in use), ${kits.size} places (${kits.values.sumOf { it.users }} in use), ${under.size} pages under, ${engine.renderableManager.componentCount} things"

  companion object {
    private val SKY = floatArrayOf(0.5735f, 0.0305f, -0.0093f, 0.0301f, 0.0189f, -0.0057f, 0.0150f, -0.0145f, 0.0661f)
    private var one: Studio? = null
    private var failed = false

    /** Null when this phone can't. */
    fun get(context: Context): Studio? {
      one?.let { return it }
      if (failed) return null
      return try {
        Filament.init()
        StageLook.note?.invoke("made the 3D engine")
        Studio(context.applicationContext).also { one = it }
      } catch (e: Throwable) {
        android.util.Log.w("Drakey3D", "no 3D on this phone", e)
        failed = true
        null
      }
    }

    fun direct(size: Int): ByteBuffer = ByteBuffer.allocateDirect(size).order(ByteOrder.nativeOrder())

    /**
     * How RealityKit turns light into a picture, red, green and blue each on its own. It isn't written down anywhere: this is what fits the same rooms photographed
     * on both, by day and in the dark, to about 3 in 255.
     */
    private fun shown(light: Float) = ((light * (2.413f * light + 0.0214f)) / (light * (1.0096f * light + 2.581f) + 0.14f)).coerceIn(0f, 1f)

    /** the light that comes out as a colour: for a background, which goes the same way as everything else */
    fun lightFor(hex: String) = colour(hex).map { want ->
      var low = 0f
      var high = 4f
      repeat(24) { val m = (low + high) / 2; if (shown(m) < want) low = m else high = m }
      high
    }.toFloatArray()

    private const val IN = 0.4667f
    private const val OUT = 1.0778f
    /** Filament has no curve of that shape. It gets one that can be undone, for all the light there is, and a table that undoes it and does the right one. */
    private fun tone(engine: Engine): ColorGrading {
      if (StageLook.tone == "linear") return ColorGrading.Builder().toneMapper(ToneMapper.Linear()).build(engine)
      val n = 33
      val line = FloatArray(n) { val y = light(it / (n - 1f)); screen(shown(if (y >= OUT) 1e6f else y * IN / (OUT - y))) }
      val table = direct(n * n * n * 12)
      for (b in 0 until n) for (g in 0 until n) for (r in 0 until n) table.putFloat(line[r]).putFloat(line[g]).putFloat(line[b])
      table.rewind()
      @Suppress("DEPRECATION")   // it's what keeps the three colours apart: otherwise they're mixed into a wider set of colours first
      return ColorGrading.Builder().quality(ColorGrading.QualityLevel.HIGH).toneMapping(ColorGrading.ToneMapping.FILMIC).toneMapper(ToneMapper.Generic(1f, 0.18f, 0.3f, 6f)).customLut(table, n).build(engine)
    }
  }
}

/** "#rrggbb" as light: red, green, blue */
internal fun colour(hex: String): FloatArray {
  val n = hex.removePrefix("#").toIntOrNull(16) ?: 0xD1D3D5
  return FloatArray(3) { light((n shr (16 - 8 * it) and 255) / 255f) }
}
/** from how a screen counts it to how much light it is, and back */
internal fun light(s: Float) = if (s <= 0.04045f) s / 12.92f else ((s + 0.055f) / 1.055f).pow(2.4f)
internal fun screen(l: Float) = if (l <= 0.0031308f) l * 12.92f else 1.055f * l.pow(1 / 2.4f) - 0.055f
/** part of the way from one colour to another, as they look on a screen */
internal fun mixed(hex: String, other: String, k: Float): String {
  val a = hex.removePrefix("#").toIntOrNull(16) ?: 0xD1D3D5
  val b = other.removePrefix("#").toInt(16)
  return "#%06x".format((0..2).fold(0) { all, i -> val s = 16 - 8 * i; val x = a shr s and 255; val y = b shr s and 255; all or (Math.round(x + (y - x) * k) shl s) })
}
internal val pictures = TextureSampler(TextureSampler.MinFilter.LINEAR_MIPMAP_LINEAR, TextureSampler.MagFilter.LINEAR, TextureSampler.WrapMode.REPEAT).apply { anisotropy = 8f }
