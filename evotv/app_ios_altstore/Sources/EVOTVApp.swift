import SwiftUI

@main
struct EVOTVApp: App {
    @StateObject private var model = EVOTVModel()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(model)
                .preferredColorScheme(.dark)
        }
    }
}
