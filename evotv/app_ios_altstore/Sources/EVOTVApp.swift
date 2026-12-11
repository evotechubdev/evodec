import SwiftUI

@main
struct EVOTVApp: App {
    var body: some Scene {
        WindowGroup {
            EVOTVWebView()
                .ignoresSafeArea()
                .preferredColorScheme(.dark)
        }
    }
}
