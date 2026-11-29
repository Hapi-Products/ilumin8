import AppKit
import SwiftUI

private struct SettingsSidebarContent: Decodable {
    struct Destination: Decodable {
        let id: String
        let title: String
        let keywords: [String]
    }

    struct SearchResult: Identifiable {
        let id: String
        let title: String
        let section: String?
        let category: Section
    }

    struct Section: Decodable, Identifiable {
        let id: String
        let title: String
        let symbol: String
        let destinations: [Destination]

        var tileColor: NSColor {
            switch id {
            case "appearance": .systemIndigo
            case "profiles": .systemPurple
            case "bible": .systemOrange
            case "library": .systemBlue
            case "displays": .systemTeal
            case "backgrounds": .systemPink
            case "shortcuts": .systemGray
            case "features": .systemGreen
            case "api": .systemCyan
            case "backup": .systemBrown
            case "updates": .systemMint
            default: .systemGray
            }
        }

        var group: Group {
            switch id {
            case "appearance", "profiles": .general
            case "displays", "backgrounds", "shortcuts": .presentation
            case "bible", "library": .content
            default: .maintenance
            }
        }
    }

    struct Account: Decodable {
        let name: String
        let subtitle: String
        let avatar: Data?
    }

    enum Group: CaseIterable { case general, presentation, content, maintenance }

    let sections: [Section]
    let selected: String
    let searchPlaceholder: String
    let emptyLabel: String?
    let account: Account?
    let accent: String?

    private var accentColor: NSColor {
        guard let accent, accent.count == 7, accent.first == "#",
              let rgb = UInt32(accent.dropFirst(), radix: 16) else { return .controlAccentColor }
        return NSColor(srgbRed: Double(rgb >> 16) / 255, green: Double((rgb >> 8) & 255) / 255,
                       blue: Double(rgb & 255) / 255, alpha: 1)
    }

    var tint: Color { Color(nsColor: accentColor) }

    static func words(_ value: String) -> [Substring] {
        value.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: .current)
            .split(whereSeparator: { !$0.isLetter && !$0.isNumber })
    }

    func matches(_ words: [Substring]) -> [SearchResult] {
        func matching(_ values: [String]) -> Bool {
            let candidates = values.flatMap(Self.words)
            return words.allSatisfy { word in candidates.contains { $0.hasPrefix(word) } }
        }
        return sections.flatMap { section -> [SearchResult] in
            var matches = section.destinations.filter { matching([$0.title] + $0.keywords) }.map {
                SearchResult(id: section.id + ":" + $0.id, title: $0.title, section: section.title, category: section)
            }
            if matching([section.title]) {
                matches.append(SearchResult(id: section.id, title: section.title, section: nil, category: section))
            }
            return matches
        }
    }

    static func decode(_ json: UnsafePointer<CChar>) -> Self? {
        let bytes = Data(String(cString: json).utf8)
        guard let value = try? JSONDecoder().decode(Self.self, from: bytes),
              value.sections.count <= 32,
              Set(value.sections.map(\.id)).count == value.sections.count,
              value.sections.contains(where: { $0.id == value.selected }),
              value.sections.allSatisfy({ !$0.id.isEmpty && $0.id.utf8.count <= 64 && !$0.id.utf8.contains(0) })
        else { return nil }
        return value
    }
}

@MainActor
private final class SettingsSidebarModel: ObservableObject {
    @Published private(set) var content: SettingsSidebarContent
    @Published var query = ""
    @Published var selected: String? {
        didSet {
            if let selected, selected != oldValue, selected != content.selected {
                choose(selected)
            }
        }
    }
    private let choose: (String) -> Void

    init(content: SettingsSidebarContent, choose: @escaping (String) -> Void) {
        self.content = content
        self.selected = content.selected
        self.choose = choose
    }

    func update(_ content: SettingsSidebarContent) {
        if self.content.selected != content.selected {
            query = ""
        }
        self.content = content
        selected = content.selected
    }

