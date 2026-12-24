package uk.co.drakey.look

import android.accessibilityservice.AccessibilityService
import android.app.Activity
import android.app.Instrumentation
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.os.Bundle
import android.os.Debug
import android.os.SystemClock
import android.view.Gravity
import android.view.InputDevice
import android.view.MotionEvent
import android.view.View
import android.widget.FrameLayout
import android.widget.TextView
import org.json.JSONObject
import org.json.JSONArray
import uk.co.drakey.stage.StageColour
import uk.co.drakey.stage.StageLook
import uk.co.drakey.stage.PrintShow
import uk.co.drakey.stage.RoomView
import uk.co.drakey.stage.StageModel
import uk.co.drakey.stage.StagePin
import uk.co.drakey.stage.StageSpot
import uk.co.drakey.stage.StageView
import uk.co.drakey.stage.V3
import java.io.File

/** Pages that slide over each other as the app's do: one that's covered is taken off the screen, and put back when you go back. */
class Pages : Activity() {
  val pages = mutableListOf<FrameLayout>()
  /** the page that's sliding away */
  var going: FrameLayout? = null
  lateinit var root: FrameLayout
  override fun onCreate(b: Bundle?) {
    super.onCreate(b)
    root = FrameLayout(this).apply { setBackgroundColor(Color.WHITE) }
    setContentView(root)
  }
  private fun page(s: View, title: String): FrameLayout {
    val dp = resources.displayMetrics.density
    return FrameLayout(this).apply {
      setBackgroundColor(Color.WHITE)
      addView(s, FrameLayout.LayoutParams((402 * dp).toInt(), (500 * dp).toInt(), Gravity.TOP or Gravity.CENTER_HORIZONTAL).apply { topMargin = (60 * dp).toInt() })
      addView(TextView(context).apply { text = title; textSize = 20f; setTextColor(Color.BLACK) }, FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL).apply { bottomMargin = (120 * dp).toInt() })
    }
  }
  fun push(s: View, title: String) {
    val new = page(s, title)
    val old = pages.lastOrNull()
    pages += new
    root.addView(new)
    if (old == null) return
    new.translationX = root.width.toFloat()
    new.animate().translationX(0f).setDuration(400).withEndAction { root.removeView(old) }.start()
  }
  fun pop() {
    val top = pages.removeAt(pages.size - 1)
    top.animate().cancel()   // it may not have finished arriving
    if (pages.last().parent == null) root.addView(pages.last(), 0)
    going = top
    top.animate().translationX(root.width.toFloat()).setDuration(400).withEndAction { root.removeView(top); top.getChildAt(0).let { (it as? StageView)?.close(); (it as? RoomView)?.close() } }.start()
  }
}

/** Taps and drags the 3D view as a finger would, and photographs the screen itself, not what the view says it drew. */
class Look : Instrumentation() {
  private lateinit var pages: Pages
  private lateinit var shots: File
  private var log = ""
  private var state = ""
  private var stage: StageView? = null
  private var room: RoomView? = null

  private var job = "all"

  /** -e do all|places|changes|closer|pins|prints|fails|room|back|wait|pinch|turn, -e tone linear, -e exposure 0.5, -e without shadows,smooth, -e pace own: a slow phone may leave things out, as in the app */
  override fun onCreate(arguments: Bundle?) {
    super.onCreate(arguments)
    arguments?.getString("do")?.let { job = it }
    arguments?.getString("tone")?.let { StageLook.tone = it }
    arguments?.getString("exposure")?.let { StageLook.exposure = it.toFloat() }
    StageLook.without = (arguments?.getString("without")?.split(",") ?: emptyList()).toSet() + if (arguments?.getString("pace") == null) setOf("pace") else emptySet()
    start()
  }

