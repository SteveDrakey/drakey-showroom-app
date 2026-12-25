import ExpoModulesCore
import MetricKit
import UIKit

/// Tells us when the app couldn't open, or crashed, and where. Some crashes only happen on somebody else's iPhone, and nobody sends a log.
///
/// The first time a version's opened it says how far it got: started, our own code running, the first screen, and still there 15 seconds later.
/// After that it only speaks up when something goes wrong. It says which version, which kind of iPhone and which iOS, and what went wrong.
/// Nothing about who it is or what they looked at, and each start has its own made-up number, so two of them can't be put together.
/// About has a switch for it.
final class Reports: NSObject, MXMetricManagerSubscriber {
  static let shared = Reports()

  /// One time the app was opened. It's in a file, so the next one can see how this one ended.
  private struct Start: Codable {
    var id = UUID().uuidString.lowercased()
    var app: String
    var stage = "start"
    /// they'd gone to something else, or closed it themselves
    var away = false
    var fine: Bool { stage == "settled" }
  }

  private static let info = Bundle.main.infoDictionary ?? [:]
  private static let version = "\(info["CFBundleShortVersionString"] as? String ?? "0") (\(info["CFBundleVersion"] as? String ?? "0"))"
  private static let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?.appendingPathComponent("reports", isDirectory: true)
  private static let OFF = "reports.off"
  private static var before: (@convention(c) (NSException) -> Void)?

  private static let address: URL? = {
    guard let url = (info["DrakeyReports"] as? String).flatMap(URL.init(string:)) else { return nil }
    #if targetEnvironment(simulator)
    return url.host == "localhost" ? url : nil   // our own tests, never the real one
    #else
    return url
    #endif
  }()

  private static let device: String = {
    if let simulated = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] { return simulated + " simulator" }
    var it = utsname(); uname(&it)
    return withUnsafeBytes(of: &it.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
  }()

  /// goes straight away, while the app's running
  private static let now: URLSession = {
    let how = URLSessionConfiguration.ephemeral
    how.waitsForConnectivity = true
    how.timeoutIntervalForResource = 300
    return URLSession(configuration: how)
  }()
  /// handed to iOS, which still sends it if the app's gone
  private static let later: URLSession = {
    let how = URLSessionConfiguration.background(withIdentifier: "uk.co.drakey.showroom.reports")
    how.isDiscretionary = false
    how.sessionSendsLaunchEvents = false
    return URLSession(configuration: how)
  }()

  private let work = DispatchQueue(label: "uk.co.drakey.showroom.reports", qos: .utility)
  private let lock = NSLock()
  private let began = Date()
  private var start = Start(app: Reports.version)
  private var last: Start?
  /// this start says how it goes: a version's first, or the one after a start that went wrong
  private var full = false
  private var told = 0, manager: Any?

  var on: Bool {
    get { !UserDefaults.standard.bool(forKey: Self.OFF) }
    set { UserDefaults.standard.set(!newValue, forKey: Self.OFF) }
  }

  // MARK: How opening went

  /// Before anything else of the app's.
  func begin() {
    guard Self.address != nil, let folder = Self.folder else { return }
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    last = (try? Data(contentsOf: folder.appendingPathComponent("start"))).flatMap { try? JSONDecoder().decode(Start.self, from: $0) }
    full = !(last?.fine ?? false) || last?.app != start.app
    change { _ in }

    Self.before = NSGetUncaughtExceptionHandler()
    NSSetUncaughtExceptionHandler { what in
      Reports.shared.fell(what)
      Reports.before?(what)
    }
    let note = NotificationCenter.default
    for (name, away) in [(UIApplication.didEnterBackgroundNotification, true), (UIApplication.willTerminateNotification, true), (UIApplication.didBecomeActiveNotification, false)] {
      note.addObserver(forName: name, object: nil, queue: nil) { _ in Reports.shared.change { if !$0.fine { $0.away = away } } }
    }
    let was = last
    work.async { [self] in
      unsent()
      if let was, !was.fine, !was.away, was.stage != "crash" { send("unfinished", of: was, after: nil) }
      if full { send("start", of: start, survive: true) }
      listen(was)
    }
  }

  /// "code": our own has started. "open": the first screen's there.
  func reached(_ stage: String) {
    guard Self.address != nil, ["code", "open"].contains(stage) else { return }
    var first = false
    change { if $0.stage == (stage == "code" ? "start" : "code") { $0.stage = stage; first = true } }
    guard first else { return }
    tell(stage)
    if stage == "open" {
      work.asyncAfter(deadline: .now() + 15) { [self] in
        change { $0.stage = "settled" }
        tell("settled")
      }
    }
  }

  private func tell(_ stage: String) {
    let after = Date().timeIntervalSince(began)
    if full { work.async { [self] in send(stage, of: start, after: after) } }
  }

  private func change(_ how: (inout Start) -> Void) {
    lock.lock(); defer { lock.unlock() }
    guard start.stage != "crash" else { return }
    how(&start)
    if let file = Self.folder?.appendingPathComponent("start") { try? JSONEncoder().encode(start).write(to: file) }
  }

  // MARK: What went wrong

  /// A mistake in our code that the app got over.
  func mistake(_ words: String) {
    work.async { [self] in
      guard told < 5 else { return }
      told += 1
      send("error", of: start, text: words, n: told)
    }
  }

