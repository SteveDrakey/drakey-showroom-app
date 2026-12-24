package uk.co.drakey.stage

import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/** A spot or a direction, in metres, y up. */
data class V3(val x: Float, val y: Float, val z: Float) {
  operator fun plus(o: V3) = V3(x + o.x, y + o.y, z + o.z)
  operator fun minus(o: V3) = V3(x - o.x, y - o.y, z - o.z)
  operator fun times(k: Float) = V3(x * k, y * k, z * k)
  operator fun unaryMinus() = V3(-x, -y, -z)
  infix fun dot(o: V3) = x * o.x + y * o.y + z * o.z
  infix fun cross(o: V3) = V3(y * o.z - z * o.y, z * o.x - x * o.z, x * o.y - y * o.x)
  val length get() = sqrt(this dot this)
  val unit get() = length.let { if (it > 0) this * (1 / it) else this }
  operator fun get(i: Int) = when (i) { 0 -> x; 1 -> y; else -> z }

  companion object {
    val ZERO = V3(0f, 0f, 0f)
    val UP = V3(0f, 1f, 0f)
    fun low(a: V3, b: V3) = V3(min(a.x, b.x), min(a.y, b.y), min(a.z, b.z))
    fun high(a: V3, b: V3) = V3(max(a.x, b.x), max(a.y, b.y), max(a.z, b.z))
  }
}

data class Box3(val low: V3, val high: V3) {
  val size get() = high - low
  val middle get() = (low + high) * 0.5f
  val corners get() = listOf(low.x, high.x).flatMap { x -> listOf(low.y, high.y).flatMap { y -> listOf(low.z, high.z).map { V3(x, y, it) } } }
  operator fun plus(o: Box3) = Box3(V3.low(low, o.low), V3.high(high, o.high))

  companion object { val NONE = Box3(V3.ZERO, V3.ZERO) }
}

/** Turned about the upright, made `scale` times the size, and put at `at`, once `from` has been brought to the middle. Down the columns, as Filament has them. */
internal fun placed(at: V3, turn: Float, scale: Float, from: V3): FloatArray {
  val c = cos(turn) * scale
  val s = sin(turn) * scale
  return floatArrayOf(
    c, 0f, -s, 0f,
    0f, scale, 0f, 0f,
    s, 0f, c, 0f,
    at.x + c * from.x + s * from.z, at.y + scale * from.y, at.z - s * from.x + c * from.z, 1f,
  )
}
