import SwiftUI
import WebKit

struct EVOTVWebView: UIViewRepresentable {
    static let appURL = URL(string: "https://evotechub.com.br/evotv/app/")!

    func makeCoordinator() -> NativeBridge {
        NativeBridge()
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.userContentController.add(context.coordinator, name: NativeBridge.handlerName)
        configuration.userContentController.addUserScript(WKUserScript(
            source: Self.nativeBridgeScript,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        ))

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.isOpaque = false
        webView.backgroundColor = .black
        webView.scrollView.backgroundColor = .black
        webView.allowsBackForwardNavigationGestures = true
        webView.navigationDelegate = context.coordinator
        context.coordinator.attach(webView)
        webView.load(URLRequest(url: Self.appURL, cachePolicy: .reloadRevalidatingCacheData))
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}

    static func dismantleUIView(_ webView: WKWebView, coordinator: NativeBridge) {
        webView.configuration.userContentController.removeScriptMessageHandler(forName: NativeBridge.handlerName)
        coordinator.detach()
    }

    private static let nativeBridgeScript = #"""
    (() => {
      Object.defineProperty(globalThis, 'EVOTV_NATIVE_IOS', {
        value: true, configurable: false, enumerable: false, writable: false
      });
      const accepted = new Set([
        'evotv-link-bridge-probe',
        'evotv-link-bridge-key-request',
        'evotv-link-bridge-grant-request',
        'evotv-resolve-movie-url',
        'evotv-resolve-live-url',
        'evotv-resolve-series-url',
        'evotv-resolve-show-url'
      ]);
      window.addEventListener('message', event => {
        if (event.source !== window || event.origin !== location.origin || !accepted.has(event.data?.type)) return;
        try { window.webkit.messageHandlers.evotvNative.postMessage(event.data); } catch (_) {}
      });
      try {
        window.webkit.messageHandlers.evotvNative.postMessage({
          type: 'evotv-native-user-agent', userAgent: navigator.userAgent
        });
      } catch (_) {}
    })();
    """#
}
