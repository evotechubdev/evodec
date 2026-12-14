import Foundation

enum AppStage {
    case login
    case profiles
    case catalog
}

struct AccountProfile: Identifiable, Hashable {
    let id: Int
    let name: String
    let avatarURL: URL?
}

struct AccountData {
    let accountType: String
    let profiles: [AccountProfile]
}

struct ProfileSelection {
    let sessionToken: String
    let playbackGrant: [String: Any]?
    let billingRestricted: Bool
}

enum MediaKind: String, CaseIterable, Identifiable {
    case live
    case movie
    case series

    var id: String { rawValue }

    var title: String {
        switch self {
        case .live: return "Canais"
        case .movie: return "Filmes"
        case .series: return "Séries"
        }
    }

    var systemImage: String {
        switch self {
        case .live: return "tv"
        case .movie: return "film"
        case .series: return "play.rectangle.on.rectangle"
        }
    }

    var catalogSection: String {
        switch self {
        case .live: return "channels"
        case .movie: return "movies"
        case .series: return "series"
        }
    }

    var providerFolder: String { rawValue }
    var defaultExtension: String { self == .live ? "ts" : "mp4" }
}

struct CatalogItem: Identifiable, Hashable {
    let id: String
    let name: String
    let categoryID: String
    let mediaExtension: String
    let imageURL: URL?
    let kind: MediaKind
    let synopsis: String
    let season: String
    let episodeNumber: Int
}

struct CatalogPage {
    let items: [CatalogItem]
    let page: Int
    let total: Int
    let hasMore: Bool
}

struct SeriesDetails {
    let name: String
    let synopsis: String
    let coverURL: URL?
    let episodes: [String: [CatalogItem]]

    var seasons: [String] {
        episodes.keys.sorted {
            (Int($0) ?? Int.max, $0) < (Int($1) ?? Int.max, $1)
        }
    }
}

struct PlaybackPresentation: Identifiable {
    let id = UUID()
    let title: String
    let url: URL
}

struct APIError: LocalizedError {
    let message: String
    let code: String

    init(_ message: String, code: String = "") {
        self.message = message
        self.code = code
    }

    var errorDescription: String? { message }
}
