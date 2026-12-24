import AppKit
import CryptoKit

// Render once in 512-point coordinates, then encode PNG representations for the Dock and Finder.
struct AppIcon {
    let data: Data
    let digest: Data

    init(top: Int, bottom: Int, draw: (CGContext) -> Void) throws {
        guard let context = CGContext(data: nil, width: 512, height: 512, bitsPerComponent: 8,
                                      bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { throw Failure.render }
        let tile = CGPath(roundedRect: CGRect(x: 50, y: 50, width: 412, height: 412),
                          cornerWidth: 94, cornerHeight: 94, transform: nil)
        context.addPath(tile)
        context.clip()
        let colors = [Self.color(top), Self.color(bottom)] as CFArray
        guard let gradient = CGGradient(colorsSpace: nil, colors: colors, locations: nil) else { throw Failure.render }
        context.drawLinearGradient(gradient, start: CGPoint(x: 142, y: 455), end: CGPoint(x: 370, y: 57),
                                   options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
        context.addPath(tile)
        context.setStrokeColor(CGColor(gray: 1, alpha: 0.22))
        context.setLineWidth(6)
        context.strokePath()
        draw(context)
        guard let image = context.makeImage() else { throw Failure.render }
        data = try Self.encode(image)
        digest = Data(SHA256.hash(data: data))
    }

    static func color(_ rgb: Int) -> CGColor {
        CGColor(red: CGFloat(rgb >> 16) / 255, green: CGFloat(rgb >> 8 & 255) / 255,
                blue: CGFloat(rgb & 255) / 255, alpha: 1)
    }

    static func registered(id: String, mask: Data) throws -> Self {
        guard mask.count == 256 * 256, mask.contains(where: { $0 != 0 }),
              let provider = CGDataProvider(data: mask as CFData),
              let glyph = CGImage(width: 256, height: 256, bitsPerComponent: 8, bitsPerPixel: 8,
                                  bytesPerRow: 256, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: [],
                                  provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
        else { throw Failure.invalidMask }
        let palettes = [(0x2256bf, 0x081533, 0x89f7ff), (0x29d4af, 0x006762, 0xffffff), (0xff9641, 0xbe354d, 0xffffff)]
        let digest = SHA256.hash(data: Data(id.utf8))
        let palette = palettes[Int(Array(digest)[0]) % palettes.count]
        return try Self(top: palette.0, bottom: palette.1) { context in
            context.clip(to: CGRect(x: 76, y: 76, width: 360, height: 360), mask: glyph)
            context.setFillColor(color(palette.2))
            context.fill(CGRect(x: 0, y: 0, width: 512, height: 512))
        }
    }

    private enum Failure: Error { case render, invalidMask }

    private static func encode(_ image: CGImage) throws -> Data {
        func size(_ n: Int) -> Data { withUnsafeBytes(of: UInt32(n).bigEndian) { Data($0) } }
        var body = Data()
        for (tag, side) in [("icp4", 16), ("icp5", 32), ("icp6", 64), ("ic07", 128), ("ic08", 256), ("ic09", 512)] {
            guard let bitmap = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8,
                                         bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                         bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { throw Failure.render }
            bitmap.interpolationQuality = .high
            bitmap.draw(image, in: CGRect(x: 0, y: 0, width: side, height: side))
            guard let scaled = bitmap.makeImage(),
                  let png = NSBitmapImageRep(cgImage: scaled).representation(using: .png, properties: [:]) else { throw Failure.render }
            body += Data(tag.utf8) + size(png.count + 8) + png
        }
        return Data("icns".utf8) + size(body.count + 8) + body
    }
}
