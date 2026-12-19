import Foundation

actor EvoAPI {
    static let backendURL = URL(string: "https://multimideas-evo-backend.onrender.com")!
    static let appVersion = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0.0"
    static let appVersionCode = Bundle.main.object(forInfoDictionaryKey: "EVOAppVersionCode") as? String ?? ""

    private static let firebaseAPIKey = "AIzaSyDbSMFXN6pmkqfhtBm3no2bXoAbyT_FoAo"
    private static let loginDomain = "evotv.com.br"
    private static let deviceIdKey = "evotv.device-id"

    private static func deviceId() -> String {
        if let saved = UserDefaults.standard.string(forKey: deviceIdKey), UUID(uuidString: saved) != nil { return saved }
        let generated = UUID().uuidString.lowercased()
        UserDefaults.standard.set(generated, forKey: deviceIdKey)
        return generated
    }

    private struct AuthState {
        var login: String
        var idToken: String
        var refreshToken: String
        var expiresAt: Date
    }

    private var auth: AuthState?

    func signIn(login rawLogin: String, password: String) async throws {
        let login = rawLogin.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard login.range(of: #"^[a-z0-9._-]{1,64}$"#, options: .regularExpression) != nil,
              !password.isEmpty else {
            throw APIError("Informe um login e uma senha válidos.")
        }
        let url = URL(string: "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=\(Self.firebaseAPIKey)")!
        let data = try await request(
            url: url,
            method: "POST",
            body: [
                "email": "\(login)@\(Self.loginDomain)",
                "password": password,
                "returnSecureToken": true,
            ],
            authenticated: false
        )
        guard let idToken = string(data["idToken"]),
              let refreshToken = string(data["refreshToken"]) else {
            throw APIError("O Firebase não retornou a sessão de acesso.")
        }
        let lifetime = max(double(data["expiresIn"]) ?? 3_600, 60)
        auth = AuthState(
            login: login,
            idToken: idToken,
            refreshToken: refreshToken,
            expiresAt: Date().addingTimeInterval(lifetime - 60)
        )
    }

    func account() async throws -> AccountData {
        let data = try await backend(path: "/api/account")
        let screens = min(max(integer(data["screens"]) ?? 1, 1), 20)
        let names = stringArray(data["profileNames"])
        let avatars = stringArray(data["profileAvatars"])
        let profiles = (1...screens).map { profile in
            let name = names.indices.contains(profile - 1) && !names[profile - 1].isEmpty
                ? names[profile - 1] : "Perfil \(profile)"
            let avatar = avatars.indices.contains(profile - 1) ? safeHTTPSURL(avatars[profile - 1]) : nil
            return AccountProfile(id: profile, name: name, avatarURL: avatar)
        }
        return AccountData(
            accountType: string(data["accountType"])?.uppercased() ?? "STANDARD",
            profiles: profiles
        )
    }

    func selectProfile(profile: Int, pin: String, playbackPublicKey: String) async throws -> ProfileSelection {
        let data = try await backend(
            path: "/api/profile",
            method: "POST",
            body: [
                "profile": profile,
                "force": true,
                "pin": pin,
                "deviceId": Self.deviceId(),
                "playbackPublicKey": playbackPublicKey,
            ]
        )
        guard let sessionToken = string(data["sessionToken"]) else {
            throw APIError("O backend não retornou a sessão do perfil.")
        }
        return ProfileSelection(
            sessionToken: sessionToken,
            playbackGrant: data["playbackGrant"] as? [String: Any],
            billingRestricted: bool(data["billingRestricted"]) ?? false
        )
    }

    func catalog(
        sessionToken: String,
        profile: Int,
        kind: MediaKind,
        page: Int,
        query: String
    ) async throws -> CatalogPage {
        let data = try await backend(
            path: "/api/catalog",
            method: "POST",
            body: [
                "section": kind.catalogSection,
                "category": "all",
                "page": page,
                "limit": 30,
                "query": String(query.prefix(100)),
                "adult": false,
                "sort": "",
            ],
            sessionToken: sessionToken,
            profile: profile
        )
        let items = (data["items"] as? [[String: Any]] ?? []).compactMap { catalogItem($0, kind: kind) }
        return CatalogPage(
            items: items,
            page: integer(data["page"]) ?? page,
            total: integer(data["total"]) ?? items.count,
            hasMore: bool(data["hasMore"]) ?? false
        )
    }

    func seriesDetails(
        sessionToken: String,
        profile: Int,
        series: CatalogItem
    ) async throws -> SeriesDetails {
        let data = try await backend(
            path: "/api/tv",
            method: "POST",
            body: [
                "action": "get_series_info",
                "extra": ["series_id": series.id],
                "adult": false,
            ],
            sessionToken: sessionToken,
            profile: profile
        )
        let info = data["info"] as? [String: Any] ?? [:]
        let rawEpisodes = data["episodes"] as? [String: Any] ?? [:]
        var episodes: [String: [CatalogItem]] = [:]
        for (season, rawItems) in rawEpisodes {
            guard let values = rawItems as? [[String: Any]] else { continue }
            episodes[season] = values.enumerated().compactMap { index, value in
                let details = value["info"] as? [String: Any] ?? [:]
                guard let id = string(value["id"]), !id.isEmpty else { return nil }
                let number = integer(value["episode_num"])
                    ?? integer(details["episode_num"]) ?? index + 1
                return CatalogItem(
                    id: id,
                    name: string(value["title"]) ?? string(details["name"]) ?? "Episódio \(number)",
                    categoryID: series.id,
                    mediaExtension: cleanExtension(string(value["container_extension"]), fallback: "mp4"),
                    imageURL: safeHTTPSURL(string(details["movie_image"]) ?? string(details["cover"])),
                    kind: .series,
                    synopsis: string(details["plot"]) ?? string(details["description"]) ?? "",
                    season: season,
                    episodeNumber: number
                )
            }
        }
        return SeriesDetails(
            name: string(info["name"]) ?? series.name,
            synopsis: string(info["plot"]) ?? string(info["description"]) ?? series.synopsis,
            coverURL: safeHTTPSURL(string(info["cover"]) ?? string(info["movie_image"])) ?? series.imageURL,
            episodes: episodes
        )
    }

    func releaseProfile(sessionToken: String, profile: Int) async {
        _ = try? await backend(
            path: "/api/session",
            method: "DELETE",
            sessionToken: sessionToken,
            profile: profile
        )
    }

    func signOut() {
        auth = nil
    }

    private func backend(
        path: String,
        method: String = "GET",
        body: [String: Any]? = nil,
        sessionToken: String? = nil,
        profile: Int? = nil
    ) async throws -> [String: Any] {
        let token = try await currentToken()
        guard let url = URL(string: path, relativeTo: Self.backendURL) else {
            throw APIError("Endereço do backend inválido.")
        }
        var headers = [
            "Authorization": "Bearer \(token)",
            "x-evo-platform": "ios",
            "x-evo-version": Self.appVersion,
            "x-evo-version-code": Self.appVersionCode,
        ]
        if let sessionToken { headers["x-evo-session"] = sessionToken }
        if let profile { headers["x-evo-profile"] = String(profile) }
        return try await request(url: url, method: method, body: body, headers: headers, authenticated: true)
    }

    private func currentToken() async throws -> String {
        guard var current = auth else { throw APIError("Faça login novamente.") }
        if Date() < current.expiresAt { return current.idToken }

        let url = URL(string: "https://securetoken.googleapis.com/v1/token?key=\(Self.firebaseAPIKey)")!
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = 30
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        let encoded = current.refreshToken.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
        request.httpBody = "grant_type=refresh_token&refresh_token=\(encoded)".data(using: .utf8)
        let data = try await responseJSON(for: request)
        guard let idToken = string(data["id_token"]),
              let refreshToken = string(data["refresh_token"]) else {
            throw APIError("Não foi possível renovar a sessão.")
        }
        let lifetime = max(double(data["expires_in"]) ?? 3_600, 60)
        current.idToken = idToken
        current.refreshToken = refreshToken
        current.expiresAt = Date().addingTimeInterval(lifetime - 60)
        auth = current
        return idToken
    }

    private func request(
        url: URL,
        method: String,
        body: [String: Any]? = nil,
        headers: [String: String] = [:],
        authenticated: Bool
    ) async throws -> [String: Any] {
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if body != nil { request.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        headers.forEach { request.setValue($0.value, forHTTPHeaderField: $0.key) }
        if let body { request.httpBody = try JSONSerialization.data(withJSONObject: body) }
        return try await responseJSON(for: request)
    }

    private func responseJSON(for request: URLRequest) async throws -> [String: Any] {
        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard let http = response as? HTTPURLResponse else {
                throw APIError("O servidor retornou uma resposta inválida.")
            }
            let object = data.isEmpty ? [:] : (try JSONSerialization.jsonObject(with: data) as? [String: Any] ?? [:])
            guard (200..<300).contains(http.statusCode) else {
                let nested = object["error"] as? [String: Any]
                let providerCode = string(nested?["message"]) ?? ""
                let rawCode = string(object["code"]) ?? string(nested?["code"]) ?? providerCode
                let rawMessage = string(object["error"]) ?? string(object["message"])
                    ?? string(nested?["message"]) ?? "Falha no servidor (\(http.statusCode))."
                let loginCodes = ["INVALID_LOGIN_CREDENTIALS", "EMAIL_NOT_FOUND", "INVALID_PASSWORD"]
                let friendly = loginCodes.contains(rawCode) || loginCodes.contains(providerCode)
                    ? "Login ou senha inválidos." : rawMessage
                throw APIError(friendly, code: rawCode)
            }
            return object
        } catch let error as APIError {
            throw error
        } catch is CancellationError {
            throw APIError("A operação foi cancelada.")
        } catch {
            throw APIError("Não foi possível acessar o servidor. Verifique sua conexão.")
        }
    }

    private func catalogItem(_ data: [String: Any], kind: MediaKind) -> CatalogItem? {
        let id = kind == .series ? string(data["series_id"]) : string(data["stream_id"])
        guard let id, id.range(of: #"^\d{1,20}$"#, options: .regularExpression) != nil else { return nil }
        let image = kind == .series
            ? string(data["cover"]) ?? string(data["cover_big"])
            : string(data["stream_icon"]) ?? string(data["movie_image"])
        return CatalogItem(
            id: id,
            name: string(data["name"]) ?? string(data["title"]) ?? "Sem título",
            categoryID: string(data["category_id"]) ?? "",
            mediaExtension: cleanExtension(string(data["container_extension"]), fallback: kind.defaultExtension),
            imageURL: safeHTTPSURL(image),
            kind: kind,
            synopsis: string(data["plot"]) ?? string(data["description"]) ?? "",
            season: "",
            episodeNumber: 0
        )
    }
}

private func string(_ value: Any?) -> String? {
    guard let value, !(value is NSNull) else { return nil }
    if let text = value as? String { return text.trimmingCharacters(in: .whitespacesAndNewlines) }
    if let number = value as? NSNumber { return number.stringValue }
    return nil
}

private func integer(_ value: Any?) -> Int? {
    if let number = value as? NSNumber { return number.intValue }
    if let text = string(value) { return Int(text) }
    return nil
}

private func double(_ value: Any?) -> Double? {
    if let number = value as? NSNumber { return number.doubleValue }
    if let text = string(value) { return Double(text) }
    return nil
}

private func bool(_ value: Any?) -> Bool? {
    if let number = value as? NSNumber { return number.boolValue }
    if let text = string(value) { return ["true", "1"].contains(text.lowercased()) }
    return nil
}

private func stringArray(_ value: Any?) -> [String] {
    (value as? [Any] ?? []).compactMap { string($0) }
}

private func safeHTTPSURL(_ value: String?) -> URL? {
    guard let value, let url = URL(string: value), url.scheme?.lowercased() == "https" else { return nil }
    return url
}

private func cleanExtension(_ value: String?, fallback: String) -> String {
    let cleaned = (value ?? "").lowercased().filter { $0.isLetter || $0.isNumber }
    return (2...8).contains(cleaned.count) ? cleaned : fallback
}
