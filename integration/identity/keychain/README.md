# Check native identity across host launches

Run `bash integration/identity/keychain/run.sh` on an approved development Mac. Set `PIP_NODE` to the installed Node executable and `PI_ROAM_ROOT` to the installed Pi Roam 1.10.0 package if the current installation is elsewhere. The test compiles a Swift helper. It needs no developer signing identity.

The runner generates a fresh UUID and compiles it into the disposable device helper. The helper accepts no key identifier. The Keychain service and label are `Pippi TEST device <UUID>`. The account is the same UUID. The runner checks that this exact item is absent before creation. Only the native helper uses the Mac user's Keychain. Pi runs in a temporary home with a disposable test person.

On supported Macs, CryptoKit signs with a non-exportable Secure Enclave P-256 key. Keychain stores its wrapped representation. Only if the enclave is unavailable does the helper generate a software P-256 key and keep it in Keychain. Software signing loads key bytes in native memory. An enclave or Keychain error fails the test. No private key goes to the filesystem, Node or a web view.

## What a pass means

- The creator exits. Fresh helpers sign distinct test challenges. The verifier observes one public key across launches.
- The fixture provider verifies each proof locally. Pi's `SignInFlow` refuses the unknown identity before enrollment. The test models approval with `identify`. Two new launches yield separate sign-ins for the same fixture person.
- The Host uses one of the issued sign-ins for a single upstream socket with two in-memory test pipes. The provider disables the subject, then Pi's `revokeIdentity` ends both sign-ins and the Host closes both pipes. A later valid proof cannot start a sign-in in that provider.
- After local deletion, a new helper reports the item missing and cannot sign. The shell also runs exact removal and an absence check on exit. `bash integration/identity/keychain/run.sh --interrupt-test` deliberately exits 77 immediately after creation to exercise the failure cleanup path. A cleanup failure exits 1 and reports the exact label and retained helper. A forced kill of the shell or power loss cannot run its trap.

This is a local provider integration test. It does not expose a network authentication endpoint, implement a production protocol, or modify the installed sign-in flow. The provider's disabled set is in memory. Durable approval, concurrent revocation, and key rotation are outside the test. The native key authenticates to the test provider. The resulting Pi session is not key-bound.
