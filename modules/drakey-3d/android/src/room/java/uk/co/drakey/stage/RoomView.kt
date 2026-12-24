package uk.co.drakey.stage

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.SurfaceTexture
import android.os.Build
import android.view.Choreographer
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.Surface
import android.view.TextureView
import android.view.ViewConfiguration
import android.widget.FrameLayout
import com.google.android.filament.Camera
import com.google.android.filament.EntityManager
import com.google.android.filament.IndexBuffer
import com.google.android.filament.IndirectLight
import com.google.android.filament.LightManager
import com.google.android.filament.MaterialInstance
import com.google.android.filament.RenderableManager
import com.google.android.filament.Scene
import com.google.android.filament.Stream
import com.google.android.filament.SwapChain
import com.google.android.filament.Texture
import com.google.android.filament.TextureSampler
import com.google.android.filament.VertexBuffer
import com.google.android.filament.View
import com.google.android.filament.Viewport
import com.google.android.filament.android.StreamHelper
import com.google.ar.core.Anchor
import com.google.ar.core.ArCoreApk
import com.google.ar.core.Config
import com.google.ar.core.Coordinates2d
import com.google.ar.core.Frame
import com.google.ar.core.HitResult
import com.google.ar.core.LightEstimate
import com.google.ar.core.Plane
import com.google.ar.core.Point
import com.google.ar.core.Session
import com.google.ar.core.TrackingFailureReason
import com.google.ar.core.TrackingState
import com.google.ar.core.exceptions.NotYetAvailableException
import com.google.ar.core.exceptions.UnavailableUserDeclinedInstallationException
import java.nio.FloatBuffer
import java.util.concurrent.Future
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.sin

/**
 * Models in your own room, through the camera, at their real size: the iPhone's (ios/StageView.swift, `camera`) with ARCore instead of ARKit. ARCore says where
 * the phone is, where the tables and floors are and how light it is; Filament draws the camera's picture with the models over it, from the same moment.
 */
@SuppressLint("ViewConstructor")
class RoomView(context: Context) : FrameLayout(context), TextureView.SurfaceTextureListener, Choreographer.FrameCallback {
  var onState: (String) -> Unit = {}
  var models: List<StageModel> = emptyList()
  /** what TalkBack calls them */
  var name = "3D model"

  private class Standing(val built: Built, val parts: List<Pair<Int, MaterialInstance>>, val slots: List<Int>, val shade: Int, val blot: Int) {
    /** from the middle of them all, as they were put down: moved and turned by your fingers */
    var off = V3.ZERO
    var turn = 0f
    var foot = V3.ZERO
    val middle = built.box.let { V3(it.middle.x, it.low.y, it.middle.z) }
  }

  private val picture = TextureView(context)
  /** until there's something to see */
  private val cover = android.view.View(context).apply { setBackgroundColor(android.graphics.Color.BLACK) }
  private var studio: Studio? = null
  private var closed = false

  // what Filament draws with: the camera's picture, and the models over it
  private var behind: Scene? = null
  private var front: Scene? = null
  private var under: View? = null
  private var over: View? = null
  private var eye: Camera? = null
  private var eyeAt = 0
  private var sun = 0
  private var soft: IndirectLight? = null
  private var stream: Stream? = null
  private var film: Texture? = null
  private var filmOn: MaterialInstance? = null
  private var sheet = 0
  private var shadeOn: MaterialInstance? = null
  private var blotOn: MaterialInstance? = null
  private var square: Pair<VertexBuffer, IndexBuffer>? = null
  private var swap: SwapChain? = null
  private var surface: Surface? = null
  private var wide = 0
  private var high = 0

  private var standing: List<Standing> = emptyList()
  private var loading: List<Future<*>?> = emptyList()
  private var turnOf = 0
  private var wanted: List<String> = emptyList()

