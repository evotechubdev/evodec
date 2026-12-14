import Foundation

final class PlaybackService {
    private static let allowedExtensions = Set(["mp4", "m4v", "mkv", "avi", "mov", "webm", "ts", "m3u8"])

    private let grantStore: PlaybackGrantStore
    private let resolver = MediaResolver()

    init(grantStore: PlaybackGrantStore) {
        self.grantStore = grantStore
    }

    func prepare(item: CatalogItem) async throws -> URL {
        let credentials = try grantStore.loadCredentials()
        let requestedExtension = validExtension(item.mediaExtension) ?? item.kind.defaultExtension
        let candidates = item.kind == .live || requestedExtension == "mp4"
            ? [requestedExtension] : [requestedExtension, "mp4"]
        var lastStatusCode = 0

        for mediaExtension in candidates {
            guard let source = providerURL(
                credentials: credentials,
                kind: item.kind,
                mediaID: item.id,
                mediaExtension: mediaExtension
            ) else {
                throw BridgeFailure("PROVIDER_SERVER_INVALID")
            }
            let resolved = try await resolve(source)
            lastStatusCode = resolved.statusCode
            if resolved.redirected || (200..<300).contains(resolved.statusCode),
               validTarget(resolved.url) {
                return resolved.url
            }
        }
        throw BridgeFailure("LOCATION_UNAVAILABLE_HTTP_\(lastStatusCode)")
    }

    private func resolve(_ url: URL) async throws -> ResolvedMedia {
        try await withCheckedThrowingContinuation { continuation in
            resolver.resolve(url, userAgent: "") { result in
                continuation.resume(with: result)
            }
        }
    }

    private func providerURL(
        credentials: ProviderCredentials,
        kind: MediaKind,
        mediaID: String,
        mediaExtension: String
    ) -> URL? {
        guard var components = URLComponents(url: credentials.server, resolvingAgainstBaseURL: false) else { return nil }
        let basePath = components.percentEncodedPath.replacingOccurrences(
            of: #"/+$"#,
            with: "",
            options: .regularExpression
        )
        let segments = [kind.providerFolder, credentials.username, credentials.password, "\(mediaID).\(mediaExtension)"]
        components.percentEncodedPath = basePath + "/" + segments.map(percentEncodedPathSegment).joined(separator: "/")
        return components.url
    }

    private func percentEncodedPathSegment(_ value: String) -> String {
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~")
        return value.addingPercentEncoding(withAllowedCharacters: allowed) ?? ""
    }

    private func validExtension(_ value: String) -> String? {
        let normalized = value.lowercased().replacingOccurrences(
            of: #"^\.+"#,
            with: "",
            options: .regularExpression
        )
        return Self.allowedExtensions.contains(normalized) ? normalized : nil
    }

    private func validTarget(_ url: URL) -> Bool {
        ["http", "https"].contains(url.scheme?.lowercased() ?? "")
            && url.host?.isEmpty == false
            && url.user == nil
            && url.password == nil
    }
}
