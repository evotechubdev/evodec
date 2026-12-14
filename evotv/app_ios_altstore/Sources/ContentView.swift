import SwiftUI

private enum EVOTVTheme {
    static let background = Color(red: 0.025, green: 0.03, blue: 0.05)
    static let panel = Color.white.opacity(0.075)
    static let border = Color.white.opacity(0.13)
    static let accent = Color(red: 0.21, green: 0.75, blue: 1.0)
    static let secondary = Color(red: 0.51, green: 0.35, blue: 1.0)
}

struct ContentView: View {
    @EnvironmentObject private var model: EVOTVModel

    var body: some View {
        ZStack {
            EVOTVTheme.background.ignoresSafeArea()
            RadialGradient(
                colors: [EVOTVTheme.secondary.opacity(0.24), .clear],
                center: .topLeading,
                startRadius: 20,
                endRadius: 520
            ).ignoresSafeArea()

            switch model.stage {
            case .login: LoginView()
            case .profiles: ProfilesView()
            case .catalog: CatalogView()
            }

            if model.isBusy {
                Color.black.opacity(0.38).ignoresSafeArea()
                ProgressView()
                    .controlSize(.large)
                    .tint(.white)
                    .padding(28)
                    .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 22))
            }
        }
        .overlay(alignment: .top) {
            if !model.errorMessage.isEmpty {
                ErrorBanner(message: model.errorMessage) {
                    model.errorMessage = ""
                }
                .padding(.horizontal, 16)
                .padding(.top, 8)
                .transition(.move(edge: .top).combined(with: .opacity))
            }
        }
        .animation(.easeInOut(duration: 0.2), value: model.errorMessage)
    }
}

private struct LoginView: View {
    @EnvironmentObject private var model: EVOTVModel
    @State private var username = ""
    @State private var password = ""

    var body: some View {
        ScrollView {
            VStack(spacing: 24) {
                Spacer(minLength: 55)
                BrandHeader(subtitle: "BEM-VINDO")

                VStack(spacing: 18) {
                    Text("Entrar no EVOTV")
                        .font(.title2.bold())
                    Text("Use a mesma conta da aplicação principal.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)

                    EVOTVTextField(title: "Login", systemImage: "person", text: $username)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .textContentType(.username)
                    EVOTVSecureField(title: "Senha", systemImage: "lock", text: $password)
                        .textContentType(.password)

                    Button {
                        Task { await model.login(username: username, password: password) }
                    } label: {
                        Label("ENTRAR", systemImage: "arrow.right")
                            .font(.headline)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 15)
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(.white)
                    .background(
                        LinearGradient(
                            colors: [EVOTVTheme.accent, EVOTVTheme.secondary],
                            startPoint: .leading,
                            endPoint: .trailing
                        ),
                        in: RoundedRectangle(cornerRadius: 14)
                    )
                    .disabled(model.isBusy || username.isEmpty || password.isEmpty)
                    .opacity(username.isEmpty || password.isEmpty ? 0.55 : 1)
                }
                .padding(24)
                .background(EVOTVTheme.panel, in: RoundedRectangle(cornerRadius: 24))
                .overlay(RoundedRectangle(cornerRadius: 24).stroke(EVOTVTheme.border))
                .frame(maxWidth: 460)

                Text("Aplicativo iOS nativo • Versão \(EvoAPI.appVersion)")
                    .font(.caption)
                    .foregroundStyle(.tertiary)
                Spacer(minLength: 40)
            }
            .padding(.horizontal, 20)
        }
    }
}

private struct ProfilesView: View {
    @EnvironmentObject private var model: EVOTVModel
    @State private var pendingProfile: AccountProfile?

    private let columns = [GridItem(.adaptive(minimum: 132), spacing: 18)]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 24) {
                    BrandHeader(subtitle: "SELEÇÃO DE PERFIL")
                    Text("Quem está assistindo?")
                        .font(.largeTitle.bold())
                    Text(model.accountType)
                        .font(.caption.bold())
                        .foregroundStyle(EVOTVTheme.accent)

                    LazyVGrid(columns: columns, spacing: 20) {
                        ForEach(model.profiles) { profile in
                            Button { pendingProfile = profile } label: {
                                VStack(spacing: 12) {
                                    ProfileAvatar(profile: profile)
                                    Text(profile.name)
                                        .font(.headline)
                                        .foregroundStyle(.white)
                                        .lineLimit(1)
                                }
                                .frame(maxWidth: .infinity)
                                .padding(16)
                                .background(EVOTVTheme.panel, in: RoundedRectangle(cornerRadius: 20))
                                .overlay(RoundedRectangle(cornerRadius: 20).stroke(EVOTVTheme.border))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .frame(maxWidth: 680)
                }
                .padding(22)
            }
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button("Sair") { Task { await model.logout() } }
                }
            }
        }
        .sheet(item: $pendingProfile) { profile in
            ProfilePINView(profile: profile, isPresented: Binding(
                get: { pendingProfile != nil },
                set: { if !$0 { pendingProfile = nil } }
            ))
            .presentationDetents([.height(330)])
            .presentationDragIndicator(.visible)
        }
    }
}

