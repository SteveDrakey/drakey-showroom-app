package uk.co.drakey.stage

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.SurfaceTexture
import android.os.Bundle
import android.provider.Settings
import android.view.Choreographer
import android.view.MotionEvent
import android.view.Surface
import android.view.TextureView
import android.view.VelocityTracker
import android.view.ViewConfiguration
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.FrameLayout
import android.widget.ImageView
import com.google.android.filament.Camera
import com.google.android.filament.EntityManager
import com.google.android.filament.IndirectLight
import com.google.android.filament.LightManager
import com.google.android.filament.MaterialInstance
import com.google.android.filament.Skybox
import com.google.android.filament.SwapChain
import com.google.android.filament.SwapChainFlags
import com.google.android.filament.Texture
import com.google.android.filament.View
import com.google.android.filament.Viewport
import java.util.concurrent.Future
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.asin
import kotlin.math.atan
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.tan

data class StageColour(val hex: String = "#D1D3D5", val finish: String = "basic")

data class StageModel(
  val slug: String = "", val url: String = "",
  /** metres in the room for one millimetre in the file */
  val scale: Float = 0.001f,
  /** degrees the site turns it, and the angle past which an edge is sharp */
  val turn: Float = 0f, val crease: Float = 32f,
  /** "wall" hangs on a wall, "tree" on the Christmas tree, "treetop" on top of it; anything else stands */
  val mount: String = "", val keepsFront: Boolean = false,
  /** where the light goes in one made to be lit (mm in the file, up from its foot), and whether its clear plastic glows */
  val lamps: List<V3> = emptyList(), val glows: Boolean = false,
  val colours: List<StageColour> = emptyList(),
  /** how far each piece of a kit moves when it's taken apart (mm in the file) */
  val pieces: List<V3> = emptyList(),
)

/** How a colour of plastic takes the light: the same as the website's (src/materials.js). */
internal class Plastic(val tint: String, val glow: FloatArray, val rough: Float, val metal: Float, val coat: Float) {
  fun on(stuff: MaterialInstance) {
    val t = colour(tint)
    stuff.setParameter("tint", t[0], t[1], t[2])
    stuff.setParameter("glow", glow[0], glow[1], glow[2])
    stuff.setParameter("finish", rough, metal, coat)
  }
  companion object {
    /** lit: the lights are off, and it glows */
    fun of(c: StageColour, lit: Boolean = false): Plastic {
      var tint = if (c.hex == "#000000") "#4a4a4a" else c.hex   // real black plastic still reflects a little
      var glow = FloatArray(3)
      if (c.finish == "clear") {   // printed with infill: frosted, not glass, and it glows a little
        glow = colour(tint).map { it * if (lit) 1.4f else 0.1f }.toFloatArray()
        tint = mixed(tint, "#000000", 0.12f)
      }
      if (c.finish == "pla-metal") tint = mixed(tint, "#8f8c88", 0.3f)   // as a metal, its own colour goes near black
      return when (c.finish) {
        "matte" -> Plastic(tint, glow, 0.88f, 0f, 0f)
        "metal" -> Plastic(tint, glow, 0.38f, 0.45f, 0.2f)
        "pla-metal" -> Plastic(tint, glow, 0.3f, 0.55f, 0.15f)
        "silk" -> Plastic(tint, glow, 0.22f, 0.5f, 0.3f)
        "clear" -> Plastic(tint, glow, 0.6f, 0f, 0.3f)
        else -> Plastic(tint, glow, 0.42f, 0f, 0.15f)
      }
    }
  }
}

/** A comment on a design: where it is (file millimetres), and whether it's been dealt with. */
data class StagePin(val id: String = "", val label: String = "", val closed: Boolean = false, val point: V3 = V3.ZERO, val normal: V3 = V3(0f, 0f, 1f))

/** A spot on the first model and the view it was picked from, all in the file's own millimetres. area: how big the flat face is, mm2 */
class StageSpot(val point: V3, val normal: V3, val from: V3, val at: V3, val area: Float? = null)

/**
 * Models on a desk, a shelf, a mantelpiece... The iPhone's stage (ios/StageView.swift), drawn by Filament instead of RealityKit: where things stand, how
 * they're lit and how it's looked round are the same, number for number. Change one, change the other.
 */
@SuppressLint("ViewConstructor")
class StageView(context: Context) : FrameLayout(context), TextureView.SurfaceTextureListener, Choreographer.FrameCallback {
  var onState: (String) -> Unit = {}
  var models: List<StageModel> = emptyList()
  var place = "living"
  var things: List<String> = emptyList()
  var dark = false
  /** comments on the first model; and whether the next tap picks a spot for a new one */
  var pins: List<StagePin> = emptyList()
  var picking = false
  /** what changed last time, lit up on the model: the site's address for it */
  var change: String? = null
  /** its size, written beside it: "cm", "in", or "" for not */
  var measure = ""
    set(v) { val was = field; field = v; if (was.isEmpty() && v.isNotEmpty() && framed) fly(whole(heading)) }   // up close there's nothing to put the sizes on
  /** the edges drawn on it; and pulled apart into its pieces */
  var lines = false
  var apart = false
  /** a slider up the side of a tall one, to look up and down it */
  var rides = false
  /** being printed, line by line; and how many minutes a printer takes over it (0: we don't know) */
  var prints = false
  var minutes = 0f
  /** the X on it */
  var onStop: () -> Unit = {}
  var onPin: (String) -> Unit = {}
  var onPick: (StageSpot) -> Unit = {}
  /** what TalkBack calls it */
  var name = "3D model"
  /** dp at the bottom that buttons cover, and at the top that the bars do */
  var covered = 92f
  var above = 0f

  private class Piece(val slot: Int, val piece: Int?, val entity: Int, val stuff: MaterialInstance, val shape: Shape)
  private class Loaded(val slug: String, val built: Built, val parts: List<Piece>, val lamps: List<Int>) {
    var at = V3.ZERO
    var turn = 0f
    var scale = 0.001f
    /** from the file's millimetres to the room, and back; and the same for a direction */
    fun out(p: V3) = at + outward(p - middle) * scale
    fun into(p: V3) = inward(p - at) * (1 / scale) + middle
    fun outward(v: V3) = V3(cos(turn) * v.x + sin(turn) * v.z, v.y, cos(turn) * v.z - sin(turn) * v.x)
    fun inward(v: V3) = V3(cos(turn) * v.x - sin(turn) * v.z, v.y, sin(turn) * v.x + cos(turn) * v.z)
    /** where it is, for Filament; a piece of it can be moved over */
    fun place(over: V3 = V3.ZERO) = placed(at, turn, scale, over - middle)
    val size = built.box.size
    /** what's under its middle in the file */
    val middle = built.box.let { V3(it.middle.x, it.low.y, it.middle.z) }
  }
  private class Shot(val angle: Float, val tilt: Float, val distance: Float, val target: V3)
  private class Flight(val from: Shot, var to: Shot, val start: Long, val length: Float)

  private val dp = resources.displayMetrics.density
  private var studio: Studio? = null
  private var closed = false
  private val picture = object : TextureView(context) {
    override fun onDetachedFromWindow() { leaveOne(); super.onDetachedFromWindow() }
  }
  private val rider = Rider(context)
  private val ruler = Ruler(context)
  /** over it until there's something on it, or it'd be black */
  private val cover = android.view.View(context)
  /** the last picture, over a change of room, to fade from */
  private var still: ImageView? = null
  /** another page went over this one: a picture of how it was, for when you come back to it, until it's drawing again */
  private var left: ImageView? = null
  private companion object {
    /** the room the printing buttons take, over the edge of the page's own. The buttons that are there otherwise make way (explore.tsx) */
    const val BAR = 94f
    /** looked at the first picture, once each time the app's started */ var checked = false
  }
  /** where you were looking from, for a page that had to let go of its models */
  private var kept: Shot? = null

  // what Filament draws with
  private var scene: com.google.android.filament.Scene? = null
  private var view: View? = null
  private var eye: Camera? = null
  private var eyeAt = 0
  private var sun = 0
  private var spot = 0
  private var soft: IndirectLight? = null
  private var back: Skybox? = null
  private var swap: SwapChain? = null
  private var surface: Surface? = null
  private var wide = 0
  private var high = 0
  private var eased = 0
  /** when the last one was drawn, if the next is wanted straight after it */
  private var drewAt = 0L
  /** pictures drawn on this surface */
  private var fresh = 0

  private var loaded: List<Loaded> = emptyList()
  private var loading: List<Future<*>?> = emptyList()
  /** which load this is: an answer to an older one is let go */
  private var turnOf = 0
  private var wanted: List<String> = emptyList()
  private var room: Place? = null
  private var roomID = ""
  private var roomJob: Future<*>? = null
  private var props: List<Place> = emptyList()
  private var thingsAsked: List<String> = emptyList()
  private var litFor: String? = null

  /** the first model; what's looked at; only the models; and everything that's out */
  private var own = Box3.NONE
  private var box = Box3.NONE
  private var row = Box3.NONE
  private var all = Box3.NONE
  private var scales: List<Float> = emptyList()
  private var home = V3.ZERO
  private var hanging = false
  private var base = 0f

  // where you're looking from
  private var angle = -0.46f
  private var tilt = 0.3f
  private var distance = 1f
  private var nearest = 0.05f
  private var furthest = 4f
  private var target = V3.ZERO
  private var framed = false
  private var framedFor = 0 to 0
  private var fitFor: Pair<Int, Int>? = null
  private var drift = 0f to 0f
  private var flight: Flight? = null

  // drawing: only when something's moved
  private var ticking = false
  private var last = 0L
  private var draws = 0
  /** pictures drawn since it was made, for a test */
  var drawn = 0
    private set

