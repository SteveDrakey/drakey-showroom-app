package uk.co.drakey.stage

import android.content.Context
import expo.modules.kotlin.modules.ModuleDefinitionBuilder

/** A build without the view of your room: no camera, and nothing of Google's for it (build.gradle). */
@Suppress("UNUSED_PARAMETER")
internal object Rooms {
  fun supported(context: Context) = false
  fun add(to: ModuleDefinitionBuilder) {}
}