private struct ProfilePINView: View {
    @EnvironmentObject private var model: EVOTVModel
    let profile: AccountProfile
    @Binding var isPresented: Bool
    @State private var pin = ""

    var body: some View {
        VStack(spacing: 18) {
            ProfileAvatar(profile: profile, size: 70)
            Text(profile.name).font(.title2.bold())
            Text("Digite o PIN se este perfil possuir um. Caso contrário, deixe em branco.")
                .font(.footnote)
                .multilineTextAlignment(.center)
                .foregroundStyle(.secondary)
            if !model.errorMessage.isEmpty {
                Text(model.errorMessage)
                    .font(.caption)
                    .foregroundStyle(.red)
                    .multilineTextAlignment(.center)
            }
            SecureField("PIN do perfil", text: $pin)
                .keyboardType(.numberPad)
                .textContentType(.oneTimeCode)
                .padding(14)
                .background(Color.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 12))
            Button("ABRIR PERFIL") {
                Task {
                    if await model.selectProfile(profile, pin: pin) { isPresented = false }
                }
            }
            .font(.headline)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 14)
            .background(EVOTVTheme.accent, in: RoundedRectangle(cornerRadius: 12))
            .foregroundStyle(.black)
        }
        .padding(24)
    }
}

private struct CatalogView: View {
    @EnvironmentObject private var model: EVOTVModel
    private let columns = [GridItem(.adaptive(minimum: 145), spacing: 14)]

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVStack(spacing: 18) {
                    sectionPicker
                    searchField

                    if model.items.isEmpty && !model.isBusy {
                        VStack(spacing: 12) {
                            Image(systemName: model.mediaKind.systemImage)
                                .font(.system(size: 42))
                                .foregroundStyle(.secondary)
                            Text("Nenhum conteúdo encontrado").font(.headline)
                            Text("Tente outra busca ou seção.")
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.top, 60)
                    } else {
                        LazyVGrid(columns: columns, spacing: 18) {
                            ForEach(model.items) { item in
                                CatalogCard(item: item) {
                                    Task { await model.open(item) }
                                }
                                .onAppear {
                                    if item.id == model.items.last?.id {
                                        Task { await model.loadCatalog(reset: false) }
                                    }
                                }
                            }
                        }
                    }

                    if model.isLoadingMore {
                        ProgressView().padding(24)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 32)
            }
            .navigationTitle(model.mediaKind.title)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Image("logo_evotv").resizable().scaledToFit().frame(width: 88, height: 32)
                }
                ToolbarItemGroup(placement: .navigationBarTrailing) {
                    Button {
                        Task { await model.returnToProfiles() }
                    } label: {
                        Label(model.activeProfile?.name ?? "Perfil", systemImage: "person.crop.circle")
                    }
                    Button {
                        Task { await model.logout() }
                    } label: {
                        Image(systemName: "rectangle.portrait.and.arrow.right")
                    }
                }
            }
        }
        .sheet(item: $model.selectedSeries, onDismiss: model.closeSeries) { series in
            SeriesDetailView(series: series)
        }
        .fullScreenCover(item: $model.playback) { presentation in
            NativePlayerScreen(presentation: presentation)
        }
    }

    private var sectionPicker: some View {
        HStack(spacing: 9) {
            ForEach(MediaKind.allCases) { kind in
                Button {
                    Task { await model.changeSection(kind) }
                } label: {
                    Label(kind.title, systemImage: kind.systemImage)
                        .font(.subheadline.bold())
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 11)
                        .foregroundStyle(model.mediaKind == kind ? Color.black : Color.white)
                        .background(
                            model.mediaKind == kind ? EVOTVTheme.accent : EVOTVTheme.panel,
                            in: RoundedRectangle(cornerRadius: 12)
                        )
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.top, 8)
    }

    private var searchField: some View {
        HStack(spacing: 10) {
            Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
            TextField("Pesquisar em \(model.mediaKind.title.lowercased())", text: $model.query)
                .textInputAutocapitalization(.never)
                .submitLabel(.search)
                .onSubmit { Task { await model.search() } }
            if !model.query.isEmpty {
                Button { model.query = ""; Task { await model.search() } } label: {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary)
                }
            }
        }
        .padding(13)
        .background(EVOTVTheme.panel, in: RoundedRectangle(cornerRadius: 13))
        .overlay(RoundedRectangle(cornerRadius: 13).stroke(EVOTVTheme.border))
    }
}