  init {
    clipChildren = true
    setBackgroundColor(android.graphics.Color.parseColor("#1a1b1e"))
    picture.surfaceTextureListener = this
    addView(picture)
    cover.setBackgroundColor(android.graphics.Color.parseColor("#1a1b1e"))
    addView(cover)
    ruler.visibility = GONE
    addView(ruler)
    rider.visibility = GONE
    rider.onMove = ::rideTo
    addView(rider)
    isFocusable = true
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
  }

  // MARK: what's asked for

  fun refresh() {
    if (closed || !isAttachedToWindow) return   // under another page: it catches up when it's back
    val studio = this.studio ?: Studio.get(context)?.also { this.studio = it; build(it) } ?: run { onState("failed"); return }
    val urls = models.map { it.url }
    if (urls != wanted) { wanted = urls; load(studio) }
    setPlace(studio)
    setProps(studio)
    setLights(studio)
    if (loaded.size == models.size && loaded.isNotEmpty()) {
      val turnout = (if (apart) 1f else 0f) != apartTo
      apartTo = if (apart) 1f else 0f
      val resized = framed && models.map { it.scale } != scales
      val far = flight?.to?.distance ?: distance
      val fitted = resized && far >= whole(heading).distance * 0.97f
      val before = box.middle
      val seen = flight?.to?.target ?: target
      val grew = models[0].scale / (scales.firstOrNull() ?: models[0].scale)
      show?.clear()
      dress(studio)
      setPrint(studio)
      arrange(studio)
      setChange(studio)
      setLines(studio)
      if (resized) {
        // keep the zoom, so a bigger size looks bigger; step back only if it no longer fits. Close in, stay on the same spot
        val to = whole(heading)
        fly(Shot(to.angle, to.tilt, if (!fitted || to.distance < far) far else to.distance, if (!fitted) box.middle + (seen - before) * grew else to.target))
      } else if (turnout && framed) fly(whole(heading), 1.1f)   // the pieces need the room
      if (apartAt != apartTo && calm) { apartAt = apartTo; spread(studio) }
      scales = models.map { it.scale }
    }
    layOver()
    wake()
  }

  private fun build(studio: Studio) {
    val engine = studio.engine
    scene = engine.createScene()
    eyeAt = EntityManager.get().create()
    eye = engine.createCamera(eyeAt).apply { setExposure(1f, 1.2f, 100f * StageLook.exposure) }   // the lights are in plain numbers already
    sun = EntityManager.get().create()
    val c = colour("#fff4e2")
    LightManager.Builder(LightManager.Type.DIRECTIONAL).color(c[0], c[1], c[2]).castShadows(studio.shadows).build(engine, sun)
    spot = EntityManager.get().create()
    val s = colour("#ffd9a8")
    LightManager.Builder(LightManager.Type.SPOT).color(s[0], s[1], s[2]).castShadows(studio.shadows).intensity(0f).build(engine, spot)
    back = Skybox.Builder().color(0f, 0f, 0f, 1f).build(engine)
    scene!!.apply { addEntity(sun); addEntity(spot); skybox = back }
    view = engine.createView().apply {
      scene = this@StageView.scene
      camera = eye
      colorGrading = studio.tones
      isShadowingEnabled = studio.shadows
      setShadowType(View.ShadowType.PCF)
    }
    ease(studio.pace)
    picture.surfaceTexture?.let { onSurfaceTextureAvailable(it, picture.width, picture.height) }
  }

  /** what a slow phone goes without (Studio.pace) */
  private fun ease(step: Int) {
    eased = step
    view?.apply {
      multiSampleAntiAliasingOptions = multiSampleAntiAliasingOptions.apply { enabled = step == 0 && "smooth" !in StageLook.without; sampleCount = 4 }
      antiAliasing = if (step == 0) View.AntiAliasing.NONE else View.AntiAliasing.FXAA
    }
  }

  /** Lets go of everything. The page is gone for good. */
  fun close() {
    if (closed) return
    closed = true
    studio?.over(this)
    clear()
    still?.let(::removeView)
    arrived()
    val engine = studio?.engine ?: return
    letGo()
    view?.let(engine::destroyView)
    soft?.let(engine::destroyIndirectLight)
    back?.let(engine::destroySkybox)
    scene?.let(engine::destroyScene)
    for (e in listOf(sun, spot)) studio?.drop(e)
    engine.destroyCameraComponent(eyeAt)
    EntityManager.get().destroy(eyeAt)
    view = null; scene = null; eye = null; soft = null; back = null; studio = null
  }

  /** Another page needs the memory: it'll fetch its models again when it's back. */
  internal fun sleep() {
    if (framed && loaded.isNotEmpty()) kept = flight?.to ?: Shot(angle, tilt, distance, target)
    clear()
  }

  private fun clear() {
    turnOf++
    loading.forEach { it?.cancel(true) }
    loading = emptyList()
    unload()
    roomJob?.cancel(true)
    roomJob = null
    room?.drop()
    room = null
    props.forEach { it.drop() }
    props = emptyList()
    wanted = emptyList()
    roomID = ""
    thingsAsked = emptyList()
    propTurn++
    framed = false
  }

  private fun unload() {
    val s = studio ?: return
    show?.let { printed = it.at / it.layers }
    stopPrint()
    unlight()
    changed.forEach { it.drop() }
    changed = emptyList()
    changeShown = null
    changeJob?.cancel(true)
    dropLines()
    for (l in loaded) {
      l.parts.forEach { scene?.remove(it.entity); s.drop(it.entity); s.engine.destroyMaterialInstance(it.stuff) }
      l.lamps.forEach { scene?.remove(it); s.drop(it) }
      s.leave(l.built)
    }
    loaded = emptyList()
  }

  private fun load(studio: Studio) {
    loading.forEach { it?.cancel(true) }
    unload()
    framed = false
    turnOf++
    val mine = turnOf
    if (models.isEmpty()) return
    val back = kept
    kept = null
    onState("loading")
    val asked = models
    val got = arrayOfNulls<Built>(asked.size)
    var left = asked.size
    var wrong: Throwable? = null
    fun ready() {
      if (mine != turnOf) return
      wrong?.let { w -> got.forEach { b -> b?.let(studio::leave) }; onState((w as? ModelError)?.state ?: "failed"); return }
      if (room == null) { whenRoom = ::ready; return }   // it appears on its shelf, not in mid-air
      loaded = asked.mapIndexed { i, m -> stand(studio, got[i]!!, m) }
      scales = models.map { it.scale }
      apartTo = if (apart) 1f else 0f
      apartAt = apartTo
      dress(studio)
      arrange(studio)
      if (back != null) jump(back) else arrive()
      setChange(studio)
      setLines(studio)
      setPrint(studio)
      layOver()
      onState("ready")
      wake()
    }
    loading = asked.mapIndexed { i, m ->
      studio.model(m.url, m.slug, m.crease) { r ->
        if (mine != turnOf) { r.getOrNull()?.let(studio::leave); return@model }
        r.fold({ got[i] = it }, { wrong = it })
        if (--left == 0) post { ready() }   // never before `loading` is set
      }
    }
  }
  private var whenRoom: (() -> Unit)? = null

  private fun stand(studio: Studio, b: Built, m: StageModel): Loaded {
    val stuff = studio.material("plastic")
    val lamp = colour("#ffc98a")
    return Loaded(m.slug, b, b.parts.map { p ->
      val i = stuff.createInstance()
      val e = studio.draw(p.points, p.corners, p.shape.box, i)
      scene!!.addEntity(e)
      Piece(p.shape.slot, p.shape.piece, e, i, p.shape)
    }, m.lamps.map {
      val e = EntityManager.get().create()
      LightManager.Builder(LightManager.Type.POINT).color(lamp[0], lamp[1], lamp[2]).intensity(0f).build(studio.engine, e)
      scene!!.addEntity(e)
      e
    })
  }

  private fun dress(studio: Studio) {
    for ((l, m) in loaded.zip(models)) for (p in l.parts) {
      Plastic.of(m.colour(p), m.glows && dark).on(p.stuff)
    }
  }
  private fun StageModel.colour(p: Piece) = colours.getOrNull(p.slot) ?: colours.firstOrNull() ?: StageColour()

  /** The space a model takes up, in metres: side-on if turned, and all it sweeps if the site turns it. */
  private fun foot(l: Loaded, m: StageModel, turned: Boolean): V3 {
    val s = (l.size * m.scale).let { if (turned) V3(it.z, it.y, it.x) else it }
    val c = abs(cos(m.turn.rad))
    val n = abs(sin(m.turn.rad))
    return V3(s.x * c + s.z * n, s.y, s.x * n + s.z * c)
  }
  private val Float.rad get() = this * PI.toFloat() / 180

  // MARK: the picture on the screen

  override fun onSurfaceTextureAvailable(t: SurfaceTexture, w: Int, h: Int) {
    val s = studio ?: return
    letGo()
    wide = max(w, 1)
    high = max(h, 1)
    view?.viewport = Viewport(0, 0, wide, high)
    lens()
    surface = Surface(t)
    swap = s.engine.createSwapChain(surface!!, 0L)
    fresh = 0
    wake()
  }
  override fun onSurfaceTextureSizeChanged(t: SurfaceTexture, w: Int, h: Int) = onSurfaceTextureAvailable(t, w, h)
  override fun onSurfaceTextureDestroyed(t: SurfaceTexture): Boolean { letGo(); cover.visibility = VISIBLE; return true }
  override fun onSurfaceTextureUpdated(t: SurfaceTexture) { uncover() }

