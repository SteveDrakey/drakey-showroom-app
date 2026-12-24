package uk.co.drakey.stage

import android.annotation.SuppressLint
import android.content.Context
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

class ColourSpec : Record {
  @Field val hex: String = "#D1D3D5"
  @Field val finish: String = "basic"
}

class ModelSpec : Record {
  @Field val slug: String = ""
  @Field val url: String = ""
  @Field val scale: Double = 0.001
  @Field val turn: Double = 0.0
  @Field val crease: Double = 32.0
  @Field val mount: String = ""
  @Field val keepsFront: Boolean = false
  @Field val lamps: List<List<Double>> = emptyList()
  @Field val glows: Boolean = false
  @Field val colours: List<ColourSpec> = emptyList()

  val stage get() = StageModel(slug, url, scale.toFloat(), turn.toFloat(), crease.toFloat(), mount, keepsFront,
    lamps.filter { it.size == 3 }.map { V3(it[0].toFloat(), it[1].toFloat(), it[2].toFloat()) }, glows, colours.map { StageColour(it.hex, it.finish) })
}

/** The stage in React Native's hands. It lays itself out: React Native only says how big it is. */
@SuppressLint("ViewConstructor")
class Drakey3DView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true
  private val onState by EventDispatcher<Map<String, String>>()
  val stage = StageView(context).also { it.onState = { s -> onState(mapOf("state" to s)) } }

  init { addView(stage, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)) }
}

/** The same names as the iPhone's (ios/Drakey3DModule.swift), for as much of it as Android has so far: see index.tsx. */
class Drakey3DModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Drakey3D")

    // has this phone the graphics for it, and did it stand up to it last time? (Guard.kt)
    Function("works") { appContext.reactContext?.let(Guard::works) ?: false }
    Function("roomSupported") { false }

    View(Drakey3DView::class) {
      Events("onState")
      Prop("models") { view: Drakey3DView, models: List<ModelSpec> -> view.stage.models = models.map { it.stage } }
      Prop("label") { view: Drakey3DView, label: String -> view.stage.name = label }
      Prop("place") { view: Drakey3DView, place: String -> view.stage.place = place }
      Prop("things") { view: Drakey3DView, things: List<String> -> view.stage.things = things }
      Prop("dark") { view: Drakey3DView, dark: Boolean? -> view.stage.dark = dark ?: false }
      Prop("rides") { view: Drakey3DView, rides: Boolean? -> view.stage.rides = rides ?: false }
      Prop("covered") { view: Drakey3DView, covered: Double? -> view.stage.covered = (covered ?: 92.0).toFloat() }
      OnViewDidUpdateProps { view: Drakey3DView -> view.stage.refresh() }
      OnViewDestroys { view: Drakey3DView -> view.stage.close() }
      AsyncFunction("look") { view: Drakey3DView, name: String -> view.stage.look(name) }
    }
  }
}
