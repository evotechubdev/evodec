import Combine
import Foundation

@MainActor
final class EVOTVModel: ObservableObject {
    @Published var stage: AppStage = .login
    @Published var profiles: [AccountProfile] = []
    @Published var accountType = "STANDARD"
    @Published var activeProfile: AccountProfile?
    @Published var mediaKind: MediaKind = .live
    @Published var items: [CatalogItem] = []
    @Published var query = ""
    @Published var isBusy = false
    @Published var isLoadingMore = false
    @Published var errorMessage = ""
    @Published var selectedSeries: CatalogItem?
    @Published var seriesDetails: SeriesDetails?
    @Published var playback: PlaybackPresentation?

    private let api = EvoAPI()
    private let grantStore = PlaybackGrantStore()
    private lazy var playbackService = PlaybackService(grantStore: grantStore)
    private var sessionToken = ""
    private var page = 0
    private var hasMore = false

    func login(username: String, password: String) async {
        guard !isBusy else { return }
        isBusy = true
        errorMessage = ""
        defer { isBusy = false }
        do {
            try await api.signIn(login: username, password: password)
            let account = try await api.account()
            profiles = account.profiles
            accountType = account.accountType
            stage = .profiles
        } catch {
            errorMessage = friendly(error)
        }
    }

    func selectProfile(_ profile: AccountProfile, pin: String) async -> Bool {
        guard !isBusy else { return false }
        isBusy = true
        errorMessage = ""
        defer { isBusy = false }
        do {
            let publicKey = try grantStore.publicKeyBase64()
            let selection = try await api.selectProfile(
                profile: profile.id,
                pin: pin,
                playbackPublicKey: publicKey
            )
            grantStore.clearCredentials()
            if !selection.billingRestricted {
                guard let envelope = selection.playbackGrant else {
                    throw APIError("O servidor não enviou a autorização de reprodução.")
                }
                _ = try grantStore.install(grant: envelope, expectedProfile: profile.id)
            }
            sessionToken = selection.sessionToken
            activeProfile = profile
            stage = .catalog
            mediaKind = .live
            isBusy = false
            await loadCatalog(reset: true)
            return true
        } catch {
            errorMessage = friendly(error)
            return false
        }
    }

    func changeSection(_ kind: MediaKind) async {
        guard mediaKind != kind else { return }
        mediaKind = kind
        query = ""
        await loadCatalog(reset: true)
    }

    func search() async {
        await loadCatalog(reset: true)
    }

    func loadCatalog(reset: Bool) async {
        guard let profile = activeProfile, !sessionToken.isEmpty else { return }
        if reset {
            guard !isBusy else { return }
            isBusy = true
        } else {
            guard hasMore, !isLoadingMore, !isBusy else { return }
            isLoadingMore = true
        }
        errorMessage = ""
        defer {
            if reset { isBusy = false } else { isLoadingMore = false }
        }
        do {
            let nextPage = reset ? 1 : page + 1
            let response = try await api.catalog(
                sessionToken: sessionToken,
                profile: profile.id,
                kind: mediaKind,
                page: nextPage,
                query: query
            )
            items = reset ? response.items : items + response.items.filter { candidate in
                !items.contains(where: { $0.kind == candidate.kind && $0.id == candidate.id })
            }
            page = response.page
            hasMore = response.hasMore
        } catch {
            errorMessage = friendly(error)
        }
    }

    func open(_ item: CatalogItem) async {
        if item.kind == .series {
            await openSeries(item)
        } else {
            await play(item)
        }
    }

    func openSeries(_ series: CatalogItem) async {
        guard let profile = activeProfile, !isBusy else { return }
        selectedSeries = series
        seriesDetails = nil
        isBusy = true
        errorMessage = ""
        defer { isBusy = false }
        do {
            seriesDetails = try await api.seriesDetails(
                sessionToken: sessionToken,
                profile: profile.id,
                series: series
            )
        } catch {
            errorMessage = friendly(error)
            selectedSeries = nil
        }
    }

    func play(_ item: CatalogItem) async {
        guard !isBusy else { return }
        isBusy = true
        errorMessage = ""
        defer { isBusy = false }
        do {
            let url = try await playbackService.prepare(item: item)
            playback = PlaybackPresentation(title: item.name, url: url)
        } catch {
            errorMessage = friendly(error)
        }
    }

    func closeSeries() {
        selectedSeries = nil
        seriesDetails = nil
    }

    func returnToProfiles() async {
        guard let profile = activeProfile else { return }
        let token = sessionToken
        activeProfile = nil
        sessionToken = ""
        grantStore.clearCredentials()
        items = []
        playback = nil
        closeSeries()
        stage = .profiles
        await api.releaseProfile(sessionToken: token, profile: profile.id)
    }

    func logout() async {
        if activeProfile != nil { await returnToProfiles() }
        await api.signOut()
        profiles = []
        accountType = "STANDARD"
        stage = .login
        errorMessage = ""
    }

    private func friendly(_ error: Error) -> String {
        if let apiError = error as? APIError { return apiError.message }
        if let bridge = error as? BridgeFailure {
            switch bridge.code {
            case "PROVIDER_CREDENTIALS_EXPIRED": return "A autorização de reprodução expirou. Entre novamente no perfil."
            case "PROVIDER_TIMEOUT": return "O servidor de mídia demorou demais para responder."
            default: return "Não foi possível preparar esta mídia (\(bridge.code))."
            }
        }
        return error.localizedDescription
    }
}
