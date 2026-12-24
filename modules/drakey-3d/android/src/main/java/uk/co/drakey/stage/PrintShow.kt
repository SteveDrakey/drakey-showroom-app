package uk.co.drakey.stage

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.opengl.Matrix
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import com.google.android.filament.IndexBuffer
import com.google.android.filament.MaterialInstance
import com.google.android.filament.RenderableManager
import com.google.android.filament.Scene
import com.google.android.filament.Texture
import com.google.android.filament.TextureSampler
import com.google.android.filament.VertexBuffer
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.random.Random

/** One moment of a print, worked out off the main thread (Native.print...): what's solid so far, and the lines of the layers on top of that. */
private class Frame(val shell: List<Pair<Int, Array<ByteBuffer>?>>, val floor: Array<ByteBuffer>?, val lines: List<Pair<Int, Lines?>>) {
  /** ms the processor spent on it, and not on anything else that was going on */
  var took = 0L
  fun free() {
    shell.forEach { it.second?.forEach(Native::free) }
    floor?.forEach(Native::free)
    lines.forEach { it.second?.run { points.let(Native::free); corners.let(Native::free) } }
  }
}
/** The lines of a layer. path, six numbers a line: from x z, to x z, how far the nozzle's gone when it starts and when it ends. The first `walls` of them are walls. */
private class Lines(val points: ByteBuffer, val corners: ByteBuffer, val path: FloatArray, val walls: Int, val long: Float) {
  val count = path.size / 6
}

/** A mesh that's filled in again and again. where: which part it is comes with every point, as a place on a picture. */
private class Filled(private val studio: Studio, private val scene: Scene, private val stuff: MaterialInstance, private val box: Box3, private val where: Boolean = false) {
  private val wide = if (where) 28 else 20
  private var points: VertexBuffer? = null
  private var corners: IndexBuffer? = null
  private var entity = 0
  private var room = 0 to 0
  /** how many corners it has now */
  var full = 0
    private set
  var at: FloatArray? = null
    set(v) { field = v; if (entity != 0 && v != null) studio.put(entity, v) }

  /** The two pieces of memory are its own from here on. made: the corners were made here, so they go by themselves. */
  fun fill(p: ByteBuffer, c: ByteBuffer, made: Boolean = false) {
    val nv = p.capacity() / wide
    val ni = c.capacity() / 4
    if (points == null || nv > room.first || ni > room.second) {
      val old = points to corners
      room = max(nv * 3 / 2, 2048) to max(ni * 3 / 2, 6144)
      val kind = VertexBuffer.VertexAttribute.TANGENTS
      points = VertexBuffer.Builder().vertexCount(room.first).bufferCount(1).attribute(VertexBuffer.VertexAttribute.POSITION, 0, VertexBuffer.AttributeType.FLOAT3, 0, wide)
        .attribute(kind, 0, VertexBuffer.AttributeType.SHORT4, 12, wide).normalized(kind)
        .apply { if (where) attribute(VertexBuffer.VertexAttribute.UV0, 0, VertexBuffer.AttributeType.FLOAT2, 20, wide) }.build(studio.engine)
      corners = IndexBuffer.Builder().indexCount(room.second).bufferType(IndexBuffer.Builder.IndexType.UINT).build(studio.engine)
      if (entity == 0) { entity = studio.draw(points!!, corners!!, box, stuff); scene.addEntity(entity); at?.let { studio.put(entity, it) } }
      else draw(1)   // off the old ones, before they go
      old.first?.let(studio.engine::destroyVertexBuffer)
      old.second?.let(studio.engine::destroyIndexBuffer)
    }
    points!!.setBufferAt(studio.engine, 0, p.order(ByteOrder.nativeOrder()), 0, 0, studio.main) { Native.free(p) }
    corners!!.setBuffer(studio.engine, c.order(ByteOrder.nativeOrder()), 0, 0, studio.main) { if (!made) Native.free(c) }
    full = ni
    draw(ni)
  }
  fun fill(all: Array<ByteBuffer>?) = if (all == null) draw(0) else fill(all[0], all[1])

  /** Only the first n corners of it. */
  fun draw(n: Int) {
    if (entity == 0) return
    studio.show(entity, n > 0)
    if (n > 0) studio.engine.renderableManager.run { setGeometryAt(getInstance(entity), 0, RenderableManager.PrimitiveType.TRIANGLES, points!!, corners!!, 0, n) }
  }
  fun drop() {
    if (entity == 0) return
    scene.remove(entity)
    studio.drop(entity)
    studio.engine.destroyVertexBuffer(points!!)
    studio.engine.destroyIndexBuffer(corners!!)
    entity = 0
  }
}

/**
 * A model being printed: solid as far as it's got, the lines going down on top, and the nozzle drawing them. The whole print in half a minute, or one line at a
 * time. The iPhone's (ios/PrintShow.swift), number for number: change one, change the other. Everything's in the file's own millimetres.
 *
 * parts: what draws each of the model's shapes, and in what. real: millimetres printed for each one in the file. minutes: how long it takes a printer; 0 when that
 * isn't known. from: where to start, 0 to 1. move: puts the model somewhere (it can topple over).
 */