  // the room
  private var session: Session? = null
  private var running = false
  private var shape = Triple(-1, 0, 0)
  private var seen = 0L
  private var frame: Frame? = null
  private var anchor: Anchor? = null
  private var base = V3.ZERO
  private var yaw = 0f
  private var from = V3.ZERO
  private val lens = FloatArray(16)
  private val stand = FloatArray(16)
  private var lightness = 1f
  private var told = ""
  private var searched = 0L
  private var askedCamera = false
  private var askedInstall = false
  private var ticking = false
  private var moved = false
  /** for a test: pictures drawn, and pictures that came from the camera */
  var drawn = 0
    private set
  var filmed = 0
    private set

  private val onWall get() = models.size == 1 && models[0].mount == "wall"

  init {
    setBackgroundColor(android.graphics.Color.BLACK)
    picture.surfaceTextureListener = this
    addView(picture)
    addView(cover)
    isFocusable = true
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
    keepScreenOn = true   // walking round it isn't touching the screen
  }

  // MARK: what's asked for

  fun refresh() {
    if (closed || !isAttachedToWindow) return
    val studio = this.studio ?: Studio.get(context)?.also { this.studio = it; build(it) } ?: return tell("failed")
    val urls = models.map { it.url }
    if (urls != wanted) { wanted = urls; load(studio) } else if (standing.size == models.size) { dress(studio); place(studio) }
    start()
  }

  private fun build(studio: Studio) {
    val engine = studio.engine
    eyeAt = EntityManager.get().create()
    eye = engine.createCamera(eyeAt).apply { setExposure(1f, 1.2f, 100f) }
    behind = engine.createScene()
    front = engine.createScene()
    square = square(studio)

    stream = Stream.Builder().build(engine)
    film = Texture.Builder().sampler(Texture.Sampler.SAMPLER_EXTERNAL).format(Texture.InternalFormat.RGB8).build(engine).also { it.setExternalStream(engine, stream) }
    filmOn = studio.material("camera").createInstance().also { it.setParameter("picture", film!!, TextureSampler(TextureSampler.MinFilter.LINEAR, TextureSampler.MagFilter.LINEAR, TextureSampler.WrapMode.CLAMP_TO_EDGE)) }
    sheet = flat(studio, filmOn!!, false)
    behind!!.addEntity(sheet)
    // the camera's picture is ready for the screen as it is: nothing's to be done to it
    under = engine.createView().apply { scene = behind; camera = eye; isPostProcessingEnabled = false; isShadowingEnabled = false; isFrustumCullingEnabled = false }

    shadeOn = studio.material("shade").createInstance().also { it.setParameter("strength", 0.38f) }
    blotOn = studio.material("patch").createInstance().also { it.setParameter("strength", 0.5f) }
    sun = EntityManager.get().create()
    LightManager.Builder(LightManager.Type.DIRECTIONAL).color(1f, 1f, 1f).intensity(StageLook.now.sun * StageLook.PLAIN).direction(-0.35f, -1f, -0.3f).castShadows(studio.shadows).build(engine, sun)
    soft = studio.soft(2f.pow(StageLook.now.sky), StageLook.now.fill * StageLook.PLAIN)
    front!!.apply { addEntity(sun); indirectLight = soft }
    over = engine.createView().apply {
      scene = front
      camera = eye
      blendMode = View.BlendMode.TRANSLUCENT
      colorGrading = studio.tones
      isShadowingEnabled = studio.shadows
      setShadowType(View.ShadowType.PCF)
      multiSampleAntiAliasingOptions = multiSampleAntiAliasingOptions.apply { enabled = true; sampleCount = 4 }
    }
    if (picture.isAvailable) onSurfaceTextureAvailable(picture.surfaceTexture!!, picture.width, picture.height)
  }

