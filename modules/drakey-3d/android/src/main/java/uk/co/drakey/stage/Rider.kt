package uk.co.drakey.stage

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View

/** A slider that stands on its end: a line, and a knob to drag up it. */
internal class Rider(context: Context) : View(context) {
  /** 0 at the bottom, 1 at the top */
  var at = 0f
    set(v) { if (v != field) { field = v; invalidate() } }
  var held = false
    private set
  var onMove: (at: Float, start: Boolean) -> Unit = { _, _ -> }
  private val dp = resources.displayMetrics.density
  private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(140, 255, 255, 255); setShadowLayer(3 * dp, 0f, dp, Color.argb(102, 0, 0, 0)) }
  private val knob = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; setShadowLayer(3 * dp, 0f, dp, Color.argb(102, 0, 0, 0)) }

  init { importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO }   // the stage says and does it all

  override fun onDraw(canvas: Canvas) {
    val x = width / 2f
    canvas.drawRoundRect(x - 2 * dp, 0f, x + 2 * dp, height.toFloat(), 2 * dp, 2 * dp, line)
    canvas.drawCircle(x, (height - 24 * dp) * (1 - at) + 12 * dp, 12 * dp, knob)
  }

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(e: MotionEvent): Boolean {
    when (e.actionMasked) {
      MotionEvent.ACTION_DOWN, MotionEvent.ACTION_MOVE -> {
        val start = e.actionMasked == MotionEvent.ACTION_DOWN
        if (start) { held = true; parent?.requestDisallowInterceptTouchEvent(true); performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK) }
        at = (1 - (e.y - 12 * dp) / maxOf(height - 24 * dp, 1f)).coerceIn(0f, 1f)
        onMove(at, start)
      }
      MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> held = false
    }
    return true
  }
}
