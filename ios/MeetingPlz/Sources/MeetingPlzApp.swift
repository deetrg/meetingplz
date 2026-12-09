import SwiftUI
import BackgroundTasks
import MetricKit

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        CrashReporter.shared.start()
        NotificationScheduler.shared.register()
        BGTaskScheduler.shared.register(forTaskWithIdentifier: Config.refreshTaskId, using: nil) { task in
            guard let t = task as? BGAppRefreshTask else { task.setTaskCompleted(success: false); return }
            Task { @MainActor in AppModel.shared.runBackgroundRefresh(t) }
        }
        return true
    }
}

@main
struct MeetingPlzApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var delegate
    @StateObject private var model = AppModel.shared
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .task { await model.handleActive() }
                .onChange(of: phase) { _, p in
                    if p == .active { Task { await model.handleActive() } }
                    if p == .background { model.scheduleBackgroundRefresh() }
                }
        }
    }
}

/// Self-hosted, anonymous crash reporting (no SDK, no keys): Objective-C exceptions are saved to a file and sent on the
/// next launch; MetricKit crash diagnostics (delivered by iOS, usually the next day) are sent as they arrive.
/// Endpoint: POST <Config.base>/api/client-error. No token, no user id.
final class CrashReporter: NSObject, MXMetricManagerSubscriber {
    static let shared = CrashReporter()
    private static var pendingURL: URL {
        FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("mpz-last-crash.json")
    }

    func start() {
        NSSetUncaughtExceptionHandler { e in
            let body: [String: Any] = [
                "client": "ios", "kind": "exception",
                "message": "\(e.name.rawValue): \(e.reason ?? "")",
                "source": e.callStackSymbols.first ?? "",
                "stack": e.callStackSymbols.prefix(30).joined(separator: "\n"),
                "version": CrashReporter.appVersion, "platform": "iOS \(UIDevice.current.systemVersion)",
            ]
            if let d = try? JSONSerialization.data(withJSONObject: body) { try? d.write(to: CrashReporter.pendingURL) }
        }
        if let d = try? Data(contentsOf: Self.pendingURL) {
            try? FileManager.default.removeItem(at: Self.pendingURL)
            Self.post(d)
        }
        MXMetricManager.shared.add(self)
    }

    func didReceive(_ payloads: [MXDiagnosticPayload]) {
        for p in payloads {
            for c in p.crashDiagnostics ?? [] {
                let reason = [c.exceptionType.map { "exceptionType \($0)" }, c.signal.map { "signal \($0)" }, c.terminationReason]
                    .compactMap { $0 }.joined(separator: ", ")
                let tree = String(data: c.callStackTree.jsonRepresentation(), encoding: .utf8) ?? ""
                Self.send(["client": "ios", "kind": "crash", "message": reason.isEmpty ? "MetricKit crash" : reason,
                           "source": "metrickit", "stack": String(tree.prefix(2000)),
                           "version": c.metaData.applicationBuildVersion, "platform": c.metaData.osVersion])
            }
        }
    }

    static var appVersion: String {
        let i = Bundle.main.infoDictionary
        return "\(i?["CFBundleShortVersionString"] as? String ?? "")+\(i?["CFBundleVersion"] as? String ?? "")"
    }

    static func send(_ body: [String: Any]) {
        if let d = try? JSONSerialization.data(withJSONObject: body) { post(d) }
    }

    private static func post(_ body: Data) {
        guard let url = URL(string: Config.base + "/api/client-error") else { return }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 15
        req.setValue("text/plain", forHTTPHeaderField: "Content-Type")
        req.httpBody = body
        URLSession.shared.dataTask(with: req).resume()
    }
}