  /** a metre square, lying down; for the camera's picture, it's the whole screen */
  private fun square(studio: Studio): Pair<VertexBuffer, IndexBuffer> {
    val points = VertexBuffer.Builder().vertexCount(8).bufferCount(1)
      .attribute(VertexBuffer.VertexAttribute.POSITION, 0, VertexBuffer.AttributeType.FLOAT3, 0, 20)
      .attribute(VertexBuffer.VertexAttribute.UV0, 0, VertexBuffer.AttributeType.FLOAT2, 12, 20).build(studio.engine)
    val all = FloatArray(40)
    for (i in 0 until 8) {
      val x = if (i and 1 == 0) -1f else 1f
      val y = if (i and 2 == 0) -1f else 1f
      (if (i < 4) floatArrayOf(x, y, 0.5f, 0f, 0f) else floatArrayOf(x / 2, 0f, -y / 2, x / 2 + 0.5f, y / 2 + 0.5f)).copyInto(all, i * 5)
    }
    points.setBufferAt(studio.engine, 0, FloatBuffer.wrap(all))
    val corners = IndexBuffer.Builder().indexCount(12).bufferType(IndexBuffer.Builder.IndexType.USHORT).build(studio.engine)
    corners.setBuffer(studio.engine, java.nio.ShortBuffer.wrap(shortArrayOf(0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7)))
    return points to corners
  }
  private fun flat(studio: Studio, stuff: MaterialInstance, lying: Boolean): Int {
    val e = EntityManager.get().create()
    val (points, corners) = square!!
    RenderableManager.Builder(1).boundingBox(com.google.android.filament.Box(0f, 0f, 0f, 1f, 0.02f, 1f)).culling(lying)
      .geometry(0, RenderableManager.PrimitiveType.TRIANGLES, points, corners, if (lying) 6 else 0, 6).material(0, stuff).castShadows(false).receiveShadows(lying).build(studio.engine, e)
    studio.engine.transformManager.apply { if (!hasComponent(e)) create(e) }
    return e
  }

  private fun load(studio: Studio) {
    loading.forEach { it?.cancel(true) }
    unload()
    turnOf++
    val mine = turnOf
    if (models.isEmpty()) return
    tell("loading")
    val asked = models
    val got = arrayOfNulls<Built>(asked.size)
    var left = asked.size
    var wrong: Throwable? = null
    loading = asked.mapIndexed { i, m ->
      studio.model(m.url, m.slug, m.crease) { r ->
        if (mine != turnOf) { r.getOrNull()?.let(studio::leave); return@model }
        r.fold({ got[i] = it }, { wrong = it })
        if (--left == 0) post {
          if (mine != turnOf) return@post
          wrong?.let { w -> got.forEach { b -> b?.let(studio::leave) }; tell((w as? ModelError)?.state ?: "failed"); return@post }
          standing = got.map { stand(studio, it!!) }
          dress(studio)
          arrange()
          if (told == "loading") tell("ready")
        }
      }
    }
  }

  private fun stand(studio: Studio, b: Built): Standing {
    val stuff = studio.material("plastic")
    val s = Standing(b, b.parts.map { p -> stuff.createInstance().let { studio.draw(p.points, p.corners, p.shape.box, it) to it } }, b.parts.map { it.shape.slot },
      flat(studio, shadeOn!!, true), flat(studio, blotOn!!, true))
    (s.parts.map { it.first } + s.shade + s.blot).forEach { studio.show(it, false); front!!.addEntity(it) }
    return s
  }

  private fun unload() {
    val s = studio ?: return
    for (l in standing) {
      l.parts.forEach { (e, stuff) -> front?.remove(e); s.drop(e); s.engine.destroyMaterialInstance(stuff) }
      for (e in listOf(l.shade, l.blot)) { front?.remove(e); s.drop(e) }
      s.leave(l.built)
    }
    standing = emptyList()
  }

  private fun dress(studio: Studio) {
    for ((l, m) in standing.zip(models)) {
      l.parts.forEachIndexed { i, (_, stuff) -> Plastic.of(m.colours.getOrNull(l.slots[i]) ?: m.colours.firstOrNull() ?: StageColour()).on(stuff) }
      val s = l.built.box.size * m.scale
      val c = abs(cos(m.turn.rad))
      val n = abs(sin(m.turn.rad))
      l.foot = V3(s.x * c + s.z * n, s.y, s.x * n + s.z * c)
    }
    moved = true
  }
  private val Float.rad get() = this * PI.toFloat() / 180

