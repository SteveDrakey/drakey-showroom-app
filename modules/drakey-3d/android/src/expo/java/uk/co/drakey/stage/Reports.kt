package uk.co.drakey.stage

import android.app.Activity
import android.app.ActivityManager
import android.app.Application
import android.app.ApplicationExitInfo
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import androidx.annotation.RequiresApi
import androidx.core.content.pm.PackageInfoCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.Executors
import kotlin.concurrent.thread

/**
 * Tells us when the app couldn't open, or crashed, and where. The iPhone's does the same (ios/Reports.swift).
 *
 * The first time a version's opened it says how far it got: started, our own code running, the first screen, and still there 15 seconds later.
 * After that it only speaks up when something goes wrong. It says which version, which kind of phone and which Android, and what went wrong.
 * Nothing about who it is or what they looked at, and each start has its own made-up number, so two of them can't be put together.
 * About has a switch for it.
 */
object Reports {
  /** One time the app was opened. It's in a file, so the next one can see how this one ended. away: they'd gone to something else. */
  private data class Start(val id: String, val app: String, val pid: Int, val at: Long, var stage: String = "start", var away: Boolean = false) {
    val fine get() = stage == "settled"
    fun json() = JSONObject().put("id", id).put("app", app).put("pid", pid).put("at", at).put("stage", stage).put("away", away).toString()
  }

  private const val PREFS = "uk.co.drakey.reports"
  private lateinit var app: Context
  private lateinit var folder: File
  private lateinit var start: Start
  private var address: URL? = null
  private val began = SystemClock.elapsedRealtime()
  private val later by lazy { Handler(Looper.getMainLooper()) }
  /** one at a time, and never in the way of the app closing */
  private val net by lazy { Executors.newSingleThreadExecutor { Thread(it, "reports").apply { isDaemon = true; priority = Thread.MIN_PRIORITY } } }
  /** this start says how it goes: a version's first, or the one after a start that went wrong */
  private var full = false
  private var told = 0

  private val pretend = Build.HARDWARE in listOf("ranchu", "goldfish") || Build.FINGERPRINT.contains("generic") || Build.PRODUCT.startsWith("sdk")
  private val device = "${Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${Build.MODEL}".replace(Regex("[^\\w .()+-]"), "").take(50) + if (pretend) " emulator" else ""

  var on: Boolean
    get() = address != null && !app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("off", false)
    set(yes) { if (address != null) app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("off", !yes).apply() }

  // How opening went

