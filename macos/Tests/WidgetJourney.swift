import WebKit

extension Journey {
    static func checkWidget(_ host: PipHost, web: WKWebView, parent: String, apps: URL) async throws {
        guard host.page?.chat === web, host.page?.origin.host == "127.0.0.1",
              parent.hasPrefix("test.pippi."), host.router?.apps.isEmpty == true else { throw Failure.notIsolated }

        web.configuration.userContentController.addUserScript(WKUserScript(source: """
            (() => {
              const broker = window.pippiBroker;
              window.pippiBroker = Object.create(broker, {bind: {value(...args) {
                broker.bind(...args);
                const [client, , sdk, widgets] = args;
                window.makeCounter = client && (async () => {
                  const {Workspace, PI_WORKSPACE, BACKGROUND_CONTEXT: ctx, withTicks} = sdk;
                  const {WidgetKind} = widgets;
                  const place = await client.get(Workspace, {workspace: PI_WORKSPACE}, ctx);
                  try {
                    const html = `<h1>First</h1><script>
                      pi.state.get().then(previous => pi.state.change(state => {
                        state.prior = previous.heading ?? 'empty';
                        state.heading = document.querySelector('h1').textContent;
                      }));
                    </script>`;
                    const {thing} = await withTicks(place, 'make').makeThing({
                      kind: WidgetKind.name, name: 'Counter', input: {html}
                    }, ctx);
                    const ref = await client.get(WidgetKind.contract,
                      {workspace: place.info.value.workspace, thing}, ctx, {follow: 'all'});
                    const counter = withTicks(ref, 'write');
                    window.counterJourney = {
                      get state() { return counter.widgetState.value.value; },
                      edit: () => counter.edit({edits: [{old: 'First', new: 'Updated'}]}, ctx),
                      release: () => ref.release()
                    };
                    return thing;
                  } finally { place.release(); }
                });
              }}});
            })();
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web.reload()
        try await expect(web, "!!window.makeCounter && !!document.querySelector('[data-pippi-action=chat]')")
        let result: Any? = try await web.callAsyncJavaScript("return await window.makeCounter()", arguments: [:], in: nil, contentWorld: .page)
        guard let thing = result as? String, UUID(uuidString: thing)?.uuidString.lowercased() == thing else {
            throw Failure.unavailable
        }
        let manifest = try PippiManifest.read(host.parent.bundleURL.appendingPathComponent("Contents/Resources/Pippi"))
        let app = "\(manifest.name).widget-\(thing)"
        try await wait { host.catalog?.apps.contains { $0.id == app && $0.title == "Counter" } == true }
        try await click(web, "install", app: app)
        try await wait { !host.busy && host.hasTraffic(app: app) }
        let bundle = apps.appendingPathComponent("Counter.app")
        guard let id = host.router?.bundleID(for: app), id.hasPrefix(parent + ".app.") else { throw Failure.notIsolated }
        try RuntimeTrust.verifyLeaf(at: bundle, bundleID: id, appID: app)
        let running = NSRunningApplication.runningApplications(withBundleIdentifier: id)
        guard running.count == 1, let leaf = running.first,
              leaf.bundleURL?.resolvingSymlinksInPath().path == bundle.resolvingSymlinksInPath().path else {
            throw Failure.notIsolated
        }
        try await expect(web, "counterJourney.state.heading === 'First' && counterJourney.state.prior === 'empty'")
        print("PASS: installed Counter rendered its first widget and wrote state to Root")
        #if COLD_SEED
        if CommandLine.arguments.contains("--cold-widget") { exit(0) }
        #endif
        _ = try await web.callAsyncJavaScript("return await counterJourney.edit()", arguments: [:], in: nil, contentWorld: .page)
        try await expect(web, "counterJourney.state.heading === 'Updated' && counterJourney.state.prior === 'First'")
        guard !leaf.isTerminated, leaf.terminate() else { throw Failure.unavailable }
        try await wait { leaf.isTerminated && !host.hasTraffic(app: app) }
        print("PASS: Counter rendered the live edit with its previous state before quitting")
        let pixels = try await web.callAsyncJavaScript("""
            const image = new Image();
            image.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="24" fill="#b64583"/></svg>');
            await image.decode();
            const artwork = window.pippiBroker.artwork(image);
            await window.webkit.messageHandlers.pippiDevice.postMessage({ version: 1, op: 'repair', id, artwork });
            return artwork;
            """, arguments: ["id": app], in: nil, contentWorld: .page)
        let file = bundle.appendingPathComponent("Contents/Resources/App.icns")
        guard let encoded = pixels as? String, let bytes = Data(base64Encoded: encoded),
              bytes.count == 256 * 256 * 4, bytes[0] == 0,
              Array(bytes[131584..<131588]) == [182, 69, 131, 255],
              try Data(contentsOf: file) == AppIcon.artwork(bytes).data else { throw Failure.unavailable }
        try RuntimeTrust.verifyLeaf(at: bundle, bundleID: id, appID: app)
        print("PASS: WebKit rendered full-color artwork and the signed launcher retained its identity")
        try await click(web, "open", app: app)
        try await wait { !host.busy && host.hasTraffic(app: app) }
        try await expect(web, "counterJourney.state.heading === 'Updated' && counterJourney.state.prior === 'Updated'")
        let reopened = NSRunningApplication.runningApplications(withBundleIdentifier: id)
        guard reopened.count == 1, let fresh = reopened.first, fresh.processIdentifier != leaf.processIdentifier else {
            throw Failure.duplicate
        }
        try await click(web, "remove", app: app)
        try await wait { !host.busy && fresh.isTerminated && host.router?.apps.isEmpty == true }
        try await web.evaluateJavaScript("counterJourney.release(); void 0")
        print("PASS: a fresh Counter process rendered the edited widget with saved state, then uninstalled")
    }
}