  /** side by side, before anyone's moved them */
  private fun arrange() {
    val gap = 0.08f
    var x = -(standing.sumOf { it.foot.x.toDouble() }.toFloat() + gap * max(standing.size - 1, 0)) / 2
    for (l in standing) { l.off = V3(x + l.foot.x / 2, 0f, 0f); l.turn = 0f; x += l.foot.x + gap }
  }

  /** Puts everything where it is now. */
  private fun place(studio: Studio) {
    val a = anchor
    val there = a != null && a.trackingState == TrackingState.TRACKING
    if (there) base = a!!.pose.let { V3(it.tx(), it.ty(), it.tz()) }
    val c = cos(yaw)
    val s = sin(yaw)
    for ((l, m) in standing.zip(models)) {
      val off = if (onWall) V3(0f, -l.foot.y / 2, l.foot.z / 2) else l.off
      val at = base + V3(c * off.x + s * off.z, off.y, c * off.z - s * off.x)
      l.parts.forEach { (e, _) -> studio.put(e, placed(at, yaw + l.turn + m.turn.rad, m.scale, -l.middle)); studio.show(e, there) }
      val wide = max(l.foot.x, l.foot.z)
      val reach = wide * 2 + l.foot.y * 1.5f   // as far as its shadow falls
      studio.put(l.shade, placed(at + V3(0f, 0.001f, 0f), 0f, reach * 2, V3.ZERO))
      studio.put(l.blot, stretched(at + V3(0f, 0.0015f, 0f), yaw + l.turn, l.foot.x * 2, l.foot.z * 2))
      for (e in listOf(l.shade, l.blot)) studio.show(e, there && !onWall)
    }
  }
  private fun stretched(at: V3, turn: Float, w: Float, d: Float) = floatArrayOf(cos(turn) * w, 0f, -sin(turn) * w, 0f, 0f, 1f, 0f, 0f, sin(turn) * d, 0f, cos(turn) * d, 0f, at.x, at.y, at.z, 1f)

  // MARK: the camera

  private fun activity(): Activity? { var c: Context? = context; while (c is ContextWrapper) { if (c is Activity) return c; c = c.baseContext }; return null }

  /** The camera's turned on when it's allowed, Google's part is on the phone, and this is what's on the screen. */
  private fun start() {
    if (closed || running || !isAttachedToWindow || windowVisibility != VISIBLE || !hasWindowFocus() || studio == null || told == "failed") return
    if (context.checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
      val a = activity()
      if (askedCamera || a == null) tell("camera") else { askedCamera = true; a.requestPermissions(arrayOf(Manifest.permission.CAMERA), 71) }   // its answer brings the window back: onWindowFocusChanged
      return
    }
    if (told == "camera") tell(if (standing.isEmpty()) "loading" else "ready")
    try {
      val s = session ?: run {
        val a = activity() ?: return tell("failed")
        if (ArCoreApk.getInstance().requestInstall(a, !askedInstall) == ArCoreApk.InstallStatus.INSTALL_REQUESTED) { askedInstall = true; return }
        Session(context).also { s ->
          s.configure(Config(s).apply {
            planeFindingMode = if (onWall) Config.PlaneFindingMode.VERTICAL else Config.PlaneFindingMode.HORIZONTAL
            updateMode = Config.UpdateMode.LATEST_CAMERA_IMAGE
            focusMode = Config.FocusMode.AUTO
            lightEstimationMode = Config.LightEstimationMode.AMBIENT_INTENSITY
            depthMode = Config.DepthMode.DISABLED
            textureUpdateMode = Config.TextureUpdateMode.EXPOSE_HARDWARE_BUFFER   // the picture itself, for Filament to draw
          })
          session = s
        }
      }
      s.resume()
      running = true
      shape = Triple(-1, 0, 0)
      wake()
    } catch (e: UnavailableUserDeclinedInstallationException) { tell("declined") } catch (e: Exception) {
      android.util.Log.w("Drakey3D", "no view of the room", e)
      StageLook.note?.invoke("no view of the room: $e")
      tell("failed")
    }
  }

