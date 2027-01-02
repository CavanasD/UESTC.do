import AppKit
import WebKit

private let home = URL(string: "https://eams.uestc.edu.cn/eams/home.action")!
private let auth = URL(
  string:
    "https://idas.uestc.edu.cn/authserver/login?service=https://eams.uestc.edu.cn/eams/login.action"
)!
private let school = "eams.uestc.edu.cn"
private let identity = "idas.uestc.edu.cn"
private let readers: [String: String] = [ /*READERS*/]
private let app = NSApplication.shared
// The two desktop hosts use the same visible navigation labels.
private let statusCode = String(decoding: Data(base64Encoded: "/*STATUS*/")!, as: UTF8.self)
private let identityCode = String(decoding: Data(base64Encoded: "/*IDENTITY*/")!, as: UTF8.self)
private let hiddenWeChatCode = String(decoding: Data(base64Encoded: "/*WECHAT*/")!, as: UTF8.self)
private let transcriptCode = String(decoding: Data(base64Encoded: "/*TRANSCRIPT*/")!, as: UTF8.self)
private let semesterGradesCode = String(decoding: Data(base64Encoded: "/*SEMESTER_GRADES*/")!, as: UTF8.self)
private let gradeDetailCode = String(decoding: Data(base64Encoded: "/*GRADE_DETAIL*/")!, as: UTF8.self)
private let catalogCode = String(decoding: Data(base64Encoded: "/*CATALOG*/")!, as: UTF8.self)
private let fillCode = String(decoding: Data(base64Encoded: "/*FILL*/")!, as: UTF8.self)
private let ephemeral = CommandLine.arguments.contains("--temporary")
private let dataStore: WKWebsiteDataStore = {
  if ephemeral { return .nonPersistent() }
  if let index = CommandLine.arguments.firstIndex(of: "--profile") {
    guard #available(macOS 14.0, *), index + 1 < CommandLine.arguments.count,
      let profile = UUID(uuidString: CommandLine.arguments[index + 1])
    else { return .nonPersistent() }
    return WKWebsiteDataStore(forIdentifier: profile)
  }
  if #available(macOS 14.0, *) {
    return WKWebsiteDataStore(
      forIdentifier: UUID(uuidString: "CCE7B91B-208A-4FD6-A19A-17E0E56E0EEB")!)
  }
  return .default()
}()
private func send(_ data: [String: Any]) {
  if let bytes = try? JSONSerialization.data(withJSONObject: data, options: .sortedKeys) {
    FileHandle.standardOutput.write(bytes + Data([10]))
  }
}
private func safe(_ url: URL?) -> Bool {
  guard let u = url, u.scheme == "https", u.port == nil, u.user == nil, u.password == nil else {
    return false
  }
  return u.host == school || u.host == identity
}