  /** Android says "updated" when a page is put back too, with nothing on it yet. A picture that's really there has a time on it. */
  private fun uncover() {
    val t = picture.surfaceTexture
    if (closed || t == null || swap == null || cover.visibility != VISIBLE && left == null) return
    if (t.timestamp == 0L) { if (fresh > 0) picture.postOnAnimation(::uncover); return }
    cover.visibility = GONE
    arrived()
    if (!checked) { checked = true; studio?.main?.postDelayed(::check, 1500) }
  }

  /** Some phones don't fall over, they just show nothing. There's always a model on something, so a picture that's all one colour is a phone that can't do this. */
  private fun check() {
    val b = if (!isAttachedToWindow || !picture.isAvailable || cover.visibility == VISIBLE) null else picture.getBitmap(24, 30)
    if (b == null) { checked = false; return }
    val all = IntArray(24 * 30).also { b.getPixels(it, 0, 24, 0, 0, 24, 30) }
    fun far(shift: Int) = all.map { it shr shift and 255 }.let { it.max() - it.min() }
    if (far(0) < 4 && far(8) < 4 && far(16) < 4) { Guard.blank(context); onState("failed") }
  }

  /** Another page is over it, and its picture's about to go: it keeps a copy, to show from the first moment you're back. */
  private fun leaveOne() {
    if (closed || !framed || loaded.isEmpty() || cover.visibility == VISIBLE || !picture.isAvailable || width <= 0 || height <= 0) return
    val k = min(1f, 720f / max(width, height))
    val copy = picture.getBitmap(max((width * k).roundToInt(), 1), max((height * k).roundToInt(), 1)) ?: return
    val v = ImageView(context).apply { setImageBitmap(copy); scaleType = ImageView.ScaleType.FIT_XY }
    left = v
    studio?.main?.post { if (left === v && v.parent == null) { addView(v, 2); fill(v, width, height) } }   // not in the middle of being taken away; a view's own post waits until it's back
  }
  /** Android says there's a new picture while it's busy drawing, and a view can't be taken away in the middle of that: hidden now, gone a moment later. */
  private fun arrived() {
    val v = left ?: return
    left = null
    v.visibility = GONE
    post { removeView(v) }
  }
  private fun fill(v: android.view.View, w: Int, h: Int) {
    v.measure(MeasureSpec.makeMeasureSpec(w, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(h, MeasureSpec.EXACTLY))
    v.layout(0, 0, w, h)
  }

  /**
   * As sharp as the screen, up to a point: past this it costs more than anyone can see. On a slow phone, half the pixels.
   * The view's really that much smaller, and drawn up to size: told to have fewer pixels than it's big, Android forgets when you come back to the app.
   */
  private fun fitPicture() {
    val k = min(1f, 2000f / maxOf(width, height, 1)) * if (eased == 2) 0.7f else 1f
    val w = max((width * k).roundToInt(), 1)
    val h = max((height * k).roundToInt(), 1)
    picture.pivotX = 0f
    picture.pivotY = 0f
    picture.scaleX = width / w.toFloat()
    picture.scaleY = height / h.toFloat()
    fill(picture, w, h)
  }

  private fun letGo() {
    val s = studio ?: return
    swap?.let { s.engine.destroySwapChain(it); s.engine.flushAndWait() }
    swap = null
    surface?.release()
    surface = null
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    StageLook.note?.invoke("${models.firstOrNull()?.slug ?: "?"} joins the window")
    studio?.over(this)
    watch()
    if (models.isNotEmpty()) refresh()
  }
  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    StageLook.note?.invoke("${models.firstOrNull()?.slug ?: "?"} leaves the window")
    Choreographer.getInstance().removeFrameCallback(this)
    ticking = false
    watch()
    if (!closed) studio?.under(this)
  }
  override fun onWindowVisibilityChanged(v: Int) { super.onWindowVisibilityChanged(v); watch(); if (v == VISIBLE) wake() }
  /** if the app dies while this is on the screen, that's worth knowing the next time */
  private fun watch() = Guard.showing(context, this, isAttachedToWindow && windowVisibility == VISIBLE)

  /** Something's moved: draw it. */
  private fun wake() {
    draws = 2
    if (ticking || !isAttachedToWindow || windowVisibility != VISIBLE) return
    ticking = true
    last = 0
    Choreographer.getInstance().postFrameCallback(this)
  }

  override fun doFrame(now: Long) {
    ticking = false
    if (closed || !isAttachedToWindow || windowVisibility != VISIBLE) return
    val since = if (last == 0L) 0f else (now - last) / 1e9f
    val printing = show?.step(min(since, 0.25f)) ?: false   // a slow phone skips a few layers rather than taking all day
    val moving = step(now, min(since, 0.05f)) || printing
    last = now
    studio?.let { if (it.pace != eased) {
      ease(it.pace)
      fitPicture()
      draws = max(draws, 1)
    } }
    val v = view
    val s = swap
    val r = studio?.renderer
    if (v != null && s != null && r != null && loaded.isNotEmpty() && (moving || draws > 0) && r.beginFrame(s, now)) {
      r.render(v)
      r.endFrame()
      drawn++
      fresh++
      if (!moving) draws--
      if (drewAt != 0L && fresh > 2) studio?.drew((now - drewAt) / 1e6f)
      drewAt = now
    }
    if (moving || draws > 0 && swap != null && loaded.isNotEmpty()) { if (!ticking) { ticking = true; Choreographer.getInstance().postFrameCallback(this) } } else drewAt = 0
  }

  // MARK: the set

  private fun setPlace(studio: Studio) {
    if (place == roomID) return
    roomID = place
    roomJob?.cancel(true)
    val id = place
    roomJob = studio.place(id, 0f) { kit ->
      if (id != roomID || closed || scene == null) { studio.leave(kit); return@place }
      fade()
      room?.drop()
      room = Place(studio, id, kit, scene!!)
      setLights(studio)
      val before = home
      if (loaded.size == models.size && loaded.isNotEmpty()) {
        // keep your angle and zoom: the view moves with the model to its new spot
        val was = framed
        val seen = target
        arrange(studio)
        if (was) {
          val by = home - before
          target = seen + by
          flight = flight?.let { f -> Flight(Shot(f.from.angle, f.from.tilt, f.from.distance, f.from.target + by), Shot(f.to.angle, f.to.tilt, f.to.distance, f.to.target + by), f.start, f.length) }
          aim()
        }
      }
      whenRoom?.let { whenRoom = null; it() }
      wake()
    }
  }

  private var propTurn = 0
  private fun setProps(studio: Studio) {
    if (things == thingsAsked) return
    thingsAsked = things
    val mine = ++propTurn
    val ids = things
    val next = arrayOfNulls<Place>(ids.size)
    var left = ids.size
    fun ready() {
      if (mine != propTurn || closed) { next.forEach { n -> if (n != null && n !in props) n.drop() }; return }
      props.filter { it !in next }.forEach { it.drop() }
      props = next.filterNotNull()
      if (loaded.size == models.size && loaded.isNotEmpty()) { arrange(studio); fly(whole(heading)) }
      wake()
    }
    if (ids.isEmpty()) { ready(); return }
    ids.forEachIndexed { i, id ->
      val old = props.find { it.id == id }
      if (old != null) { next[i] = old; if (--left == 0) ready() } else studio.place(id, if (id == "person") 0f else -0.4f) { kit ->
        val s = scene
        if (closed || s == null) studio.leave(kit) else next[i] = Place(studio, id, kit, s).also { it.show(false) }
        if (--left == 0) ready()
      }
    }
  }

  /** Room lights on, or off with a warm spotlight on the model. */
  private fun setLights(studio: Studio) {
    val shown = room?.id ?: return
    val key = "$shown $dark"
    if (key != litFor) {
      litFor = key
      val look = StageLook.now
      val k = if (dark) 0.06f else 1f
      val lm = studio.engine.lightManager
      lm.setIntensity(lm.getInstance(sun), look.sun * k * StageLook.PLAIN)
      val strength = 2f.pow(look.sky - if (dark) 3.4f else 0f)
      val old = soft
      soft = studio.soft(strength, look.fill * k * StageLook.PLAIN)
      scene?.indirectLight = soft
      old?.let(studio.engine::destroyIndirectLight)
      val c = Studio.lightFor(if (dark) "#0b0b0d" else if (shown == "studio") "#e8e6e3" else "#1a1b1e")
      back?.setColor(c[0], c[1], c[2], 1f)
      if (loaded.size == models.size && loaded.isNotEmpty()) light(studio)
    }
  }

  /** A soft change from one picture to the next. */
  private fun fade() {
    if (!framed || !picture.isAvailable || cover.visibility == VISIBLE) return
    val old = picture.getBitmap(max(width / 2, 1), max(height / 2, 1)) ?: return
    still?.let(::removeView)
    val v = ImageView(context).apply { setImageBitmap(old); scaleType = ImageView.ScaleType.FIT_XY }
    still = v
    addView(v, 2)
    fill(v, width, height)
    v.animate().alpha(0f).setStartDelay(50).setDuration(350).withEndAction { removeView(v); if (still === v) still = null }.start()
  }