internal class PrintShow(
  context: Context, private val studio: Studio, private val scene: Scene, private val built: Built, private val parts: List<Pair<Int, MaterialInstance>>, private val box: Box3,
  real: Float, minutes: Float, from: Double?, private val calm: Boolean, private val move: (FloatArray) -> Unit,
) {
  val bar = PrintBar(context)
  val slider = Rider(context)
  /** it's going again, so there's something to draw */
  var onWake: () -> Unit = {}
  /** come in to see the lines, or step back */
  var onClose: (Boolean) -> Unit = {}

  var playing = !calm
    private set
  var close = false
    private set
  val ready get() = pace.isNotEmpty()
  /** how many layers it's worked out, and how long that took, for a test to write down */
  var made = 0 to 0f
    private set
  /** how many layers there are, and how many are done */
  var layers = 1
    private set
  var at = 0.0
    private set
  private val low = box.low
  private val high = box.high
  private var real = 1f
  private var tall = 1f
  private var wide = 1f
  private var minutes = 0f
  private var job = 0L
  private var busy = false
  /** it has to be measured again once what it's working out is done */
  private var again = false
  private var stopped = false
  private var work = FloatArray(0)
  private var pace = FloatArray(0)
  /** how far through the half minute; how long it's been going; and how long it's been going wrong */
  var time = 0f
    private set
  var turn = 0f
    private set
  val wrong get() = since ?: 0f
  /** a test can stop it where it is, for a picture; and what's wanted has been worked out */
  var held = false
  val settled get() = !busy && (failing || at >= layers || shown.first == at.toInt() + 1)
  /** the model's own corners again, in the order they're finished: it's drawn only as far as it's been printed */
  private var order: List<IndexBuffer?> = emptyList()

  private val lined = studio.material("lines").createInstance()
  private val under = studio.material("plastic").createInstance()
  private val brass = studio.material("plastic").createInstance()
  private val iron = studio.material("plastic").createInstance()
  private var colours: Texture? = null
  private val cuts = parts.map { Filled(studio, scene, it.second, box) }
  private val floor = Filled(studio, scene, under, box)
  private val tip = Filled(studio, scene, parts[0].second, Box3(V3(-0.5f, -0.5f, -0.5f), V3(0.5f, 0.5f, 0.5f)))
  private val nozzle = listOf(brass, iron).map { Filled(studio, scene, it, Box3(V3(-0.006f, 0f, -0.006f), V3(0.006f, 0.017f, 0.006f))) }
  private class Layer(val drawn: Filled, val lines: Lines?)
  private val older = HashMap<Int, Layer>()
  private val spare = ArrayList<Filled>()
  private var shown = -1 to -1
  private var building = false
  /** where the model is, and how far it's leaning */
  private var base = FloatArray(16)
  private var lean: FloatArray? = null
  private var tipAt: V3? = null
  private var tipTurn = 0f
  private var tipSize = V3.ZERO
  private var nozzleAt: V3? = null

  /** Now and then a print fails, as they do: it topples over, or comes out as spaghetti. We just send it again, and that one works. */
  enum class Fail { TOPPLES, SPAGHETTI }
  companion object {
    /** a test can ask for one */
    var next: Fail? = null
    private var failed = false
    /** where the nozzle is, that long into it going wrong */
    private const val LAP = 0.45f
    private const val SPILL = 4f
  }
  private class Trip(val at: Double, val how: Fail?)
  private var trip: Trip? = null
  private var since: Float? = null
  val failing get() = since != null
  private val strands: Filled = Filled(studio, scene, parts[0].second, (max(high.x - low.x, max(high.y - low.y, high.z - low.z))).let { r -> Box3(low - V3(r, r, r), high + V3(r, r, r)) })
  private var topples = false
  private var falls = V3(-1f, 0f, 0f)
  /** the way it should fall over, in the file's own directions: across the screen, where you can see it */
  var fall: () -> V3 = { V3(-1f, 0f, 0f) }
  /** it's just gone wrong */
  var onFail: (String) -> Unit = {}

  init {
    built.users++
    resize(real, minutes)
    if (from == null && playing) deal()
    if (from != null) { at = layers * from; playing = false } else if (!playing) at = (layers / 2).toDouble()
    makeNozzle()
    bar.play.setOnClickListener { press() }
    bar.speed.setOnClickListener { change() }
    slider.onMove = { to, _ -> go(to) }
    bar.say("Getting ready…", null)
    studio.work<Pair<Long, List<ByteBuffer?>>?>({
      val job = Native.printNew(LongArray(built.parts.size) { built.parts[it].shape.raw })
      if (job == 0L) null else job to built.parts.mapIndexed { n, p -> Native.printOrder(job, n, p.shape.corners) }
    }, {}) { r ->
      studio.leave(built)
      val made = r.getOrNull()
      if (stopped) { made?.let { m -> m.second.forEach { it?.let(Native::free) }; Native.printFree(m.first) }; return@work }
      if (made == null) { bar.say("This one won’t show", "Something’s up with its file"); playing = false; return@work }
      order = made.second.mapIndexed { n, b -> b?.let {
        IndexBuffer.Builder().indexCount(built.parts[n].shape.corners).bufferType(IndexBuffer.Builder.IndexType.UINT).build(studio.engine)
          .apply { setBuffer(studio.engine, b.order(ByteOrder.nativeOrder()), 0, 0, studio.main) { Native.free(b) } }
      } }
      job = made.first
      measure()
    }
  }

  fun stop() {
    clear()
    stopped = true
    whole()
    (bar.parent as? ViewGroup)?.run { removeView(bar); removeView(slider) }
    (cuts + floor + tip + strands + nozzle + spare).forEach { it.drop() }
    spare.clear()
    order.forEach { it?.let(studio.engine::destroyIndexBuffer) }
    listOf(lined, under, brass, iron).forEach(studio.engine::destroyMaterialInstance)
    colours?.let(studio.engine::destroyTexture)
    if (!busy) free()
  }
  private fun free() { if (job != 0L) Native.printFree(job); job = 0L }

  /** All of the model again. */
  private fun whole() {
    building = false
    (cuts + floor + tip + nozzle).forEach { it.draw(0) }
    older.values.forEach { it.drawn.draw(0); spare += it.drawn }
    older.clear()
    shown = -1 to -1
    parts.forEachIndexed { n, _ -> part(n, built.parts[n].corners, built.parts[n].shape.corners) }
  }
  private fun part(n: Int, corners: IndexBuffer, count: Int) {
    studio.show(parts[n].first, count > 0)
    if (count > 0) studio.engine.renderableManager.run { setGeometryAt(getInstance(parts[n].first), 0, RenderableManager.PrimitiveType.TRIANGLES, built.parts[n].points, corners, 0, count) }
  }

  /** A size picked while it's going: the same way up it, in that size's layers. */
  fun resize(real: Float, minutes: Float) {
    this.minutes = minutes
    if (real <= 0 || real == this.real && work.isNotEmpty()) return
    val share = at / layers
    this.real = real
    // our printers' everyday settings: 0.2 mm layers, lines 0.42 mm wide
    layers = max(1, ((high.y - low.y) * real / 0.2f).roundToInt())
    tall = (high.y - low.y) / layers
    wide = 0.42f / real
    at = share * layers
    shown = -1 to -1
    older.values.forEach { it.drawn.draw(0); spare += it.drawn }
    older.clear()
    measure()
    ask()
  }

  /** How long each bit of it takes. The slicer's only asked one thing at a time. */
  private fun measure() {
    if (job == 0L) return
    if (busy) { again = true; return }
    busy = true
    val w = wide
    studio.work({ Native.printWork(job, w, 200) }, {}) { r ->
      busy = false
      if (stopped) { free(); return@work }
      if (again) { again = false; measure(); return@work }
      work = r.getOrNull() ?: FloatArray(200) { (it + 1) / 200f }
      // half by how long it takes and half by how high it is, or a tower on a big base would be all base
      pace = FloatArray(200) { (work[it] + (it + 1) / 200f) / 2 }
      time = read(pace, (at / layers).toFloat())
      say()
      ask()
      onWake()
    }
  }

  /** A list of 200 steps from 0 to 1, read at t; and the other way about. */
  private fun read(list: FloatArray, t: Float): Float {
    if (list.isEmpty()) return t
    val x = t.coerceIn(0f, 1f) * list.size
    val i = min(x.toInt(), list.size - 1)
    val a = if (i > 0) list[i - 1] else 0f
    return a + (list[i] - a) * min(x - i, 1f)
  }
  private fun find(list: FloatArray, v: Float): Float {
    val i = list.indexOfFirst { it >= v }
    if (i < 0) return 1f
    val a = if (i > 0) list[i - 1] else 0f
    return (i + if (list[i] > a) (v - a) / (list[i] - a) else 0f) / list.size
  }

  /** What it's printed in, a colour for each part. */
  fun colour(all: List<Plastic>) {
    val main = all[0]
    // one mesh for all the lines, so each colour is a square of a picture
    val old = colours
    val dots = Studio.direct(all.size * 4)
    for (p in all) { val n = p.tint.removePrefix("#").toInt(16); dots.put((n shr 16).toByte()).put((n shr 8).toByte()).put(n.toByte()).put(-1) }
    dots.rewind()
    colours = Texture.Builder().width(all.size).height(1).levels(1).sampler(Texture.Sampler.SAMPLER_2D).format(Texture.InternalFormat.SRGB8_A8).build(studio.engine)
      .apply { setImage(studio.engine, 0, Texture.PixelBufferDescriptor(dots, Texture.Format.RGBA, Texture.Type.UBYTE)) }
    lined.setParameter("colours", colours!!, TextureSampler(TextureSampler.MinFilter.NEAREST, TextureSampler.MagFilter.NEAREST, TextureSampler.WrapMode.CLAMP_TO_EDGE))
    old?.let(studio.engine::destroyTexture)
    lined.setParameter("finish", main.rough, main.metal, main.coat)
    // the way down inside it, between the lines
    Plastic(mixed(main.tint, "#000000", 0.5f), FloatArray(3), main.rough, main.metal, 0f).on(under)
  }

  /** In brass, as big as a real one beside what it's printing, in metres. */
  private fun makeNozzle() {
    Plastic("#c9a24a", FloatArray(3), 0.3f, 0.85f, 0f).on(brass)
    Plastic("#26282c", FloatArray(3), 0.7f, 0f, 0f).on(iron)
    turned(nozzle[0], 0f to 0f, 0.0032f to 0.0045f, 0f to 0.0045f, 0.0038f to 0.0045f, 0.0038f to 0.0075f, 0f to 0.0075f)
    turned(nozzle[1], 0f to 0.0075f, 0.0055f to 0.0075f, 0.0055f to 0.0165f, 0f to 0.0165f)
    val v = ArrayList<Float>()
    val c = ArrayList<Int>()
    for (way in listOf(V3(1f, 0f, 0f), V3(-1f, 0f, 0f), V3.UP, -V3.UP, V3(0f, 0f, 1f), V3(0f, 0f, -1f))) {   // a box, for the end of the line
      val side = if (abs(way.y) > 0.5f) V3(1f, 0f, 0f) else V3.UP
      val up = way cross side
      square(v, c, way * 0.5f, side * 0.5f, up * 0.5f, way)
    }
    tip.make(v.toFloatArray(), c.toIntArray())
    (nozzle + tip).forEach { it.draw(0) }
  }
  private fun Filled.make(v: FloatArray, c: IntArray) {
    val p = Native.pack(v) ?: return
    val b = Studio.direct(c.size * 4)
    c.forEach { b.putInt(it) }
    b.rewind()
    fill(p, b, true)
  }
  private fun square(v: MutableList<Float>, c: MutableList<Int>, at: V3, side: V3, up: V3, way: V3) {
    val n = v.size / 6
    for (p in listOf(at - side - up, at + side - up, at + side + up, at - side + up)) v += listOf(p.x, p.y, p.z, way.x, way.y, way.z)
    c += listOf(n, n + 1, n + 2, n, n + 2, n + 3)
  }
  /** Something round, from its outline: how far out, how high. */
  private fun turned(on: Filled, vararg line: Pair<Float, Float>) {
    val v = ArrayList<Float>()
    val c = ArrayList<Int>()
    val round = 28
    for ((a, b) in line.toList().zipWithNext()) {
      val out = V3(b.second - a.second, a.first - b.first, 0f).unit   // square to the outline
      val n = v.size / 6
      for (i in 0..round) {
        val t = i * 2 * PI.toFloat() / round
        for (p in listOf(a, b)) v += listOf(p.first * cos(t), p.second, p.first * sin(t), out.x * cos(t), out.y, out.x * sin(t))
        if (i < round) { val k = n + i * 2; c += listOf(k, k + 1, k + 3, k, k + 3, k + 2) }
      }
    }
    on.make(v.toFloatArray(), c.toIntArray())
  }

  /** The model's been put here (or somewhere new). */
  fun put(matrix: FloatArray) { base = matrix; settle() }
  private fun settle() {
    val body = lean?.let { times(base, it) } ?: base
    if (lean != null) move(body)
    (cuts + floor + spare).forEach { it.at = body }
    older.values.forEach { it.drawn.at = body }
    strands.at = base
    layNozzle()
  }
  /** the nozzle stays where it is when the model falls over */
  private fun layNozzle() {
    nozzleAt?.let { p -> nozzle.forEach { it.at = times(base, FloatArray(16).also { m -> Matrix.setIdentityM(m, 0); Matrix.translateM(m, 0, p.x, p.y, p.z); val k = 1000 / real; Matrix.scaleM(m, 0, k, k, k) }) } }
    tipAt?.let { p -> tip.at = times(base, FloatArray(16).also { m ->
      Matrix.setIdentityM(m, 0); Matrix.translateM(m, 0, p.x, p.y, p.z); Matrix.rotateM(m, 0, tipTurn * 180 / PI.toFloat(), 0f, 1f, 0f); Matrix.scaleM(m, 0, tipSize.x, tipSize.y, tipSize.z)
    }) }
    nozzle.forEach { it.draw(if (nozzleAt == null) 0 else it.full) }
    tip.draw(if (tipAt == null) 0 else tip.full)
  }
  private fun times(a: FloatArray, b: FloatArray) = FloatArray(16).also { Matrix.multiplyMM(it, 0, a, 0, b, 0) }

  // MARK: when it goes wrong

  /** A new print: will this one fail? One in six does, never two in a row, and none at all if you've asked for less movement. */
  private fun deal() {
    trip = null
    val how = next
    if (how != null) { trip = Trip(0.45, how); next = null }
    else if (!failed && !calm && Random.nextInt(6) == 0) trip = Trip(Random.nextDouble(0.3, 0.7), null)
    failed = false
  }

  private fun trips() {
    val how = trip?.how ?: if (Random.nextBoolean()) Fail.TOPPLES else Fail.SPAGHETTI
    trip = null
    failed = true
    since = 0f
    val up = at.toFloat() * tall
    topples = how == Fail.TOPPLES && up > max(high.x - low.x, high.z - low.z) * 1.1f
    val way = fall()
    falls = if (hypot(way.x, way.z) > 0.01f) V3(way.x, 0f, way.z).unit else V3(-1f, 0f, 0f)
    tangle(nozzleAt ?: V3(box.middle.x, low.y + up, box.middle.z), if (topples) min(up * 0.5f, 60 / real) else 0f)
    bar.fails(true)
    bar.say("Oh no, it’s failed!", "Don’t worry, we’ll just send it again")
    onFail("Oh no, it’s failed! Don’t worry, we’ll just send it again.")
  }

  /** How far round the walls of the layer it's on, 0 to 1. */
  private fun wall(share: Float): Pair<Float, Float>? {
    val l = older[shown.first]?.lines ?: return null
    if (l.walls <= 0) return null
    val s = (share % 1) * l.path[(l.walls - 1) * 6 + 5]
    val a = line(l.path, l.walls, s) * 6
    val p = l.path
    val k = ((s - p[a + 4]) / max(p[a + 5] - p[a + 4], 1e-6f)).coerceIn(0f, 1f)
    return p[a] + (p[a + 2] - p[a]) * k to p[a + 1] + (p[a + 3] - p[a + 1]) * k
  }
  /** the last of the first n lines that's been started once the nozzle's gone s */
  private fun line(path: FloatArray, n: Int, s: Float): Int {
    var a = 0
    var b = n - 1
    while (a < b) { val m = (a + b + 1) / 2; if (path[m * 6 + 4] <= s) a = m else b = m - 1 }
    return a
  }

  /** Loose plastic, in curls: hanging from the nozzle, or thrown wherever it goes. Thicker than real, or you'd not see it. */
  private fun tangle(p: V3, drop: Float) {
    val heap = drop == 0f
    val count = if (heap) 2200 else 900
    val thick = max(1.2f / real, (high.y - low.y) / 220)
    val curl = thick * if (heap) 7 else 5
    val v = FloatArray(count * 96)
    val c = IntArray(count * 48)
    var nv = 0
    var nc = 0
    var from = p
    var angle = Random.nextFloat() * 6
    var x = p.x
    var z = p.z
    var bend = 0.5f
    fun any() = Random.nextFloat() * 2 - 1
    for (n in 0 until count) {
      val t = n / count.toFloat()
      if (n % 24 == 0) bend = (0.25f + Random.nextFloat() * 0.45f) * if (Random.nextBoolean()) 1 else -1
      angle += bend
      x += any() * thick * 1.6f
      z += any() * thick * 1.6f
      if (heap) wall(t * SPILL * LAP)?.let { on -> x += (on.first - x) * 0.25f; z += (on.second - z) * 0.25f }   // after the nozzle, never quite where it is
      var y = p.y + Random.nextFloat() * thick
      if (heap) y += abs(sin(t * 70)) * thick * 9 * (0.35f + t * 0.65f) else y -= drop * t
      val to = V3(x + cos(angle) * curl, y, z + sin(angle) * curl)
      val along = (to - from).unit
      val side = (along cross if (abs(along.y) > 0.9f) V3(1f, 0f, 0f) else V3.UP).unit
      val top = side cross along
      for ((a, b) in listOf(side to top, top to -side, -side to -top, -top to side)) {
        val first = nv / 6
        for ((end, s) in listOf(from to 1f, to to 1f, to to -1f, from to -1f)) {
          val q = end + (a + b * s) * (thick / 2)
          for (k in 0..2) { v[nv + k] = q[k]; v[nv + 3 + k] = a[k] }
          nv += 6
        }
        for (k in intArrayOf(0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2)) c[nc++] = first + k
      }
      from = to
    }
    strands.make(v, c)
    strands.at = base
    strands.draw(0)
  }

  /** Another moment of it going wrong; then it's all cleared off and sent again. */
  private fun fails(t: Float) {
    since = t
    if (t >= 5) { clear(); at = 0.0; time = 0f; say(); ask(); return }
    strands.draw(min((t / SPILL * (strands.full / 48)).toInt(), strands.full / 48) * 48)
    if (topples) {
      // over the edge of its foot, faster as it goes, with a bounce at the end
      val c = box.middle
      val half = box.size * 0.5f
      val foot = V3(c.x, low.y, c.z) + falls * (abs(falls.x) * half.x + abs(falls.z) * half.z)
      val go = min(max(t - 0.35f, 0f) / 1.1f, 1f)
      val rest = max(t - 1.45f, 0f)
      val over = if (go < 1) go * go * PI.toFloat() / 2 else PI.toFloat() / 2 - abs(sin(rest * 9)) * 0.07f * exp(-rest * 4)
      val round = V3.UP cross falls
      lean = FloatArray(16).also { m -> Matrix.setIdentityM(m, 0); Matrix.translateM(m, 0, foot.x, foot.y, foot.z); Matrix.rotateM(m, 0, over * 180 / PI.toFloat(), round.x, round.y, round.z); Matrix.translateM(m, 0, -foot.x, -foot.y, -foot.z) }
      settle()
    } else wall(min(t, SPILL) * LAP)?.let { on ->   // it hasn't noticed
      nozzleAt = V3(on.first, low.y + shown.first * tall + max(1.2f / real, (high.y - low.y) / 220) * 8, on.second)
      tipAt = null
      layNozzle()
    }
  }

  /** Everything back as it was. */
  fun clear() {
    if (since == null) return
    since = null
    if (lean != null) { lean = null; move(base); settle() }
    strands.draw(0)
    bar.fails(false)
  }

  // MARK: the buttons

  fun press() {
    if (since != null) { clear(); at = 0.0; time = 0f; playing = true; say(); ask(); onWake(); return }   // no need to wait: send it now
    if (at >= layers || at == 0.0) deal()
    if (at >= layers) { at = 0.0; time = 0f; playing = true } else playing = !playing
    say()
    ask()
    onWake()
  }

  fun change() {
    clear()
    close = !close
    if (at >= layers) at = layers * 0.3
    at = floor(at)
    if (!close) time = read(pace, (at / layers).toFloat())
    playing = true
    say()
    ask()
    onClose(close)
    onWake()
  }

  fun go(share: Float) {
    clear()
    trip = null
    playing = false
    at = floor(share.toDouble() * layers)
    time = read(pace, share)
    say()
    ask()
    place()
    if (close) onClose(true)
    onWake()
  }

  /** "Layer 812 of 2,208", for the bar and for TalkBack. */
  val words get() = "Layer %,d of %,d".format(min(at.toInt() + 1, layers), layers)
  private fun say() {
    val share = read(if (work.isEmpty()) floatArrayOf(1f) else work, (at / layers).toFloat())
    fun hours(m: Float) = m.roundToInt().let { if (it >= 60) "${it / 60}h ${it % 60}m" else "${it}m" }
    bar.say(words, if (minutes > 0) "${hours(minutes * share)} of ${hours(minutes)}" else null)
    bar.set(playing, at >= layers, close)
    if (!slider.held) slider.at = (at / layers).toFloat()
  }

  // MARK: going up

  /** Another moment of it. False when nothing's moving. */
  fun step(dt: Float): Boolean {
    if (pace.isEmpty() || !playing || held) return false   // it says when it's ready
    since?.let { fails(it + dt); return true }
    turn += dt
    if (close) {
      val k = at.toInt() + 1
      val l = older[k]?.lines
      if (shown.first == k && l != null) {   // or it's still being worked out
        // as fast as the printer goes, but nobody waits a minute for a layer
        val takes = (l.long * real / 250).toDouble().coerceIn(2.5, 15.0)
        at = min(at + dt / takes, k.toDouble())
      } else if (shown.first == k) at = k.toDouble()   // nothing on that one
    } else {
      time += dt / 34
      at = find(pace, time).toDouble() * layers
      trip?.let { if (at >= it.at * layers && shown.first > 0) { trips(); return true } }
    }
    if (at >= layers) { at = layers.toDouble(); playing = false }
    say()
    ask()
    place()
    return true
  }

  /** Works out what's wanted now, one at a time; whatever's wanted by the time it's done comes next. */
  private fun ask() {
    if (stopped) return
    if (at >= layers) { if (building) whole(); return }
    val k = at.toInt() + 1
    val deep = if (close) 3 else 0
    if (job == 0L || busy || shown == k to deep) return
    busy = true
    val first = max(k - deep, 1)
    val want = (first..k).filter { it !in older }
    val under = low.y + (first - 1) * tall
    val (l, t, w) = Triple(low.y, tall, wide)
    studio.work({ val from = SystemClock.currentThreadTimeMillis(); frame(under, want, l, t, w).also { it.took = SystemClock.currentThreadTimeMillis() - from } }, { it.free() }) { r ->
      busy = false
      val f = r.getOrNull()
      if (stopped) { f?.free(); free(); return@work }
      if (again) { again = false; measure() }
      if (f == null || t != tall) { f?.free(); if (f != null) ask(); return@work }   // another size since
      show(f, first, k)
      shown = k to deep
      made = made.first + 1 to made.second + f.took
      place()
      ask()
      onWake()
    }
  }

  /** Solid up to `under`, and the lines of the layers on top of that. */
  private fun frame(under: Float, want: List<Int>, low: Float, tall: Float, wide: Float): Frame {
    val first = under <= low + tall * 0.01f   // nothing under the first layer
    val whole = IntArray(1)
    val shell = built.parts.indices.map { n -> if (first) 0 to null else Native.printUpto(job, n, under, whole).let { whole[0] to it } }
    return Frame(shell, if (first) null else Native.printFloor(job, under, wide), want.map { k ->
      val told = FloatArray(2)
      k to Native.printLayer(job, low + k * tall, tall, wide, studio.edges.toInt() / 2, told)?.let { (points, corners, path) ->
        val way = FloatArray(path.capacity() / 4)
        path.order(ByteOrder.nativeOrder()).asFloatBuffer().get(way)
        Native.free(path)
        Lines(points, corners, way, told[0].toInt(), told[1])
      }
    })
  }

  private fun show(f: Frame, first: Int, k: Int) {
    val body = lean?.let { times(base, it) } ?: base
    f.shell.forEachIndexed { n, (whole, cut) ->
      order.getOrNull(n)?.let { part(n, it, whole) }
      cuts[n].at = body
      cuts[n].fill(cut)
    }
    floor.at = body
    floor.fill(f.floor)
    for (n in older.keys.filter { it < first || it > k }) older.remove(n)!!.drawn.let { it.draw(0); spare += it }
    for ((n, l) in f.lines) {
      val d = spare.removeLastOrNull() ?: Filled(studio, scene, lined, box, true)
      d.at = body
      if (l != null) d.fill(l.points, l.corners) else d.draw(0)
      older[n] = Layer(d, l)
    }
    for ((n, l) in older) if (n < k && l.lines != null) l.drawn.draw(l.drawn.full)
    building = true
  }

  /** The nozzle, and the line it's half way along. */
  private fun place() {
    if (since != null) return
    tipAt = null
    val on = older[shown.first]
    val l = on?.lines
    if (!building || l == null) { nozzleAt = null; layNozzle(); return }
    val v = l.path
    // the whole print: round the walls about once a second. Line by line: as far as it's got
    val end = if (close) l.long else v[(max(l.walls, 1) - 1) * 6 + 5]
    val s = if (close) (at - (shown.first - 1)).coerceIn(0.0, 1.0).toFloat() * l.long else (turn * 0.8f % 1) * end
    val a = line(v, l.count, s)
    val i = a * 6
    val start = v[i + 4]
    val stop = v[i + 5]
    var x = v[i + 2]
    var z = v[i + 3]
    if (s < stop) { val t = max(s - start, 0f) / max(stop - start, 1e-6f); x = v[i] + (v[i + 2] - v[i]) * t; z = v[i + 1] + (v[i + 3] - v[i + 1]) * t }
    else if (a + 1 < l.count) {   // on its way to the next one
      val t = min((s - stop) / max(v[i + 10] - stop, 1e-6f), 1f)
      x += (v[i + 6] - x) * t
      z += (v[i + 7] - z) * t
    }
    val y = low.y + shown.first * tall
    nozzleAt = V3(x, y, z)
    if (close) {
      on.drawn.draw((if (s < stop) a else a + 1) * 18)
      val long = hypot(x - v[i], z - v[i + 1])
      if (s < stop && long > wide * 0.1f) {
        tipAt = V3((x + v[i]) / 2, y - tall / 2, (z + v[i + 1]) / 2)
        tipSize = V3(long, tall * 0.98f, wide * 0.95f)
        tipTurn = -atan2(z - v[i + 1], x - v[i])
      }
    }
    layNozzle()
  }

  /** The middle of the layer it's on, and how far it goes from there, in the file's millimetres. */
  val layer: Pair<V3, Float> get() {
    val y = low.y + at.toFloat() * tall
    val c = box.middle
    val v = older[shown.first]?.lines?.path ?: return V3(c.x, y, c.z) to (high - low).length / 4
    var a = V3(Float.MAX_VALUE, 0f, Float.MAX_VALUE)
    var b = -a
    for (n in v.indices step 6) { val p = V3(v[n], 0f, v[n + 1]); a = V3.low(a, p); b = V3.high(b, p) }
    return V3((a.x + b.x) / 2, y, (a.z + b.z) / 2) to max((b - a).length / 2, 8 / real)
  }
}

