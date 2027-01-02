package uk.co.drakey.stage

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.util.Base64
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.concurrent.thread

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
  @Field val pieces: List<List<Double>> = emptyList()

  val stage get() = StageModel(slug, url, scale.toFloat(), turn.toFloat(), crease.toFloat(), mount, keepsFront, lamps.filter { it.size == 3 }.map { it.v }, glows,
    colours.map { StageColour(it.hex, it.finish) }, pieces.map { it.v })
}

class PinSpec : Record {
  @Field val id: String = ""
  @Field val label: String = ""
  @Field val closed: Boolean = false
  @Field val point: List<Double> = emptyList()
  @Field val normal: List<Double> = emptyList()

  val stage get() = if (point.size == 3 && normal.size == 3) StagePin(id, label, closed, point.v, normal.v) else null
}

/** three numbers, as the site sends them */
private val List<Double>.v get() = if (size == 3) V3(this[0].toFloat(), this[1].toFloat(), this[2].toFloat()) else V3.ZERO
private val V3.list get() = listOf(x.toDouble(), y.toDouble(), z.toDouble())
private val StageSpot.map get() = mapOf("point" to point.list, "normal" to normal.list, "cam" to from.list, "target" to at.list) + if (area == null) emptyMap() else mapOf("area" to listOf(area.toDouble()))

/** The stage in React Native's hands. It lays itself out: React Native only says how big it is. */
@SuppressLint("ViewConstructor")
class Drakey3DView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true
  private val onState by EventDispatcher<Map<String, String>>()
  private val onPin by EventDispatcher<Map<String, String>>()
  private val onPick by EventDispatcher<Map<String, List<Double>>>()
  private val onStop by EventDispatcher<Map<String, String>>()
  val stage = StageView(context).also {
    it.onState = { s -> onState(mapOf("state" to s)) }
    it.onPin = { id -> onPin(mapOf("id" to id)) }
    it.onPick = { spot -> onPick(spot.map) }
    it.onStop = { onStop(emptyMap()) }
  }

  init { addView(stage, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)) }
}

/** The same names as the iPhone's (ios/Drakey3DModule.swift), for as much of it as Android has so far: see index.tsx. */
class Drakey3DModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Drakey3D")

    // has this phone the graphics for it, and did it stand up to it last time? (Guard.kt)
    Function("works") { appContext.reactContext?.let(Guard::works) ?: false }
    Function("roomSupported") { appContext.reactContext?.let(Rooms::supported) ?: false }

    // a picture made by a web page, as a file; and a picture, out to another app or in with their photos
    AsyncFunction("keep") { picture: String, name: String -> appContext.reactContext?.let { Pictures.keep(it, name) { out -> out.write(Base64.decode(picture, Base64.DEFAULT)) } } }
    AsyncFunction("send") { file: String -> appContext.currentActivity?.let { Pictures.send(it, file) } ?: Unit }
    AsyncFunction("save") { file: String -> appContext.reactContext?.let { Pictures.save(it, file) } ?: false }

    Rooms.add(this)
    View(Drakey3DView::class) {
      Events("onState", "onPin", "onPick", "onStop")
      Prop("models") { view: Drakey3DView, models: List<ModelSpec> -> view.stage.models = models.map { it.stage } }
      Prop("label") { view: Drakey3DView, label: String -> view.stage.name = label }
      Prop("place") { view: Drakey3DView, place: String -> view.stage.place = place }
      Prop("things") { view: Drakey3DView, things: List<String> -> view.stage.things = things }
      Prop("dark") { view: Drakey3DView, dark: Boolean? -> view.stage.dark = dark ?: false }
      Prop("pins") { view: Drakey3DView, pins: List<PinSpec>? -> view.stage.pins = pins.orEmpty().mapNotNull { it.stage } }
      Prop("picking") { view: Drakey3DView, picking: Boolean? -> view.stage.picking = picking ?: false }
      Prop("change") { view: Drakey3DView, change: String? -> view.stage.change = change }
      Prop("measure") { view: Drakey3DView, unit: String? -> view.stage.measure = unit ?: "" }
      Prop("lines") { view: Drakey3DView, lines: Boolean? -> view.stage.lines = lines ?: false }
      Prop("apart") { view: Drakey3DView, apart: Boolean? -> view.stage.apart = apart ?: false }
      Prop("prints") { view: Drakey3DView, prints: Boolean? -> view.stage.prints = prints ?: false }
      Prop("minutes") { view: Drakey3DView, minutes: Double? -> view.stage.minutes = (minutes ?: 0.0).toFloat() }
      Prop("rides") { view: Drakey3DView, rides: Boolean? -> view.stage.rides = rides ?: false }
      Prop("covered") { view: Drakey3DView, covered: Double? -> view.stage.covered = (covered ?: 92.0).toFloat() }
      OnViewDidUpdateProps { view: Drakey3DView -> view.stage.refresh() }
      OnViewDestroys { view: Drakey3DView -> view.stage.close() }
      AsyncFunction("look") { view: Drakey3DView, name: String -> view.stage.look(name) }
      AsyncFunction("show") { view: Drakey3DView, point: List<Double>, normal: List<Double> -> view.stage.show(point.v, normal.v) }
      AsyncFunction("face") { view: Drakey3DView, way: List<Double> -> view.stage.face(way.v) }
      AsyncFunction("top") { view: Drakey3DView -> view.stage.top()?.map }
      AsyncFunction("bearing") { view: Drakey3DView -> view.stage.bearing()?.list }
      AsyncFunction("picture") { view: Drakey3DView, promise: Promise ->
        val app = view.context.applicationContext
        view.stage.picture { b -> if (b == null) promise.resolve(null as String?) else thread { promise.resolve(Pictures.keep(app, "Drakey model") { b.compress(Bitmap.CompressFormat.JPEG, 92, it) }) } }
      }
    }
  }
}