  /** Before anything else of the app's. */
  fun begin(c: Context) {
    val url = c.packageManager.getApplicationInfo(c.packageName, PackageManager.GET_META_DATA).metaData?.getString("uk.co.drakey.REPORTS")?.let(::URL) ?: return
    if (pretend && url.host != "10.0.2.2") return   // our own tests, never the real one
    app = c
    folder = File(c.cacheDir, "reports").apply { mkdirs() }
    val me = c.packageManager.getPackageInfo(c.packageName, 0)
    start = Start(UUID.randomUUID().toString(), "${me.versionName} (${PackageInfoCompat.getLongVersionCode(me)})", Process.myPid(), System.currentTimeMillis())
    val was = runCatching { JSONObject(File(folder, "start").readText()).run { Start(getString("id"), getString("app"), getInt("pid"), getLong("at"), getString("stage"), getBoolean("away")) } }.getOrNull()
    full = was?.fine != true || was.app != start.app
    address = url
    change { }

    val before = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { t, what ->
      runCatching { fell(what) }
      before?.uncaughtException(t, what)
    }
    (c as? Application)?.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
      var there = 0
      override fun onActivityStarted(a: Activity) { there++; change { if (!it.fine) it.away = false } }
      override fun onActivityStopped(a: Activity) { there--; if (there == 0 && !a.isChangingConfigurations) change { if (!it.fine) it.away = true } }
      override fun onActivityCreated(a: Activity, b: Bundle?) {}
      override fun onActivityResumed(a: Activity) {}
      override fun onActivityPaused(a: Activity) {}
      override fun onActivitySaveInstanceState(a: Activity, b: Bundle) {}
      override fun onActivityDestroyed(a: Activity) {}
    })
    quietly {
      unsent()
      if (was != null) runCatching { ended(was) }
      if (full) send("start", start)
    }
  }

  /** "code": our own has started. "open": the first screen's there. */
  fun reached(stage: String) {
    if (address == null || stage !in listOf("code", "open")) return
    var first = false
    change { if (it.stage == (if (stage == "code") "start" else "code")) { it.stage = stage; first = true } }
    if (!first) return
    tell(stage)
    if (stage == "open") later.postDelayed({
      change { it.stage = "settled" }
      tell("settled")
      quietly { unsent() }
    }, 15_000)
  }

  private fun tell(stage: String) {
    val after = since(); val now = start.copy(stage = stage)
    if (full) quietly { send(stage, now, after) }
  }
  private fun since() = (SystemClock.elapsedRealtime() - began) / 1000.0
  private fun quietly(what: () -> Unit) { runCatching { net.execute { runCatching(what) } } }

  private fun change(how: (Start) -> Unit) = synchronized(this) {
    if (start.stage == "crash") return@synchronized
    how(start)
    runCatching { File(folder, "start").writeText(start.json()) }
  }

  // What went wrong

  /** A mistake in our code that the app got over. */
  fun mistake(words: String) {
    if (address == null) return
    val now = start.copy()
    quietly { if (told < 5) { told++; send("error", now, text = words, n = told) } }
  }

  /** The app's about to close. This is the last thing it does. */
  private fun fell(what: Throwable) {
    val so = start.copy()
    change { it.stage = "crash" }
    val words = StringWriter().also { what.printStackTrace(PrintWriter(it)) }.toString()
    val note = write("crash", so, since(), if (words.length > 6000) words.take(4400) + "\n...\n" + words.takeLast(1500) else words, 0) ?: return   // what started it is at the end
    thread(isDaemon = true) { runCatching { post(note) } }.join(1500)
  }

  /** Android keeps a note of how each app last ended: for a crash in the 3D or in Android's own code, or a screen that stopped answering, that's the only one there is. */
  private fun ended(was: Start) {
    val exit = if (Build.VERSION.SDK_INT >= 30) app.getSystemService(ActivityManager::class.java).getHistoricalProcessExitReasons(null, was.pid, 1).firstOrNull { it.timestamp >= was.at } else null
    if (exit != null && Build.VERSION.SDK_INT >= 30) {
      val seen = exit.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_VISIBLE
      val how = when (exit.reason) {
        ApplicationExitInfo.REASON_CRASH -> if (was.stage != "crash") "It crashed" else null
        ApplicationExitInfo.REASON_CRASH_NATIVE -> "It crashed"
        ApplicationExitInfo.REASON_INITIALIZATION_FAILURE -> "It couldn't start"
        ApplicationExitInfo.REASON_ANR -> if (seen) "It stopped answering" else null
        ApplicationExitInfo.REASON_LOW_MEMORY, 17 /* REASON_MEMORY_LIMITER */ -> if (seen) "The phone ran out of memory" else null
        else -> null
      }
      if (how != null) return send("system", was, null, "$how\n${exit.description ?: ""}\n\n${runCatching { trace(exit) }.getOrNull() ?: ""}".trim())
      // closed by them, or by an update
      if (exit.reason in listOf(ApplicationExitInfo.REASON_USER_REQUESTED, ApplicationExitInfo.REASON_USER_STOPPED, ApplicationExitInfo.REASON_PERMISSION_CHANGE, 15, 16)) return
    }
    if (!was.fine && !was.away && was.stage != "crash") send("unfinished", was, null, exit?.let { "Android says: ${it.reason} ${it.description ?: ""}" })
  }

  @RequiresApi(30)
  private fun trace(exit: ApplicationExitInfo): String? {
    val all = exit.traceInputStream?.use { it.readBytes() } ?: return null
    return if (exit.reason == ApplicationExitInfo.REASON_CRASH_NATIVE) tombstone(all) else Regex("\"main\" .*?(\\n\\n|$)", RegexOption.DOT_MATCHES_ALL).find(String(all))?.value?.take(4500)
  }

  /** What Android wrote down about a crash that wasn't in Kotlin. It's a protobuf (system/core/debuggerd/proto/tombstone.proto), with what was in memory in it, so
   *  only these leave the phone: what kind of crash, on which thread, and which functions it was in. */
  private fun tombstone(b: ByteArray): String {
    val said = StringBuilder(); var tid = 0L
    val threads = mutableListOf<IntRange>()
    fun words(at: IntRange) = String(b, at.first, at.last - at.first + 1)
    runCatching { fields(b, b.indices) { n, v, at -> when (n) {
      6 -> tid = v
      10 -> { var name = ""; var code = ""; fields(b, at) { m, _, w -> if (m == 2) name = words(w) else if (m == 4) code = words(w) }; said.append("$name $code\n") }
      14 -> said.append(words(at).take(600)).append('\n')
      15 -> fields(b, at) { m, _, w -> if (m == 1) said.append(words(w).take(300)).append('\n') }
      16 -> threads.add(at)
    } } }
    for (entry in threads) runCatching {
      var id = 0L; var at = IntRange.EMPTY
      fields(b, entry) { n, v, w -> if (n == 1) id = v else if (n == 2) at = w }
      if (id != tid) return@runCatching
      var i = 0
      fields(b, at) { n, _, w ->
        if (n == 2) said.append("on ${words(w)}\n")
        if (n == 4 && i < 40) {
          var pc = 0L; var function = ""; var plus = 0L; var file = ""; var build = ""
          fields(b, w) { m, v, x -> when (m) { 1 -> pc = v; 4 -> function = words(x); 5 -> plus = v; 6 -> file = words(x).substringAfterLast('/'); 8 -> build = words(x) } }
          said.append("#%02d %x %s %s\n".format(i++, pc, file, if (function.isEmpty()) build.take(16) else "${function.take(160)}+$plus"))
        }
      }
    }
    return said.toString()
  }
  /** Each field of a protobuf: its number, what it is if it's a number, and where it is if it's anything longer. */
  private fun fields(b: ByteArray, within: IntRange, each: (Int, Long, IntRange) -> Unit) {
    var i = within.first
    fun number(): Long { var v = 0L; var s = 0; while (true) { val x = b[i++].toLong(); v = v or ((x and 127) shl s); if (x >= 0) return v; s += 7 } }
    while (i <= within.last) {
      val key = number(); val n = (key ushr 3).toInt()
      when ((key and 7).toInt()) {
        0 -> each(n, number(), IntRange.EMPTY)
        1 -> i += 8
        2 -> { val size = number().toInt(); if (size < 0 || size > within.last + 1 - i) return; each(n, 0, i until i + size); i += size }
        5 -> i += 4
        else -> return
      }
    }
  }

  // Sending it

  private val hide = listOf("\\b[a-z][a-z0-9+.-]{0,20}://[^\\s)\"'\\\\]+" to "(address)", "[a-z0-9-]{3,80}-[0-9a-f]{10}\\b" to "(design)", "[^\\s@\"'<>]{1,64}@[^\\s@\"'<>]{1,80}\\.[a-z]{2,}" to "(email)")
    .map { Regex(it.first, RegexOption.IGNORE_CASE) to it.second }
  private fun clean(words: String) = hide.fold(words.take(6000)) { s, (what, instead) -> what.replace(s, instead) }

  private fun send(kind: String, of: Start, after: Double? = since(), text: String? = null, n: Int = 0) { write(kind, of, after, text, n)?.let(::post) }

  /** Kept until the site's had it. The name starts with when, so old ones can go. */
  private fun write(kind: String, of: Start, after: Double?, text: String?, n: Int): File? {
    if (!on) return null
    val note = JSONObject().put("id", of.id).put("kind", kind).put("app", of.app).put("device", device).put("os", "Android ${Build.VERSION.RELEASE}").put("stage", of.stage).put("n", n)
    if (after != null) note.put("after", after)
    if (!text.isNullOrBlank()) note.put("text", clean(text))
    return runCatching { File(folder, "${System.currentTimeMillis() / 1000}-${of.id}-$kind-$n.json").apply { writeText(note.toString()) } }.getOrNull()
  }
  private fun post(note: File) {
    val to = address?.openConnection() as? HttpURLConnection ?: return
    try {
      to.requestMethod = "POST"; to.doOutput = true; to.connectTimeout = 15_000; to.readTimeout = 15_000
      to.setRequestProperty("Content-Type", "application/json")
      to.outputStream.use { it.write(note.readBytes()) }
      val code = to.responseCode
      if (code != 429 && code < 500) note.delete()   // too many, or the site's in trouble: again next time
    } finally { to.disconnect() }
  }
  /** What didn't get there before. */
  private fun unsent() {
    val week = System.currentTimeMillis() / 1000 - 7 * 86400
    folder.listFiles { f -> f.extension == "json" }.orEmpty().sortedByDescending { it.name }.forEachIndexed { i, f ->
      if (on && i < 10 && (f.name.substringBefore('-').toLongOrNull() ?: 0) > week) runCatching { post(f) } else f.delete()
    }
  }
}

/** Android makes these before the app itself, so it's there for anything that goes wrong after. It provides nothing. */
class ReportsStart : ContentProvider() {
  override fun onCreate(): Boolean { context?.let { c -> runCatching { Reports.begin(c.applicationContext ?: c) } }; return true }
  override fun query(uri: Uri, a: Array<String>?, b: String?, c: Array<String>?, d: String?) = null
  override fun getType(uri: Uri) = null
  override fun insert(uri: Uri, values: ContentValues?) = null
  override fun delete(uri: Uri, a: String?, b: Array<String>?) = 0
  override fun update(uri: Uri, values: ContentValues?, a: String?, b: Array<String>?) = 0
}

class DrakeyReportsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("DrakeyReports")
    Function("reached") { stage: String -> Reports.reached(stage) }
    Function("mistake") { words: String -> Reports.mistake(words) }
    Function("isOn") { Reports.on }
    Function("turn") { on: Boolean -> Reports.on = on }
  }
}
