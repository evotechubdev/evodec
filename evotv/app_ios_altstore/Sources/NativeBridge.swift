import AVFoundation
import AVKit
import Foundation
import UIKit
import WebKit

final class NativeBridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    static let handlerName = "evotvNative"
    private static let appHost = "evotechub.com.br"
    private static let appPath = "/evotv/app/"
    private static let appVersion = "1.0.0"
    private static let allowedExtensions = Set(["mp4", "m4v", "mkv", "avi", "mov", "webm", "ts", "m3u8"])

    private weak var webView: WKWebView?
    private let grantStore = PlaybackGrantStore()
    private let resolver = MediaResolver()
    private var userAgent = ""
    private var activePlayer: AVPlayerViewController?

    func attach(_ webView: WKWebView) {
        self.webView = webView
    }

    func detach() {
        activePlayer?.player?.pause()
        activePlayer = nil
        webView = nil
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == Self.handlerName,
              message.frameInfo.isMainFrame,
              trustedAppPage(webView?.url),
              let body = message.body as? [String: Any],
              let type = body["type"] as? String else { return }

        if type == "evotv-native-user-agent" {
            userAgent = String((body["userAgent"] as? String ?? "").prefix(1_024))
            return
        }

        guard let requestId = body["requestId"] as? String, validRequestID(requestId) else { return }
        switch type {
        case "evotv-link-bridge-probe":
            reply(type: "evotv-link-bridge-ready", requestId: requestId, values: [
                "runtimeAvailable": true,
                "extensionVersion": Self.appVersion,
            ])
        case "evotv-link-bridge-key-request":
            makePlaybackKey(requestId: requestId)
        case "evotv-link-bridge-grant-request":
            installPlaybackGrant(body, requestId: requestId)
        case "evotv-resolve-movie-url", "evotv-resolve-live-url",
             "evotv-resolve-series-url", "evotv-resolve-show-url":
            resolveMedia(body, requestType: type, requestId: requestId)
        default:
            break
        }
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard navigationAction.navigationType == .linkActivated,
              let url = navigationAction.request.url,
              !trustedAppPage(url) else {
            decisionHandler(.allow)
            return
        }
        if ["http", "https"].contains(url.scheme?.lowercased() ?? "") {
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    private func makePlaybackKey(requestId: String) {
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self else { return }
            do {
                let publicKey = try self.grantStore.publicKeyBase64()
                self.reply(type: "evotv-link-bridge-key-response", requestId: requestId, values: [
                    "ok": true,
                    "publicKey": publicKey,
                ])
            } catch {
                self.replyFailure(type: "evotv-link-bridge-key-response", requestId: requestId, error: error)
            }
        }
    }

    private func installPlaybackGrant(_ body: [String: Any], requestId: String) {
        guard let profileValue = body["profile"] as? NSNumber,
              let grant = body["grant"] as? [String: Any] else {
            replyFailure(
                type: "evotv-link-bridge-grant-response",
                requestId: requestId,
                error: BridgeFailure("PLAYBACK_GRANT_INVALID")
            )
            return
        }
        let profile = profileValue.intValue
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self else { return }
            do {
                let credentials = try self.grantStore.install(grant: grant, expectedProfile: profile)
                self.reply(type: "evotv-link-bridge-grant-response", requestId: requestId, values: [
                    "ok": true,
                    "profile": credentials.profile,
                    "expiresAt": credentials.expiresAt,
                ])
            } catch {
                self.replyFailure(type: "evotv-link-bridge-grant-response", requestId: requestId, error: error)
            }
        }
    }

    private func resolveMedia(_ body: [String: Any], requestType: String, requestId: String) {
        let responseType = requestType.replacingOccurrences(of: "evotv-resolve-", with: "evotv-resolved-")
        let mediaKind = requestType
            .replacingOccurrences(of: "evotv-resolve-", with: "")
            .replacingOccurrences(of: "-url", with: "")
        let mediaID = (body["mediaId"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let requestedProviderKind = (body["providerKind"] as? String ?? "").lowercased()
        let providerKind = mediaKind == "show"
            ? (["live", "movie"].contains(requestedProviderKind) ? requestedProviderKind : "live")
            : mediaKind
        let defaultExtension = providerKind == "live" ? "ts" : "mp4"
        let requestedExtension = validExtension(body["mediaExtension"] as? String) ?? defaultExtension
        let shouldOpenPlayer = body["openPlayer"] as? Bool == true

        guard ["movie", "live", "series", "show"].contains(mediaKind),
              mediaID.range(of: #"^\d{1,20}$"#, options: .regularExpression) != nil else {
            replyFailure(type: responseType, requestId: requestId, error: BridgeFailure("MEDIA_ID_INVALID"))
            return
        }

        do {
            let credentials = try grantStore.loadCredentials()
            let candidates = providerKind == "live" || requestedExtension == "mp4"
                ? [requestedExtension]
                : [requestedExtension, "mp4"]
            resolveCandidate(
                candidates,
                index: 0,
                credentials: credentials,
                mediaKind: mediaKind,
                providerKind: providerKind,
                mediaID: mediaID,
                shouldOpenPlayer: shouldOpenPlayer,
                responseType: responseType,
                requestId: requestId,
                lastStatusCode: 0
            )
        } catch {
            replyFailure(type: responseType, requestId: requestId, error: error)
        }
    }

    private func resolveCandidate(
        _ extensions: [String],
        index: Int,
        credentials: ProviderCredentials,
        mediaKind: String,
        providerKind: String,
        mediaID: String,
        shouldOpenPlayer: Bool,
        responseType: String,
        requestId: String,
        lastStatusCode: Int
    ) {
        guard extensions.indices.contains(index) else {
            replyFailure(
                type: responseType,
                requestId: requestId,
                error: BridgeFailure("LOCATION_UNAVAILABLE_HTTP_\(lastStatusCode)")
            )
            return
        }
        let mediaExtension = extensions[index]
        guard let initialURL = providerURL(
            credentials: credentials,
            providerKind: providerKind,
            mediaID: mediaID,
            mediaExtension: mediaExtension
        ) else {
            replyFailure(type: responseType, requestId: requestId, error: BridgeFailure("PROVIDER_SERVER_INVALID"))
            return
        }

        resolver.resolve(initialURL, userAgent: userAgent) { [weak self] result in
            guard let self else { return }
            switch result {
            case .failure(let error):
                self.replyFailure(type: responseType, requestId: requestId, error: error)
            case .success(let resolved):
                guard resolved.redirected || (200..<300).contains(resolved.statusCode),
                      let target = self.validMediaTarget(resolved.url, fallbackExtension: mediaExtension) else {
                    self.resolveCandidate(
                        extensions,
                        index: index + 1,
                        credentials: credentials,
                        mediaKind: mediaKind,
                        providerKind: providerKind,
                        mediaID: mediaID,
                        shouldOpenPlayer: shouldOpenPlayer,
                        responseType: responseType,
                        requestId: requestId,
                        lastStatusCode: resolved.statusCode
                    )
                    return
                }

                var response: [String: Any] = [
                    "ok": true,
                    "mediaKind": mediaKind,
                    "providerKind": providerKind,
                    "mediaId": mediaID,
                    "mediaExtension": target.mediaExtension,
                    "statusCode": resolved.statusCode,
                ]
                if shouldOpenPlayer {
                    response["playerReady"] = true
                    response["playerToken"] = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
                    response["playerUrl"] = ""
                    response["playerOpened"] = self.presentPlayer(url: target.url)
                }
                self.reply(type: responseType, requestId: requestId, values: response)
            }
        }
    }

    private func providerURL(
        credentials: ProviderCredentials,
        providerKind: String,
        mediaID: String,
        mediaExtension: String
    ) -> URL? {
        guard var components = URLComponents(url: credentials.server, resolvingAgainstBaseURL: false) else { return nil }
        let basePath = components.percentEncodedPath.replacingOccurrences(
            of: #"/+$"#,
            with: "",
            options: .regularExpression
        )
        let segments = [providerKind, credentials.username, credentials.password, "\(mediaID).\(mediaExtension)"]
        components.percentEncodedPath = basePath + "/" + segments.map(percentEncodedPathSegment).joined(separator: "/")
        return components.url
    }

    private func percentEncodedPathSegment(_ value: String) -> String {
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~")
        return value.addingPercentEncoding(withAllowedCharacters: allowed) ?? ""
    }

    private func validMediaTarget(_ url: URL, fallbackExtension: String) -> (url: URL, mediaExtension: String)? {
        guard ["http", "https"].contains(url.scheme?.lowercased() ?? ""),
              url.host?.isEmpty == false,
              url.user == nil, url.password == nil else { return nil }
        let pathExtension = url.pathExtension.lowercased()
        return (url, Self.allowedExtensions.contains(pathExtension) ? pathExtension : fallbackExtension)
    }

    private func validExtension(_ value: String?) -> String? {
        let normalized = (value ?? "").lowercased().replacingOccurrences(
            of: #"^\.+"#,
            with: "",
            options: .regularExpression
        )
        return Self.allowedExtensions.contains(normalized) ? normalized : nil
    }

    private func presentPlayer(url: URL) -> Bool {
        guard let presenter = topViewController() else { return false }
        activePlayer?.player?.pause()
        activePlayer?.dismiss(animated: false)

        let options: [String: Any] = userAgent.isEmpty
            ? [:]
            : ["AVURLAssetHTTPHeaderFieldsKey": ["User-Agent": userAgent]]
        let item = AVPlayerItem(asset: AVURLAsset(url: url, options: options))
        let controller = AVPlayerViewController()
        controller.modalPresentationStyle = .fullScreen
        controller.player = AVPlayer(playerItem: item)
        activePlayer = controller
        presenter.present(controller, animated: true) {
            controller.player?.play()
        }
        return true
    }

    private func topViewController() -> UIViewController? {
        let root = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap(\.windows)
            .first(where: \.isKeyWindow)?
            .rootViewController
        var current = root
        while let presented = current?.presentedViewController { current = presented }
        if let navigation = current as? UINavigationController { return navigation.visibleViewController }
        if let tabs = current as? UITabBarController { return tabs.selectedViewController }
        return current
    }

    private func replyFailure(type: String, requestId: String, error: Error) {
        let code = (error as? BridgeFailure)?.code ?? "RESOLVE_FAILED"
        reply(type: type, requestId: requestId, values: ["ok": false, "error": code])
    }

    private func reply(type: String, requestId: String, values: [String: Any]) {
        var message = values
        message["type"] = type
        message["requestId"] = requestId
        message["bridgeVariant"] = "ios-app"
        guard JSONSerialization.isValidJSONObject(message),
              let data = try? JSONSerialization.data(withJSONObject: message) else { return }
        let base64 = data.base64EncodedString()
        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript(#"""
            (() => {
              const bytes = Uint8Array.from(atob('\#(base64)'), value => value.charCodeAt(0));
              window.postMessage(JSON.parse(new TextDecoder().decode(bytes)), window.location.origin);
            })();
            """#)
        }
    }

    private func validRequestID(_ value: String) -> Bool {
        value.range(of: #"^[A-Za-z0-9-]{8,80}$"#, options: .regularExpression) != nil
    }

    private func trustedAppPage(_ url: URL?) -> Bool {
        guard let url else { return false }
        return url.scheme?.lowercased() == "https"
            && url.host?.lowercased() == Self.appHost
            && url.path.hasPrefix(Self.appPath)
    }
}
