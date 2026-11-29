import AppKit
import SwiftUI

#if ILUMIN8_LIQUID_GLASS
private struct SettingsControlLayout: Decodable {
    struct Control: Decodable, Identifiable {
        let id: Int
        let x: CGFloat
        let y: CGFloat
        let width: CGFloat
        let height: CGFloat
        let symbol: String
        let appearance: String
        let disabled: Bool
        let hovered: Bool?
        let pressed: Bool

        var valid: Bool {
            x >= 0 && y >= 0 && width > 0 && height > 0 && width <= 72 && height <= 72 &&
                !symbol.isEmpty && symbol.utf8.count <= 64 &&
                ["regular", "primary", "danger"].contains(appearance)
        }
    }

    let width: CGFloat
    let height: CGFloat
    let accent: String?
    let controls: [Control]

    var tint: Color {
        guard let accent, accent.count == 7, accent.first == "#",
              let rgb = UInt32(accent.dropFirst(), radix: 16) else { return .accentColor }
        return Color(red: Double(rgb >> 16) / 255, green: Double((rgb >> 8) & 255) / 255, blue: Double(rgb & 255) / 255)
    }

    static func decode(_ json: UnsafePointer<CChar>) -> Self? {
        guard let layout = try? JSONDecoder().decode(Self.self, from: Data(String(cString: json).utf8)),
              layout.width > 0, layout.height > 0,
              layout.controls.count <= 64, Set(layout.controls.map(\.id)).count == layout.controls.count,
              layout.controls.allSatisfy({ $0.valid && $0.x + $0.width <= layout.width && $0.y + $0.height <= layout.height })
        else { return nil }
        return layout
    }
}

@MainActor
private final class SettingsControlModel: ObservableObject {
    @Published var layout: SettingsControlLayout
    init(_ layout: SettingsControlLayout) { self.layout = layout }
}

@available(macOS 26, *)
private struct SettingsGlassControls: View {
    @ObservedObject var model: SettingsControlModel

    var body: some View {
        GeometryReader { geometry in
            let layout = model.layout
            let xScale = geometry.size.width / layout.width
            let yScale = geometry.size.height / layout.height
            GlassEffectContainer(spacing: 3) {
                ZStack(alignment: .topLeading) {
                    ForEach(layout.controls) { control in
                        symbol(control, tint: layout.tint)
                            .frame(width: control.width * xScale, height: control.height * yScale)
                            .position(x: (control.x + control.width / 2) * xScale, y: (control.y + control.height / 2) * yScale)
                    }
                }
                .frame(width: geometry.size.width, height: geometry.size.height)
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private func symbol(_ control: SettingsControlLayout.Control, tint: Color) -> some View {
        let glass: Glass = control.appearance == "primary" ? .regular.tint(tint.opacity(0.33)) : .regular
        let glyph: Color = control.appearance == "danger" ? Color(nsColor: .systemRed) : .primary
        let feedback = control.disabled ? 0 : control.pressed ? 0.14 : control.hovered == true ? 0.07 : 0
        return Image(systemName: control.symbol)
            .font(.system(size: 14, weight: .medium))
            .foregroundStyle(glyph)
            .opacity(control.disabled ? 0.42 : 1)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Color.primary.opacity(feedback), in: Capsule())
            .glassEffect(glass, in: .capsule)
    }
}

@available(macOS 26, *)
private final class SettingsControlHost: NSHostingView<SettingsGlassControls> {
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
    override func accessibilityIsIgnored() -> Bool { true }
}

@available(macOS 26, *)
@MainActor
private final class SettingsControlController {
    let model: SettingsControlModel
    let view: SettingsControlHost

    init(layout: SettingsControlLayout) {
        model = SettingsControlModel(layout)
        view = SettingsControlHost(rootView: SettingsGlassControls(model: model))
        view.autoresizingMask = [.width, .height]
        view.sizingOptions = []
    }
}

@MainActor
@_cdecl("Ilumin8CreateSettingsControls")
public func createSettingsControls(_ json: UnsafePointer<CChar>) -> UnsafeMutableRawPointer? {
    guard #available(macOS 26, *), let layout = SettingsControlLayout.decode(json) else { return nil }
    return Unmanaged.passRetained(SettingsControlController(layout: layout)).toOpaque()
}

@MainActor
@_cdecl("Ilumin8SettingsControlsView")
public func settingsControlsView(_ pointer: UnsafeMutableRawPointer) -> UnsafeMutableRawPointer? {
    guard #available(macOS 26, *) else { return nil }
    let controller = Unmanaged<SettingsControlController>.fromOpaque(pointer).takeUnretainedValue()
    return Unmanaged.passUnretained(controller.view).toOpaque()
}

@MainActor
@_cdecl("Ilumin8UpdateSettingsControls")
public func updateSettingsControls(_ pointer: UnsafeMutableRawPointer, _ json: UnsafePointer<CChar>) -> Bool {
    guard #available(macOS 26, *), let layout = SettingsControlLayout.decode(json) else { return false }
    Unmanaged<SettingsControlController>.fromOpaque(pointer).takeUnretainedValue().model.layout = layout
    return true
}

@MainActor
@_cdecl("Ilumin8ReleaseSettingsControls")
public func releaseSettingsControls(_ pointer: UnsafeMutableRawPointer) {
    if #available(macOS 26, *) { Unmanaged<SettingsControlController>.fromOpaque(pointer).release() }
}

#else
@_cdecl("Ilumin8CreateSettingsControls")
public func createSettingsControls(_ json: UnsafePointer<CChar>) -> UnsafeMutableRawPointer? { nil }

@_cdecl("Ilumin8SettingsControlsView")
public func settingsControlsView(_ pointer: UnsafeMutableRawPointer) -> UnsafeMutableRawPointer? { nil }

@_cdecl("Ilumin8UpdateSettingsControls")
public func updateSettingsControls(_ pointer: UnsafeMutableRawPointer, _ json: UnsafePointer<CChar>) -> Bool { false }

@_cdecl("Ilumin8ReleaseSettingsControls")
public func releaseSettingsControls(_ pointer: UnsafeMutableRawPointer) {}
#endif
