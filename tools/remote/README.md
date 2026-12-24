# Check a private MacBook connection

## Check the iMac alone

Use the workspace's Pi Roam 1.10 SDK and the CLI installation's Node. For another installation, set `PIP_NODE` to the absolute path of Node 26.15.1 or newer.

```sh
tools/remote/check.sh
tools/remote/check.sh --origin https://machine.tailnet.ts.net:18443
```

Both commands run Pi's `testServer` with a fresh home and `plugins/pippi`. Expect a single loopback listener, a loaded `pippi.host`, a successful Viewer sign-in and sign-out, and shutdown. See `pi:testing` in Pi Roam's docs.

`--origin` adds one host to the test Pi's **Public address**. It tests the proxy's `Host` and `Origin` headers against `127.0.0.1`. It does not contact the hostname or test TLS.

## Run the MacBook check

1. Use an approved private HTTPS reverse proxy with a trusted certificate. It must preserve the host and port and support WebSockets. A plain loopback forward can check reachability but cannot test Pip's remote connection. Stop if you need a new network setting or permission.
2. On the iMac, replace the example with its exact tailnet DNS name. Keep the command in the foreground.

   ```sh
   tools/remote/check.sh --serve --origin https://machine.tailnet.ts.net:18443
   ```

3. Wait for `READY`. Use the printed loopback address as the upstream. On the MacBook, check the private origin before transferring any link. Expect `200` without a redirect or a TLS exception.

   ```sh
   origin=https://machine.tailnet.ts.net:18443
   curl --disable --noproxy '*' --proto '=https' --max-time 8 -sS \
     -o /dev/null -w '%{http_code}\n' "$origin/_pi-roam/sign-in/link/"
   ```

4. Use a disposable Pip test bundle and profile. Pass only the bare origin to `PipHost.run(.remote(...))`. Stream the private `start.url` file through an approved encrypted channel into the test driver's standard input. Never print it, pass it as an argument, or include it in captures. Require the exact origin, `/_pi-roam/sign-in/link/` path, and a fragment. Load it in the same `host.page.chat` web view. A separate browser will not share the sign-in.
5. Expect `Pi accepted the Viewer handoff` on the iMac. The fixture removes the link file. Confirm the connected catalog and install and open Coding. Resume Pip with the same profile. Verify the account and installation persist. Confirm remote stop is denied. Disconnect and confirm Pip forgets the choice while the iMac still answers the unauthenticated check.
6. Close the test apps and discard the disposable profile. Release only the test transport. Press Control-C on the iMac. The fixture also stops on `TERM` or after nine minutes and removes its private directory under `tools/remote/dist/`.

The fixture creates a synthetic Viewer. Only that Viewer's single-use device link leaves Pi. Restart the fixture for another run. See `pi.sign-in` and `pi.public-address` in Pi Roam's docs.
