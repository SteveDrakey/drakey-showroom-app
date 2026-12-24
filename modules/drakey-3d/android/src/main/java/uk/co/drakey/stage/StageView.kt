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
)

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
  /** a slider up the side of a tall one, to look up and down it */
  var rides = false
  /** what TalkBack calls it */
  var name = "3D model"
  /** dp at the bottom that buttons cover, and at the top that the bars do */
  var covered = 92f
  var above = 0f

  private class Piece(val slot: Int, val piece: Int?, val entity: Int, val stuff: MaterialInstance)
  private class Loaded(val slug: String, val built: Built, val parts: List<Piece>, val lamps: List<Int>) {
    var at = V3.ZERO
    var turn = 0f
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
  /** over it until there's something on it, or it'd be black */
  private val cover = android.view.View(context)
  /** the last picture, over a change of room, to fade from */
  private var still: ImageView? = null
  /** another page went over this one: a picture of how it was, for when you come back to it, until it's drawing again */
  private var left: ImageView? = null
  private companion object { /** looked at the first picture, once each time the app's started */ var checked = false }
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
      val resized = framed && models.map { it.scale } != scales
      val far = flight?.to?.distance ?: distance
      val fitted = resized && far >= whole(heading).distance * 0.97f
      val before = box.middle
      val seen = flight?.to?.target ?: target
      val grew = models[0].scale / (scales.firstOrNull() ?: models[0].scale)
      dress(studio)
      arrange(studio)
      if (resized) {
        // keep the zoom, so a bigger size looks bigger; step back only if it no longer fits. Close in, stay on the same spot
        val to = whole(heading)
        fly(Shot(to.angle, to.tilt, if (!fitted || to.distance < far) far else to.distance, if (!fitted) box.middle + (seen - before) * grew else to.target))
      }
      scales = models.map { it.scale }
    }
    layRider()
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
      dress(studio)
      arrange(studio)
      if (back != null) jump(back) else arrive()
      layRider()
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
      Piece(p.shape.slot, p.shape.piece, e, i)
    }, m.lamps.map {
      val e = EntityManager.get().create()
      LightManager.Builder(LightManager.Type.POINT).color(lamp[0], lamp[1], lamp[2]).intensity(0f).build(studio.engine, e)
      scene!!.addEntity(e)
      e
    })
  }

  /** Colours and finishes, the same as the website's (src/materials.js). */
  private fun dress(studio: Studio) {
    for ((l, m) in loaded.zip(models)) for (p in l.parts) {
      val c = m.colours.getOrNull(p.slot) ?: m.colours.firstOrNull() ?: StageColour()
      var tint = if (c.hex == "#000000") "#4a4a4a" else c.hex   // real black plastic still reflects a little
      var glow = FloatArray(3)
      if (c.finish == "clear") {   // printed with infill: frosted, not glass, and it glows a little
        val k = if (m.glows && dark) 1.4f else 0.1f
        glow = colour(tint).map { it * k }.toFloatArray()
        tint = mixed(tint, "#000000", 0.12f)
      }
      if (c.finish == "pla-metal") tint = mixed(tint, "#8f8c88", 0.3f)   // as a metal, its own colour goes near black
      val (rough, metal, coat) = when (c.finish) {
        "matte" -> Triple(0.88f, 0f, 0f)
        "metal" -> Triple(0.38f, 0.45f, 0.2f)
        "pla-metal" -> Triple(0.3f, 0.55f, 0.15f)
        "silk" -> Triple(0.22f, 0.5f, 0.3f)
        "clear" -> Triple(0.6f, 0f, 0.3f)
        else -> Triple(0.42f, 0f, 0.15f)
      }
      val t = colour(tint)
      p.stuff.setParameter("tint", t[0], t[1], t[2])
      p.stuff.setParameter("glow", glow[0], glow[1], glow[2])
      p.stuff.setParameter("finish", rough, metal, coat)
    }
  }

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
    val moving = step(now, if (last == 0L) 0f else min((now - last) / 1e9f, 0.05f))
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
        x += f.x + gap
        val m = placed(l.at, l.turn, models[i].scale, -l.middle)
        l.parts.forEach { studio.put(it.entity, m) }
        lamps(studio, l, models[i], f)
      }
    }
    home = loaded[0].at
    base = at.y
    fun space(i: Int) = feet[i].let { f -> Box3(loaded[i].at - V3(f.x / 2, 0f, f.z / 2), loaded[i].at + V3(f.x / 2, f.y, f.z / 2)) }
    own = space(0)
    box = own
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
    for (v in listOfNotNull(cover, left, still)) fill(v, w, h)
    layRider()
    if (w to h == framedFor || loaded.isEmpty() || w <= 0 || h <= 0) return
    if (!framed) { frame(); return }
    // showing all of it? still do, from the side they'd turned it to. Closer in, stay on what they're looking at
    fitFor = framedFor
    val whole = (flight?.to?.distance ?: distance) >= whole(heading).distance * 0.97f
    fitFor = null
    if (whole) jump(whole(heading)) else { framedFor = w to h; limits() }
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
    val up = lensHigh * (1 - 2 * min(above / h, 0.3f)) * 0.92f
    val down = lensHigh * (1 - 2 * min(covered / h, 0.3f)) * 0.96f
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
    return Shot(atan2(away.x, away.z), asin(away.y), fit(all, away, at), at)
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
    layRider()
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
        if (!going && (down.size > 1 || hypot(mid.first - downAt.first, mid.second - downAt.second) > slop)) { going = true; middle = mid; spread = apart }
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
        if (!going) {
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
    for ((l, m) in loaded.zip(models)) {
      // into the file's own millimetres
      val c = cos(l.turn)
      val s = sin(l.turn)
      fun into(v: V3) = V3(c * v.x - s * v.z, v.y, s * v.x + c * v.z) * (1 / m.scale)
      val o = into(from - l.at) + l.middle
      val d = into(way)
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

  // MARK: up and down a tall one

  /** Where the slider goes: from a fifth of the way up to a fifth from the top, so either end shows all of the crown or the entrance. */
  private val rideLow get() = own.low.y + own.size.y * 0.2f
  private val rideHigh get() = own.high.y - own.size.y * 0.2f

  private fun layRider() {
    val s = own.size
    val on = rides && framed && !hanging && loaded.isNotEmpty() && s.y > max(s.x, s.z) * 2.5f && height > 0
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

  // MARK: TalkBack

  private val sides = listOf("Front", "Front right", "Right side", "Back right", "Back", "Back left", "Left side", "Front left")
  private val views = listOf("front" to "Front", "side" to "Side", "back" to "Back", "top" to "Top", "whole" to "Whole model")

  override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
    super.onInitializeAccessibilityNodeInfo(info)
    val side = sides[(((flight?.to?.angle ?: angle) / (PI.toFloat() / 4)).roundToInt() % 8 + 8) % 8]
    info.className = "android.widget.SeekBar"   // so a swipe up or down turns it
    info.contentDescription = "$name, $side"
    info.isScrollable = true
    info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD)
    info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD)
    views.forEachIndexed { i, (_, words) -> info.addAction(AccessibilityNodeInfo.AccessibilityAction(0x0d000000 + i, words)) }
  }

  override fun performAccessibilityAction(action: Int, arguments: Bundle?): Boolean {
    val by = when (action) { AccessibilityNodeInfo.ACTION_SCROLL_FORWARD -> 1; AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD -> -1; else -> 0 }
    if (by != 0) { fly(Shot((flight?.to?.angle ?: angle) + by * PI.toFloat() / 4, tilt, distance, target)); return true }
    val v = views.getOrNull(action - 0x0d000000) ?: return super.performAccessibilityAction(action, arguments)
    look(v.first)
    return true
  }

  // MARK: for a test

  /** nothing's moving, and it's all here */
  val rests get() = loaded.isNotEmpty() && flight == null && !ticking && swap != null && drawn > 0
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