  private fun stop() {
    if (!running) return
    running = false
    session?.pause()
  }

  private fun tell(s: String) { if (s != told) { told = s; onState(s) } }

  private fun wake() { if (!ticking && running) { ticking = true; Choreographer.getInstance().postFrameCallback(this) } }

  override fun doFrame(now: Long) {
    ticking = false
    if (closed || !running) return
    val studio = studio ?: return
    wake()
    val s = session ?: return
    val turned = display?.rotation ?: return
    if (wide == 0) return
    if (shape != Triple(turned, wide, high)) { shape = Triple(turned, wide, high); s.setDisplayGeometry(turned, wide, high) }
    val f = try { s.update() } catch (e: Exception) {
      android.util.Log.w("Drakey3D", "the camera stopped", e)
      StageLook.note?.invoke("the camera stopped: $e")
      stop()
      return tell("failed")
    }
    frame = f
    if (f.timestamp == 0L || f.timestamp == seen && !moved) return
    if (f.timestamp != seen) { seen = f.timestamp; film(f) }
    val c = f.camera
    c.getProjectionMatrix(lens, 0, NEAR, FAR)
    c.displayOrientedPose.let { p -> p.toMatrix(stand, 0); from = V3(p.tx(), p.ty(), p.tz()) }
    eye?.setCustomProjection(DoubleArray(16) { lens[it].toDouble() }, NEAR.toDouble(), FAR.toDouble())
    eye?.setModelMatrix(stand)
    bearings(c)
    if (now - searched > 250_000_000 && anchor == null && c.trackingState == TrackingState.TRACKING) { searched = now; put(wide / 2f, high / 2f, true) }
    lighting(studio, f)
    place(studio)
    moved = false
    val on = swap ?: return
    if (filmed == 0 || !studio.renderer.beginFrame(on, now)) return
    studio.renderer.render(under!!)
    if (anchor != null) studio.renderer.render(over!!)
    studio.renderer.endFrame()
    if (++drawn == 2) cover.visibility = GONE
  }

  /** The camera's picture, to Filament, and which part of it the screen shows. */
  private fun film(f: Frame) {
    val on = try { f.hardwareBuffer } catch (e: NotYetAvailableException) { return }
    if (filmed == 0) StageLook.note?.invoke("the camera's picture: ${on.width}x${on.height}, format ${on.format}")
    StreamHelper.setAcquiredImage(stream!!, on, studio!!.main) { on.close() }
    if (filmed++ == 0 || f.hasDisplayGeometryChanged()) {
      val uv = FloatArray(6)
      f.transformCoordinates2d(Coordinates2d.OPENGL_NORMALIZED_DEVICE_COORDINATES, floatArrayOf(-1f, -1f, 1f, -1f, -1f, 1f), Coordinates2d.TEXTURE_NORMALIZED, uv)
      filmOn!!.apply { setParameter("corner", uv[0], uv[1]); setParameter("along", uv[2] - uv[0], uv[3] - uv[1]); setParameter("up", uv[4] - uv[0], uv[5] - uv[1]) }
    }
  }

  /** Losing them (the dark, a hand over the camera), and finding them again. */
  private fun bearings(c: com.google.ar.core.Camera) {
    if (standing.isEmpty()) return
    if (c.trackingState == TrackingState.TRACKING) return tell(if (anchor == null) "ready" else "placed")
    if (c.trackingFailureReason == TrackingFailureReason.INSUFFICIENT_LIGHT || c.trackingFailureReason == TrackingFailureReason.INSUFFICIENT_FEATURES) tell("dim")
  }