private final class School: NSObject, WKNavigationDelegate, NSWindowDelegate, WKScriptMessageHandlerWithReply {
  #if SCHOOL_TEST
    var fixture: String?
    var identityFixture: String?
  #endif
  private let notices = CollegeLists(allowed: [/*LISTS*/], encoded: "/*LINKS*/")
  private lazy var campus = CampusWebKit(
    make: { [unowned self] in self.makeView(interactive: $0) },
    emit: { [unowned self] event, value in
      if event == "closed", self.fillView != nil, self.fillView !== self.browser { self.cancelFill() }
      send(["site": CampusWebKit.site, "event": event, "value": value])
    },
    script: String(decoding: Data(base64Encoded: "/*CAMPUS_LIST*/")!, as: UTF8.self),
    next: String(decoding: Data(base64Encoded: "/*CAMPUS_NEXT*/")!, as: UTF8.self),
    status: statusCode)
  var window: NSWindow?
  var browser: WKWebView?
  var worker: WKWebView?
  var announced = false
  var returnToApp = false
  var fallback = false
  var returnCount = 0
  var retried = false
  var failedLogin = false
  var workerReturnCount = 0
  private var resumed = false
  private var workerResumed = false
  var version = 0
  var code = 0
  var bgCode = 0
  private var verifying = false
  private var checkingWorker = false
  private let status = NSTextField(labelWithString: "成电教务")
  private var fillRequest = 0
  private var fillReply: ((Any?, String?) -> Void)?
  private weak var fillView: WKWebView?
  private weak var proposal: WKWebView?
  private let offered = NSHashTable<WKWebView>.weakObjects()
  private func canFill(_ web: WKWebView) -> Bool {
    guard safe(web.url), web.url?.host == identity, web.url?.path == "/authserver/login",
      !web.isLoading, web.window?.isKeyWindow == true, web.window?.isVisible == true
    else { return false }
    return (web === browser && code == 200) || campus.loginPage(web)
  }
  private func finishFill(_ value: Any? = nil) {
    let callback = fillReply
    fillReply = nil
    fillView = nil
    callback?(value, nil)
  }
  private func cancelFill() {
    guard fillReply != nil else { return }
    send(["event": "cancelFill", "request": fillRequest])
    finishFill()
  }
  private func completeFill(_ request: Int, _ data: [String: String], attempts: Int = 10) {
    guard fillRequest == request, fillReply != nil, let web = fillView else { return }
    if canFill(web) { finishFill(data); return }
    guard attempts > 0, web.window?.isVisible == true else { finishFill(); return }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.04) { [weak self] in
      self?.completeFill(request, data, attempts: attempts - 1)
    }
  }
  func userContentController(_ userContentController: WKUserContentController,
    didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
    guard message.name == "fillLogin", let web = message.webView, canFill(web),
      message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host == identity,
      message.frameInfo.securityOrigin.protocol == "https", fillReply == nil,
      let input = message.body as? [String: String], let site = input["site"],
      site == (web === browser ? "成电教务" : CampusWebKit.site), let action = input["action"]
    else { replyHandler(nil, nil); return }
    if action == "offer" {
      guard !offered.contains(web) else { replyHandler(false, nil); return }
      offered.add(web)
      proposal = web
    } else if action == "automatic" {
      guard web === proposal else { replyHandler(nil, nil); return }
      proposal = nil
    } else if action != "manual" { replyHandler(nil, nil); return }
    fillRequest += 1
    let request = fillRequest
    fillView = web
    fillReply = replyHandler
    send(["event": "fillLogin", "request": request, "action": action, "site": site])
    DispatchQueue.main.asyncAfter(deadline: .now() + 65) { [weak self] in
      if self?.fillRequest == request { self?.cancelFill() }
    }
  }
  func makeView(interactive: Bool = false) -> WKWebView {
    let cfg = WKWebViewConfiguration()
    cfg.websiteDataStore = dataStore
    if interactive {
      let scripts = cfg.userContentController
      scripts.addScriptMessageHandler(self, contentWorld: .defaultClient, name: "fillLogin")
      scripts.addUserScript(WKUserScript(source: fillCode, injectionTime: .atDocumentStart,
        forMainFrameOnly: true, in: .defaultClient))
    }
    let web = WKWebView(frame: NSRect(x: 0, y: 0, width: 1180, height: 790), configuration: cfg)
    web.navigationDelegate = self
    return web
  }
  func startSignIn(_ url: URL) {
    failedLogin = false
    verifying = false
    resumed = false
    announced = false
    status.stringValue = "成电教务"
    browser?.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData))
  }
  @objc func goHome() { startSignIn(home) }
  @objc func goAuth() { startSignIn(auth) }
  func show(returnToApp: Bool, authenticate: Bool) {
    self.returnToApp = self.returnToApp || returnToApp
    if let w = window {
      if browser?.isLoading == false && ((announced && returnToApp) || code >= 400 || failedLogin) {
        announced = false
        fallback = false
        returnCount = 0
        retried = false
        startSignIn(authenticate ? auth : home)
      } else if announced {
        send(["event": "viewing"])
      }
      w.makeKeyAndOrderFront(nil)
      app.activate(ignoringOtherApps: true)
      return
    }
    let w = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1130, height: 785),
      styleMask: [.titled, .closable, .resizable, .miniaturizable], backing: .buffered, defer: false
    )
    w.title = "UESTC.do · 正在打开成电教务"
    w.isReleasedWhenClosed = false
    w.delegate = self
    w.minSize = NSSize(width: 790, height: 520)
    let web = makeView(interactive: true)
    let controls = NSStackView(views: [
        status, NSView(),
      NSButton(title: "教务首页", target: self, action: #selector(goHome)),
      NSButton(title: "统一认证", target: self, action: #selector(goAuth)),
      NSButton(title: "返回待办", target: w, action: #selector(NSWindow.performClose(_:))),
    ])
    controls.spacing = 12
    let root = w.contentView!
    root.addSubview(controls)
    root.addSubview(web)
    for v in [web, controls] { v.translatesAutoresizingMaskIntoConstraints = false }
    NSLayoutConstraint.activate([
      controls.leadingAnchor.constraint(equalTo: root.leadingAnchor, constant: 16),
      controls.trailingAnchor.constraint(equalTo: root.trailingAnchor, constant: -16),
      controls.topAnchor.constraint(equalTo: root.topAnchor),
      controls.heightAnchor.constraint(equalToConstant: 44),
      web.leadingAnchor.constraint(equalTo: root.leadingAnchor),
      web.trailingAnchor.constraint(equalTo: root.trailingAnchor),
      web.bottomAnchor.constraint(equalTo: root.bottomAnchor),
      web.topAnchor.constraint(equalTo: controls.bottomAnchor),
    ])
    browser = web
    window = w
    announced = false
    fallback = false
    retried = false
    failedLogin = false
    verifying = false
    status.stringValue = "成电教务"
    returnCount = 0
    w.center()
    w.makeKeyAndOrderFront(nil)
    w.makeFirstResponder(web)
    app.activate(ignoringOtherApps: true)
    #if SCHOOL_TEST
      if let fixture {
        code = 200
        if let identityFixture {
          web.loadHTMLString(identityFixture, baseURL: auth)
        } else {
          web.loadHTMLString(fixture, baseURL: home)
        }
        return
      }
    #endif
    startSignIn(authenticate ? auth : home)
  }
  func windowWillClose(_ notification: Notification) {
    if !announced { send(["event": "closed"]) }
    if fillView === browser { cancelFill() }
    browser?.stopLoading()
    browser = nil
    window = nil
    announced = false
    returnToApp = false
  }
  func webView(
    _ web: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    if let frame = action.targetFrame, !frame.isMainFrame {
      if let url = action.request.url, safe(url), url.host == identity,
        url.path == "/authserver/combinedLogin.do" {
        if web !== browser && web !== campus.browser {
          decisionHandler(.cancel)
          return
        }
        web.evaluateJavaScript(hiddenWeChatCode, in: frame, in: .defaultClient) { result in
          if case .success(let hidden) = result, hidden as? Bool == true {
            decisionHandler(.cancel)
          } else {
            decisionHandler(.allow)
          }
        }
        return
      }
      decisionHandler(.allow)
      return
    }
    guard let url = action.request.url,
      campus.owns(web) ? campus.permits(web, url) : safe(url), !action.shouldPerformDownload else {
      decisionHandler(.cancel)
      return
    }
    if action.targetFrame == nil {
      web.load(action.request)
      decisionHandler(.cancel)
      return
    }
    decisionHandler(.allow)
  }
  func webView(
    _ web: WKWebView, decidePolicyFor response: WKNavigationResponse,
    decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
  ) {
    if response.isForMainFrame, let h = response.response as? HTTPURLResponse {
      guard let url = h.url, campus.owns(web) ? campus.permits(web, url) : safe(url),
        response.canShowMIMEType else {
        decisionHandler(.cancel)
        return
      }
      if web === browser { code = h.statusCode }
      if web === worker {
        bgCode = h.statusCode
        if url.host == school && bgCode == 202 { checkingWorker = true }
      }
      if campus.owns(web) { campus.response(web, h.statusCode) }
    }
    decisionHandler(.allow)
  }
  func webView(_ web: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
    if web === proposal { proposal = nil }
    if web === fillView { cancelFill() }
    if campus.owns(web) { campus.started(web); return }
    if web === browser {
      version += 1
      window?.title = "UESTC.do · 正在加载学校页面"
    }
  }
  func webView(_ web: WKWebView, didCommit navigation: WKNavigation!) {
    if campus.owns(web) { campus.committed(web) }
  }
  func webView(_ web: WKWebView, didFinish navigation: WKNavigation!) {
    if campus.owns(web) { campus.finished(web); return }
    guard let url = web.url, safe(url) else { return }
    if web === worker && url.host == identity && bgCode == 200 {
      checkDashboard(web, version, 5)
      return
    }
    guard web === browser else { return }
    let host = url.host!
    window?.title = "UESTC.do · " + host
    if host == identity && code == 200 {
      status.stringValue = "等待统一认证"
      announced = false
      send(["event": "authentication"])
      checkDashboard(web, version, 0)
      return
    }
    guard host == school else { return }
    // The school's browser check owns the navigation while it is pending.
    // Do not replace it with a new sign-in on a timer.
    if code == 202 { waitForVerification(); return }
    if code >= 400 {
      if verifying {
        failedLogin = true
        status.stringValue = "浏览器验证未完成，点教务首页重试"
        send(["event": "verification"])
      } else if !fallback && !resumed {
        fallback = true
        goAuth()
      } else {
        status.stringValue = "页面未打开，点教务首页重试"
        send(["event": "unavailable"])
      }
      return
    }
    confirm(web, version, 12)
  }
  func waitForVerification() {
    verifying = true
    status.stringValue = "学校正在验证浏览器"
    send(["event": "verifying"])
  }
  func resumeHome(_ web: WKWebView) {
    #if SCHOOL_TEST
      if let fixture {
        web.loadHTMLString(fixture, baseURL: home)
        return
      }
    #endif
    web.load(URLRequest(url: home, cachePolicy: .reloadIgnoringLocalCacheData))
  }
  func checkDashboard(_ web: WKWebView, _ v: Int, _ attempts: Int) {
    let active = { [weak self, weak web] in
      guard let self, let web, web.url?.host == identity else { return false }
      return (web === self.browser && self.version == v && !self.announced) || web === self.worker
    }
    guard active() else { return }
    let script = web === browser ? identityCode : statusCode
    web.callAsyncJavaScript("return await " + script, arguments: [:], in: nil, in: .defaultClient) {
      [weak self, weak web] result in
      guard let self, let web, active() else { return }
      if case .success(let value) = result, value as? String == "retryLogin", web === self.browser {
        guard !web.isLoading else { return }
        if self.retried {
          self.failedLogin = true
          self.window?.title = "成电教务 · 微信授权失败，点击统一认证重试"
          send(["event": "loginFailed"])
          return
        }
        self.retried = true
        self.returnCount = 0
        self.window?.title = "成电教务 · 正在重新打开统一认证"
        send(["event": "retrying"])
        #if SCHOOL_TEST
          if let identityFixture = self.identityFixture {
            web.loadHTMLString(identityFixture, baseURL: auth)
            return
          }
        #endif
        self.goAuth()
      } else if case .success(let value) = result, value as? String == "dashboard" {
        let visible = web === self.browser
        let count = visible ? self.returnCount : self.workerReturnCount
        guard count < 2 else {
          if visible {
            self.window?.title = "成电教务 · 已认证，请从最近访问应用进入本科教务系统"
            send(["event": "dashboard"])
          }
          return
        }
        if visible {
          self.returnCount += 1
          self.window?.title = "成电教务 · 已认证，正在进入本科教务系统"
          send(["event": "returning"])
        } else {
          self.workerReturnCount += 1
        }
        #if SCHOOL_TEST
          if let fixture = self.fixture {
            web.loadHTMLString(fixture, baseURL: home)
            return
          }
        #endif
        web.load(URLRequest(url: count == 0 ? home : auth))
      } else if web === self.browser || attempts > 0 {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) { [weak self] in
          self?.checkDashboard(web, v, max(0, attempts - 1))
        }
      }
    }
  }
  func confirm(_ web: WKWebView, _ v: Int, _ attempts: Int) {
    guard web === browser, code == 200, version == v, !announced, web.url?.host == school,
      web.url?.path.hasPrefix("/eams/") == true
    else { return }
    web.evaluateJavaScript(statusCode, in: nil, in: .defaultClient) { [weak self] result in
      guard let self = self, self.version == v, self.browser === web, !self.announced else {
        return
      }
      if case .success(let value) = result, value as? String == "verification" {
        self.waitForVerification()
      } else if case .success(let value) = result, value as? String == "duplicate" {
        if self.resumed {
          self.failedLogin = true
          self.status.stringValue = "教务仍提示重复登录，请稍后重试"
          send(["event": "unavailable"])
          return
        }
        self.resumed = true
        self.status.stringValue = "正在返回教务首页"
        send(["event": "returning"])
        self.resumeHome(web)
      } else if case .success(let value) = result, value as? String == "ready" {
        self.announced = true
        self.verifying = false
        self.status.stringValue = "已连接"
        self.window?.title = "成电教务 · 正在同步"
        send(["event": "authorized"])
        if self.returnToApp {
          // Avoid leaving a snapshot of the authenticated page on screen.
          self.window?.animationBehavior = .none
          self.window?.close()
        }
      } else if attempts > 0 {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.confirm(web, v, attempts - 1) }
      } else {
        self.window?.title = "成电教务 · 尚未识别个人主页，请点击教务首页"
      }
    }
  }
  func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) {
    guard (e as NSError).code != NSURLErrorCancelled else { return }
    if campus.owns(w) { campus.failed(w); return }
    guard w === browser else { return }
    failedLogin = true
    window?.title = "成电教务 · 连接失败，请检查网络或重新认证"
    send(["event": "unavailable"])
  }
  func stop() {
    worker?.stopLoading()
    worker = nil
    bgCode = 0
    checkingWorker = false
  }
  func command(_ input: [String: Any]) {
    guard let op = input["op"] as? String, let id = input["id"] as? Int else { return }
    func reply(_ value: Any = true) { send(["id": id, "value": value]) }
    if op.hasPrefix("campus") {
      campus.command(op, input, reply)
      return
    }
    switch op {
    #if SCHOOL_TEST
      case "fixture":
        fixture = input["html"] as? String
        identityFixture = input["identity"] as? String
        reply()
    #endif
    case "fillLogin":
      guard let request = input["request"] as? Int, request == fillRequest,
        fillReply != nil else { reply(false); return }
      if let granted = input["data"] as? Bool {
        if !granted { proposal = nil }
        finishFill(granted)
      } else if let data = input["data"] as? [String: String] {
        completeFill(request, data)
      } else { finishFill() }
      reply()
    case "notices":
      notices.read(input["list"] as? String, reply)
    case "focus":
      if input["site"] as? String == CampusWebKit.site { campus.focus() }
      else {
        window?.makeKeyAndOrderFront(nil)
        app.activate(ignoringOtherApps: true)
      }
      reply()
    case "login":
      show(returnToApp: input["returnToApp"] as? Bool == true,
        authenticate: input["authenticate"] as? Bool == true)
      reply()
    case "close":
      window?.close()
      reply()
    case "finished":
      if announced {
        window?.title = (input["ok"] as? Bool == true) ? "成电教务 · 同步完成" : "成电教务 · 请在待办中查看各项同步结果"
      }
      reply()
    case "clear":
      stop()
      cancelFill()
      campus.clear()
      window?.close()
      dataStore.removeData(
        ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast
      ) { reply() }
    case "stop":
      stop()
      reply()
    case "home":
      stop()
      workerReturnCount = 0
      workerResumed = false
      let w = makeView()
      worker = w
      #if SCHOOL_TEST
        if let fixture {
          if fixture.isEmpty {
            reply("expired")
            return
          }
          bgCode = 200
          w.loadHTMLString(fixture, baseURL: home)
          ready(w, 40, reply)
          return
        }
      #endif
      w.load(URLRequest(url: home))
      ready(w, 90, reply)
    case "transcript", "semesterGrades", "gradeDetail", "catalog":
      #if SCHOOL_TEST
        if fixture != nil { reply(false); return }
      #endif
      guard let w = worker, safe(w.url), w.url?.host == school,
        w.url?.path.hasPrefix("/eams/") == true, bgCode == 200, !w.isLoading
      else { reply(false); return }
      var query = op == "catalog" ? catalogCode : transcriptCode
      if op == "semesterGrades" || op == "gradeDetail" {
        let detail = op == "gradeDetail"
        let pattern = detail ? "^[0-9]{1,15}$" : "^20[0-9]{2}-[123]$"
        guard let key = input["key"] as? String, key.utf8.count <= 15,
          key.range(of: pattern, options: .regularExpression) != nil
        else { reply(false); return }
        query = (detail ? gradeDetailCode : semesterGradesCode)
          .replacingOccurrences(of: "__GRADE_KEY__", with: key)
      }
      w.callAsyncJavaScript("return await " + query, arguments: [:], in: nil,
        in: op == "catalog" ? .page : .defaultClient) { result in
        if w === self.worker, case .success(let value) = result { reply(value) }
        else { reply(false) }
      }
    case "scan":
      guard let w = worker, safe(w.url), w.url?.host == school,
        w.url?.path.hasPrefix("/eams/") == true, bgCode == 200, !w.isLoading,
        let view = input["view"] as? String, let encoded = readers[view],
        let data = Data(base64Encoded: encoded), let script = String(data: data, encoding: .utf8)
      else {
        reply(false)
        return
      }
      var query = script
      if view == "selectTerm" {
        guard let term = input["term"] as? String, term.utf8.count == 6,
          term.range(of: "^20[0-9]{2}-[123]$", options: .regularExpression) != nil else {
          reply(false)
          return
        }
        query = script.replacingOccurrences(of: "__UESTC_TERM__", with: term)
      }
      w.evaluateJavaScript(query, in: nil, in: .defaultClient) { result in
        if case .success(let value) = result { reply(value) } else { reply(false) }
      }
    default: reply(false)
    }
  }
  func ready(_ w: WKWebView, _ retries: Int, _ reply: @escaping (Any) -> Void) {
    guard w === worker, retries > 0 else {
      reply(w === worker && checkingWorker ? "verification" : "unavailable")
      return
    }
    func retry() {
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { self.ready(w, retries - 1, reply) }
    }
    if !w.isLoading, bgCode == 200, let url = w.url, safe(url) {
      if url.host == school, url.path.hasPrefix("/eams/") {
        w.evaluateJavaScript(statusCode, in: nil, in: .defaultClient) { result in
          guard w === self.worker else {
            reply("unavailable")
            return
          }
          if !w.isLoading, url == w.url, case .success(let value) = result {
            if value as? String == "verification" {
              reply("verification")
              return
            }
            if value as? String == "duplicate" {
              guard !self.workerResumed else {
                reply("unavailable")
                return
              }
              self.workerResumed = true
              self.resumeHome(w)
              retry()
              return
            }
            if value as? String == "ready" {
              reply("ready")
              return
            }
            if value as? String == "login", retries < 65 {
              reply("expired")
              return
            }
          }
          retry()
        }
        return
      }
      if url.host == identity, retries < 65 {
        reply("expired")
        return
      }
    }
    if bgCode >= 400 {
      reply(checkingWorker ? "verification" : "unavailable")
      return
    }
    retry()
  }
}
app.setActivationPolicy(.accessory)
private let schoolApp = School()
let menu = NSMenu()
let edits = menu.addItem(withTitle: "编辑", action: nil, keyEquivalent: "")
edits.submenu = NSMenu(title: "编辑")
for (title, key, action) in [
  ("全选", "a", "selectAll:"), ("复制", "c", "copy:"), ("粘贴", "v", "paste:"), ("剪切", "x", "cut:"),
] {
  edits.submenu?.addItem(withTitle: title, action: Selector(action), keyEquivalent: key)
}
app.mainMenu = menu
DispatchQueue.global().async {
  while let line = readLine() {
    guard let input = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any]
    else { continue }
    DispatchQueue.main.async { schoolApp.command(input) }
  }
  DispatchQueue.main.async { app.terminate(nil) }
}
app.run()
