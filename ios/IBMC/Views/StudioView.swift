import SwiftUI
import WebKit

/// IBRA STUDIO's first screen: the video editor. The editor is one web page (index.html in the bundle, built from /studio)
/// shown in a web view under its own address, so it keeps its projects in the web view's storage. The page talks back with
/// messages: "tools" opens the IBMC tools, and "saveBegin / saveChunk / saveEnd" hand over an exported file.
struct StudioView: View {
    @EnvironmentObject private var store: Store
    @State private var showTools = false
    @State private var exported: ExportedFile?

    var body: some View {
        StudioWeb(showTools: $showTools, exported: $exported)
            .ignoresSafeArea(.keyboard)
            .background(Color(red: 11 / 255, green: 13 / 255, blue: 20 / 255).ignoresSafeArea())
            .fullScreenCover(isPresented: $showTools) {
                HomeView()
                    .environmentObject(store)
                    .environment(\.layoutDirection, L.isArabic ? .rightToLeft : .leftToRight)
                    .safeAreaInset(edge: .bottom) {
                        Button { showTools = false } label: {
                            Label(L.t("Back to the editor", "رجوع للمحرر"), systemImage: "film")
                                .font(.subheadline.bold())
                                .padding(.horizontal, 18).padding(.vertical, 10)
                                .background(.ultraThinMaterial, in: Capsule())
                        }
                        .padding(.bottom, 6)
                    }
            }
            .sheet(item: $exported) { file in ShareSheet(url: file.url) }
    }
}

struct ExportedFile: Identifiable {
    let id = UUID()
    let url: URL
}

/// The system share sheet: Save Video, Save to Files, AirDrop and the rest.
private struct ShareSheet: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> UIActivityViewController { UIActivityViewController(activityItems: [url], applicationActivities: nil) }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

private struct StudioWeb: UIViewRepresentable {
    @Binding var showTools: Bool
    @Binding var exported: ExportedFile?

    static let scheme = "ibra-studio"

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.setURLSchemeHandler(context.coordinator, forURLScheme: Self.scheme)
        configuration.userContentController.add(context.coordinator, name: "ibra")
        let web = WKWebView(frame: .zero, configuration: configuration)
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.isOpaque = false
        web.backgroundColor = UIColor(red: 11 / 255, green: 13 / 255, blue: 20 / 255, alpha: 1)
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsBackForwardNavigationGestures = false
        web.load(URLRequest(url: URL(string: "\(Self.scheme)://app/index.html")!))
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) { context.coordinator.parent = self }

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, WKURLSchemeHandler {
        var parent: StudioWeb
        private var saves: [String: (handle: FileHandle, url: URL)] = [:]

        init(_ parent: StudioWeb) { self.parent = parent }

        // MARK: The page itself

        func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
            guard let url = task.request.url, let page = Bundle.main.url(forResource: "index", withExtension: "html"), let data = try? Data(contentsOf: page) else {
                task.didFailWithError(URLError(.fileDoesNotExist))
                return
            }
            let headers = ["Content-Type": "text/html; charset=utf-8", "Content-Length": String(data.count), "Cache-Control": "no-cache"]
            task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!)
            task.didReceive(data)
            task.didFinish()
        }

        func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

        // MARK: Messages from the page

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let body = message.body as? [String: Any], let command = body["cmd"] as? String else { return }
            switch command {
            case "tools":
                parent.showTools = true
            case "saveBegin":
                guard let id = body["id"] as? String else { return }
                let name = (body["name"] as? String ?? "IBRA STUDIO.mp4").replacingOccurrences(of: "/", with: "-")
                let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("IBRA STUDIO", isDirectory: true)
                try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                let url = folder.appendingPathComponent(name)
                try? FileManager.default.removeItem(at: url)
                FileManager.default.createFile(atPath: url.path, contents: nil)
                if let handle = try? FileHandle(forWritingTo: url) { saves[id] = (handle, url) }
            case "saveChunk":
                guard let id = body["id"] as? String, let save = saves[id], let text = body["data"] as? String, let data = Data(base64Encoded: text) else { return }
                try? save.handle.write(contentsOf: data)
            case "saveEnd":
                guard let id = body["id"] as? String, let save = saves.removeValue(forKey: id) else { return }
                try? save.handle.close()
                parent.exported = ExportedFile(url: save.url)
            default:
                break
            }
        }

        // MARK: Links and permissions

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { return decisionHandler(.cancel) }
            if url.scheme == StudioWeb.scheme || url.scheme == "blob" || url.scheme == "about" || url.scheme == "data" { return decisionHandler(.allow) }
            // Links from the About box open in Safari, never inside the editor.
            if url.scheme == "https" || url.scheme == "http" { UIApplication.shared.open(url) }
            decisionHandler(.cancel)
        }

        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url, url.scheme == "https" || url.scheme == "http" { UIApplication.shared.open(url) }
            return nil
        }

        func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            decisionHandler(type == .microphone ? .grant : .deny)
        }
    }
}