    @discardableResult
    func select(_ id: String) -> Bool {
        if id.contains(":") {
            guard content.matches([]).contains(where: { $0.id == id }) else { return false }
            query = ""
            choose(id)
            return true
        }
        guard content.sections.contains(where: { $0.id == id }) else { return false }
        selected = id
        return true
    }

    func selectSearchResult() {
        let words = SettingsSidebarContent.words(query)
        if !words.isEmpty, let first = content.matches(words).first {
            openSearchResult(first)
        }
    }

    func openSearchResult(_ result: SettingsSidebarContent.SearchResult) {
        query = ""
        choose(result.id)
    }
}

private struct SettingsSidebar: View {
    @ObservedObject var model: SettingsSidebarModel

    var body: some View {
        let words = SettingsSidebarContent.words(model.query)
        let results = words.isEmpty ? [] : model.content.matches(words)
        VStack(spacing: 0) {
            SettingsSearchField(text: $model.query, prompt: model.content.searchPlaceholder) {
                model.selectSearchResult()
            }
            .padding(.horizontal, 14)
            .padding(.top, 10)
            .padding(.bottom, 8)

            if let account = model.content.account, words.isEmpty {
                accountRow(account)
            }

            if !words.isEmpty && results.isEmpty {
                Text(model.content.emptyLabel ?? "No matching settings")
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .padding()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if !words.isEmpty {
                searchResults(results)
            } else {
                if #available(macOS 13, *) {
                    sidebarList(model.content.sections).scrollContentBackground(.hidden)
                } else {
                    sidebarList(model.content.sections)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func searchResults(_ results: [SettingsSidebarContent.SearchResult]) -> some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 3) {
                ForEach(results) { result in
                    Button { model.openSearchResult(result) } label: {
                        HStack(spacing: 8) {
                            categoryTile(result.category)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(result.title).font(.body.weight(.medium))
                                if let section = result.section {
                                    Text(section).font(.caption).foregroundStyle(.secondary)
                                }
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 5)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 14)
        }
    }

    private func accountRow(_ account: SettingsSidebarContent.Account) -> some View {
        Button {
            model.select("api")
        } label: {
            HStack(spacing: 10) {
                Group {
                    if let data = account.avatar, let photo = NSImage(data: data) {
                        Image(nsImage: photo).resizable().scaledToFill()
                    } else {
                        Circle().fill(model.content.tint.opacity(0.16))
                            .overlay {
                                Text(String(account.name.prefix(1)).uppercased())
                                    .font(.system(size: 17, weight: .semibold)).foregroundStyle(.primary)
                            }
                    }
                }
                .frame(width: 36, height: 36)
                .clipShape(Circle())
                .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(account.name).font(.system(size: 14, weight: .semibold)).lineLimit(1)
                    Text(account.subtitle).font(.system(size: 11)).foregroundStyle(.secondary).lineLimit(1)
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 6)
            .padding(.vertical, 5)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("stati-account")
        .padding(.horizontal, 12)
        .padding(.bottom, 4)
    }

    private func sidebarList(_ sections: [SettingsSidebarContent.Section]) -> some View {
        List(selection: $model.selected) {
            ForEach(SettingsSidebarContent.Group.allCases, id: \.self) { group in
                let rows = sections.filter { $0.group == group }
                if !rows.isEmpty {
                    Section {
                        ForEach(rows) { section in
                            let selected = section.id == model.selected
                            Label {
                                Text(section.title)
                                    .fontWeight(selected ? .semibold : nil)
                                    .lineLimit(1)
                            } icon: {
                                categoryTile(section, selected: selected)
                            }
                            .tag(section.id)
                        }
                    }
                }
            }
        }
        .listStyle(.sidebar)
    }

    private func categoryTile(_ section: SettingsSidebarContent.Section, selected: Bool = false) -> some View {
        let color = section.tileColor
        let ink = NSColor(name: nil) { appearance in
            var foreground = NSColor.white
            appearance.performAsCurrentDrawingAppearance {
                guard let rgb = color.usingColorSpace(.sRGB) else { return }
                func linear(_ value: Double) -> Double {
                    value <= 0.04045 ? value / 12.92 : pow((value + 0.055) / 1.055, 2.4)
                }
                let luminance = 0.2126 * linear(rgb.redComponent) + 0.7152 * linear(rgb.greenComponent) + 0.0722 * linear(rgb.blueComponent)
                foreground = luminance > 0.179 ? .black : .white
            }
            return foreground
        }
        return Image(systemName: section.symbol)
            .font(.system(size: 12, weight: .semibold))
            .symbolRenderingMode(.monochrome)
            .foregroundStyle(Color(nsColor: ink))
            .frame(width: 24, height: 24)
            .background(Color(nsColor: color), in: RoundedRectangle(cornerRadius: 6))
            .overlay {
                if selected {
                    RoundedRectangle(cornerRadius: 7).strokeBorder(model.content.tint, lineWidth: 1.5).padding(-2)
                }
            }
            .accessibilityHidden(true)
    }
}

@MainActor
private final class SettingsSidebarController {
    let model: SettingsSidebarModel
    let view: NSVisualEffectView

    init(content: SettingsSidebarContent, choose: @escaping (String) -> Void) {
        let model = SettingsSidebarModel(content: content, choose: choose)
        self.model = model
        let view = NSVisualEffectView()
        self.view = view
        view.material = .sidebar
        view.blendingMode = .behindWindow
        view.state = .followsWindowActiveState
        view.autoresizingMask = [.height, .maxXMargin]

        let sidebar = NSHostingView(rootView: SettingsSidebar(model: model))
        sidebar.frame = view.bounds
        sidebar.autoresizingMask = [.width, .height]
        view.addSubview(sidebar)
    }
}

public typealias SettingsSidebarCallback = @convention(c) (UnsafeMutableRawPointer, UnsafePointer<CChar>) -> Void

@MainActor
@_cdecl("Ilumin8CreateSettingsSidebar")
public func createSettingsSidebar(
    _ json: UnsafePointer<CChar>,
    _ context: UnsafeMutableRawPointer,
    _ callback: SettingsSidebarCallback
) -> UnsafeMutableRawPointer? {
    guard let content = SettingsSidebarContent.decode(json) else { return nil }
    let owner = Unmanaged<NSObject>.fromOpaque(context).takeUnretainedValue()
    let controller = SettingsSidebarController(content: content) { id in
        id.withCString { callback(Unmanaged.passUnretained(owner).toOpaque(), $0) }
    }
    return Unmanaged.passRetained(controller).toOpaque()
}

@MainActor
@_cdecl("Ilumin8SettingsSidebarView")
public func settingsSidebarView(_ pointer: UnsafeMutableRawPointer) -> UnsafeMutableRawPointer {
    let controller = Unmanaged<SettingsSidebarController>.fromOpaque(pointer).takeUnretainedValue()
    return Unmanaged.passUnretained(controller.view).toOpaque()
}

@MainActor
@_cdecl("Ilumin8UpdateSettingsSidebar")
public func updateSettingsSidebar(_ pointer: UnsafeMutableRawPointer, _ json: UnsafePointer<CChar>) -> Bool {
    guard let content = SettingsSidebarContent.decode(json) else { return false }
    Unmanaged<SettingsSidebarController>.fromOpaque(pointer).takeUnretainedValue().model.update(content)
    return true
}

@MainActor
@_cdecl("Ilumin8SelectSettingsSidebar")
public func selectSettingsSidebar(_ pointer: UnsafeMutableRawPointer, _ id: UnsafePointer<CChar>) -> Bool {
    Unmanaged<SettingsSidebarController>.fromOpaque(pointer).takeUnretainedValue().model.select(String(cString: id))
}

@MainActor
@_cdecl("Ilumin8ReleaseSettingsSidebar")
public func releaseSettingsSidebar(_ pointer: UnsafeMutableRawPointer) {
    Unmanaged<SettingsSidebarController>.fromOpaque(pointer).release()
}