  /** Stands everything where the website does (viewer.js, layout). */
  private fun arrange(studio: Studio) {
    val room = room ?: return
    val surf = room.kit.surface ?: return
    val floor = room.kit.floor ?: return
    if (loaded.isEmpty()) return
    val inStudio = room.id == "studio"
    val turns = loaded.zip(models).map { (l, m) -> foot(l, m, false).let { !m.keepsFront && it.z > it.x * 1.15f && (it.z > it.y * 0.3f || it.z > surf.d) } }
    val feet = loaded.indices.map { foot(loaded[it], models[it], turns[it]) }
    val gap = if (loaded.size > 1) 0.03f else 0f
    // a big collection stands in two rows, the tall ones behind; the first of each row goes in the middle
    val tallest = loaded.indices.sortedByDescending { feet[it].y }
    val half = (loaded.size + 1) / 2
    val rows = if (loaded.size > 5) listOf(tallest.take(half), tallest.drop(half)) else listOf(loaded.indices.toList())
    val across = rows.map { r -> r.sumOf { feet[it].x.toDouble() }.toFloat() + gap * (r.size - 1) }
    val deep = rows.map { r -> r.maxOf { feet[it].z } }
    val size = V3(across.max(), feet.maxOf { it.y }, deep.sum() + if (rows.size > 1) gap else 0f)
    val single = if (loaded.size == 1) models[0].mount else ""
    val wall = if (single == "wall") room.kit.hang else null
    val tree = (if (single == "tree") room.kit.treeHang else if (single == "treetop") room.kit.treeTop else null)
    hanging = wall != null
    room.group("hide", wall == null)
    room.group("star", !(tree != null && single == "treetop"))
    room.group("thread", tree != null && single == "tree")

    // a little over the front edge is fine; more than that and it stands on the floor
    val onFloor = wall == null && tree == null && (size.y > (if (inStudio) 0.85f else 1f) || size.x > surf.w + 0.05f || size.z > surf.d + 0.12f)
    var at = if (onFloor) V3(if (inStudio) 0f else floor.x, 0f, floor.z) else V3(surf.x, surf.y, surf.z)
    if (wall != null) at = V3(wall.x, if (size.y > wall.top - wall.min) 0f else min(wall.y, wall.top - size.y), wall.z + 0.001f)
    if (tree != null) at = V3(tree.x, if (single == "tree") tree.y - size.y else tree.y, tree.z)
    room.group("plinth", !onFloor)
    // never into the wall behind
    val behind = if (tree != null) -1e9f else if (wall != null) at.z else if (onFloor) room.kit.wallZ + 0.05f else surf.z - surf.d / 2 + 0.005f
    val first = if (rows.size > 1) max(at.z - size.z / 2, behind) + deep[0] / 2 else at.z
    rows.forEachIndexed { n, r ->
      val order = ArrayDeque<Int>()
      r.forEachIndexed { k, i -> if (k % 2 == 0) order.addFirst(i) else order.addLast(i) }
      var x = at.x - across[n] / 2
      val z = if (n == 0) first else first + (deep[0] + deep[1]) / 2 + gap
      for (i in order) {
        val l = loaded[i]
        val f = feet[i]
        l.turn = (if (turns[i]) -PI.toFloat() / 2 else 0f) + models[i].turn.rad
        l.at = V3(x + f.x / 2, at.y, if (wall != null) at.z + f.z / 2 else max(z, behind + f.z / 2))
        l.scale = models[i].scale
        x += f.x + gap
        val m = l.place()
        l.parts.forEach { studio.put(it.entity, m) }
        lamps(studio, l, models[i], f)
      }
    }
    home = loaded[0].at
    base = at.y
    fun space(i: Int) = feet[i].let { f -> Box3(loaded[i].at - V3(f.x / 2, 0f, f.z / 2), loaded[i].at + V3(f.x / 2, f.y, f.z / 2)) }
    own = space(0)
    box = own
    spread(studio)
    if (apartTo == 1f) {   // room for the pieces where they're going
      val l = loaded[0]
      for (p in l.parts) { val by = away(p); for (c in p.shape.box.corners) box = l.out(c + by).let { Box3(V3.low(box.low, it), V3.high(box.high, it)) } }
    }
    loaded[0].place().let { m -> over().forEach { it.put(m) }; show?.put(m) }
    all = loaded.indices.fold(box) { b, i -> b + space(i) }
    row = all
    if (rows.size > 1) box = all   // look at the lot, not at the first
    val aside = hanging || tree != null
    placeProps(if (aside) V3(surf.x, surf.y, surf.z) else at, if (aside) V3.ZERO else size, onFloor, surf)
    light(studio)
    if (!framed) frame() else limits()
  }

  /** its own light, when the room's are off: no shadows, so the walls glow from inside */
  private fun lamps(studio: Studio, l: Loaded, m: StageModel, f: V3) {
    val lm = studio.engine.lightManager
    val c = cos(l.turn)
    val s = sin(l.turn)
    for ((e, p) in l.lamps.zip(m.lamps)) {
      val i = lm.getInstance(e)
      val reach = f.y * 0.12f
      val q = V3(p.x - l.middle.x, p.y, p.z - l.middle.z) * m.scale
      lm.setPosition(i, l.at.x + c * q.x + s * q.z, l.at.y + q.y, l.at.z - s * q.x + c * q.z)
      lm.setIntensity(i, if (dark) StageLook.now.lamp * reach * reach * StageLook.PLAIN else 0f)
      lm.setFalloff(i, max(reach * 6, 0.12f))
    }
  }

  /** Either side of the model, then a second row in front; people stand on the floor. */
  private fun placeProps(at: V3, size: V3, onFloor: Boolean, surf: PlaceKit.Spot) {
    val gap = 0.03f
    val lo = if (onFloor) -1e9f else surf.x - surf.w / 2
    val hi = if (onFloor) 1e9f else surf.x + surf.w / 2
    var right = at.x + size.x / 2 + gap
    var left = at.x - size.x / 2 - gap
    var toRight = true
    var beside = if (onFloor) at.x - size.x / 2 - 0.35f else surf.x - surf.w / 2 - 0.55f
    val front = mutableListOf<Place>()
    fun put(p: Place, x: Float, y: Float, z: Float) {
      val b = p.kit.box
      p.at = V3(x - b.middle.x, y - b.low.y, z - b.middle.z)
      p.show(true)
      if (!hanging) all += p.box
    }
    for (p in props) {
      val w = p.kit.box.size.x
      if (p.kit.onFloor) { put(p, beside - w / 2, 0f, if (onFloor) at.z else surf.z + 0.45f); beside -= w + 0.2f; continue }
      val fitsRight = right + w <= hi
      val fitsLeft = left - w >= lo
      if (!fitsRight && !fitsLeft) { front += p; continue }
      val z = at.z + if (onFloor) 0.1f else 0f
      if (if (toRight) fitsRight || !fitsLeft else !fitsLeft) { put(p, right + w / 2, at.y, z); right += w + gap } else { put(p, left - w / 2, at.y, z); left -= w + gap }
      toRight = !toRight
    }
    if (front.isEmpty()) return
    val deep = front.maxOf { it.kit.box.size.z }
    val z = if (onFloor) at.z + size.z / 2 + deep / 2 + 0.1f else min(at.z + deep / 2 + gap + 0.05f, surf.z + surf.d / 2 - deep / 2)
    right = at.x + size.x / 2 + gap; left = at.x - size.x / 2 - gap; toRight = true
    for (p in front) {
      val w = p.kit.box.size.x
      if (if (toRight) right + w <= hi || left - w < lo else left - w < lo) { put(p, min(right + w / 2, hi - w / 2), at.y, z); right += w + gap }
      else { put(p, max(left - w / 2, lo + w / 2), at.y, z); left -= w + gap }
      toRight = !toRight
    }
  }

  private fun light(studio: Studio) {
    val lm = studio.engine.lightManager
    val size = all.size
    val r = max(size.y, max(size.x, 0.4f)) * 1.6f + 0.5f
    val s = lm.getInstance(sun)
    lm.setDirection(s, 0.9f, -1.4f, -0.8f)
    lm.setShadowOptions(s, LightManager.ShadowOptions().apply { mapSize = 2048; shadowFar = r * 5; constantBias = 0.001f; normalBias = 1f
      stable = true; lispsm = false })   // as soft everywhere as the iPhone's, and it doesn't crawl as you turn
    // the spotlight's on the models, not on whoever stands beside them
    val tall = row.size
    val far = max(tall.x, max(tall.y, tall.z))
    val centre = row.middle
    val over = V3(centre.x + far * 0.3f, row.high.y + far * 1.1f + 0.3f, centre.z + far * 0.9f + 0.3f)
    val d = (over - centre).length
    val half = min(atan((far * 0.75f + 0.05f) / d), 1.2f)
    val way = (centre - over).unit
    // ones made to be lit do it themselves: just enough to see their shape
    val lit = models.all { it.glows || it.lamps.isNotEmpty() }
    val i = lm.getInstance(spot)
    lm.setPosition(i, over.x, over.y, over.z)
    lm.setDirection(i, way.x, way.y, way.z)
    lm.setIntensity(i, if (dark) StageLook.now.spot * d * d * (if (lit) 0.1f else 1f) * StageLook.PLAIN else 0f)
    lm.setSpotLightCone(i, half * 0.4f, half)
    lm.setFalloff(i, d * 4)
    loaded.zip(models).forEach { (l, m) -> lamps(studio, l, m, foot(l, m, false)) }
  }

