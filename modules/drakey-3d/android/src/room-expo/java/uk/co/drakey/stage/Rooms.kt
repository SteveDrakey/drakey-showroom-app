package uk.co.drakey.stage

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.ModuleDefinitionBuilder
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.concurrent.thread

/** Your own room, in React Native's hands. */
@SuppressLint("ViewConstructor")
class Drakey3DRoom(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true
  private val onState by EventDispatcher<Map<String, String>>()
  val room = RoomView(context).also { it.onState = { s -> onState(mapOf("state" to s)) } }

  init { addView(room, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)) }
}

/** The view of your room, in a build that has it (build.gradle). src/no-room has the same names for one that hasn't. */
internal object Rooms {
  fun supported(context: Context) = RoomView.supported(context)

  fun add(to: ModuleDefinitionBuilder) = with(to) {
    View(Drakey3DRoom::class) {
      Events("onState")
      Prop("models") { view: Drakey3DRoom, models: List<ModelSpec> -> view.room.models = models.map { it.stage } }
      Prop("label") { view: Drakey3DRoom, label: String -> view.room.name = label }
      OnViewDidUpdateProps { view: Drakey3DRoom -> view.room.refresh() }
      OnViewDestroys { view: Drakey3DRoom -> view.room.close() }
      AsyncFunction("picture") { view: Drakey3DRoom, promise: Promise ->
        val app = view.context.applicationContext
        view.room.picture { b -> if (b == null) promise.resolve(null as String?) else thread { promise.resolve(Pictures.keep(app, "Drakey model") { b.compress(Bitmap.CompressFormat.JPEG, 92, it) }) } }
      }
    }
  }
}