  /** As light as the room, and its colour: a warm lamp makes them warm. */
  private fun lighting(studio: Studio, f: Frame) {
    val e = f.lightEstimate
    if (e.state != LightEstimate.State.VALID) return
    lightness += ((e.pixelIntensity / 0.466f).coerceIn(0.35f, 1.35f) - lightness) * 0.1f   // 0.466 is a middling grey
    val tint = FloatArray(4).also { e.getColorCorrection(it, 0) }.map { it.coerceIn(0.6f, 1.6f) }
    soft?.intensity = 2f.pow(StageLook.now.sky) * lightness
    studio.engine.lightManager.run { getInstance(sun).let { setIntensity(it, StageLook.now.sun * StageLook.PLAIN * lightness); setColor(it, tint[0], tint[1], tint[2]) } }
  }

  // MARK: putting them down

  /** alone: nobody tapped, so only somewhere the phone is sure of, or the size would look wrong. */
  private fun put(x: Float, y: Float, alone: Boolean = false) {
    val f = frame ?: return
    if (standing.isEmpty() || f.camera.trackingState != TrackingState.TRACKING) return
    val way = if (onWall) Plane.Type.VERTICAL else Plane.Type.HORIZONTAL_UPWARD_FACING
    val hits = f.hitTest(x, y)
    fun surface(h: HitResult, sure: Boolean) = (h.trackable as? Plane)?.let { it.type == way && it.trackingState == TrackingState.TRACKING && it.subsumedBy == null && if (sure) it.isPoseInPolygon(h.hitPose) else it.isPoseInExtents(h.hitPose) } ?: false
    fun guess(h: HitResult) = (h.trackable as? Point)?.orientationMode == Point.OrientationMode.ESTIMATED_SURFACE_NORMAL && h.hitPose.yAxis[1].let { if (onWall) abs(it) < 0.3f else it > 0.9f }
    val hit = hits.firstOrNull { surface(it, true) } ?: (if (alone) null else hits.firstOrNull { surface(it, false) } ?: hits.firstOrNull(::guess)) ?: return
    val at = hit.hitPose.let { V3(it.tx(), it.ty(), it.tz()) }
    if (alone && !onWall && at.y > from.y - 0.1f) return   // never the ceiling
    val new = try { hit.createAnchor() } catch (e: Exception) { return }
    anchor?.detach()
    anchor = new
    base = at
    if (onWall) { val out = hit.hitPose.yAxis; yaw = atan2(out[0], out[2]) } else {
      // dragging moved them away from the old spot: bring them back to the middle of the new one, as they were arranged
      val mid = standing.fold(V3.ZERO) { a, l -> a + l.off } * (1f / standing.size)
      standing.forEach { it.off = it.off - mid }
      yaw = atan2(from.x - at.x, from.z - at.z)   // facing you
    }
    moved = true
    tell("placed")
    performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
    announceForAccessibility("$name is in front of you")
  }

  /** where a finger points, from the phone out into the room */
  private fun ray(x: Float, y: Float): V3 {
    val v = V3((2 * x / max(wide, 1) - 1 + lens[8]) / lens[0], (1 - 2 * y / max(high, 1) + lens[9]) / lens[5], -1f)
    return V3(stand[0] * v.x + stand[4] * v.y + stand[8] * v.z, stand[1] * v.x + stand[5] * v.y + stand[9] * v.z, stand[2] * v.x + stand[6] * v.y + stand[10] * v.z)
  }
  private fun settle(v: V3): V3 = V3(cos(yaw) * v.x - sin(yaw) * v.z, v.y, sin(yaw) * v.x + cos(yaw) * v.z)
  /** the spot under a finger, on the surface they stand on */
  private fun ground(x: Float, y: Float): V3? { val d = ray(x, y); if (d.y > -0.05f) return null; return settle(from + d * ((base.y - from.y) / d.y) - base) }

