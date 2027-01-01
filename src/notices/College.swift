import WebKit

// A public notice list never shares website data or navigation with EAMS.
final class CollegeLists: NSObject, WKNavigationDelegate {
  private let allowed: Set<String>
  private let script: String
  private let data = WKWebsiteDataStore.nonPersistent()
  private var active: [String: WKWebView] = [:]

  init(allowed: Set<String>, encoded: String) {
    self.allowed = allowed
    self.script = String(data: Data(base64Encoded: encoded) ?? Data(), encoding: .utf8) ?? ""
  }

  func read(_ list: String?, _ reply: @escaping (Any) -> Void) {
    guard let list, allowed.contains(list), let url = URL(string: list),
      active[list] == nil, !script.isEmpty
    else { reply([]); return }
    let config = WKWebViewConfiguration()
    config.websiteDataStore = data
    let web = WKWebView(frame: NSRect(x: 0, y: 0, width: 1180, height: 790), configuration: config)
    active[list] = web
    web.navigationDelegate = self
    web.load(URLRequest(url: url))
    inspect(list, web, 40, reply)
  }

  func webView(
    _ web: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    guard action.targetFrame?.isMainFrame == true, !action.shouldPerformDownload,
      let list = action.request.url?.absoluteString, active[list] === web
    else { decisionHandler(.cancel); return }
    decisionHandler(.allow)
  }

  func webView(
    _ web: WKWebView, decidePolicyFor response: WKNavigationResponse,
    decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
  ) {
    guard response.isForMainFrame, response.canShowMIMEType,
      let list = response.response.url?.absoluteString, active[list] === web
    else { decisionHandler(.cancel); return }
    decisionHandler(.allow)
  }

  private func inspect(
    _ list: String, _ web: WKWebView, _ remaining: Int, _ reply: @escaping (Any) -> Void
  ) {
    func finish(_ result: Any) {
      web.stopLoading()
      active.removeValue(forKey: list)
      reply(result)
    }
    guard remaining > 0 else { finish([]); return }
    func retry() {
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
        self.inspect(list, web, remaining - 1, reply)
      }
    }
    guard !web.isLoading, web.url?.absoluteString == list else { retry(); return }
    web.evaluateJavaScript(script, in: nil, in: .defaultClient) { result in
      guard case .success(let value) = result, let rows = value as? [[String: String]],
        !rows.isEmpty, web.url?.absoluteString == list
      else { retry(); return }
      finish(rows)
    }
  }
}
