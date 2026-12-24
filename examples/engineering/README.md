# Relay

Explore a sample webhook delivery sprint in Pi Roam. This example ships its own issues, diff, and review note. It reads no repository and makes no server writes or model calls.

1. Copy this directory into a disposable Pi's `plugins/engineering/` before starting Pi Roam 1.10.0.
2. Open **Relay** in the app switcher or visit `/?app=demo.engineering.app` on that Pi.
3. In **Project**, expand an issue to see its acceptance criteria. Choose **Inspect change** on REL-84 to compare the original retry delay with the proposed cap.
4. Choose **Review notes** to see a suggested boundary test. Switch between **Project** and **Diff review** to revisit the change.

In Pop, choose **Install on this Mac** to review the native confirmation for Relay. Cancel leaves the Mac unchanged. The button is absent in an ordinary browser. A remote launcher still needs its own authenticated connection; it does not inherit Pop’s sign-in.

The view resets on reload. Use Pi's built-in **Coding** app to work on a real repository.
