package uk.co.drakey.stage

import android.content.Context
import android.opengl.Matrix
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

internal class ModelError(val state: String) : Exception(state)

/** One colour's worth of a model, in file millimetres, y up. Its memory is the C++'s own: drop it when it's done with. */
internal class Shape(val slot: Int, val piece: Int?, val raw: Long) {
  val points: Int
  val corners: Int
  val box: Box3
  init {
    val n = IntArray(2)
    val b = FloatArray(6)
    Native.counts(raw, n)
    Native.box(raw, b)
    points = n[0]
    corners = n[1]
    box = Box3(V3(b[0], b[1], b[2]), V3(b[3], b[4], b[5]))
  }
}

/** Fetches a model from the website and unpacks it, as the iPhone does (ios/ModelFile.swift). The file is kept as it came, locked, in the caches folder. */
internal class ModelLoader(private val app: Context) {
  fun load(url: String, slug: String, crease: Float): List<Shape> {
    val folder = File(app.cacheDir, "models")
    val kept = File(folder, url.substringAfterLast('/').substringBefore('?').filter { it.isLetterOrDigit() || it in "._-" })
    if (kept.isFile) runCatching { return unpack(unlock(kept.readBytes(), url), slug, crease) }.onFailure { if (it is InterruptedException || it is ModelError && it.state == "offline") throw it }
    val data = fetch(url)
    val shapes = unpack(unlock(data, url), slug, crease)
    runCatching {   // no room for it: fetch it again next time
      folder.mkdirs()
      val part = File(folder, "${kept.name}.${System.nanoTime()}.part")
      part.writeBytes(data)
      if (!part.renameTo(kept)) part.delete()
    }
    return shapes
  }

  private fun fetch(url: String, ask: ByteArray? = null): ByteArray {
    val c = try { URL(url).openConnection() as HttpURLConnection } catch (e: IOException) { throw ModelError("offline") }
    try {
      c.connectTimeout = 20_000
      c.readTimeout = 30_000
      if (ask != null) {
        c.requestMethod = "POST"
        c.doOutput = true
        c.setRequestProperty("Content-Type", "application/json")
        c.setRequestProperty("X-Drakey-App", app.packageManager.getPackageInfo(app.packageName, 0).versionName ?: "0.0")
        c.outputStream.use { it.write(ask) }
      }
      if (c.responseCode != 200) throw ModelError("missing")
      return c.inputStream.use { it.readBytes() }
    } catch (e: IOException) { throw ModelError("offline") } finally { c.disconnect() }
  }