  /// The app's about to close. This is the last thing it does, so it's all done here, on whichever thread that is.
  private func fell(_ what: NSException) {
    var so = start; so.stage = "crash"
    let stage = start.stage
    if let file = Self.folder?.appendingPathComponent("start") { try? JSONEncoder().encode(so).write(to: file) }
    var said = start; said.stage = stage
    send("crash", of: said, text: "\(what.name.rawValue)\n\(what.reason ?? "")\n\n\(what.callStackSymbols.prefix(40).joined(separator: "\n"))", survive: true)
    Thread.sleep(forTimeInterval: 1.5)   // long enough for one of the two to be away
  }

  /// iOS's own report of a crash, which it gives an app the next time it's opened.
  private func listen(_ was: Start?) {
    if #available(iOS 27.0, *) {
      let from = MetricManager()
      manager = from
      Task {
        var n = 0
        for await report in from.diagnosticReports {
          switch report.result {
          case .hang, .cpuException, .diskWriteException, .appLaunch: continue
          default: if let data = try? JSONEncoder().encode(report) { n += 1; system(data, of: was, n: n) }
          }
        }
      }
    } else {
      MXMetricManager.shared.add(self)
    }
  }
  func didReceive(_ payloads: [MXDiagnosticPayload]) {
    for (i, crash) in payloads.flatMap({ $0.crashDiagnostics ?? [] }).enumerated() { system(crash.jsonRepresentation(), of: last, n: i + 1) }
  }
  private func system(_ data: Data, of was: Start?, n: Int) {
    guard n < 6, let all = try? JSONSerialization.jsonObject(with: data) else { return }
    work.async { [self] in send("system", of: was ?? start, report: plain(all), n: n) }
  }
  /// without where the iPhone's from
  private func plain(_ v: Any) -> Any {
    if let d = v as? [String: Any] { return d.filter { $0.key != "regionFormat" }.mapValues(plain) }
    if let a = v as? [Any] { return a.map(plain) }
    return v
  }

  // MARK: Sending it

  private func clean(_ words: String) -> String {
    [("\\b[a-z][a-z0-9+.-]{0,20}://[^\\s)\"'\\\\]+", "(address)"), ("[a-z0-9-]{3,80}-[0-9a-f]{10}\\b", "(design)"), ("[^\\s@\"'<>]{1,64}@[^\\s@\"'<>]{1,80}\\.[a-z]{2,}", "(email)")]
      .reduce(String(words.prefix(6000))) { $0.replacingOccurrences(of: $1.0, with: $1.1, options: [.regularExpression, .caseInsensitive]) }
  }

  private func send(_ kind: String, of start: Start, after: Double? = 0, text: String? = nil, report: Any? = nil, n: Int = 0, survive: Bool = false) {
    guard on, let folder = Self.folder else { return }
    let os = ProcessInfo.processInfo.operatingSystemVersion
    var note: [String: Any] = ["id": start.id, "kind": kind, "app": start.app, "device": Self.device, "stage": start.stage, "n": n,
                               "os": "\(os.majorVersion).\(os.minorVersion)" + (os.patchVersion > 0 ? ".\(os.patchVersion)" : "")]
    if let after { note["after"] = after > 0 ? after : Date().timeIntervalSince(began) }
    if let text { note["text"] = clean(text) }
    if let report { note["report"] = report }
    guard JSONSerialization.isValidJSONObject(note), let body = try? JSONSerialization.data(withJSONObject: note), body.count < 900_000 else { return }
    // kept until the site's had it. The name starts with when, so old ones can go
    let file = folder.appendingPathComponent("\(Int(Date().timeIntervalSince1970))-\(start.id)-\(kind)-\(n).json")
    guard (try? body.write(to: file)) != nil else { return }
    if survive, let ask { Self.later.uploadTask(with: ask, fromFile: file).resume() }
    post(body, file)
  }
  private var ask: URLRequest? {
    guard let address = Self.address else { return nil }
    var ask = URLRequest(url: address)
    ask.httpMethod = "POST"
    ask.setValue("application/json", forHTTPHeaderField: "Content-Type")
    return ask
  }
  private func post(_ body: Data, _ file: URL) {
    guard let ask else { return }
    Self.now.uploadTask(with: ask, from: body) { _, answer, _ in
      // too many, or the site's in trouble: again next time
      if let code = (answer as? HTTPURLResponse)?.statusCode, code != 429, code < 500 { try? FileManager.default.removeItem(at: file) }
    }.resume()
  }
  /// What didn't get there last time.
  private func unsent() {
    guard let folder = Self.folder, let files = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil) else { return }
    let week = Int(Date().timeIntervalSince1970) - 7 * 86400
    for (i, file) in files.filter({ $0.pathExtension == "json" }).sorted(by: { $0.lastPathComponent > $1.lastPathComponent }).enumerated() {
      let when = file.lastPathComponent.split(separator: "-").first.flatMap { Int($0) } ?? 0
      if on, i < 10, when > week, let body = try? Data(contentsOf: file) { post(body, file) } else { try? FileManager.default.removeItem(at: file) }
    }
  }
}

public class DrakeyReportsStart: ExpoAppDelegateSubscriber {
  public func appDelegateWillBeginInitialization() { Reports.shared.begin() }
}

public class DrakeyReportsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DrakeyReports")
    Function("reached") { (stage: String) in Reports.shared.reached(stage) }
    Function("mistake") { (words: String) in Reports.shared.mistake(words) }
    Function("isOn") { Reports.shared.on }
    Function("turn") { (on: Bool) in Reports.shared.on = on }
  }
}
