sub init()
    m.top.functionName = "executeRequest"
end sub

sub executeRequest()
    transfer = CreateObject("roUrlTransfer")
    transfer.SetUrl(m.top.requestUrl)
    transfer.SetCertificatesFile("common:/certs/ca-bundle.crt")
    transfer.InitClientCertificates()
    transfer.AddHeader("Accept", "application/json")
    transfer.AddHeader("Content-Type", m.top.contentType)
    if m.top.authToken <> "" then
        transfer.AddHeader("Authorization", "Bearer " + m.top.authToken)
        transfer.AddHeader("x-evo-platform", "roku")
        transfer.AddHeader("x-evo-version", m.top.clientVersion)
        transfer.AddHeader("x-evo-version-code", m.top.clientVersionCode)
        if m.top.sessionToken <> "" then
            transfer.AddHeader("x-evo-session", m.top.sessionToken)
            transfer.AddHeader("x-evo-profile", Str(m.top.profile).Trim())
        end if
    end if
    body = m.top.requestBody
    if m.top.contentType = "application/x-www-form-urlencoded" then
        body = "grant_type=refresh_token&refresh_token=" + transfer.Escape(body)
    end if
    port = CreateObject("roMessagePort")
    transfer.SetMessagePort(port)
    transfer.RetainBodyOnError(true)
    if m.top.requestMethod = "GET" then
        issued = transfer.AsyncGetToString()
    else
        issued = transfer.AsyncPostFromString(body)
    end if
    if not issued then
        m.top.result = { status: -1, data: invalid, error: "O Roku não conseguiu iniciar a conexão." }
        return
    end if
    event = wait(45000, port)
    if event = invalid then
        m.top.result = { status: -28, data: invalid, error: "A conexão expirou. Verifique a internet da TV e tente novamente." }
        return
    end if
    status = event.GetResponseCode()
    response = event.GetString()
    data = invalid
    if response <> invalid and response <> "" then
        firstChar = Left(response, 1)
        if firstChar = "{" or firstChar = "[" then data = ParseJson(response)
    end if
    m.top.result = { status: status, data: data }
end sub