  /** The site locks its model files and gives out one file's key at a time. */
  private fun unlock(data: ByteArray, url: String): ByteArray {
    if (data.size < 32 || String(data, 0, 4, Charsets.ISO_8859_1) != "DRK2") return data
    val file = URL(url).path.drop(1)
    fun open(key: ByteArray): ByteArray? = runCatching {
      Cipher.getInstance("AES/GCM/NoPadding").run {
        init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, data, 4, 12))
        doFinal(data, 16, data.size - 16)
      }
    }.getOrNull()
    Keys.get(app, file)?.let(::open)?.let { return it }
    val answer = fetch(URL(URL(url), "/api/keys").toString(), JSONObject().put("file", file).toString().toByteArray())
    val key = runCatching { Base64.decode(JSONObject(String(answer)).getString("key"), Base64.DEFAULT) }.getOrNull() ?: throw ModelError("missing")
    val plain = open(key) ?: throw ModelError("failed")
    Keys.keep(app, file, key)
    return plain
  }

  /** What a change added and what it took away, as skins `out` clear of the model, each with its box and the way it faces (Native.change). */
  fun change(url: String, slug: String, out: Float): List<Pair<ByteBuffer, FloatArray>?> {
    val plain = unlock(fetch(url), url)
    return (0..1).map { which -> val told = FloatArray(10); Native.change(plain, key(slug), which, out, told)?.let { it to told } }
  }

  /** the site serves its files scrambled with the model's name */
  private fun key(slug: String) = MessageDigest.getInstance("SHA-256").digest(slug.toByteArray())

  private fun unpack(bytes: ByteArray, slug: String, crease: Float): List<Shape> {
    val file = Native.open(bytes, key(slug))
    if (file == 0L) throw ModelError("failed")
    val shapes = mutableListOf<Shape>()
    try {
      val g = JSONObject(String(Native.json(file) ?: throw ModelError("failed")))
      val nodes = g.getJSONArray("nodes")
      val meshes = g.getJSONArray("meshes")
      val accessors = g.getJSONArray("accessors")
      val views = g.getJSONArray("bufferViews")
      /** an accessor, and how its view is packed */
      fun packed(n: Int): Pair<JSONObject, JSONObject> {
        val a = accessors.getJSONObject(n)
        val p = views.getJSONObject(a.getInt("bufferView")).getJSONObject("extensions").getJSONObject("EXT_meshopt_compression")
        if (p.optString("filter", "NONE") != "NONE") throw ModelError("failed")
        return a to p
      }
      /** "slot2-part1" is colour 2 of piece 1 */
      fun number(word: String, name: String?) = name?.let { Regex("$word(\\d+)").find(it)?.groupValues?.get(1)?.toIntOrNull() }
      fun visit(index: Int, parent: FloatArray, parentName: String?, depth: Int) {
        if (depth > 15) throw ModelError("failed")
        val node = nodes.getJSONObject(index)
        val name = if (node.has("name")) node.getString("name") else null
        val world = FloatArray(16)
        Matrix.multiplyMM(world, 0, parent, 0, matrix(node), 0)
        if (node.has("mesh")) {
          val piece = number("part", name) ?: number("part", parentName)
          val slot = number("slot", name) ?: number("slot", parentName) ?: ((shapes.maxOfOrNull { it.slot } ?: -1) + 1)
          for (primitive in meshes.getJSONObject(node.getInt("mesh")).getJSONArray("primitives").objects()) {
            if (Thread.interrupted()) throw InterruptedException()
            val position = primitive.getJSONObject("attributes").optInt("POSITION", -1)
            val indices = primitive.optInt("indices", -1)
            if (position < 0 || indices < 0) continue
            val (a, p) = packed(position)
            val (b, q) = packed(indices)
            val raw = Native.part(file, intArrayOf(
              a.getInt("bufferView"), p.optInt("byteOffset"), p.getInt("byteLength"), p.getInt("count"), p.getInt("byteStride"), a.optInt("byteOffset"), a.getInt("count"), a.getInt("componentType"),
              b.getInt("bufferView"), q.optInt("byteOffset"), q.getInt("byteLength"), q.getInt("count"), b.optInt("byteOffset") / q.getInt("byteStride"), b.getInt("count"),
            ), world, crease)
            if (raw == 0L) throw ModelError("failed")
            if (raw != -1L) shapes += Shape(slot, piece, raw)
          }
        }
        node.optJSONArray("children")?.ints()?.forEach { visit(it, world, name, depth + 1) }
      }
      val start = FloatArray(16).also { Matrix.setIdentityM(it, 0) }
      val roots = g.optJSONArray("scenes")?.optJSONObject(g.optInt("scene"))?.optJSONArray("nodes")?.ints() ?: run {
        val children = nodes.objects().flatMap { it.optJSONArray("children")?.ints() ?: emptyList() }.toSet()
        (0 until nodes.length()).filter { it !in children }
      }
      roots.forEach { visit(it, start, null, 0) }
      if (shapes.isEmpty()) throw ModelError("failed")
      return shapes
    } catch (e: Throwable) {
      shapes.forEach { Native.drop(it.raw) }
      throw if (e is ModelError || e is InterruptedException) e else ModelError("failed")
    } finally { Native.close(file) }
  }

  private fun matrix(n: JSONObject): FloatArray {
    n.optJSONArray("matrix")?.floats()?.takeIf { it.size == 16 }?.let { return it }
    val m = FloatArray(16).also { Matrix.setIdentityM(it, 0) }
    n.optJSONArray("rotation")?.floats()?.takeIf { it.size == 4 }?.let { (x, y, z, w) ->
      m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y + z * w); m[2] = 2 * (x * z - y * w)
      m[4] = 2 * (x * y - z * w); m[5] = 1 - 2 * (x * x + z * z); m[6] = 2 * (y * z + x * w)
      m[8] = 2 * (x * z + y * w); m[9] = 2 * (y * z - x * w); m[10] = 1 - 2 * (x * x + y * y)
    }
    n.optJSONArray("scale")?.floats()?.takeIf { it.size == 3 }?.let { s -> for (c in 0..2) for (r in 0..2) m[c * 4 + r] *= s[c] }
    n.optJSONArray("translation")?.floats()?.takeIf { it.size == 3 }?.let { t -> for (r in 0..2) m[12 + r] = t[r] }
    return m
  }
}

/** The models' keys, locked with one of the phone's own that never leaves it, so a model that's been opened still opens with no signal. */
private object Keys {
  private const val MINE = "uk.co.drakey.models"
  private fun shelf(app: Context) = app.getSharedPreferences(MINE, Context.MODE_PRIVATE)

  private fun lock(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(MINE, null) as? SecretKey)?.let { return it }
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
      init(KeyGenParameterSpec.Builder(MINE, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
    }.generateKey()
  }

  // some phones' key stores don't work: then it asks for the key again
  @Synchronized fun get(app: Context, file: String): ByteArray? = runCatching {
    val b = Base64.decode(shelf(app).getString(file, null) ?: return null, Base64.NO_WRAP)
    Cipher.getInstance("AES/GCM/NoPadding").run { init(Cipher.DECRYPT_MODE, lock(), GCMParameterSpec(128, b, 0, 12)); doFinal(b, 12, b.size - 12) }
  }.getOrNull()

  @Synchronized fun keep(app: Context, file: String, key: ByteArray) {
    runCatching {
      val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, lock()) }
      shelf(app).edit().putString(file, Base64.encodeToString(c.iv + c.doFinal(key), Base64.NO_WRAP)).apply()
    }
  }
}

internal fun JSONArray.objects() = (0 until length()).map(::getJSONObject)
internal fun JSONArray.ints() = (0 until length()).map(::getInt)
internal fun JSONArray.floats() = FloatArray(length()) { getDouble(it).toFloat() }
