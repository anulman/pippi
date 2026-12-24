import AppKit

// A single 512px PNG representation (ic09) is sufficient for the lab.
func icon(_ spec: AppSpec) throws -> Data {
    guard let rgb = UInt32(spec.color, radix: 16),
          let symbol = NSImage(systemSymbolName: spec.symbol, accessibilityDescription: nil),
          let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 512, pixelsHigh: 512,
              bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
              colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0),
          let context = NSGraphicsContext(bitmapImageRep: bitmap) else { throw InstallError.invalidSpec }
    NSGraphicsContext.saveGraphicsState()
    defer { NSGraphicsContext.restoreGraphicsState() }
    NSGraphicsContext.current = context
    let tile = NSRect(x: 34, y: 34, width: 444, height: 444)
    NSColor(deviceRed: CGFloat(rgb >> 16) / 255, green: CGFloat(rgb >> 8 & 255) / 255,
            blue: CGFloat(rgb & 255) / 255, alpha: 1).setFill()
    NSBezierPath(roundedRect: tile, xRadius: 100, yRadius: 100).fill()
    let glyph = symbol.withSymbolConfiguration(.init(paletteColors: [.white])) ?? symbol
    let height = 266 * glyph.size.height / glyph.size.width
    glyph.draw(in: NSRect(x: 123, y: 256 - height / 2, width: 266, height: height))
    guard let png = bitmap.representation(using: .png, properties: [:]) else { throw InstallError.invalidSpec }
    func size(_ length: Int) -> Data { withUnsafeBytes(of: UInt32(length).bigEndian) { Data($0) } }
    return Data("icns".utf8) + size(png.count + 16) + Data("ic09".utf8) + size(png.count + 8) + png
}
