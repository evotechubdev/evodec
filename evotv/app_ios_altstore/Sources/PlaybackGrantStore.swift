import CryptoKit
import Foundation
import Security

struct BridgeFailure: LocalizedError {
    let code: String

    init(_ code: String) {
        self.code = code
    }

    var errorDescription: String? { code }
}

struct ProviderCredentials: Codable {
    let server: URL
    let username: String
    let password: String
    let profile: Int
    let expiresAt: Double
}

final class PlaybackGrantStore {
    private struct GrantPayload: Decodable {
        let type: String
        let server: String
        let username: String
        let password: String
        let profile: Int
        let expiresAt: Double
    }

    private let privateKeyTag = Data("br.com.evotechub.evotv.altstore.playback.rsa".utf8)
    private let credentialsService = "br.com.evotechub.evotv.altstore.playback"
    private let credentialsAccount = "current"

    func publicKeyBase64() throws -> String {
        let privateKey = try loadOrCreatePrivateKey()
        guard let publicKey = SecKeyCopyPublicKey(privateKey),
              let representation = SecKeyCopyExternalRepresentation(publicKey, nil) as Data? else {
            throw BridgeFailure("PLAYBACK_KEY_FAILED")
        }
        return subjectPublicKeyInfo(pkcs1: representation).base64EncodedString()
    }

    func install(grant: [String: Any], expectedProfile: Int) throws -> ProviderCredentials {
        guard (1...20).contains(expectedProfile),
              let version = grant["version"] as? NSNumber, version.intValue == 1,
              JSONSerialization.isValidJSONObject(grant),
              let serializedGrant = try? JSONSerialization.data(withJSONObject: grant),
              serializedGrant.count <= 8_192 else {
            throw BridgeFailure("PLAYBACK_GRANT_INVALID")
        }

        let encryptedKey = try grantPart(grant, name: "key", minimum: 100, maximum: 1_000)
        let ciphertext = try grantPart(grant, name: "data", minimum: 16, maximum: 6_000)
        let tag = try grantPart(grant, name: "tag", minimum: 16, maximum: 64)
        let iv = try grantPart(grant, name: "iv", minimum: 12, maximum: 32)
        let privateKey = try loadPrivateKey()

        var decryptionError: Unmanaged<CFError>?
        guard let rawAESKey = SecKeyCreateDecryptedData(
            privateKey,
            .rsaEncryptionOAEPSHA256,
            encryptedKey as CFData,
            &decryptionError
        ) as Data?, rawAESKey.count == 32 else {
            throw BridgeFailure("PLAYBACK_GRANT_INVALID")
        }

        do {
            let symmetricKey = SymmetricKey(data: rawAESKey)
            let nonce = try AES.GCM.Nonce(data: iv)
            let sealedBox = try AES.GCM.SealedBox(nonce: nonce, ciphertext: ciphertext, tag: tag)
            let plaintext = try AES.GCM.open(sealedBox, using: symmetricKey)
            let payload = try JSONDecoder().decode(GrantPayload.self, from: plaintext)
            let credentials = try validate(payload: payload, expectedProfile: expectedProfile)
            try saveCredentials(credentials)
            return credentials
        } catch let failure as BridgeFailure {
            throw failure
        } catch {
            throw BridgeFailure("PLAYBACK_GRANT_INVALID")
        }
    }

