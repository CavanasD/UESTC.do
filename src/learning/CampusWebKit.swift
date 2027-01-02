import AppKit
import WebKit

// One visible portal and one cancellable list reader share the profile's native
// website data store. Only the three list routes are readable by the worker.
final class CampusWebKit: NSObject, NSWindowDelegate {
  static let site = "成电慕课"
  private static let host = "mooc2.uestc.edu.cn"
  private let home = URL(string: "https://mooc2.uestc.edu.cn/user/index#/")!
  private let make: (Bool) -> WKWebView
  private let emit: (String, String) -> Void
  private let script: String
  private let next: String
  private let status: String

  private(set) var browser: WKWebView?
  private(set) var window: NSWindow?
  private var worker: WKWebView?
  private var expected: URL?
  private var workerCode = 0
  private var workerCommitted = false
  private var pageCode = 0
  private var generation = 0
  private var returnToApp = false
  private var announced = false
  private var returned = false
  private var destination: URL?
  private let label = NSTextField(labelWithString: "成电慕课")

  init(make: @escaping (Bool) -> WKWebView, emit: @escaping (String, String) -> Void,
    script: String, next: String, status: String) {
    self.make = make
    self.emit = emit
    self.script = script
    self.next = next
    self.status = status
  }

  private func valid(_ u: URL) -> Bool {
    u.scheme == "https" && u.user == nil && u.password == nil
  }
  private func isAuth(_ url: URL) -> Bool {
    guard valid(url) else { return false }
    if url.host == "idas.uestc.edu.cn" {
      return url.port == nil && url.path.hasPrefix("/authserver/")
    }
    return url.host == Self.host && url.port == 8643 && url.path.hasPrefix("/auth/realms/uestc/")
  }
  private func isList(_ url: URL) -> Bool {
    guard valid(url), url.host == Self.host, url.port == nil else { return false }
    return url.path == "/user/index" || url.path == "/user/courses"
      || url.path.range(of: #"^/course/[1-9][0-9]{0,15}/homework/?$"#, options: .regularExpression) != nil
  }
  private func target(_ input: [String: Any]) -> URL? {
    guard let raw = input["url"] as? String, let url = URL(string: raw), isList(url),
      url.query == nil, url.fragment == "/" else { return nil }
    return url
  }
  func owns(_ w: WKWebView) -> Bool { w === browser || w === worker }
  func loginPage(_ w: WKWebView) -> Bool { w === browser && pageCode == 200 }
  func permits(_ w: WKWebView, _ url: URL) -> Bool {
    if isAuth(url) { return true }
    if w === browser { return valid(url) && url.host == Self.host && url.port == nil }
    return w === worker && isList(url) && url.path == expected?.path
  }
  func response(_ w: WKWebView, _ code: Int) {
    if w === browser { pageCode = code }
    if w === worker { workerCode = code }
  }
  func started(_ w: WKWebView) {
    response(w, 0)
    if w === worker { workerCommitted = false }
    if w === browser { generation += 1 }
  }
  func committed(_ w: WKWebView) {
    if w === worker { workerCommitted = true }
  }
  func failed(_ w: WKWebView) {
    response(w, -1)
    if w === browser {
      label.stringValue = "连接失败，点刷新重试"
      emit("unavailable", "")
    }
  }
  func finished(_ w: WKWebView) {
    guard w === browser, let url = w.url else { return }
    window?.title = Self.site + " · " + (url.host ?? "")
    guard pageCode == 200 else { failed(w); return }
    if isAuth(url) {
      announced = false
      label.stringValue = "等待学校认证"
      emit("authentication", "")
      if url.host == "idas.uestc.edu.cn" { inspect(w, generation, 0) }
    } else if isList(url) {
      inspect(w, generation, 0)
    }
  }
  private func inspect(_ web: WKWebView, _ seq: Int, _ attempt: Int) {
    guard web === browser, seq == generation, let url = web.url else { return }
    let login = isAuth(url)
    let check = login ? status : "Boolean((" + script + ").ready)"
    web.evaluateJavaScript(check, in: nil, in: .defaultClient) { [weak self] result in
      guard let self = self, web === self.browser, self.generation == seq else { return }
      if case .success(let value) = result {
        if login {
          if value as? String == "dashboard" && !self.returned {
            self.returned = true
            web.load(URLRequest(url: self.destination ?? self.home))
            return
          }
          if value as? String == "retryLogin" {
            self.label.stringValue = "授权失败，点刷新重试"
            return
          }
        } else if value as? Bool == true {
          if !self.announced {
            self.announced = true
            self.label.stringValue = "已连接"
            self.emit("authorized", "")
            if self.returnToApp && url.path == self.home.path {
              self.window?.animationBehavior = .none
              self.window?.close()
            }
          }
          return
        }
      }
      if !login && attempt >= 36 {
        self.label.stringValue = "列表尚未加载，点刷新重试"
        self.emit("unavailable", "")
        return
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
        self?.inspect(web, seq, attempt + 1)
      }
    }
  }

  func focus() {
    window?.makeKeyAndOrderFront(nil)
    window?.makeFirstResponder(browser)
    NSApp.activate(ignoringOtherApps: true)
  }
  private func open(_ url: URL, _ closeOnLogin: Bool) {
    if browser == nil {
      let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1120, height: 800),
        styleMask: [.titled, .closable, .resizable, .miniaturizable], backing: .buffered, defer: false)
      w.title = Self.site
      w.delegate = self
      w.isReleasedWhenClosed = false
      w.minSize = NSSize(width: 760, height: 520)
      let web = make(true)
      let bar = NSStackView(views: [
        NSButton(title: "返回", target: self, action: #selector(back)),
        NSButton(title: "刷新", target: self, action: #selector(reload)),
        label, NSView(),
        NSButton(title: "同步作业", target: self, action: #selector(sync)),
        NSButton(title: "选中转待办", target: self, action: #selector(selection)),
        NSButton(title: "返回待办", target: w, action: #selector(NSWindow.performClose(_:))),
      ])
      let root = w.contentView!
      for v in [bar, web] { v.translatesAutoresizingMaskIntoConstraints = false; root.addSubview(v) }
      NSLayoutConstraint.activate([
        bar.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: 14),
        bar.trailingAnchor.constraint(equalTo: root.trailingAnchor, constant: -14),
        bar.topAnchor.constraint(equalTo: root.topAnchor),
        bar.heightAnchor.constraint(equalToConstant: 44),
        web.leadingAnchor.constraint(equalTo: root.leadingAnchor),
        web.trailingAnchor.constraint(equalTo: root.trailingAnchor),
        web.bottomAnchor.constraint(equalTo: root.bottomAnchor),
        web.topAnchor.constraint(equalTo: bar.bottomAnchor),
      ])
      window = w
      browser = web
      w.center()
    }
    destination = url
    returnToApp = closeOnLogin
    focus()
    reload()
  }
  @objc private func back() { if browser?.canGoBack == true { browser?.goBack() } }
  @objc private func reload() {
    announced = false
    returned = false
    label.stringValue = "正在连接"
    emit("authentication", "")
    browser?.load(URLRequest(url: destination ?? home))
  }
  @objc private func sync() {
    guard announced else { label.stringValue = "请先完成认证"; return }
    emit("sync", "")
  }
  @objc private func selection() {
    guard let web = browser, let url = web.url, isList(url), pageCode == 200 else { return }
    let code = "document.querySelector('input[type=password]') ? '' : getSelection()?.toString().trim().slice(0,1500)"
    web.evaluateJavaScript(code, in: nil, in: .defaultClient) { [weak self] result in
      guard let self = self, web === self.browser, url == web.url else { return }
      guard case .success(let value) = result, let content = value as? String, !content.isEmpty
      else { self.label.stringValue = "请先选中通知文字"; return }
      self.emit("selection", content)
      self.window?.close()
    }
  }
  func windowWillClose(_ notification: Notification) {
    generation += 1
    browser?.stopLoading()
    emit("closed", "")
    browser = nil
    window = nil
  }

  private func stop() {
    worker?.stopLoading()
    worker = nil
    expected = nil
    workerCode = 0
    workerCommitted = false
  }
  func clear() {
    window?.close()
    stop()
  }
  private func capture(_ advance: Bool, _ reply: @escaping (Any) -> Void) {
    guard let w = worker, workerCode >= 0 else { reply(false); return }
    let pending: Any = advance ? false : "pending"
    // External resources can keep isLoading true long after a list is
    // rendered. Only inspect a committed document for this exact route.
    guard workerCommitted, workerCode > 0, let url = w.url else { reply(pending); return }
    if !advance && workerCode == 401 { reply(["login": true]); return }
    guard workerCode == 200 else { reply(false); return }
    if !advance && isAuth(url) {
      reply(url.host == "idas.uestc.edu.cn" ? "identity" : "pending")
      return
    }
    guard isList(url), permits(w, url) else { reply(false); return }
    w.evaluateJavaScript(advance ? next : script, in: nil, in: .defaultClient) { [weak self] result in
      guard let self = self, w === self.worker, case .success(let value) = result else {
        reply(false); return
      }
      if !advance && (!self.workerCommitted || self.workerCode != 200 || w.url != url) {
        reply(pending)
        return
      }
      reply(value)
    }
  }
  func command(_ op: String, _ input: [String: Any], _ reply: @escaping (Any) -> Void) {
    switch op {
    case "campusOpen":
      guard let url = target(input) else { reply(false); return }
      open(url, input["returnToApp"] as? Bool == true)
    case "campusClose": window?.close()
    case "campusStatus":
      if announced, let text = input["text"] as? String { label.stringValue = String(text.prefix(40)) }
    case "campusLoad":
      guard let url = target(input) else { reply(false); return }
      if worker == nil { worker = make(false) }
      workerCode = 0
      workerCommitted = false
      expected = url
      worker?.load(URLRequest(url: url))
    case "campusPage", "campusNext":
      capture(op == "campusNext", reply)
      return
    case "campusStop": stop()
    default: reply(false); return
    }
    reply(true)
  }
}