  // MARK: looking round it

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    val w = r - l
    val h = b - t
    fitPicture()
    for (v in listOfNotNull(cover, left, still, ruler)) fill(v, w, h)
    layOver()
    if (w to h == framedFor || loaded.isEmpty() || w <= 0 || h <= 0) return
    if (!framed) { frame(); return }
    // showing all of it? still do, from the side they'd turned it to. Closer in, stay on what they're looking at
    fitFor = framedFor
    val whole = (flight?.to?.distance ?: distance) >= whole(heading).distance * 0.97f
    fitFor = null
    if (whole) jump(whole(heading)) else { framedFor = w to h; limits(); layOver() }
    wake()
  }

  private fun frame() {
    if (width <= 0 || height <= 0) return
    jump(whole())
    framed = true
  }

  private fun limits() {
    nearest = max(all.size.length / 2 * 0.25f, 0.03f)
    furthest = max(whole().distance * 2, 2f)
  }

  /** half of what it shows, up and down, at one metre */
  private val lensHigh = tan(22f.rad / 2)
  /** the narrower way of the two, as an angle */
  private val narrow get() = min(22f.rad / 2, atan(lensHigh * width / max(height, 1)))

  private fun right(away: V3) = (-away cross V3.UP).unit

  /** Far enough back that every corner fits (viewer.js, fitDistance), clear of the bars over the top and bottom. */
  private fun fit(b: Box3, away: V3, at: V3): Float {
    val (w, h) = (fitFor ?: (width to height)).let { it.first / dp to max(it.second / dp, 1f) }
    var up = lensHigh * (1 - 2 * min(above / h, 0.3f)) * 0.92f
    var down = lensHigh * (1 - 2 * min(covered / h, 0.3f)) * 0.96f
    if (show != null) { up = lensHigh * max(1 - (above + BAR) / h, 0.35f) * 0.94f; down = up }
    val side = lensHigh * w / h * 0.92f
    val right = right(away)
    val over = right cross -away
    var d = 0f
    for (x in listOf(b.low.x, b.high.x)) for (y in listOf(b.low.y, b.high.y)) for (z in listOf(b.low.z, b.high.z)) {
      val p = V3(x, y, z) - at
      val near = p dot away
      val u = p dot over
      d = max(d, max(near + abs(p dot right) / side, near + if (u >= 0) u / up else -u / down))
    }
    return max(d, 0.08f)
  }

  /** Three-quarters from the front left and a little above; flat models from higher up. */
  private fun whole(from: V3? = null): Shot {
    val s = box.size
    val flat = ((0.5f - s.y / max(s.x, s.z)) / 0.4f).coerceIn(0f, 1f)
    val away = from ?: (if (hanging) V3(-0.3f, 0.05f, 1f) else V3(-0.5f, 0.34f + flat * 0.75f, 1f)).unit
    var at = box.middle
    val right = right(away)
    fun span(b: Box3): Pair<Float, Float> {
      val t = listOf(b.low.x, b.high.x).flatMap { x -> listOf(b.low.z, b.high.z).map { V3(x, 0f, it) dot right } }
      return t.min() to t.max()
    }
    val a = span(all)
    val m = span(box)
    val cap = (m.second - m.first) / 3
    at += right * ((a.first + a.second) / 2 - (at dot right)).coerceIn(-cap, cap)
    return raised(Shot(atan2(away.x, away.z), asin(away.y), fit(all, away, at), at))
  }

  /** The same look, with what it's looking at in the middle of what's left above the printing buttons. */
  private fun raised(s: Shot): Shot {
    if (show == null || height <= 0) return s
    val away = way(s.angle, s.tilt)
    val over = right(away) cross -away
    val off = (BAR - above) / (height / dp)
    return Shot(s.angle, s.tilt, s.distance, s.target - over * (off * s.distance * lensHigh))
  }

  /** Named views, for the menu and TalkBack. */
  fun look(name: String) {
    if (loaded.isEmpty()) return
    val s = box.size
    var at = box.middle
    var d: Float? = null
    val away = when (name) {
      "front" -> V3(0f, 0.08f, 1f)
      "side" -> if (hanging) V3(1f, 0.08f, 0.35f) else V3(1f, 0.08f, 0.02f)
      "back" -> if (hanging) V3(0.6f, 0.12f, 1f) else V3(-0.3f, 0.12f, -1f)
      "top" -> V3(0.001f, 1f, 0.25f)
      "detail" -> {
        at = V3(at.x, box.high.y - s.y * 0.12f, at.z)
        d = max(s.x, max(s.z, s.y * 0.25f)) * 0.8f / sin(narrow) * 1.1f
        V3(0.35f, 0.15f, 1f)
      }
      "base" -> {
        at = V3(at.x, box.low.y + min(s.y, max(s.x, s.z)) * 0.3f, at.z)
        d = max(s.x, s.z) * 0.8f / sin(narrow) * 1.1f
        V3(-0.35f, 0.25f, 1f)
      }
      "room" -> { d = max(s.length / 2 / sin(narrow) * 2.7f, 2.2f); V3(0.35f, 0.3f, 1f) }
      else -> { fly(whole()); return }
    }.unit
    fly(Shot(atan2(away.x, away.z), asin(away.y), d ?: fit(box, away, at), at))
  }

  /** The way you're looking from now, and the way you will be once it stops moving. */
  private val facing get() = way(angle, tilt)
  private val heading get() = way(flight?.to?.angle ?: angle, flight?.to?.tilt ?: tilt)
  private fun way(a: Float, t: Float) = V3(sin(a) * cos(t), sin(t), cos(a) * cos(t))

  private fun jump(s: Shot) {
    flight = null
    angle = s.angle; tilt = s.tilt; distance = s.distance; target = s.target
    framedFor = width to height
    limits()
    aim()
  }

  /** they've asked their phone not to move things about */
  private val calm get() = Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f

  private fun fly(to: Shot, length: Float = 0.6f) {
    drift = 0f to 0f
    framedFor = width to height
    if (calm) { jump(to); return }
    val round = 2 * PI.toFloat()
    val by = (to.angle - angle).let { it - round * (it / round).roundToInt() }   // the short way round
    flight = Flight(Shot(angle, tilt, distance, target), Shot(angle + by, to.tilt, to.distance, to.target), System.nanoTime(), length)
    limits()
    wake()
  }

  /** The first sight of it: a slow quarter-step round to its best side. */
  private fun arrive() {
    if (calm || width <= 0) return
    val to = whole()
    angle = to.angle - 0.5f; tilt = to.tilt; distance = to.distance * 1.12f; target = to.target
    fly(to, 1.4f)
  }

  /** Moves it on; true while there's more to come. */
  private fun step(now: Long, dt: Float): Boolean {
    val moving = apartAt != apartTo
    if (moving) {
      apartAt = if (apartTo > apartAt) min(apartTo, apartAt + dt / 1.1f) else max(apartTo, apartAt - dt / 1.1f)
      studio?.let(::spread)
    }
    return look(now, dt) || moving
  }
  private fun look(now: Long, dt: Float): Boolean {
    val f = flight
    if (f != null) {
      val t = ((now - f.start) / 1e9f / f.length).coerceIn(0f, 1f)
      val k = 1 - (1 - t).pow(3)
      fun mix(a: Float, b: Float) = a + (b - a) * k
      angle = mix(f.from.angle, f.to.angle); tilt = mix(f.from.tilt, f.to.tilt); distance = mix(f.from.distance, f.to.distance)
      target = f.from.target + (f.to.target - f.from.target) * k
      if (t >= 1) flight = null
      aim()
      return true
    }
    if (hypot(drift.first, drift.second) > 0.02f) {
      angle += drift.first * dt
      tilt += drift.second * dt
      val k = 0.03f.pow(dt)   // dies away in under a second, like a list
      drift = drift.first * k to drift.second * k
      aim()
      return true
    }
    drift = 0f to 0f
    return false
  }

  private fun lens() {
    if (high > 0) eye?.setProjection(22.0, wide.toDouble() / high, max(distance / 200, 0.002f).toDouble(), 60.0, Camera.Fov.VERTICAL)
    view?.setDynamicLightingOptions(max(distance / 50, 0.01f), distance + 8)   // how near and how far a lamp can be seen to light anything
  }

  private fun aim() {
    if (hanging) angle = angle.coerceIn(-1.3f, 1.3f)   // no way round behind a wall
    // never below what it stands on
    tilt = tilt.coerceIn(asin(((base + 0.005f - target.y) / max(distance, 0.01f)).coerceIn(-1f, 1f)), 1.5f)
    val from = target + facing * distance
    lens()
    eye?.lookAt(from.x.toDouble(), from.y.toDouble(), from.z.toDouble(), target.x.toDouble(), target.y.toDouble(), target.z.toDouble(), 0.0, 1.0, 0.0)
    clear(from)
    layOver()
    fadeLines()
  }

  /** Hides furniture that's between you and the model. */
  private fun clear(from: V3) {
    val room = room ?: return
    val s = box.size
    val points = listOf(0.15f, 0.5f, 0.85f).flatMap { x -> listOf(0.2f, 0.55f, 0.9f).flatMap { y -> listOf(0.15f, 0.5f, 0.85f).map { z -> V3(box.low.x + s.x * x, box.low.y + s.y * y, box.low.z + s.z * z) } } }
    /** where the line to p goes into a box and comes out again, 0 to 1; near past far when it misses */
    fun through(b: Box3, p: V3): Pair<Float, Float>? {
      val d = p - from
      var near = 0f
      var far = 1f
      for (i in 0..2) {
        if (abs(d[i]) < 1e-6f) { if (from[i] < b.low[i] || from[i] > b.high[i]) return null else continue }
        val a = (b.low[i] - from[i]) / d[i]
        val c = (b.high[i] - from[i]) / d[i]
        near = max(near, min(a, c))
        far = min(far, max(a, c))
        if (near > far) return null
      }
      return near to far
    }
    // only things wholly in front: a garland it stands in isn't in the way
    val front = points.map { through(box, it)?.first ?: 1f }
    fun blocks(b: Box3) = points.indices.any { i -> through(b, points[i])?.let { it.second < front[i] } ?: false }
    for (u in room.units) room.unit(u, u.boxes.none(::blocks))
    if (!hanging) for (a in room.art) room.art(a, !blocks(a.box))   // seen from behind, the wall's gone and the picture on it isn't
    for (p in props) p.show(!blocks(p.box))
  }

  // MARK: fingers

  private var fingers = 0
  private var middle = 0f to 0f
  private var spread = 0f
  private var going = false
  private var speed: VelocityTracker? = null
  private var tapped = 0L
  private var tappedAt = 0f to 0f
  private var downAt = 0f to 0f
  private val slop = ViewConfiguration.get(context).scaledTouchSlop
  private val slopTwice = ViewConfiguration.get(context).scaledDoubleTapSlop

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(e: MotionEvent): Boolean {
    if (loaded.isEmpty()) return false
    val lifted = if (e.actionMasked == MotionEvent.ACTION_POINTER_UP) e.actionIndex else -1
    val down = (0 until e.pointerCount).filter { it != lifted }
    val mid = down.map { e.getX(it) }.average().toFloat() to down.map { e.getY(it) }.average().toFloat()
    val apart = if (down.size < 2) 0f else down.map { hypot(e.getX(it) - mid.first, e.getY(it) - mid.second) }.average().toFloat()
    when (e.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        parent?.requestDisallowInterceptTouchEvent(true)
        flight = null
        drift = 0f to 0f
        going = false
        downAt = mid
        speed?.recycle()
        speed = VelocityTracker.obtain()
      }
      MotionEvent.ACTION_MOVE -> {
        // from where it was last, not from here: a busy phone hands over a whole swipe as one movement
        if (!going && (down.size > 1 || hypot(mid.first - downAt.first, mid.second - downAt.second) > slop)) going = true
        if (going) {
          val x = (mid.first - middle.first) / dp
          val y = (mid.second - middle.second) / dp
          if (down.size == 1) { angle -= x * 0.008f; tilt += y * 0.006f } else {
            val k = 2 * distance * lensHigh / max(height / dp, 1f)
            val by = V3(cos(angle), 0f, -sin(angle)) * (-x * k) + V3(0f, y * k, 0f)
            val t = target + by
            target = V3(t.x.coerceIn(all.low.x - 0.3f, all.high.x + 0.3f), t.y.coerceIn(all.low.y - 0.3f, all.high.y + 0.3f), t.z.coerceIn(all.low.z - 0.3f, all.high.z + 0.3f))
            if (spread > dp && apart > dp) distance = (distance * spread / apart).coerceIn(nearest, furthest)
          }
          aim()
          wake()
        }
      }
      MotionEvent.ACTION_UP -> {
        speed?.addMovement(e)
        if (going && fingers == 1 && !calm) speed?.let {
          it.computeCurrentVelocity(1000)
          drift = (-it.xVelocity / dp * 0.008f).coerceIn(-9f, 9f) to (it.yVelocity / dp * 0.006f).coerceIn(-4f, 4f)
          wake()
        }
        if (!going && picking) tap(e.x, e.y)
        else if (!going) {
          if (e.eventTime - tapped < ViewConfiguration.getDoubleTapTimeout() && hypot(e.x - tappedAt.first, e.y - tappedAt.second) < slopTwice) { tapped = 0; doubleTapped(e.x, e.y) }
          else { tapped = e.eventTime; tappedAt = e.x to e.y }
        }
      }
    }
    if (e.actionMasked == MotionEvent.ACTION_UP || e.actionMasked == MotionEvent.ACTION_CANCEL) { speed?.recycle(); speed = null; fingers = 0; going = false; return true }
    if (down.size != fingers) { speed?.clear(); if (fingers > 0) going = down.size > 1 || going }
    speed?.addMovement(e)
    fingers = down.size
    middle = mid
    spread = apart
    return true
  }

  /** The line out from your eye through a spot on the picture. */
  private fun line(x: Float, y: Float): V3 {
    val right = right(facing)
    val up = right cross -facing
    return -facing + right * ((x / width * 2 - 1) * lensHigh * width / max(height, 1)) + up * ((1 - y / height * 2) * lensHigh)
  }

  /** Where that line first meets one of the models. */
  private fun hit(from: V3, way: V3): V3? {
    var best = Float.MAX_VALUE
    for (l in loaded) {
      // into the file's own millimetres
      val o = l.into(from)
      val d = l.inward(way) * (1 / l.scale)
      val out = floatArrayOf(best, 0f, 0f, 0f)
      for (p in l.built.parts) if (Native.ray(p.shape.raw, floatArrayOf(o.x, o.y, o.z, d.x, d.y, d.z), out) >= 0) best = out[0]
    }
    return if (best < Float.MAX_VALUE) from + way * best else null
  }

  /** In to where you tapped, or back out - as Photos does. */
  private fun doubleTapped(x: Float, y: Float) {
    val out = whole()
    val spot = if (distance > out.distance * 0.7f) hit(target + facing * distance, line(x, y)) else null
    if (spot == null) fly(out) else fly(Shot(angle, tilt, max(distance * 0.42f, nearest), spot), 0.45f)
  }

  // MARK: comments on a design

  private val dots = LinkedHashMap<String, Dot>()
  /** the face they tapped, lit up while they write about it; and which tap that was */
  private var lit: Film? = null
  private var taps = 0
  private var changeShown: String? = null
  private var changeJob: Future<*>? = null
  private var changed: List<Film> = emptyList()
  /** just clear of the model, or the two flicker */
  private val clearOf get() = loaded[0].size.y * 0.0008f
  /** everything laid over the first model, which goes where it goes */
  private fun over() = changed + listOfNotNull(lit)
  private fun box(told: FloatArray) = Box3(V3(told[0], told[1], told[2]), V3(told[3], told[4], told[5]))
  private fun way(told: FloatArray) = V3(told[6], told[7], told[8])

  fun tap(x: Float, y: Float) {
    val studio = studio ?: return
    val l = loaded.firstOrNull() ?: return
    val from = l.into(target + facing * distance)
    val at = l.into(target)
    val d = l.inward(line(x, y)) * (1 / l.scale)
    val out = clearOf
    val mine = ++taps
    // a big model takes a slow phone a moment to look through: not while it should be drawing
    l.built.users++
    studio.work({
      val got = floatArrayOf(Float.MAX_VALUE, 0f, 0f, 0f)
      var which = -1
      var on: Shape? = null
      for (p in l.built.parts) { val n = Native.ray(p.shape.raw, floatArrayOf(from.x, from.y, from.z, d.x, d.y, d.z), got); if (n >= 0) { which = n; on = p.shape } }
      on?.let {
        val told = FloatArray(10)
        val face = Native.face(it.raw, which, out, told)   // the whole flat face round it
        Triple(StageSpot(from + d * got[0], V3(got[1], got[2], got[3]), from, at, told[9]), face, told)
      }
    }, {}) { r ->
      studio.leave(l.built)
      val (spot, face, told) = r.getOrNull() ?: run { if (r.isSuccess) buzz(false); return@work }
      if (closed || mine != taps || l !in loaded || !picking) { face?.let(Native::free); return@work }
      buzz(true)
      onPick(spot)
      unlight()
      if (face != null) lit = Film(studio, scene!!, face, null, box(told), "#ff9d1a", 0.6f).also { it.put(l.place()) }
      wake()
    }
  }
  private fun buzz(yes: Boolean) {
    performHapticFeedback(if (android.os.Build.VERSION.SDK_INT < 30) android.view.HapticFeedbackConstants.VIRTUAL_KEY else if (yes) android.view.HapticFeedbackConstants.CONFIRM else android.view.HapticFeedbackConstants.REJECT)
  }
  private fun unlight() { lit?.drop(); lit = null }

  /** The middle of the top of it, for something said about all of it. In the file's own millimetres, like a tap. */
  fun top(): StageSpot? {
    val l = loaded.firstOrNull() ?: return null
    return StageSpot(l.into(V3(box.middle.x, box.high.y, box.middle.z)), l.inward(V3.UP), l.into(target + facing * distance), l.into(target))
  }

  /** The way you're looking, in the file's own directions: what the map needs to show the real one from the same side. */
  fun bearing(): V3? = loaded.firstOrNull()?.inward(-facing)

  /** Where something in the room is on the picture; null when it's behind you. */
  private fun seen(p: V3): Pair<Float, Float>? {
    val to = p - (target + facing * distance)
    val deep = -(to dot facing)
    if (deep < 0.01f || width <= 0 || height <= 0) return null
    val right = right(facing)
    val up = right cross -facing
    val k = height / (2 * deep * lensHigh)
    return width / 2f + (to dot right) * k to height / 2f - (to dot up) * k
  }

  /** Everything drawn over the picture: the sizes, the slider, and numbered discs where the comments are. The ones round the back fade. */
  private fun layOver() {
    layPrint()
    layRuler()
    layRider()
    val l = loaded.firstOrNull()
    if (l == null || !framed || height <= 0) { dots.values.forEach { it.visibility = GONE }; return }
    if (dots.keys.any { id -> pins.none { it.id == id } }) dots.keys.filter { id -> pins.none { it.id == id } }.forEach { removeView(dots.remove(it)) }
    if (lit != null && !picking && pins.none { it.id == "new" }) { unlight(); wake() }
    val from = target + facing * distance
    val wide = (44 * dp).roundToInt()
    for (p in pins) {
      val d = dots.getOrPut(p.id) { Dot(context, p.id) { onPin(p.id) }.also(::addView) }
      d.say(p)
      if (d.width != wide || d.isLayoutRequested) fill(d, wide, wide)
      val at = l.out(p.point)
      d.alpha = if (l.outward(p.normal) dot (at - from) < 0) 1f else 0.3f
      val on = seen(at)
      d.visibility = if (on == null) GONE else VISIBLE
      if (on != null) { d.translationX = on.first - wide / 2f; d.translationY = on.second - wide / 2f }
    }
  }

  /** Goes to a spot on the model and looks straight at it, near enough. */
  fun show(point: V3, normal: V3) {
    val l = loaded.firstOrNull() ?: return
    val s = box.size
    val away = (l.outward(normal).unit * 0.8f + heading).unit
    val d = max(max(s.x, max(s.y, s.z)) * 0.18f, min(s.x, s.z) * 0.6f) / sin(narrow)
    fly(Shot(atan2(away.x, away.z), asin(away.y.coerceIn(-1f, 1f)), d.coerceIn(nearest, furthest), l.out(point)))
  }

  /** Turns to one side of it, with all of it in view: the side a photo was taken from. way: out from it, in the file's own directions. */
  fun face(way: V3) {
    val away = (loaded.firstOrNull() ?: return).outward(way).unit
    if (hanging || (away.x == 0f && away.z == 0f)) return
    fly(whole(away), 0.9f)
  }

  /** Orange where it's new, faint red where something went. */
  private fun setChange(studio: Studio) {
    if (change == changeShown) return
    changeShown = change
    changeJob?.cancel(true)
    changed.forEach { it.drop() }
    changed = emptyList()
    val url = change ?: return
    val l = loaded[0]
    changeJob = studio.change(url, l.slug, clearOf) { all ->
      if (closed || l !in loaded || url != changeShown) { all.forEach { it?.first?.let(Native::free) }; return@change }
      changed = all.zip(listOf("#ff9d1a" to 0.65f, "#e0303a" to 0.3f)).mapNotNull { (a, look) -> a?.let { (film, told) -> Film(studio, scene!!, film, null, box(told), look.first, look.second).also { it.put(l.place()) } } }
      if (changed.isNotEmpty()) find(l, all.filterNotNull().firstOrNull { way(it.second) != V3.ZERO }?.second?.let(::way) ?: V3.ZERO)
      wake()
    }
  }

  /** Turns to the change, which may be tiny or round the back. way: the way most of it faces. */
  private fun find(l: Loaded, way: V3) {
    val b = changed.map { it.box }.reduce { a, c -> a + c }
    val s = box.size
    val away = if (way != V3.ZERO) (l.outward(way) + heading * 0.6f).unit else heading
    val near = max(b.size.length * l.scale * 0.8f, max(s.x, max(s.y, s.z)) * 0.12f) / sin(narrow)
    val whole = whole(away)
    fly(if (near >= whole.distance * 0.9f) whole else Shot(atan2(away.x, away.z), asin(away.y.coerceIn(-1f, 1f)), max(near, nearest), l.out(b.middle)))
  }

  // MARK: the closer looks

  /** from together (0) to pulled apart (1): now, and where it's going */
  private var apartAt = 0f
  private var apartTo = 0f
  /** the edges, and the piece each lot belongs to */
  private var strips: List<Pair<Piece, Film>> = emptyList()
  private var linesShown = false
  private var linesTurn = 0

  private fun away(p: Piece) = p.piece?.let { models.firstOrNull()?.pieces?.getOrNull(it) } ?: V3.ZERO

  /** The first model's pieces and the lines on them, as far apart as they've got. */
  private fun spread(studio: Studio) {
    val l = loaded.firstOrNull() ?: return
    val t = apartAt
    val k = if (t < 0.5f) 4 * t * t * t else 1 - (2 - 2 * t).pow(3) / 2
    for (p in l.parts) studio.put(p.entity, l.place(away(p) * k))
    for ((p, s) in strips) s.put(l.place(away(p) * k))
  }

  /** The edges of everything on it, as the website's Lines button draws them. */
  private fun setLines(studio: Studio) {
    if (lines == linesShown) return
    dropLines()
    linesShown = lines
    if (!lines) return
    val l = loaded[0]
    val tall = max(l.size.x, max(l.size.y, l.size.z))
    val degrees = max(40f, models[0].crease + 10)
    val total = l.parts.sumOf { it.shape.corners.toLong() }
    val mine = linesTurn
    for (p in l.parts) {
      // a phone draws a couple of hundred thousand of them easily, a cheap one fewer; past that, the longest say the most
      val most = max(studio.edges * p.shape.corners / max(total, 1), 1000).toInt()
      l.built.users++
      studio.work({ Native.edges(p.shape.raw, degrees, tall * 0.0004f, tall * 0.0003f, most) }, {}) { r ->
        studio.leave(l.built)
        val (points, corners) = r.getOrNull() ?: return@work
        if (closed || mine != linesTurn || l !in loaded) { Native.free(points); Native.free(corners); return@work }
        strips = strips + (p to Film(studio, scene!!, points, corners, p.shape.box, "#1f3373", 1f))
        spread(studio)
        fadeLines()
        wake()
      }
    }
  }
  private fun dropLines() {
    linesTurn++
    strips.forEach { it.second.drop() }
    strips = emptyList()
    linesShown = false
  }

  /** From far off, a grid of windows packs into solid blue and hides the shape, so they fade a little until a millimetre is 3 points wide. */
  private fun fadeLines() {
    if (strips.isEmpty()) return
    val wide = height / dp / (2 * lensHigh * max(distance, 0.01f)) * models[0].scale
    val clear = ((wide / 3).coerceIn(0.7f, 1f) * 20).roundToInt() / 20f
    strips.forEach { it.second.clear = clear }
  }

  /** How tall, wide and deep it is, on lines beside it that stay on the side you're looking from. */
  private fun layRuler() {
    val on = measure.isNotEmpty() && framed && loaded.size == models.size && loaded.isNotEmpty() && height > 0
    ruler.visibility = if (on) VISIBLE else GONE
    if (!on) return
    val low = own.low
    val high = own.high
    val s = own.size
    val gap = max(s.x, max(s.y, s.z)) * 0.05f + 0.003f
    val way = facing
    val near = V3(if (way.x >= 0) high.x + gap else low.x - gap, low.y, if (way.z >= 0) high.z + gap else low.z - gap)
    val far = V3(if (way.x >= 0) low.x - gap else high.x + gap, low.y, if (way.z >= 0) low.z - gap else high.z + gap)
    // up whichever outside corner is on the left; the slider's on the right
    val one = V3(near.x, low.y, far.z)
    val two = V3(far.x, low.y, near.z)
    val foot = if ((seen(one)?.first ?: 0f) < (seen(two)?.first ?: 0f)) one else two
    val ends = listOf(Triple(foot, V3(foot.x, high.y, foot.z), s.y), Triple(V3(low.x, low.y, near.z), V3(high.x, low.y, near.z), s.x), Triple(V3(near.x, low.y, low.z), V3(near.x, low.y, high.z), s.z))
    ruler.lines = ends.mapIndexed { i, (from, to, size) ->
      val a = seen(from)
      val b = seen(to)
      if (a == null || b == null || hypot(b.first - a.first, b.second - a.second) <= 14 * dp) null else {   // or end on
        val x = (a.first + b.first) / 2
        val y = (a.second + b.second) / 2
        val words = if (measure == "in") "%.1f in".format(size * 39.3701f) else "%.1f cm".format(size * 100)
        val floor = show?.bar?.let { it.top - 16 * dp } ?: Float.MAX_VALUE   // clear of the printing buttons
        Ruler.Line(a.first, a.second, b.first, b.second, words, x, if (i > 0) min(y + 16 * dp, floor) else y, x in 0f..width.toFloat() && y in above * dp..height - (covered - 60) * dp)
      }
    }
  }

  // MARK: up and down a tall one

  /** Where the slider goes: from a fifth of the way up to a fifth from the top, so either end shows all of the crown or the entrance. */
  private val rideLow get() = own.low.y + own.size.y * 0.2f
  private val rideHigh get() = own.high.y - own.size.y * 0.2f

  private fun layRider() {
    val s = own.size
    val on = rides && !prints && framed && !hanging && loaded.isNotEmpty() && s.y > max(s.x, s.z) * 2.5f && apartTo == 0f && height > 0
    rider.visibility = if (on) VISIBLE else GONE
    if (!on) return
    val top = above + 16
    val bottom = height / dp - covered - 8
    val tall = (bottom - top).coerceIn(100f, 260f)
    val x = width - (46 * dp).roundToInt()
    val y = ((top + bottom - tall) / 2 * dp).roundToInt()
    val w = (44 * dp).roundToInt()
    val h = (tall * dp).roundToInt()
    if (rider.left != x || rider.top != y || rider.width != w || rider.height != h) {
      rider.measure(MeasureSpec.makeMeasureSpec(w, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(h, MeasureSpec.EXACTLY))
      rider.layout(x, y, x + w, y + h)
    }
    if (!rider.held) rider.at = ((target.y - rideLow) / max(rideHigh - rideLow, 0.001f)).coerceIn(0f, 1f)
  }

  /** Up and down the tower. From a view of all of it, come in first, or it would only slide the picture about. */
  fun rideTo(t: Float, start: Boolean = false) {
    val y = rideLow + t.coerceIn(0f, 1f) * (rideHigh - rideLow)
    // two fifths of it between the bars, so the very top and the very foot both show at the ends
    val open = max(1 - (above + covered) / max(height / dp, 1f), 0.4f)
    val close = 0.42f * own.size.y / open / (2 * lensHigh)
    val f = flight
    if (start) {
      val c = own.middle
      val far = f?.to?.distance ?: distance
      val come = far > close * 1.25f
      fly(Shot(angle, min(tilt, 0.3f), if (come) max(close, nearest) else far, if (come) V3(c.x, y, c.z) else V3(target.x, y, target.z)), 0.4f)
    } else if (f != null) f.to = Shot(f.to.angle, f.to.tilt, f.to.distance, V3(f.to.target.x, y, f.to.target.z)) else { target = V3(target.x, y, target.z); aim() }
    wake()
  }

  // MARK: being printed

  internal var show: PrintShow? = null
    private set
  private var showColours: List<StageColour> = emptyList()
  /** how far it had got when another page came over this one, to carry on from */
  private var printed: Double? = null

  private fun setPrint(studio: Studio) {
    if (!prints || loaded.isEmpty() || loaded.size != models.size) {
      val was = show != null
      stopPrint()
      if (!prints) { printed = null; if (was && framed) fly(whole(heading)) }
      return
    }
    val l = loaded[0]
    val m = models[0]
    if (show == null) {
      val back = printed
      printed = null
      val new = PrintShow(context, studio, scene!!, l.built, l.parts.map { it.entity to it.stuff }, l.built.box, m.scale * 1000, minutes, back, calm) { at -> l.parts.forEach { studio.put(it.entity, at) }; over().forEach { it.put(at) } }
      show = new
      showColours = emptyList()
      new.fall = { l.inward(-right(facing)) }
      new.onWake = ::wake
      new.onClose = ::come
      new.onFail = { words -> buzz(false); announceForAccessibility(words) }
      new.bar.stop.setOnClickListener { onStop() }
      addView(new.bar)
      addView(new.slider)
      new.put(l.place())
      if (framed && back == null) fly(whole(heading))   // all of it, over the buttons
    }
    show?.resize(m.scale * 1000, minutes)
    val colours = l.parts.map { m.colour(it) }
    if (colours == showColours) return
    showColours = colours
    show?.colour(colours.map { Plastic.of(it) })
  }

  private fun stopPrint() {
    show?.stop()
    show = null
    showColours = emptyList()
  }

  private fun layPrint() {
    val show = show ?: return
    val on = framed && height > 0
    show.bar.visibility = if (on) VISIBLE else GONE
    show.slider.visibility = show.bar.visibility
    if (!on) return
    fun lay(v: android.view.View, x: Float, y: Float, w: Float, h: Float) {
      val (l, t) = (x * dp).roundToInt() to (y * dp).roundToInt()
      val (wide, high) = (w * dp).roundToInt() to (h * dp).roundToInt()
      if (v.left == l && v.top == t && v.width == wide && v.height == high && !v.isLayoutRequested) return
      v.measure(MeasureSpec.makeMeasureSpec(wide, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(high, MeasureSpec.EXACTLY))
      v.layout(l, t, l + wide, t + high)
    }
    val wide = min(364f, width / dp - 32)
    val foot = height / dp - 36
    lay(show.bar, (width / dp - wide) / 2, foot - 52, wide, 52f)
    val top = above + 16
    val bottom = foot - 52 - 14
    val tall = (bottom - top).coerceIn(100f, 260f)
    lay(show.slider, width / dp - 46, (top + bottom - tall) / 2, 44f, tall)
  }

  /** Down to the layer it's on, from above, to see each line; or back to all of it. */
  private fun come(close: Boolean) {
    val show = show ?: return
    if (!framed) return
    if (!close) { fly(whole(heading)); return }
    val (middle, reach) = show.layer
    val to = raised(Shot(flight?.to?.angle ?: angle, 0.8f, max(reach * models[0].scale / sin(narrow) * 1.15f, nearest), loaded[0].out(middle)))
    if (show.slider.held) jump(to) else fly(to, 0.9f)
  }

  // MARK: TalkBack

  private val sides = listOf("Front", "Front right", "Right side", "Back right", "Back", "Back left", "Left side", "Front left")
  private val views = listOf("front" to "Front", "side" to "Side", "back" to "Back", "top" to "Top", "whole" to "Whole model")

  override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
    super.onInitializeAccessibilityNodeInfo(info)
    val side = sides[(((flight?.to?.angle ?: angle) / (PI.toFloat() / 4)).roundToInt() % 8 + 8) % 8]
    info.className = "android.widget.SeekBar"   // so a swipe up or down turns it
    info.contentDescription = listOfNotNull(name, show?.words, side).joinToString(", ")
    show?.let { s -> listOf(if (s.playing) "Pause" else "Play", if (s.close) "Whole print" else "Line by line", "Stop watching it print", "Up a tenth").forEachIndexed { i, words ->
      info.addAction(AccessibilityNodeInfo.AccessibilityAction(0x0d000100 + i, words)) } }
    info.isScrollable = true
    info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD)
    info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD)
    views.forEachIndexed { i, (_, words) -> info.addAction(AccessibilityNodeInfo.AccessibilityAction(0x0d000000 + i, words)) }
  }

  override fun performAccessibilityAction(action: Int, arguments: Bundle?): Boolean {
    val by = when (action) { AccessibilityNodeInfo.ACTION_SCROLL_FORWARD -> 1; AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD -> -1; else -> 0 }
    if (by != 0) { fly(Shot((flight?.to?.angle ?: angle) + by * PI.toFloat() / 4, tilt, distance, target)); return true }
    show?.let { s ->
      when (action - 0x0d000100) {
        0 -> { s.press(); return true }
        1 -> { s.change(); return true }
        2 -> { onStop(); return true }
        3 -> { s.go(min((s.at / s.layers).toFloat() + 0.1f, 1f)); return true }
      }
    }
    val v = views.getOrNull(action - 0x0d000000) ?: return super.performAccessibilityAction(action, arguments)
    look(v.first)
    return true
  }

  // MARK: a picture to share

  /** What's on the screen now, drawn once more at its best: a slow phone may be showing less (Studio.pace). Without the discs and sizes, as the iPhone's. */
  fun picture(done: (android.graphics.Bitmap?) -> Unit) {
    val s = studio
    val v = view
    if (s == null || v == null || loaded.isEmpty() || width <= 0 || height <= 0) { done(null); return }
    val k = min(1f, 2000f / max(width, height))
    val w = (width * k).roundToInt()
    val h = (height * k).roundToInt()
    try {
      val sheet = s.engine.createSwapChain(w, h, SwapChainFlags.CONFIG_READABLE)
      val step = eased
      ease(0)
      v.viewport = Viewport(0, 0, w, h)
      s.renderer.beginFrame(sheet, 0)   // it may say to miss this one, to catch up. There's only the one
      s.renderer.render(v)
      val pixels = Studio.direct(w * h * 4)
      s.renderer.readPixels(0, 0, w, h, Texture.PixelBufferDescriptor(pixels, Texture.Format.RGBA, Texture.Type.UBYTE, 1, 0, 0, 0, s.main) {
        pixels.rewind()
        val b = android.graphics.Bitmap.createBitmap(w, h, android.graphics.Bitmap.Config.ARGB_8888)
        b.copyPixelsFromBuffer(pixels)
        b.setHasAlpha(false)
        done(b)
      })
      s.renderer.endFrame()
      s.engine.destroySwapChain(sheet)
      ease(step)
      v.viewport = Viewport(0, 0, wide, high)
      drewAt = 0
      wake()
    } catch (e: Exception) {
      android.util.Log.w("Drakey3D", "no picture that way", e)
      done(if (picture.isAvailable) picture.bitmap else null)
    }
  }

  // MARK: for a test

  /** nothing's moving, and it's all here */
  val rests get() = loaded.isNotEmpty() && flight == null && !ticking && swap != null && drawn > 0 && show?.settled != false
  /** waits for the graphics chip to finish what it's been given */
  fun settle() { studio?.engine?.flushAndWait() }
  val triangles get() = loaded.sumOf { l -> l.built.parts.sumOf { it.corners.indexCount } } / 3
  /** how long the graphics chip takes over one picture, in ms: all of it, or with something left out ("shadows", "smooth", "casting": the models' own shadows, "pixels": three quarters of them) */
  fun cost(without: String): Float {
    val s = studio ?: return 0f
    val v = view ?: return 0f
    val on = swap ?: return 0f
    val casts = s.engine.renderableManager
    fun set(out: String) {
      v.isShadowingEnabled = s.shadows && out != "shadows"
      v.multiSampleAntiAliasingOptions = v.multiSampleAntiAliasingOptions.apply { enabled = out != "smooth" }
      for (l in loaded) for (p in l.parts) casts.setCastShadows(casts.getInstance(p.entity), out != "casting")
      v.viewport = if (out == "pixels") Viewport(0, 0, wide / 2, high / 2) else Viewport(0, 0, wide, high)
    }
    fun one() { while (!s.renderer.beginFrame(on, System.nanoTime())) s.engine.flushAndWait(); s.renderer.render(v); s.renderer.endFrame(); s.engine.flushAndWait() }
    set(without)
    one()   // the first makes what it needs
    val began = System.nanoTime()
    repeat(2) { one() }
    return ((System.nanoTime() - began) / 2e6f).also { set("") }
  }
  val health get() = "window $isAttachedToWindow, ${wide}x$high, surface ${swap != null}, models ${loaded.size}, room ${room?.id}, drawn $drawn, step $eased, at %.3f %.3f %.3f, looking at %.3f %.3f %.3f".format(angle, tilt, distance, target.x, target.y, target.z)
  /** what's over the picture, and what's in it */
  val showing get() = "${if (cover.visibility == VISIBLE) "covered" else "clear"}, still ${left?.let { "${if (it.parent != null) "up" else "not up"} ${((it.drawable as? android.graphics.drawable.BitmapDrawable)?.bitmap?.getPixel(4, 4) ?: 0).toUInt().toString(16)}" } ?: "none"}, drawn $fresh here, time ${picture.surfaceTexture?.timestamp}, models ${loaded.size}, framed $framed"
  fun held() = studio?.held ?: "nothing"
}