/** Play, how far it's got, and how close to look: over the picture, 52 high. Drawn by hand, like the rest of what's over it. */
@SuppressLint("ViewConstructor")
internal class PrintBar(context: Context) : ViewGroup(context) {
  private val dp = resources.displayMetrics.density
  enum class Sign { PLAY, PAUSE, AGAIN, CROSS, WORDS }

  /** One of its buttons. */
  inner class Knob(private var sign: Sign, label: String) : View(context) {
    var words = ""
      set(v) { field = v; contentDescription = v; invalidate() }
    private val ink = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; strokeWidth = 2.2f * dp; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND }
    private val text = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; textAlign = Paint.Align.CENTER; typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL) }
    init { contentDescription = label; isFocusable = true }
    fun show(sign: Sign, label: String) { if (sign != this.sign || contentDescription != label) { this.sign = sign; contentDescription = label; invalidate() } }
    override fun getAccessibilityClassName(): CharSequence = "android.widget.Button"
    override fun drawableStateChanged() { super.drawableStateChanged(); alpha = if (isPressed) 0.5f else 1f }
    override fun onDraw(canvas: Canvas) {
      val x = width / 2f
      val y = height / 2f
      ink.style = Paint.Style.FILL
      when (sign) {
        Sign.PLAY -> canvas.drawPath(Path().apply { moveTo(x - 5.5f * dp, y - 8 * dp); lineTo(x + 8.5f * dp, y); lineTo(x - 5.5f * dp, y + 8 * dp); close() }, ink)
        Sign.PAUSE -> for (s in listOf(-4.5f, 4.5f)) canvas.drawRoundRect(RectF(x + (s - 2.4f) * dp, y - 8 * dp, x + (s + 2.4f) * dp, y + 8 * dp), 1.2f * dp, 1.2f * dp, ink)
        Sign.AGAIN -> {
          ink.style = Paint.Style.STROKE
          val r = 7.5f * dp
          canvas.drawArc(RectF(x - r, y - r, x + r, y + r), -60f, -300f, false, ink)
          ink.style = Paint.Style.FILL
          canvas.drawPath(Path().apply { moveTo(x + 5 * dp, y - 11 * dp); lineTo(x - 1.5f * dp, y - 7 * dp); lineTo(x + 5 * dp, y - 3 * dp); close() }, ink)
        }
        Sign.CROSS -> for (s in listOf(-1f, 1f)) canvas.drawLine(x - 5.5f * dp, y - 5.5f * dp * s, x + 5.5f * dp, y + 5.5f * dp * s, ink)
        Sign.WORDS -> {
          ink.color = Color.argb(41, 255, 255, 255)
          canvas.drawRoundRect(RectF(0f, y - 17 * dp, width.toFloat(), y + 17 * dp), 17 * dp, 17 * dp, ink)
          write(canvas, words, x, y, width - 12 * dp, 14f, text)
        }
      }
    }
  }
  val play = Knob(Sign.PAUSE, "Pause")
  val speed = Knob(Sign.WORDS, "")
  val stop = Knob(Sign.CROSS, "Stop watching it print")
  private var first = ""
  private var second: String? = null
  private val glass = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(199, 28, 29, 32) }   // dark enough to read over a pale desk
  private val strong = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; textAlign = Paint.Align.CENTER; typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL); fontFeatureSettings = "tnum" }
  private val faint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(191, 255, 255, 255); textAlign = Paint.Align.CENTER; fontFeatureSettings = "tnum" }

  init {
    setWillNotDraw(false)
    for (b in listOf(play, speed, stop)) addView(b)
    set(playing = true, done = false, close = false)
  }

  /** words no wider than that, their middle at x y */
  private fun write(canvas: Canvas, words: String, x: Float, y: Float, wide: Float, size: Float, with: Paint) {
    with.textSize = size * dp
    val w = with.measureText(words)
    if (w > wide) with.textSize *= max(wide / w, 0.5f)
    canvas.drawText(words, x, y - (with.ascent() + with.descent()) / 2, with)
  }

  fun say(first: String, second: String?) {
    if (this.first == first && this.second == second) return
    this.first = first
    this.second = second
    invalidate()
  }
  /** Room for the bad news. */
  fun fails(on: Boolean) {
    speed.visibility = if (on) GONE else VISIBLE
    play.show(if (on) Sign.AGAIN else Sign.PAUSE, if (on) "Print it again" else "Pause")
    invalidate()
  }
  fun set(playing: Boolean, done: Boolean, close: Boolean) {
    play.show(if (done) Sign.AGAIN else if (playing) Sign.PAUSE else Sign.PLAY, if (done) "Print it again" else if (playing) "Pause" else "Play")
    val words = if (close) "Whole Print" else "Line by Line"
    if (speed.words != words) speed.words = words
  }

  override fun onMeasure(w: Int, h: Int) = setMeasuredDimension(MeasureSpec.getSize(w), MeasureSpec.getSize(h))
  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    val w = r - l
    val h = b - t
    fun at(v: View, x: Float, wide: Float) { val from = x.roundToInt(); val to = (x + wide).roundToInt(); v.measure(MeasureSpec.makeMeasureSpec(to - from, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(h, MeasureSpec.EXACTLY)); v.layout(from, 0, to, h) }
    at(play, 4 * dp, 48 * dp)
    at(stop, w - 46 * dp, 44 * dp)
    at(speed, w - 148 * dp, 100 * dp)
  }
  override fun onDraw(canvas: Canvas) {
    canvas.drawRoundRect(RectF(0f, 0f, width.toFloat(), height.toFloat()), 26 * dp, 26 * dp, glass)
    val from = play.right.toFloat()
    val to = (if (speed.visibility == GONE) stop.left else speed.left) - 4 * dp
    val more = second
    write(canvas, first, (from + to) / 2, if (more == null) height / 2f else 17 * dp, to - from, 15f, strong)
    if (more != null) write(canvas, more, (from + to) / 2, 35 * dp, to - from, 12f, faint)
  }
  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(e: android.view.MotionEvent) = true   // not through it, to the model
}
