package uk.co.drakey.stage

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import java.io.File
import java.util.Collections
import java.util.WeakHashMap

/**
 * Some phone somewhere won't manage this. If the app was brought down with 3D on the screen, the next time it leaves the shadows out; if that isn't enough, there's
 * no built-in 3D on that phone and the app shows the website's instead. A new version of the app starts again from the top.
 */
object Guard {
  const val ALL = 0
  const val NO_SHADOWS = 1
  const val NONE = 2
  private var level = -1
  private val on: MutableSet<StageView> = Collections.newSetFromMap(WeakHashMap())

  private fun file(c: Context, name: String) = File(c.applicationContext.noBackupFilesDir, "drakey3d.$name")
  private fun version(c: Context) = c.packageManager.getPackageInfo(c.packageName, 0).lastUpdateTime.toString()

  /** what this phone can take; looked up once, when the app starts */
  @Synchronized fun level(c: Context): Int {
    if (level >= 0) return level
    val kept = file(c, "level")
    val was = runCatching { kept.readText().split(" ").let { if (it[1] == version(c)) it[0].toInt() else ALL } }.getOrDefault(ALL)
    val mark = file(c, "showing")
    level = if (mark.exists() && fell(c, mark.lastModified())) (was + 1).coerceAtMost(NONE) else was
    mark.delete()
    if (level != was) keep(c)
    StageLook.note?.invoke("this phone: ${listOf("everything", "without shadows", "no 3D")[level]}")
    return level
  }

  private fun keep(c: Context) = runCatching { file(c, "level").writeText("$level ${version(c)}") }

  /** It draws, but there's nothing in the picture: the website's from the next start. */
  internal fun blank(c: Context) {
    level = NONE
    keep(c)
    StageLook.note?.invoke("this phone: a blank picture")
  }

  /** Was it the drawing? Closed by hand, updated or restarted doesn't count, and nor does a mistake somewhere else in the app. */
  private fun fell(c: Context, since: Long): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return true
    val last = (c.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).getHistoricalProcessExitReasons(c.packageName, 0, 5).firstOrNull { it.processName == c.packageName } ?: return false
    if (last.timestamp < since) return false
    return last.reason in listOf(ApplicationExitInfo.REASON_CRASH_NATIVE, ApplicationExitInfo.REASON_LOW_MEMORY, ApplicationExitInfo.REASON_ANR, ApplicationExitInfo.REASON_SIGNALED)
  }

  internal fun showing(c: Context, v: StageView, now: Boolean) {
    level(c)
    val before = on.size
    if (now) on += v else on -= v
    if (before == 0 && on.size > 0) runCatching { file(c, "showing").writeText("") }
    if (before > 0 && on.isEmpty()) file(c, "showing").delete()
  }

  /** Can this phone do it at all? For a test of the website's 3D, it can be told that it can't: adb shell setprop log.tag.DrakeySite VERBOSE */
  fun works(c: Context): Boolean {
    if (android.util.Log.isLoggable("DrakeySite", android.util.Log.VERBOSE)) return false
    val gl = (c.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).deviceConfigurationInfo.reqGlEsVersion
    return gl >= 0x30000 && level(c) < NONE
  }
}
