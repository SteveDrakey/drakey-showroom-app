package uk.co.drakey.stage

import java.nio.ByteBuffer

/** The reader shared with the iPhone (ios/DrakeyMesh.h), through src/main/cpp/jni.cpp. */
internal object Native {
  init { System.loadLibrary("drakey3d") }
  external fun open(bytes: ByteArray, key: ByteArray): Long
  external fun json(file: Long): ByteArray?
  external fun close(file: Long)
  external fun part(file: Long, at: IntArray, world: FloatArray, crease: Float): Long
  external fun drop(shape: Long)
  external fun counts(shape: Long, out: IntArray)
  external fun box(shape: Long, out: FloatArray)
  external fun vertices(shape: Long): ByteBuffer?
  external fun corners(shape: Long): ByteBuffer?
  external fun free(data: ByteBuffer)
  external fun ray(shape: Long, ray: FloatArray, out: FloatArray): Int
  external fun face(shape: Long, triangle: Int, out: Float, told: FloatArray): ByteBuffer?
  external fun change(bytes: ByteArray, key: ByteArray, which: Int, out: Float, told: FloatArray): ByteBuffer?
  external fun edges(shape: Long, degrees: Float, width: Float, out: Float, most: Int): Array<ByteBuffer>?
  external fun pack(points: FloatArray): ByteBuffer?
  external fun printNew(shapes: LongArray): Long
  external fun printFree(print: Long)
  external fun printOrder(print: Long, part: Int, count: Int): ByteBuffer?
  external fun printWork(print: Long, wide: Float, count: Int): FloatArray?
  external fun printUpto(print: Long, part: Int, h: Float, whole: IntArray): Array<ByteBuffer>?
  external fun printFloor(print: Long, h: Float, wide: Float): Array<ByteBuffer>?
  external fun printLayer(print: Long, h: Float, tall: Float, wide: Float, most: Int, told: FloatArray): Array<ByteBuffer>?
  external fun room(file: ByteArray, at: Int, count: Int, turn: Float, box: FloatArray): ByteBuffer?
}