  /** the model under a finger, a finger's width bigger all round: some towers are 2 cm across */
  private fun touched(x: Float, y: Float): Standing? {
    val d = settle(ray(x, y))
    val o = settle(from - base)
    return standing.mapNotNull { l ->
      val h = V3(l.foot.x / 2 + 0.03f, 0f, l.foot.z / 2 + 0.03f)
      var near = 0f
      var far = 1e9f
      for (i in 0..2) {
        val low = if (i == 1) -0.01f else l.off[i] - h[i]
        val top = if (i == 1) l.foot.y + 0.01f else l.off[i] + h[i]
        if (abs(d[i]) < 1e-6f) { if (o[i] < low || o[i] > top) return@mapNotNull null; continue }
        val a = (low - o[i]) / d[i]
        val b = (top - o[i]) / d[i]
        near = max(near, minOf(a, b))
        far = minOf(far, max(a, b))
      }
      if (near < far) l to near else null
    }.minByOrNull { it.second }?.first
  }

  private var held: Standing? = null
  private var last: V3? = null
  private var began = 0f to 0f
  private var tapping = false
  private var twist = 0f
  private var twisting: Standing? = null

  override fun onTouchEvent(e: MotionEvent): Boolean {
    val there = anchor != null && !onWall
    when (e.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        parent?.requestDisallowInterceptTouchEvent(true)
        began = e.x to e.y
        tapping = true
        held = if (anchor != null) touched(e.x, e.y) else null
        last = ground(e.x, e.y)
      }
      MotionEvent.ACTION_POINTER_DOWN -> if (e.pointerCount == 2) {
        tapping = false
        held = null
        twist = between(e)
        val x = (e.getX(0) + e.getX(1)) / 2
        val y = (e.getY(0) + e.getY(1)) / 2
        // two fingers anywhere turn the nearest one: they'd never both land on a thin one
        val spot = ground(x, y)
        twisting = if (there) standing.minByOrNull { l -> spot?.let { (it - l.off).length } ?: 0f } else null
      }
      MotionEvent.ACTION_MOVE -> {
        if (tapping && hypot(e.x - began.first, e.y - began.second) > ViewConfiguration.get(context).scaledTouchSlop) tapping = false
        val l = held
        val t = twisting
        if (t != null && e.pointerCount > 1) {
          val now = between(e)
          var by = now - twist
          if (by > PI) by -= 2 * PI.toFloat() else if (by < -PI) by += 2 * PI.toFloat()
          t.turn -= by
          twist = now
          moved = true
        } else if (l != null && there && !tapping && e.pointerCount == 1) {
          val to = ground(e.x, e.y)
          val was = last
          if (to != null && was != null && (to - was).length < 1.5f) { l.off = l.off + V3(to.x - was.x, 0f, to.z - was.z); moved = true }
          last = to
        }
      }
      MotionEvent.ACTION_UP -> { if (tapping && held == null) { performClick(); put(e.x, e.y) }; held = null; twisting = null }
      MotionEvent.ACTION_POINTER_UP -> twisting = null
      MotionEvent.ACTION_CANCEL -> { held = null; twisting = null; tapping = false }
    }
    return true
  }
  override fun performClick(): Boolean { super.performClick(); return true }
  private fun between(e: MotionEvent) = atan2(e.getY(1) - e.getY(0), e.getX(1) - e.getX(0))

  // MARK: on the screen

  override fun onSurfaceTextureAvailable(t: SurfaceTexture, w: Int, h: Int) {
    val s = studio ?: return
    letGo()
    wide = max(w, 1)
    high = max(h, 1)
    for (v in listOf(under, over)) v?.viewport = Viewport(0, 0, wide, high)
    surface = Surface(t)
    swap = s.engine.createSwapChain(surface!!, 0L)
    moved = true
  }
  override fun onSurfaceTextureSizeChanged(t: SurfaceTexture, w: Int, h: Int) = onSurfaceTextureAvailable(t, w, h)
  override fun onSurfaceTextureDestroyed(t: SurfaceTexture): Boolean { letGo(); return true }
  override fun onSurfaceTextureUpdated(t: SurfaceTexture) {}
  private fun letGo() {
    val s = studio ?: return
    swap?.let { s.engine.destroySwapChain(it); s.engine.flushAndWait() }
    swap = null
    surface?.release()
    surface = null
  }

  override fun onAttachedToWindow() { super.onAttachedToWindow(); refresh() }
  override fun onDetachedFromWindow() { super.onDetachedFromWindow(); stop() }
  override fun onWindowVisibilityChanged(v: Int) { super.onWindowVisibilityChanged(v); if (v == VISIBLE) start() else stop() }
  override fun onWindowFocusChanged(on: Boolean) { super.onWindowFocusChanged(on); if (on) start() }

  /** Lets go of everything. The page is gone for good. */
  fun close() {
    if (closed) return
    stop()
    closed = true
    turnOf++
    loading.forEach { it?.cancel(true) }
    unload()
    anchor?.detach()
    val s = studio ?: return
    letGo()
    s.engine.run {
      under?.let(::destroyView)
      over?.let(::destroyView)
      s.drop(sheet)
      s.drop(sun)
      listOf(behind, front).forEach { it?.let(::destroyScene) }
      soft?.let(::destroyIndirectLight)
      listOf(filmOn, shadeOn, blotOn).forEach { it?.let(::destroyMaterialInstance) }
      film?.let(::destroyTexture)
      stream?.let(::destroyStream)
      square?.let { destroyVertexBuffer(it.first); destroyIndexBuffer(it.second) }
      destroyCameraComponent(eyeAt)
      flushAndWait()   // it hands the camera's last picture back before the camera goes
    }
    EntityManager.get().destroy(eyeAt)
    studio = null
    session?.close()
    session = null
  }

  /** What's on the screen now: the room, with them in it. */
  fun picture(done: (Bitmap?) -> Unit) = done(if (picture.isAvailable && drawn > 1) picture.bitmap else null)

  override fun onInitializeAccessibilityNodeInfo(i: android.view.accessibility.AccessibilityNodeInfo) {
    super.onInitializeAccessibilityNodeInfo(i)
    i.contentDescription = name + ". " + if (anchor == null) "Looking for a surface. Move your phone slowly over ${if (onWall) "a wall" else "a table or the floor"}." else "Standing in your room"
  }

  // MARK: for a test

  val words get() = "state $told, $filmed pictures from the camera, $drawn drawn, ${frame?.camera?.run { "$trackingState $trackingFailureReason" }}, " +
    "${session?.getAllTrackables(Plane::class.java)?.count { it.trackingState == TrackingState.TRACKING && it.subsumedBy == null }} surfaces, light %.2f, phone at %.2f %.2f %.2f, them at ${if (anchor == null) "nowhere" else "%.2f %.2f %.2f".format(base.x, base.y, base.z)}"
      .format(lightness, from.x, from.y, from.z)
  /** where a model's foot is on the screen */
  fun foot(n: Int): Pair<Float, Float>? {
    val l = standing.getOrNull(n) ?: return null
    val at = base + V3(cos(yaw) * l.off.x + sin(yaw) * l.off.z, 0f, cos(yaw) * l.off.z - sin(yaw) * l.off.x) - from
    val x = stand[0] * at.x + stand[1] * at.y + stand[2] * at.z
    val y = stand[4] * at.x + stand[5] * at.y + stand[6] * at.z
    val z = stand[8] * at.x + stand[9] * at.y + stand[10] * at.z
    return if (z > -NEAR) null else (((lens[0] * x + lens[8] * z) / -z + 1) / 2 * wide) to ((1 - (lens[5] * y + lens[9] * z) / -z) / 2 * high)
  }

  companion object {
    private const val NEAR = 0.05f
    private const val FAR = 40f

    /** Whether this phone can. The first time, it may have to ask Google, and says no until it knows. */
    fun supported(context: Context) = Build.VERSION.SDK_INT >= 27 && try { ArCoreApk.getInstance().checkAvailability(context).isSupported } catch (e: Exception) { false }
  }
}