  private fun say(s: String) { log += "$s\n"; android.util.Log.i("Look", s); File(shots, "log.txt").writeText(log) }
  private fun <T> ui(f: () -> T): T { var r: Result<T>? = null; runOnMainSync { r = runCatching(f) }; return r!!.getOrThrow() }
  private fun shot(name: String) {
    val b = (1..4).firstNotNullOfOrNull { uiAutomation.takeScreenshot() ?: null.also { SystemClock.sleep(1000) } } ?: return say("no picture for $name")
    File(shots, "$name.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
    say("$name: ${ui { stage?.health }}")
  }
  private fun rest(most: Long = 60_000) {
    val end = SystemClock.uptimeMillis() + most
    while (SystemClock.uptimeMillis() < end) {
      if (ui { stage!!.rests }) {
        SystemClock.sleep(150)
        ui { stage!!.settle() }   // slow graphics are still drawing the pictures from before
        SystemClock.sleep(350)
        if (ui { stage!!.rests }) return
      }
      SystemClock.sleep(100)
    }
    say("  never came to rest: state $state, ${ui { stage!!.health }}")
  }

  private var began = 0L
  private fun touch(action: Int, vararg at: Pair<Float, Float>) {
    val now = SystemClock.uptimeMillis()
    if (action == MotionEvent.ACTION_DOWN) began = now
    val who = Array(at.size) { i -> MotionEvent.PointerProperties().apply { id = i; toolType = MotionEvent.TOOL_TYPE_FINGER } }
    val where = Array(at.size) { i -> MotionEvent.PointerCoords().apply { x = at[i].first; y = at[i].second; pressure = 1f; size = 1f } }
    val e = MotionEvent.obtain(began, now, action, at.size, who, where, 0, 0, 1f, 1f, 0, 0, InputDevice.SOURCE_TOUCHSCREEN, 0)
    if (!uiAutomation.injectInputEvent(e, true)) say("  a touch didn't get through")
    e.recycle()
  }
  /** a finger from one spot to another; the spots are parts of the view, across and down */
  private fun drag(from: Pair<Float, Float>, to: Pair<Float, Float>, steps: Int = 20, hold: Boolean = true) {
    val a = spot(from)
    val b = spot(to)
    touch(MotionEvent.ACTION_DOWN, a)
    for (i in 1..steps) { SystemClock.sleep(12); touch(MotionEvent.ACTION_MOVE, a.first + (b.first - a.first) * i / steps to a.second + (b.second - a.second) * i / steps) }
    if (hold) { SystemClock.sleep(300); touch(MotionEvent.ACTION_MOVE, b) }   // stopped before it's let go: no drift
    touch(MotionEvent.ACTION_UP, b)
  }
  private fun pinch(from: Float, to: Float, steps: Int = 20) {
    fun two(k: Float) = arrayOf(spot(0.5f - k to 0.5f - k), spot(0.5f + k to 0.5f + k))
    touch(MotionEvent.ACTION_DOWN, two(from)[0])
    touch(MotionEvent.ACTION_POINTER_DOWN or (1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT), *two(from))
    for (i in 1..steps) { SystemClock.sleep(12); touch(MotionEvent.ACTION_MOVE, *two(from + (to - from) * i / steps)) }
    touch(MotionEvent.ACTION_POINTER_UP or (1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT), *two(to))
    touch(MotionEvent.ACTION_UP, two(to)[0])
  }
  /** A busy phone hands over a whole swipe, or a whole pinch, as one movement. It has to go as far as it does in twenty. */
  private fun atOnce() {
    fun at() = Regex("at (-?[0-9.]+) (-?[0-9.]+) (-?[0-9.]+)").find(ui { stage!!.health })!!.groupValues.drop(1).map { it.toFloat() }
    fun same(what: String, twenty: Float, one: Float) = say("${if (Math.abs(one / twenty - 1) < 0.12f) "" else "  WRONG: "}$what: %.3f in twenty movements, %.3f in one".format(twenty, one))
    val a = at(); drag(0.3f to 0.4f, 0.7f to 0.4f); rest()
    val b = at(); drag(0.3f to 0.4f, 0.7f to 0.4f, 1); rest()
    val c = at(); pinch(0.2f, 0.25f); rest()
    val d = at(); pinch(0.2f, 0.25f, 1); rest()
    same("turned by a swipe", b[0] - a[0], c[0] - b[0])
    same("closer by a pinch", d[2] / c[2] - 1, at()[2] / d[2] - 1)
  }
  private fun spot(p: Pair<Float, Float>) = ui { val v = (room ?: stage)!!; val at = IntArray(2); v.getLocationOnScreen(at); at[0] + v.width * p.first to at[1] + v.height * p.second }

  private fun colours(a: JSONArray) = (0 until a.length()).map { a.getJSONArray(it).let { c -> StageColour(c.getString(0), c.getString(1)) } }
  private fun model(j: JSONObject) = StageModel(j.getString("slug"), j.getString("url"), j.getDouble("scale").toFloat(), j.optDouble("turn", 0.0).toFloat(), j.optDouble("crease", 32.0).toFloat(), j.optString("mount"), j.optBoolean("keepsFront"),
    j.optJSONArray("lamps")?.let { l -> (0 until l.length()).map { l.getJSONArray(it).let { p -> V3(p.getDouble(0).toFloat(), p.getDouble(1).toFloat(), p.getDouble(2).toFloat()) } } } ?: emptyList(), j.optBoolean("glows"), colours(j.getJSONArray("colours")),
    j.optJSONArray("pieces")?.let(::spots) ?: emptyList())
  private fun spots(a: JSONArray) = (0 until a.length()).map { a.getJSONArray(it).let { p -> V3(p.getDouble(0).toFloat(), p.getDouble(1).toFloat(), p.getDouble(2).toFloat()) } }

  private fun make(s: JSONObject) = StageView(pages).apply {
    onState = { state = it; say("  state: $it") }
    models = s.getJSONArray("models").let { a -> (0 until a.length()).map { model(a.getJSONObject(it)) } }
    place = s.getString("place")
    things = s.optJSONArray("things")?.let { a -> (0 until a.length()).map(a::getString) } ?: emptyList()
    dark = s.optBoolean("dark")
    rides = s.optBoolean("rides")
    measure = s.optString("measure")
    lines = s.optBoolean("lines")
    apart = s.optBoolean("apart")
  }
  private fun memory(): String {
    val m = Debug.MemoryInfo()
    Debug.getMemoryInfo(m)
    return "memory ${m.totalPss / 1024} MB (graphics ${m.getMemoryStat("summary.graphics")?.toInt()?.div(1024)}, native ${m.getMemoryStat("summary.native-heap")?.toInt()?.div(1024)}, java ${m.getMemoryStat("summary.java-heap")?.toInt()?.div(1024)}); ${held()}"
  }
  private fun held() = ui { stage!!.held() }
  private fun burst(name: String, n: Int = 12) {
    // as fast as it goes, then saved
    val all = (0 until n).map { SystemClock.uptimeMillis() to uiAutomation.takeScreenshot() }
    all.forEachIndexed { i, (_, b) -> if (b != null) File(shots, "$name-%02d.jpg".format(i)).outputStream().use { Bitmap.createScaledBitmap(b, b.width / 3, b.height / 3, true).compress(Bitmap.CompressFormat.JPEG, 85, it) } }
    say("  $name: ${all.size} pictures in ${all.last().first - all.first().first} ms")
  }

  override fun onStart() {
    super.onStart()
    shots = File(targetContext.filesDir, "shots").apply { if (job != "wait") deleteRecursively(); mkdirs() }
    val done = Bundle()
    try {
      StageLook.note = { say("  $it") }
      pages = startActivitySync(Intent(targetContext, Pages::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as Pages
      val list = JSONArray(targetContext.assets.open("look.json").use { String(it.readBytes()) })
      val all = (0 until list.length()).map(list::getJSONObject).associateBy { it.getString("name") }
      online()
      when (job) {
        "all" -> run(all)
        "places" -> places(all.values.toList())
        "wait" -> { open(all.getValue("30-measure"), "Empire State"); rest(); say("works: ${uk.co.drakey.stage.Guard.works(targetContext)}"); shot("waiting-${System.currentTimeMillis() / 1000 % 10000}"); SystemClock.sleep(600_000) }
        "changes" -> changes(all)
        "closer" -> closer(all.values.toList())
        "prints", "fails" -> prints(all.values.filter { (it.getString("name") < "60") == (job == "prints") })
        "pins" -> pins(all.getValue("30-measure"))
        "pages" -> pages(all.getValue("30-measure"), all.getValue("01-office"))
        "cost" -> for (n in listOf("30-measure", "07-office-dark", "15-five-tallest", "15a-shelf-of-eight", "15b-shelf-of-ten", "15c-shelf-of-ten-dark")) {
          open(all.getValue(n), n); rest(150_000)
          say("$n: ${ui { stage!!.triangles }} triangles; ms a picture: " + listOf("", "smooth", "pixels", "casting", "shadows").joinToString { w -> "${if (w == "") "all of it" else "without $w"} ${ui { stage!!.cost(w) }.toInt()}" })
        }
        "room" -> room(all)
        "back" -> back(all.getValue("30-measure"), all.getValue("01-office"))
        else -> hammer(all.getValue("30-measure"))
      }
      say("done")
      done.putString("result", "done")
    } catch (e: Throwable) {
      say("broke: ${android.util.Log.getStackTraceString(e)}")
      runCatching { shot("broke") }
      done.putString("result", "broke: $e")
    }
    finish(Activity.RESULT_OK, done)
  }

  /** a phone that's only just started isn't on the internet yet */
  private fun online() {
    repeat(40) {
      if (runCatching { (java.net.URL("https://print-showcase.drakey.co.uk/live.json").openConnection() as java.net.HttpURLConnection).run { connectTimeout = 4000; responseCode } }.getOrNull() == 200) return say("online")
      SystemClock.sleep(1500)
    }
    say("no internet")
  }

  /** the view on its own, as the iPhone's test takes it */
  private fun close(name: String) {
    val b = (1..4).firstNotNullOfOrNull { uiAutomation.takeScreenshot() ?: null.also { SystemClock.sleep(1000) } } ?: return say("no picture for $name")
    val (x, y) = spot(0f to 0f)
    val (w, h) = ui { stage!!.width to stage!!.height }
    File(shots, "$name.png").outputStream().use { Bitmap.createBitmap(b, x.toInt(), y.toInt(), minOf(w, b.width - x.toInt()), h).compress(Bitmap.CompressFormat.PNG, 100, it) }
    say("$name: ${ui { stage!!.health }}")
  }

  /** every place, object and light there is, one page each */
  private fun places(all: List<JSONObject>) {
    for (s in all.filter { it.getString("name").let { n -> n < "33" && !n.startsWith("23") || n.startsWith("36") || n.startsWith("37") } }) {
      state = ""
      val was = StageLook.without
      if (s.getString("name") == "15c-shelf-of-ten-dark") StageLook.without = was + "smooth"   // seven seconds a picture without a graphics chip, and the phone gives up waiting for it
      open(s, s.getString("name")); rest(40_000)
      StageLook.without = was
      if (state != "ready") { say("${s.getString("name")}: $state"); continue }
      s.optString("view").takeIf { it.isNotEmpty() }?.let { v -> ui { stage!!.look(v) }; rest(30_000) }
      if (s.has("ride")) { ui { stage!!.rideTo(s.getDouble("ride").toFloat(), true) }; rest(30_000) }
      if (s.has("then")) { ui { stage!!.run { models = models.map { it.copy(scale = it.scale * s.getDouble("then").toFloat()) }; refresh() } }; rest(30_000) }
      close(s.getString("name"))
      ui { pages.pages.dropLast(1).forEach { (it.getChildAt(0) as StageView).close() }; val top = pages.pages.last(); pages.pages.clear(); pages.pages += top }
    }
    say(memory())
  }

  /** its sizes, its edges and its pieces */
  private fun closer(all: List<JSONObject>) {
    for (s in all.filter { it.has("measure") || it.has("lines") || it.has("apart") }) {
      state = ""
      val name = s.getString("name")
      val kit = s.optBoolean("apart")
      s.put("apart", false)
      open(s, name); rest(60_000)
      if (kit) { ui { stage!!.run { apart = true; refresh() } }; rest(30_000) }
      s.optString("view").takeIf { it.isNotEmpty() }?.let { v -> ui { stage!!.look(v) }; rest(30_000) }
      if (s.optBoolean("lines")) { SystemClock.sleep(3000); rest() }   // they're worked out on the side
      if (s.has("ride")) { ui { stage!!.rideTo(s.getDouble("ride").toFloat(), true) }; rest(30_000) }
      close(name)
      if (name == "3a-apart") {
        ui { stage!!.run { apart = false; refresh() } }; rest(); close("3a-together")
        ui { stage!!.run { lines = true; apart = true; refresh() } }; SystemClock.sleep(4000); rest(); close("3a-apart-with-lines")
      }
      if (name == "33-lines") { ui { stage!!.run { lines = false; measure = "cm"; refresh() } }; rest(); close("33-lines-off-measured") }
      ui { pages.pages.dropLast(1).forEach { (it.getChildAt(0) as StageView).close() }; val top = pages.pages.last(); pages.pages.clear(); pages.pages += top }
    }
    say(memory())
  }

  /** In your own room: the pretend phone has a pretend camera in a pretend room, which look.sh walks round. */
  private fun room(all: Map<String, JSONObject>) {
    fun until(what: String, most: Long, done: (RoomView) -> Boolean): Boolean {
      val end = SystemClock.uptimeMillis() + most
      while (!ui { done(room!!) }) { if (SystemClock.uptimeMillis() > end) { say("  WRONG: $what never happened: ${ui { room!!.words }}"); return false }; SystemClock.sleep(100) }
      return true
    }
    fun show(name: String) { SystemClock.sleep(1500); shot(name); say("  ${ui { room!!.words }}") }
    fun enter(s: JSONObject, title: String) {
      ui { room = RoomView(pages).apply { onState = { state = it; say("  state: $it") }; models = s.getJSONArray("models").let { a -> (0 until a.length()).map { model(a.getJSONObject(it)) } } }; pages.push(room!!, title) }
    }
    // the ordinary page first: the same graphics draw both
    open(all.getValue("30-measure"), "Empire State"); rest(); shot("r0-before")
    var ok = false
    for (i in 1..60) { ok = ui { RoomView.supported(targetContext) }; if (ok) break; SystemClock.sleep(500) }
    say("ARCore can do this phone: $ok")
    enter(all.getValue("30-measure"), "In your room")
    until("a picture from the camera", 90_000) { it.filmed > 0 }; show("r1-camera")
    if (until("standing in the room", 240_000) { state == "placed" }) {
      show("r2-placed")
      val at = ui { room!!.foot(0) }
      if (at != null) {
        val (w, h) = ui { room!!.width to room!!.height }
        val foot = at.first / w to at.second / h - 0.03f
        drag(foot, foot.first + 0.2f to foot.second + 0.1f); show("r3-dragged"); say("  its foot went from $foot to ${ui { room!!.foot(0) }?.let { it.first / w to it.second / h }}")
        pinch(0.2f, 0.21f); show("r4-touched-with-two")
        val on = spot(0.15f to 0.85f); touch(MotionEvent.ACTION_DOWN, on); SystemClock.sleep(60); touch(MotionEvent.ACTION_UP, on); show("r5-tapped-elsewhere")
      }
      val b = java.util.concurrent.SynchronousQueue<Bitmap>()
      ui { room!!.picture { p -> kotlin.concurrent.thread { b.put(p ?: Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)) } } }
      b.poll(20, java.util.concurrent.TimeUnit.SECONDS)?.let { p -> File(shots, "r6-the-picture.png").outputStream().use { p.compress(Bitmap.CompressFormat.PNG, 100, it) } }
      say(memory())
      // three at once, and one that hangs on a wall
      ui { room!!.run { models = all.getValue("15-five-tallest").getJSONArray("models").let { a -> (0 until 3).map { model(a.getJSONObject(it)) } }; refresh() } }
      until("three of them", 90_000) { state == "placed" }; show("r7-three")
    }
    ui { pages.pop(); room = null }
    SystemClock.sleep(3000); rest(); shot("r8-back")
    say(memory())
  }

  /** Being printed: part of the way up, close in on the lines, and going wrong. */
  private fun prints(all: List<JSONObject>) {
    for (s in all.filter { it.has("prints") }) {
      state = ""
      val name = s.getString("name")
      val p = s.getDouble("prints").toFloat()
      val after = s.optDouble("after", 0.0).toFloat()
      open(s, name); rest()
      PrintShow.next = when (s.optString("fails")) { "topples" -> PrintShow.Fail.TOPPLES; "spaghetti" -> PrintShow.Fail.SPAGHETTI; else -> null }
      var t = SystemClock.uptimeMillis()
      ui { stage!!.run { minutes = 754f; prints = true; refresh() } }
      val show = ui { stage!!.show!! }
      fun until(what: String, most: Long, done: () -> Boolean) {
        val end = SystemClock.uptimeMillis() + most
        while (!ui(done)) { if (SystemClock.uptimeMillis() > end) return say("  WRONG: $name never $what, ${ui { "${show.words}, $state" }}"); SystemClock.sleep(20) }
      }
      until("got ready", 60_000) { show.ready }
      val ready = SystemClock.uptimeMillis() - t
      if (s.has("after")) {
        until("failed", 240_000) { show.failing }
        if (after < 5) until("got that far", 60_000) { show.wrong >= after } else until("was sent again", 90_000) { !show.failing && show.time >= (after - 5) / 34 }
        ui { show.held = true }
      } else if (p >= 0) {
        ui { show.go(p) }; rest()
        if (s.optBoolean("close")) { val from = ui { show.change(); show.turn }; until("drew a bit", 60_000) { show.turn - from >= if (p < 0.01f) 2.6f else 4.2f }; ui { if (show.playing) show.press() } }
      } else { until("ran", 90_000) { show.time >= 12 / 34f }; ui { show.held = true } }
      rest(); close(name)
      say("  ready after $ready ms, ${ui { show.words }}, ${show.made.first} worked out, ${(show.made.second / maxOf(show.made.first, 1)).toInt()} ms each")
      when (name) {
        "50-prints-start" -> {   // to the very end, and then again
          t = SystemClock.uptimeMillis()
          ui { show.press() }; until("finished", 600_000) { !show.playing }; rest(); close("50a-finished")
          say("  the rest of it took ${SystemClock.uptimeMillis() - t} ms, ${show.made.first} layers worked out")
          ui { show.press() }; until("started again", 60_000) { show.at > 30 }; ui { show.held = true }; rest(); close("50b-again")
          ui { stage!!.run { prints = false; refresh() } }; rest(); close("50c-stopped")
        }
        "52-prints-lines" -> {   // another size, another colour, another page over it and back, and the whole of it again
          ui { stage!!.run { models = models.map { it.copy(scale = it.scale * 2) }; refresh() } }; rest(); close("52a-twice-the-size")
          ui { stage!!.run { models = models.map { it.copy(colours = it.colours.reversed()) }; refresh() } }; rest(); close("52b-other-colours")
          ui { stage!!.run { measure = "cm"; dark = true; refresh() } }; rest(); close("52c-dark-measured")
          val under = stage!!
          val top = JSONObject(s.toString())
          open(top, "over it"); rest()
          ui { pages.pop(); stage = under }
          rest(); close("52d-back"); say("  ${ui { under.show?.words }}")
          ui { under.show?.change() }; SystemClock.sleep(1500); ui { under.show?.held = true }; rest(); close("52e-the-whole-of-it")
        }
      }
      ui { pages.pages.dropLast(1).forEach { (it.getChildAt(0) as StageView).close() }; val top = pages.pages.last(); pages.pages.clear(); pages.pages += top }
    }
    say(memory())
  }

  /** Comments: tapped, written about, shown, looked at from the back; a change lit up; and a picture of it all to share. */
  private fun pins(s: JSONObject) {
    val picked = mutableListOf<StageSpot>()
    var pressed = ""
    s.put("measure", "")
    open(s, "Your design")
    ui { stage!!.onPick = { picked += it; say("  picked ${it.point} facing ${it.normal} from ${it.from}, face ${it.area} mm2") }; stage!!.onPin = { pressed = it; say("  pressed $it") } }
    rest(); close("p0-nothing-on-it")
    share("p1-shared")
    val top = ui { stage!!.top() }!!
    say("top ${top.point} facing ${top.normal}, looking ${ui { stage!!.bearing() }}")
    val one = StagePin("one", "1", false, top.point, top.normal)
    ui { stage!!.run { pins = listOf(one); refresh() } }; rest(); close("p2-one-on-the-top")

    fun tap(at: Pair<Float, Float>) { val p = spot(at); touch(MotionEvent.ACTION_DOWN, p); SystemClock.sleep(60); touch(MotionEvent.ACTION_UP, p) }
    ui { stage!!.run { picking = true; refresh() } }
    tap(0.05f to 0.05f); SystemClock.sleep(1500); if (picked.isNotEmpty()) say("WRONG: picked the wall")
    val began = SystemClock.uptimeMillis()
    tap(0.45f to 0.6f)
    while (picked.isEmpty() && SystemClock.uptimeMillis() - began < 20_000) SystemClock.sleep(20)
    say("picked after ${SystemClock.uptimeMillis() - began} ms")
    val spot = picked.lastOrNull() ?: throw IllegalStateException("nothing picked")
    ui { stage!!.run { pins = listOf(one, StagePin("new", "+", false, spot.point, spot.normal)); refresh() } }; rest(); close("p3-picked")
    drag(0.3f to 0.4f, 0.45f to 0.4f); rest(); close("p4-turned-while-picking")
    // posted, with one that's been dealt with
    ui { stage!!.run { picking = false; pins = listOf(one, StagePin("two", "2", false, spot.point, spot.normal), StagePin("three", "\u2713", true, spot.point + V3(0f, -60f, 0f), spot.normal)); refresh() } }
    rest(); close("p5-posted")
    ui { stage!!.look("back") }; rest(); close("p6-from-behind")
    ui { stage!!.show(spot.point, spot.normal) }; rest(); close("p7-shown")
    tap(0.5f to 0.5f); SystemClock.sleep(800); say(if (pressed == "two") "its disc was pressed" else "WRONG: pressed '$pressed'")
    ui { stage!!.run { pins = emptyList(); dark = true; refresh() } }; rest(); close("p8-none-in-the-dark")
    ui { stage!!.run { dark = false; look("whole"); refresh() } }; rest()

    // a change to a design: one bit added on the front, one taken off the side. Made up, and handed out by the phone itself
    val b = ui { stage!!.top() }!!.point
    fun panel(a: V3, u: V3, v: V3) = listOf(a, a + u, a + u + v, a, a + u + v, a + v).flatMap { listOf(it.x, it.y, it.z) }
    val at = spot.point + spot.normal * 0.5f
    val up = V3(0f, 40f, 0f)
    val across = up cross spot.normal
    val served = change(s.getJSONArray("models").getJSONObject(0).getString("slug"), panel(at, across * 0.6f, up), panel(at + V3(0f, -70f, 0f), across * 0.6f, up))
    say("the top's at $b")
    ui { stage!!.run { change = served; refresh() } }; SystemClock.sleep(2500); rest(); close("p9-changed")
    share("p9-changed-shared")
    ui { stage!!.run { change = null; look("whole"); refresh() } }; rest(); close("pa-not-changed")
    say(memory())
  }
  private fun share(name: String) {
    var got: Bitmap? = null
    var here = false
    val t = SystemClock.uptimeMillis()
    ui { stage!!.picture { got = it; here = true } }
    say("  the picture left the page after ${SystemClock.uptimeMillis() - t} ms")
    while (!here && SystemClock.uptimeMillis() - t < 60_000) SystemClock.sleep(50)
    say("$name: ${got?.width}x${got?.height} after ${SystemClock.uptimeMillis() - t} ms")
    got?.let { b -> File(shots, "$name.jpg").outputStream().use { b.compress(Bitmap.CompressFormat.JPEG, 92, it) } }
    rest(); close("$name-screen-after")
  }
  /** a change as the site would send it, at an address on the phone */
  private fun change(slug: String, added: List<Float>, removed: List<Float>): String {
    val b = java.nio.ByteBuffer.allocate(8 + (added.size + removed.size) * 4).order(java.nio.ByteOrder.LITTLE_ENDIAN).putInt(added.size / 9).putInt(removed.size / 9)
    (added + removed).forEach { b.putFloat(it) }
    val key = java.security.MessageDigest.getInstance("SHA-256").digest(slug.toByteArray())
    val body = b.array().mapIndexed { i, x -> (x.toInt() xor key[i and 31].toInt() xor (i * 131)).toByte() }.toByteArray()
    val door = java.net.ServerSocket(0)
    kotlin.concurrent.thread(isDaemon = true) { while (true) door.accept().use { c ->
      val r = c.getInputStream().bufferedReader(); while (r.readLine()?.isNotEmpty() == true) Unit
      c.getOutputStream().run { write("HTTP/1.1 200 OK\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n".toByteArray()); write(body); flush() }
    } }
    return "http://127.0.0.1:${door.localPort}/change"
  }

  /** One page left open while everything about it is changed: its size, its colour, the place, what's beside it, the lights, and what stands with it. */
  private fun changes(all: Map<String, JSONObject>) {
    val esb = all.getValue("30-measure")
    val five = all.getValue("15-five-tallest")
    open(esb, "All change"); rest()
    val s = stage!!
    val one = ui { s.models }
    fun then(name: String, f: StageView.() -> Unit) {
      ui { s.f(); s.refresh() }
      if (name.endsWith("half-way")) SystemClock.sleep(180) else rest()
      close(name)
    }
    close("a0-as-it-was")
    then("a1-bigger") { models = one.map { it.copy(scale = it.scale * 1.6f) } }
    then("a2-smaller") { models = one.map { it.copy(scale = it.scale * 0.5f) } }
    then("a3-its-own-size") { models = one }
    then("a4-gold-silk") { models = one.map { it.copy(colours = listOf(StageColour("#c9a227", "silk"))) } }
    then("a5-black") { models = one.map { it.copy(colours = listOf(StageColour("#000000", "matte"))) } }
    then("a6-iron-metal") { models = one.map { it.copy(colours = listOf(StageColour("#43403d", "metal"))) } }
    then("a7-its-own-colour") { models = one }
    then("b1-everything-beside-it") { things = listOf("can", "mug", "book", "phone", "bottle", "cat") }
    then("b2-and-a-person") { things = things + "person" }
    then("b3-nothing") { things = emptyList() }
    then("c0-another-room-half-way") { place = "living" }
    rest(); close("c1-living")
    for (p in listOf("bookcase", "mantel", "christmas", "studio")) then("c2-$p") { place = p }
    then("c3-back-in-the-office") { place = "office"; things = listOf("can") }
    then("d1-lights-off") { dark = true }
    then("d2-lights-on") { dark = false }
    then("e1-with-four-more") { models = five.getJSONArray("models").let { a -> (0 until a.length()).map { model(a.getJSONObject(it)) } } }
    then("e2-on-its-own-again") { models = one }
    val at = ui { s.drawn }
    SystemClock.sleep(3000)
    say("pictures drawn in 3 s after all that: ${ui { s.drawn } - at}")
    say(memory())
  }

  /** Over a page and back again, 40 times, at any old moment: half way there, still loading, or as it's drawing. No falling over, and no dark on the way back. */
  private fun back(under: JSONObject, over: JSONObject) {
    val dice = java.util.Random(7)
    open(under, "Empire State"); rest()
    val first = stage!!
    var dark = 0
    var seen = 0
    for (i in 1..40) {
      open(over, "over $i")
      if (i % 4 == 0) rest() else SystemClock.sleep(dice.nextInt(1800).toLong())
      if (i % 5 == 0) ui { first.context.applicationContext.let { (it as android.app.Application).onTrimMemory(80) } }   // the phone's short of memory: the page under lets go of its models
      ui { stage = first; pages.pop() }
      val until = SystemClock.uptimeMillis() + 300 + dice.nextInt(900)
      while (SystemClock.uptimeMillis() < until) {
        val edge = ui { pages.going?.takeIf { it.parent != null }?.translationX ?: 1e9f }   // left of this it's certainly the page underneath
        SystemClock.sleep(120)   // what's on the glass is a little behind what the page says
        val b = uiAutomation.takeScreenshot() ?: continue
        if (edge < b.width / 4) continue
        seen++
        if (cover(b, edge) > 0.25f) { dark++; say("  dark, $i: ${ui { first.showing }}"); if (dark < 9) File(shots, "dark-%02d-%d.jpg".format(i, seen)).outputStream().use { Bitmap.createScaledBitmap(b, b.width / 3, b.height / 3, true).compress(Bitmap.CompressFormat.JPEG, 85, it) } }
      }
      if (i % 3 == 0) drag(0.3f to 0.4f, 0.6f to 0.4f, 5, hold = false)
      if (i % 10 == 0) { rest(); say("back $i times: $dark of $seen pictures dark; ${ui { first.health }}; ${memory()}") }
    }
    rest(); shot("back-40-times")
  }
  /** how much of the 3D view is the dark it has before there's a picture */
  private fun cover(b: Bitmap, edge: Float): Float {
    val (x, y) = spot(0f to 0f)
    val (w, h) = ui { stage!!.width to stage!!.height }
    val soft = b.copy(Bitmap.Config.ARGB_8888, false)
    var n = 0
    var all = 0
    for (i in 0 until 20) for (k in 0 until 20) if (x + w * (i + 0.5f) / 20 < edge - 20) soft.getPixel((x + w * (i + 0.5f) / 20).toInt().coerceIn(0, b.width - 1), (y + h * (k + 0.5f) / 20).toInt().coerceIn(0, b.height - 1)).let {
      if (Math.abs(Color.red(it) - 0x1a) < 3 && Math.abs(Color.green(it) - 0x1b) < 3 && Math.abs(Color.blue(it) - 0x1e) < 3) n++
      all++
    }
    return n / all.coerceAtLeast(1).toFloat()
  }

  /** One page after another, 40 of them, with nobody telling the app to tidy up: what it holds on to has to level off. */
  private fun pages(under: JSONObject, over: JSONObject) {
    open(under, "Empire State"); rest()
    val first = stage!!
    fun native() = android.os.Debug.getNativeHeapAllocatedSize() / 1048576
    val held = mutableListOf<Long>()
    val t = SystemClock.uptimeMillis()
    for (i in 1..40) {
      open(if (i % 2 == 0) under else over, "page $i"); rest()
      ui { stage = first; pages.pop() }; SystemClock.sleep(600); rest()
      if (i % 5 == 0) { held += native(); say("after $i pages: in use ${held.last()} MB; ${memory()}") }
    }
    say("40 pages in ${SystemClock.uptimeMillis() - t} ms")
    shot("after-40-pages")
    // the second half against the first: something that's never let go of goes on growing
    val more = held.drop(4).average() - held.take(4).average()
    say("${if (more > 12) "  WRONG: " else ""}the second 20 pages held %.1f MB more than the first".format(more))
    ui { targetContext.applicationContext.let { (it as android.app.Application).onTrimMemory(80) } }; SystemClock.sleep(3000)
    say("after tidying up: in use ${native()} MB; ${memory()}")
  }

  /** the same few moves over and over, to find out which one a phone can't take */
  private fun hammer(s: JSONObject) {
    open(s, "Empire State"); rest()
    for (i in 1..12) {
      if (job == "pinch") { pinch(0.12f, 0.3f); rest(); pinch(0.35f, 0.1f) } else drag(0.3f to 0.4f, 0.8f to 0.4f)
      rest(); say("round $i: ${ui { stage!!.health }}")
    }
    shot("hammered")
  }

  private fun open(s: JSONObject, title: String) { ui { stage = make(s); pages.push(stage!!, title) } }

  private fun run(all: Map<String, JSONObject>) {
    val esb = all.getValue("30-measure")
    val willis = all.getValue("01-office")
    var t = SystemClock.uptimeMillis()
    open(esb, "Empire State")
    rest()
    say("first picture and at rest after ${SystemClock.uptimeMillis() - t} ms")
    shot("01-desk")
    say(memory())
    val at = ui { stage!!.drawn }
    SystemClock.sleep(3000)
    say("pictures drawn in 3 s with nobody touching it: ${ui { stage!!.drawn } - at}")

    drag(0.3f to 0.4f, 0.8f to 0.4f); rest(); shot("02-turned")
    drag(0.5f to 0.3f, 0.5f to 0.6f); rest(); shot("03-from-above")
    pinch(0.12f, 0.3f); rest(); shot("04-pinched-in")
    pinch(0.35f, 0.1f); rest(); shot("05-pinched-out")
    ui { stage!!.look("whole") }; rest()
    drag(0.3f to 0.4f, 0.6f to 0.4f, 6, hold = false); rest(); shot("06-flicked")
    ui { stage!!.look("whole") }; rest()
    repeat(2) { val p = spot(0.45f to 0.55f); touch(MotionEvent.ACTION_DOWN, p); touch(MotionEvent.ACTION_UP, p); SystemClock.sleep(80) }
    rest(); shot("07-double-tapped")
    ui { stage!!.look("whole") }; rest()
    // the slider: 24 across from the right edge, from the middle to its top, then its foot
    drag(1 - 24f / 402 to 0.4f, 1 - 24f / 402 to 0.05f); rest(); shot("08-ride-top")
    drag(1 - 24f / 402 to 0.3f, 1 - 24f / 402 to 0.9f); rest(); shot("09-ride-foot")
    ui { stage!!.look("whole") }; rest()

    val first = stage!!
    open(willis, "Willis over it")
    burst("10-over")
    rest(); shot("11-willis")
    say("  under it: ${ui { first.health }}")
    ui { stage = first; pages.pop() }
    burst("12-back")
    rest(); shot("13-back-to-empire-state")

    uiAutomation.performGlobalAction(AccessibilityService.GLOBAL_ACTION_HOME)
    SystemClock.sleep(2500); shot("14-home")
    val still = ui { stage!!.drawn }
    SystemClock.sleep(2000)
    say("pictures drawn in 2 s in the background: ${ui { stage!!.drawn } - still}")
    ui { pages.startActivity(Intent(pages, Pages::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    burst("15-returns", 8)
    rest(); shot("16-back-from-home")
    drag(0.3f to 0.4f, 0.7f to 0.4f); rest(); shot("17-still-turns")
    atOnce(); shot("18-all-at-once")

    say(memory())

    // what's on the phone: locked, every one
    for (f in targetContext.filesDir.parentFile!!.walkTopDown().filter { it.isFile && it.length() > 100_000 && !it.path.contains("shots") }) {
      val head = f.inputStream().use { i -> ByteArray(4).also { i.read(it) } }
      say("  on the phone: ${f.name} ${f.length()} bytes, starts ${String(head, Charsets.ISO_8859_1).map { if (it in ' '..'~') it else '.' }.joinToString("")}")
    }
  }
}
