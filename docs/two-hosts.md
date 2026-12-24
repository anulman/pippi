# Run two Pippi hosts side by side

Use two fresh test profiles. In this example the MacBook runs Pip and Pop. A separate iMac runs the engineering Pi. The MacBook must already be able to reach the engineering Pi through a trusted HTTPS origin. Do not expose an unauthenticated server or disable certificate checks.

## Set up the engineering Pi

Use the Pi Roam 1.10 plugin installer for an isolated server. Alternatively, before its first start, copy `plugins/pippi/`, `examples/pop/` and `examples/engineering/` into that server's own `plugins/` directory. The Pop Root plugin contributes the company assistant’s instructions. The Pip build installs its own Root plugin on its managed Pi. Neither requires modifying Pippi. Do not copy your development `node_modules/` directories. Do not add Meal Plan. Start the server and confirm **Relay** and **Coding** appear in its app switcher. Use a separate test person with permission to create sessions and access the sample project.

## Build the clients

On the MacBook, from the checkout root:

```sh
tools/prepare-pip.sh
PIP_HOST=macos/pop.json PIP_BUNDLE_ID="test.pop.$(uuidgen)" tools/build-macos.sh clean
```

To prefill the editable connection field, set `PIP_REMOTE_ORIGIN` on the Pop build command, for example `PIP_REMOTE_ORIGIN=https://machine.tailnet.ts.net:18443`. Use the actual HTTPS origin of your test Pi. This stores the address in the signed bundle, not the repository. It does not configure Tailscale, change trust settings or bypass sign-in. Never pass a device link.

Open the printed Pip app and the Pop app in the second build directory. Put Pip on the left and Pop on the right. Choose **Use local Pi** in Pip. In Pop, connect to the engineering Pi's origin and sign in. Never record sign-in links or login forms.

## Compare the two products

Without a model, each host starts on Home. Configure a model on each Pi and relaunch to open the persistent main sessions in Coding. The examples also work without a model through **Switch app**.

1. In Pip, create a week in Meal Plan. Add black bean tacos on Tuesday and put limes on the shopping list. Reload and check that both remain.
2. In Pop, choose **Relay** in the sidebar and open **Inspect change** on the sample board. Compare the before and after columns. Choose **Review notes**, then return to **Project**. These interactions are local to the sample view.
3. Create another chat, then relaunch each host. Verify it returns to its original main session. No model is required to explore the board. The example is not connected to a live repository.
4. Quit Pop. The engineering Pi should continue to serve other clients. Quit Pip and choose **Stop Local Pi & Quit** to stop the local test instance.

The chat-first recording predates the Home setup step. It used native windows, a managed Pi and a disposable iMac Pi. A private Rex loopback forward connected the remote test build. The test person was an Editor so they could create their main session. The earlier app-first recording used a Viewer. Neither exercised production HTTPS sign-in or an independently installed remote app. Normal builds require HTTPS for remote connections. The [remote fixture](../tools/remote/README.md) checks Pi's device handoff separately.
