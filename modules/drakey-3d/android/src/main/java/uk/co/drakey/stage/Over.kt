package uk.co.drakey.stage

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.view.View
import com.google.android.filament.IndexBuffer
import com.google.android.filament.Scene
import com.google.android.filament.VertexBuffer
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/** A see-through colour laid over the model: triangles just clear of it (Native.kt). The two pieces of memory are its own from here on. */
internal class Film(private val studio: Studio, private val scene: Scene, points: ByteBuffer, corners: ByteBuffer?, val box: Box3, private val hex: String, clear: Float) {
  private val stuff = studio.material("film").createInstance()
  private val n = points.capacity() / 12
  private val verts = VertexBuffer.Builder().vertexCount(n).bufferCount(1).attribute(VertexBuffer.VertexAttribute.POSITION, 0, VertexBuffer.AttributeType.FLOAT3, 0, 12).build(studio.engine)
  private val index = IndexBuffer.Builder().indexCount(corners?.let { it.capacity() / 4 } ?: n).bufferType(IndexBuffer.Builder.IndexType.UINT).build(studio.engine)
  private val entity: Int
  var clear = -1f
    set(v) {
      if (v == field) return
      field = v
      val c = colour(hex)
      stuff.setParameter("tint", c[0], c[1], c[2], v)
    }

  init {
    verts.setBufferAt(studio.engine, 0, points.order(ByteOrder.nativeOrder()), 0, 0, studio.main) { Native.free(points) }
    if (corners != null) index.setBuffer(studio.engine, corners.order(ByteOrder.nativeOrder()), 0, 0, studio.main) { Native.free(corners) }
    else index.setBuffer(studio.engine, Studio.direct(n * 4).also { b -> repeat(n) { b.putInt(it) }; b.rewind() })
    this.clear = clear
    entity = studio.draw(verts, index, box, stuff, false)
    scene.addEntity(entity)
  }
  fun put(at: FloatArray) = studio.put(entity, at)
  fun drop() {
    scene.remove(entity)
    studio.drop(entity)
    studio.engine.destroyMaterialInstance(stuff)
    studio.engine.destroyVertexBuffer(verts)
    studio.engine.destroyIndexBuffer(index)
  }
}

/** A numbered disc on the picture, where a comment is: 30 across, with room round it for a finger. */
@SuppressLint("ViewConstructor")
internal class Dot(context: Context, val id: String, tapped: () -> Unit) : View(context) {
  private val dp = resources.displayMetrics.density
  private val fresh = id == "new"   // where they just tapped: black shows on every colour we print
  private var pin = StagePin()
  private val disc = Paint(Paint.ANTI_ALIAS_FLAG).apply { setShadowLayer(3 * dp, 0f, dp, Color.argb(89, 0, 0, 0)) }
  private val words = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = if (fresh) Color.WHITE else Color.BLACK; textSize = 14 * dp; textAlign = Paint.Align.CENTER; typeface = Typeface.DEFAULT_BOLD }

  init { if (fresh) importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO else setOnClickListener { tapped() } }

  fun say(p: StagePin) {
    if (p == pin) return
    pin = p
    if (!fresh) contentDescription = if (p.closed) "Comment, dealt with" else "Comment ${p.label}"
    invalidate()
  }
  override fun getAccessibilityClassName(): CharSequence = "android.widget.Button"
  override fun onDraw(canvas: Canvas) {
    val x = width / 2f
    val y = height / 2f
    disc.color = Color.WHITE
    canvas.drawCircle(x, y, 15 * dp, disc)
    words.color.let { ink ->
      words.color = Color.parseColor(if (pin.closed) "#8e8e93" else if (fresh) "#000000" else "#f0b63f")
      canvas.drawCircle(x, y, 13 * dp, words)
      words.color = ink
    }
    canvas.drawText(pin.label, x, y - (words.ascent() + words.descent()) / 2, words)
  }
}

/** Its sizes, on lines beside it. */
internal class Ruler(context: Context) : View(context) {
  /** a line on the picture, and the words on it: none where they'd be under something */
  class Line(val x1: Float, val y1: Float, val x2: Float, val y2: Float, val words: String, var x: Float, var y: Float, var shown: Boolean)
  private val dp = resources.displayMetrics.density
  var lines: List<Line?> = emptyList()
    set(v) { field = v; settle(); invalidate() }

  private val ink = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#e8b04b"); strokeWidth = 1.5f * dp; setShadowLayer(1.5f * dp, 0f, 0f, Color.argb(153, 0, 0, 0)) }
  private val dark = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(166, 0, 0, 0) }
  private val words = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; textSize = 13 * dp; textAlign = Paint.Align.CENTER; typeface = Typeface.DEFAULT_BOLD; fontFeatureSettings = "tnum" }

  init { importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO }
  private fun wide(l: Line) = words.measureText(l.words) + 16 * dp

  /** the two along the ground sit under their lines, and never on each other; and none of them off the edge */
  private fun settle() {
    val a = lines.getOrNull(1)
    val b = lines.getOrNull(2)
    if (a != null && b != null && a.shown && b.shown && kotlin.math.abs(a.y - b.y) < 22 * dp) {
      val left = if (a.x < b.x) a else b
      val right = if (left === a) b else a
      val over = ((left.x + wide(left) / 2) - (right.x - wide(right) / 2) + 6 * dp) / 2
      if (over > 3 * dp) { left.x -= over; right.x += over }
    }
    for (l in lines) if (l != null && l.shown) l.x = min(max(l.x, wide(l) / 2 + 6 * dp), max(width - wide(l) / 2 - 6 * dp, 0f))
  }

  override fun onDraw(canvas: Canvas) {
    for (l in lines) if (l != null) {
      val long = hypot(l.x2 - l.x1, l.y2 - l.y1)
      val tx = -(l.y2 - l.y1) / long * 5 * dp
      val ty = (l.x2 - l.x1) / long * 5 * dp
      canvas.drawLine(l.x1, l.y1, l.x2, l.y2, ink)
      canvas.drawLine(l.x1 - tx, l.y1 - ty, l.x1 + tx, l.y1 + ty, ink)
      canvas.drawLine(l.x2 - tx, l.y2 - ty, l.x2 + tx, l.y2 + ty, ink)
    }
    for (l in lines) if (l != null && l.shown) {
      val w = wide(l) / 2
      canvas.drawRoundRect(RectF(l.x - w, l.y - 11 * dp, l.x + w, l.y + 11 * dp), 11 * dp, 11 * dp, dark)
      canvas.drawText(l.words, l.x, l.y - (words.ascent() + words.descent()) / 2, words)
    }
  }
}
