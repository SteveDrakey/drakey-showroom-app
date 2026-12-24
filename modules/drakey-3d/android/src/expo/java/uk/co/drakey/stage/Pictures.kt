package uk.co.drakey.stage

import android.app.Activity
import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import androidx.core.content.FileProvider
import java.io.File
import java.io.OutputStream

/** Pictures of the models, to share. Only what's in the pictures folder can be handed to another app (res/xml/drakey_pictures.xml): the models themselves can't. */
class Pictures : FileProvider() {
  companion object {
    /** where it's kept, or null when there's no room for it */
    fun keep(c: Context, name: String, write: (OutputStream) -> Unit): String? = runCatching {
      val folder = File(c.cacheDir, "pictures").apply { mkdirs() }
      File(folder, name.replace('/', '-') + ".jpg").apply { outputStream().use(write) }.let { Uri.fromFile(it).toString() }
    }.getOrNull()

    private fun file(uri: String) = File(Uri.parse(uri).path ?: "")

    /** Android's own list of who to send it to. */
    fun send(from: Activity, uri: String) {
      val f = file(uri)
      val at = getUriForFile(from, "${from.packageName}.pictures", f)
      val send = Intent(Intent.ACTION_SEND).setType("image/jpeg").putExtra(Intent.EXTRA_STREAM, at).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      send.clipData = ClipData.newRawUri(f.nameWithoutExtension, at)   // the picture shows on the list
      from.startActivity(Intent.createChooser(send, null))
    }

    /** In with their photos. False on phones too old to take one without being asked for all of them. */
    fun save(c: Context, uri: String): Boolean {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false
      val f = file(uri)
      val about = ContentValues().apply {
        put(MediaStore.Images.Media.DISPLAY_NAME, f.name)
        put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
        put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Drakey Showroom")
      }
      val at = runCatching { c.contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, about) }.getOrNull() ?: return false
      return runCatching { c.contentResolver.openOutputStream(at)!!.use { out -> f.inputStream().use { it.copyTo(out) } } }.onFailure { c.contentResolver.delete(at, null, null) }.isSuccess
    }
  }
}
