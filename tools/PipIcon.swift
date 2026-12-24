import AppKit

@main struct PipIcon {
    static func main() throws {
        let icon = try AppIcon(top: 0xa24bff, bottom: 0x4523ca) { ctx in
            // A speech bubble with a folded tail forms the P. One golden pip sits inside.
            ctx.setFillColor(CGColor(gray: 1, alpha: 1))
            ctx.move(to: CGPoint(x: 151, y: 122))
            ctx.addLine(to: CGPoint(x: 151, y: 343))
            ctx.addQuadCurve(to: CGPoint(x: 189, y: 381), control: CGPoint(x: 151, y: 381))
            ctx.addLine(to: CGPoint(x: 278, y: 381))
            ctx.addArc(center: CGPoint(x: 278, y: 277), radius: 104, startAngle: .pi / 2, endAngle: -.pi / 2, clockwise: true)
            ctx.addLine(to: CGPoint(x: 224, y: 173))
            ctx.addLine(to: CGPoint(x: 167, y: 115))
            ctx.addQuadCurve(to: CGPoint(x: 151, y: 122), control: CGPoint(x: 151, y: 102))
            ctx.closePath()
            ctx.addEllipse(in: CGRect(x: 204, y: 207, width: 140, height: 140))
            ctx.fillPath(using: .evenOdd)
            ctx.setFillColor(AppIcon.color(0xffcf47))
            ctx.fillEllipse(in: CGRect(x: 238, y: 241, width: 72, height: 72))
        }
        try icon.data.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
    }
}