    func loadCredentials() throws -> ProviderCredentials {
        let query: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: credentialsService,
            kSecAttrAccount: credentialsAccount,
            kSecReturnData: true,
            kSecMatchLimit: kSecMatchLimitOne,
        ]
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data,
              let credentials = try? JSONDecoder().decode(ProviderCredentials.self, from: data) else {
            throw BridgeFailure("PROVIDER_CREDENTIALS_REQUIRED")
        }
        guard credentials.expiresAt > Date().timeIntervalSince1970 * 1_000 else {
            deleteCredentials()
            throw BridgeFailure("PROVIDER_CREDENTIALS_EXPIRED")
        }
        return credentials
    }

    func clearCredentials() {
        deleteCredentials()
    }

    private func validate(payload: GrantPayload, expectedProfile: Int) throws -> ProviderCredentials {
        let now = Date().timeIntervalSince1970 * 1_000
        guard payload.type == "profile-playback",
              payload.profile == expectedProfile,
              !payload.username.isEmpty, payload.username.count <= 512,
              !payload.password.isEmpty, payload.password.count <= 512,
              payload.expiresAt > now,
              payload.expiresAt <= now + 24 * 60 * 60 * 1_000,
              let server = URL(string: payload.server),
              let components = URLComponents(url: server, resolvingAgainstBaseURL: false),
              ["http", "https"].contains(components.scheme?.lowercased() ?? ""),
              components.host?.isEmpty == false,
              components.user == nil, components.password == nil,
              components.query == nil, components.fragment == nil else {
            throw BridgeFailure("PLAYBACK_GRANT_INVALID")
        }
        return ProviderCredentials(
            server: server,
            username: payload.username,
            password: payload.password,
            profile: payload.profile,
            expiresAt: payload.expiresAt
        )
    }

    private func loadPrivateKey() throws -> SecKey {
        let query: [CFString: Any] = [
            kSecClass: kSecClassKey,
            kSecAttrKeyType: kSecAttrKeyTypeRSA,
            kSecAttrApplicationTag: privateKeyTag,
            kSecReturnRef: true,
            kSecMatchLimit: kSecMatchLimitOne,
        ]
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let result else {
            throw BridgeFailure("PLAYBACK_KEY_MISSING")
        }
        return result as! SecKey
    }

    private func loadOrCreatePrivateKey() throws -> SecKey {
        if let existing = try? loadPrivateKey() { return existing }
        let attributes: [CFString: Any] = [
            kSecAttrKeyType: kSecAttrKeyTypeRSA,
            kSecAttrKeySizeInBits: 2_048,
            kSecPrivateKeyAttrs: [
                kSecAttrIsPermanent: true,
                kSecAttrApplicationTag: privateKeyTag,
                kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            ],
        ]
        var error: Unmanaged<CFError>?
        guard let privateKey = SecKeyCreateRandomKey(attributes as CFDictionary, &error) else {
            throw BridgeFailure("PLAYBACK_KEY_FAILED")
        }
        return privateKey
    }

    private func saveCredentials(_ credentials: ProviderCredentials) throws {
        let data = try JSONEncoder().encode(credentials)
        deleteCredentials()
        let query: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: credentialsService,
            kSecAttrAccount: credentialsAccount,
            kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            kSecValueData: data,
        ]
        guard SecItemAdd(query as CFDictionary, nil) == errSecSuccess else {
            throw BridgeFailure("PLAYBACK_GRANT_STORE_FAILED")
        }
    }

    private func deleteCredentials() {
        let query: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: credentialsService,
            kSecAttrAccount: credentialsAccount,
        ]
        SecItemDelete(query as CFDictionary)
    }

    private func grantPart(
        _ grant: [String: Any],
        name: String,
        minimum: Int,
        maximum: Int
    ) throws -> Data {
        guard let encoded = grant[name] as? String,
              (minimum...maximum).contains(encoded.count),
              encoded.range(of: #"^[A-Za-z0-9_-]+$"#, options: .regularExpression) != nil,
              let decoded = base64URLDecode(encoded) else {
            throw BridgeFailure("PLAYBACK_GRANT_INVALID")
        }
        return decoded
    }

    private func base64URLDecode(_ value: String) -> Data? {
        var encoded = value.replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        encoded += String(repeating: "=", count: (4 - encoded.count % 4) % 4)
        return Data(base64Encoded: encoded)
    }

    private func subjectPublicKeyInfo(pkcs1: Data) -> Data {
        let rsaAlgorithmIdentifier = Data([
            0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86,
            0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00,
        ])
        let bitStringBody = Data([0x00]) + pkcs1
        let bitString = Data([0x03]) + derLength(bitStringBody.count) + bitStringBody
        let body = rsaAlgorithmIdentifier + bitString
        return Data([0x30]) + derLength(body.count) + body
    }

    private func derLength(_ value: Int) -> Data {
        if value < 0x80 { return Data([UInt8(value)]) }
        var bytes: [UInt8] = []
        var remaining = value
        while remaining > 0 {
            bytes.insert(UInt8(remaining & 0xff), at: 0)
            remaining >>= 8
        }
        return Data([0x80 | UInt8(bytes.count)] + bytes)
    }
}
