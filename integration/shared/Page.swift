import WebKit

func report(_ text: String) {
    FileHandle.standardOutput.write(Data((text + "\n").utf8))
}
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let channel = FileHandle(fileDescriptor: 3)
let page = HostedPage(url: URL(string: CommandLine.arguments[1])!, channel: channel) {
    report("closed")
    exit(0)
}
let window = NSWindow(contentRect: page.view.frame, styleMask: [.titled], backing: .buffered, defer: false)
window.contentView = page.view
Task.detached {
    while let input = readLine() {
        if input == "close" { await page.close(); return }
        if input == "check" || input == "review" {
            let selector = input == "check" ? ".meal-plan input[type=checkbox]" : ".eng-board article button"
            await MainActor.run {
                page.view.evaluateJavaScript("document.querySelector('\(selector)').click()") { _, error in
                    report(error == nil ? "checked" : "failed")
                }
            }
            continue
        }
        guard input.allSatisfy({ $0.isLetter && $0.isASCII }) else { exit(1) }
        let test = """
        (() => {
          const result = document.querySelector('.meal-plan');
          const relay = document.querySelector('.eng-demo');
          const editable = !!document.querySelector('.meal-plan input:not([disabled])');
          const label = '\(input)';
          if (label === 'German' || label === 'English') {
            return [document.documentElement.lang === (label === 'German' ? 'de' : 'en'), editable];
          }
          if (label === 'UpdatedSprint') return [relay?.querySelector('.eng-banner small')?.textContent === label, false];
          if (label === 'Project') return [!!relay?.querySelector('.eng-board') && !result, false];
          if (label === 'Diff') return [!!relay?.querySelector('.eng-file .eng-add') && !result, false];
          return [result?.innerText.includes(label) ?? false, editable];
        })()
        """
        await MainActor.run {
            page.view.evaluateJavaScript(test) { answer, _ in
                if let values = answer as? [Any], let bytes = try? JSONSerialization.data(withJSONObject: values) {
                    report(String(decoding: bytes, as: UTF8.self))
                } else { report("[]") }
            }
        }
    }
    exit(0)
}
app.run()