private struct CatalogCard: View {
    let item: CatalogItem
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 9) {
                AsyncImage(url: item.imageURL) { phase in
                    switch phase {
                    case .success(let image): image.resizable().scaledToFill()
                    default:
                        ZStack {
                            LinearGradient(
                                colors: [EVOTVTheme.secondary.opacity(0.55), EVOTVTheme.accent.opacity(0.25)],
                                startPoint: .topLeading,
                                endPoint: .bottomTrailing
                            )
                            Image(systemName: item.kind.systemImage)
                                .font(.system(size: 34))
                                .foregroundStyle(.white.opacity(0.8))
                        }
                    }
                }
                .frame(maxWidth: .infinity)
                .aspectRatio(item.kind == .live ? 16 / 10 : 2 / 3, contentMode: .fit)
                .clipShape(RoundedRectangle(cornerRadius: 14))
                .clipped()

                Text(item.name)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.white)
                    .lineLimit(2)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(9)
            .background(EVOTVTheme.panel, in: RoundedRectangle(cornerRadius: 18))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(EVOTVTheme.border))
        }
        .buttonStyle(.plain)
    }
}

private struct SeriesDetailView: View {
    @EnvironmentObject private var model: EVOTVModel
    @Environment(\.dismiss) private var dismiss
    let series: CatalogItem

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    HStack(alignment: .top, spacing: 16) {
                        AsyncImage(url: model.seriesDetails?.coverURL ?? series.imageURL) { phase in
                            if case .success(let image) = phase {
                                image.resizable().scaledToFill()
                            } else {
                                Color.white.opacity(0.08).overlay(Image(systemName: "film.stack"))
                            }
                        }
                        .frame(width: 112, height: 168)
                        .clipShape(RoundedRectangle(cornerRadius: 14))
                        VStack(alignment: .leading, spacing: 9) {
                            Text(model.seriesDetails?.name ?? series.name).font(.title2.bold())
                            Text(model.seriesDetails?.synopsis ?? series.synopsis)
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                    }

                    if let details = model.seriesDetails {
                        ForEach(details.seasons, id: \.self) { season in
                            VStack(alignment: .leading, spacing: 10) {
                                Text("Temporada \(season)").font(.headline)
                                ForEach(details.episodes[season] ?? []) { episode in
                                    Button {
                                        model.closeSeries()
                                        Task { await model.play(episode) }
                                    } label: {
                                        HStack(spacing: 12) {
                                            Image(systemName: "play.circle.fill")
                                                .font(.title2)
                                                .foregroundStyle(EVOTVTheme.accent)
                                            VStack(alignment: .leading, spacing: 3) {
                                                Text("Episódio \(episode.episodeNumber)").font(.caption).foregroundStyle(.secondary)
                                                Text(episode.name).font(.subheadline.bold()).foregroundStyle(.white).lineLimit(2)
                                            }
                                            Spacer()
                                        }
                                        .padding(13)
                                        .background(EVOTVTheme.panel, in: RoundedRectangle(cornerRadius: 13))
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }
                    } else {
                        ProgressView("Carregando episódios…").frame(maxWidth: .infinity).padding(40)
                    }
                }
                .padding(18)
            }
            .navigationTitle("Detalhes")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button("Fechar") { dismiss() }
                }
            }
        }
    }
}

private struct BrandHeader: View {
    let subtitle: String

    var body: some View {
        VStack(spacing: 10) {
            Image("logo_evotv")
                .resizable()
                .scaledToFit()
                .frame(width: 190, height: 74)
            Text(subtitle)
                .font(.caption.bold())
                .tracking(3)
                .foregroundStyle(EVOTVTheme.accent)
        }
    }
}

private struct ProfileAvatar: View {
    let profile: AccountProfile
    var size: CGFloat = 92

    var body: some View {
        AsyncImage(url: profile.avatarURL) { phase in
            if case .success(let image) = phase {
                image.resizable().scaledToFill()
            } else {
                Circle()
                    .fill(LinearGradient(
                        colors: [EVOTVTheme.accent, EVOTVTheme.secondary],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    ))
                    .overlay(Text(String(profile.name.prefix(1)).uppercased()).font(.largeTitle.bold()))
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .overlay(Circle().stroke(Color.white.opacity(0.3), lineWidth: 2))
    }
}

private struct EVOTVTextField: View {
    let title: String
    let systemImage: String
    @Binding var text: String

    var body: some View {
        HStack {
            Image(systemName: systemImage).foregroundStyle(.secondary)
            TextField(title, text: $text)
        }
        .padding(14)
        .background(Color.black.opacity(0.22), in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(EVOTVTheme.border))
    }
}

private struct EVOTVSecureField: View {
    let title: String
    let systemImage: String
    @Binding var text: String

    var body: some View {
        HStack {
            Image(systemName: systemImage).foregroundStyle(.secondary)
            SecureField(title, text: $text)
        }
        .padding(14)
        .background(Color.black.opacity(0.22), in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(EVOTVTheme.border))
    }
}

private struct ErrorBanner: View {
    let message: String
    let close: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.yellow)
            Text(message).font(.footnote.weight(.semibold)).frame(maxWidth: .infinity, alignment: .leading)
            Button(action: close) { Image(systemName: "xmark") }
        }
        .padding(14)
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.orange.opacity(0.45)))
    }
}
