import Foundation

struct ResolvedMedia {
    let url: URL
    let statusCode: Int
    let redirected: Bool
}

final class MediaResolver: NSObject, URLSessionDataDelegate, URLSessionTaskDelegate {
    private struct Pending {
        let completion: (Result<ResolvedMedia, Error>) -> Void
        let timeout: DispatchWorkItem
    }

    private let lock = NSLock()
    private var pending: [Int: Pending] = [:]
    private lazy var session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 25
        configuration.timeoutIntervalForResource = 25
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        configuration.httpCookieAcceptPolicy = .never
        let queue = OperationQueue()
        queue.maxConcurrentOperationCount = 1
        return URLSession(configuration: configuration, delegate: self, delegateQueue: queue)
    }()

    func resolve(_ url: URL, userAgent: String, completion: @escaping (Result<ResolvedMedia, Error>) -> Void) {
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 25)
        request.httpMethod = "GET"
        request.setValue("*/*", forHTTPHeaderField: "Accept")
        if !userAgent.isEmpty { request.setValue(userAgent, forHTTPHeaderField: "User-Agent") }

        let task = session.dataTask(with: request)
        let timeout = DispatchWorkItem { [weak self, weak task] in
            task?.cancel()
            self?.finish(taskID: task?.taskIdentifier ?? -1, result: .failure(BridgeFailure("PROVIDER_TIMEOUT")))
        }
        lock.lock()
        pending[task.taskIdentifier] = Pending(completion: completion, timeout: timeout)
        lock.unlock()
        DispatchQueue.global().asyncAfter(deadline: .now() + 25, execute: timeout)
        task.resume()
    }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(nil)
        guard let target = request.url else {
            finish(taskID: task.taskIdentifier, result: .failure(BridgeFailure("LOCATION_UNAVAILABLE_HTTP_\(response.statusCode)")))
            return
        }
        finish(taskID: task.taskIdentifier, result: .success(ResolvedMedia(
            url: target,
            statusCode: response.statusCode,
            redirected: true
        )))
    }

    func urlSession(
        _ session: URLSession,
        dataTask: URLSessionDataTask,
        didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        completionHandler(.cancel)
        guard let http = response as? HTTPURLResponse, let url = response.url else {
            finish(taskID: dataTask.taskIdentifier, result: .failure(BridgeFailure("PROVIDER_RESPONSE_INVALID")))
            return
        }
        finish(taskID: dataTask.taskIdentifier, result: .success(ResolvedMedia(
            url: url,
            statusCode: http.statusCode,
            redirected: false
        )))
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let error else { return }
        finish(taskID: task.taskIdentifier, result: .failure(error))
    }

    private func finish(taskID: Int, result: Result<ResolvedMedia, Error>) {
        lock.lock()
        let item = pending.removeValue(forKey: taskID)
        lock.unlock()
        guard let item else { return }
        item.timeout.cancel()
        DispatchQueue.main.async { item.completion(result) }
    }
}
