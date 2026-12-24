# Third-party notices for the Pippi source preview

The [repository license](LICENSE) covers Pippi's own work. The source preview includes build scripts and import statements, not installed packages, generated JavaScript bundles, or macOS apps.

## Separately supplied dependencies

- `package.json` and `scripts/setup.mjs` specify Pi Roam 1.10.0, TypeScript, and the Node.js and React type definitions. Setup can link packages from an existing Pi installation.
- The client uses React and the Pi Roam SDK. The build scripts load esbuild from the Pi Roam installation.
- The integration fixtures use `@earendil-works/chord` and `ws`. The separate `integration/tear/package.json` specifies `@anomaly/tear`.

## Generated macOS apps

`tools/build-macos.sh` runs two scripts that include third-party code in the Host's resources:

- `client/embedded/build.mjs` extracts sections of Pi Roam's `dist/src/web/page.js` and bundles the embedded page with React and Pi Roam modules.
- `client/build-broker.mjs` copies the `ModelProviderModels` declaration from Pi Roam's `dist/plugins/providers/own.js` into the broker. The signed-in page supplies the SDK at runtime.

This file is not a complete notice set for generated apps. Before redistributing a build, identify the packages in its bundles and include their required notices. The [Pi repository license cited in the design notes](https://github.com/earendil-works/pi/blob/a187d38f5f30c7018413163c158da1405d875dab/LICENSE) refers to a specific revision. The installed `@earendil-works/pi-roam` package lacked a top-level license file. Verify the notice for version 1.10.0 before redistributing the extracted code.

## React and React DOM

The installed `react/LICENSE` and `react-dom/LICENSE` contain the same notice:

```text
MIT License

Copyright (c) Meta Platforms, Inc. and affiliates.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
