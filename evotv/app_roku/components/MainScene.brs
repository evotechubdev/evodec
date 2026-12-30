function backendUrl() as String
    return "https://multimideas-evo-backend.onrender.com"
end function

function firebaseApiKey() as String
    return "AIzaSyDbSMFXN6pmkqfhtBm3no2bXoAbyT_FoAo"
end function

function appVersion() as String
    return "1.0"
end function

function appVersionCode() as String
    return "011efb5ff1eb95a87a7a2b04b604b4778198ffe5d15d4ae642380fa201b18540"
end function

function trimText(value as String) as String
    first = 1
    last = Len(value)
    while first <= last and Asc(Mid(value, first, 1)) <= 32
        first = first + 1
    end while
    while last >= first and Asc(Mid(value, last, 1)) <= 32
        last = last - 1
    end while
    if last < first then return ""
    return Mid(value, first, last - first + 1)
end function

sub init()
    m.status = m.top.findNode("status")
    m.loginGroup = m.top.findNode("loginGroup")
    m.loginCard = m.top.findNode("loginCard")
    m.brand = m.top.findNode("brand")
    m.profileGroup = m.top.findNode("profileGroup")
    m.appGroup = m.top.findNode("appGroup")
    m.catalog = m.top.findNode("catalog")
    m.profileList = m.top.findNode("profileList")
    m.video = m.top.findNode("video")
    m.login = m.top.findNode("loginInput")
    m.loginValueLabel = m.top.findNode("loginValueLabel")
    m.password = m.top.findNode("passwordInput")
    m.passwordValueLabel = m.top.findNode("passwordValueLabel")
    m.passwordVisibility = m.top.findNode("passwordVisibility")
    m.passwordVisibilityLabel = m.top.findNode("passwordVisibilityLabel")
    m.rememberCheck = m.top.findNode("rememberCheck")
    m.profilePin = m.top.findNode("profilePinInput")
    m.loginValue = ""
    m.passwordValue = ""
    m.passwordVisible = false
    m.profilePinValue = ""
    m.pinGroup = m.top.findNode("pinGroup")
    m.profilePinError = m.top.findNode("profilePinError")
    m.pendingProfile = 0
    m.selectedProfile = 0
    m.session = invalid
    m.activeTask = invalid
    m.activeAction = ""
    m.queuedRequest = invalid
    m.rememberLogin = false
    m.loginControls = [m.login, m.password, m.passwordVisibility, m.top.findNode("rememberLogin"), m.top.findNode("signIn")]
    m.loginFocusIndex = 0
    m.profileBackFocused = false
    m.splashStep = 0
    m.splashLogo = m.top.findNode("splashLogo")
    m.splashMessage = m.top.findNode("splashMessage")
    m.splashDots = m.top.findNode("splashDots")
    m.splashTimer = m.top.findNode("splashTimer")
    m.loadingMode = "startup"
    m.loginCard.visible = false
    m.brand.visible = false
    m.splashTimer.observeField("fire", "onSplashTick")
    m.top.findNode("signIn").observeField("buttonSelected", "onLoginSubmit")
    m.top.findNode("rememberLogin").observeField("buttonSelected", "onRememberLogin")
    m.login.observeField("buttonSelected", "onLoginKeyboard")
    m.password.observeField("buttonSelected", "onPasswordKeyboard")
    m.passwordVisibility.observeField("buttonSelected", "onPasswordVisibility")
    m.profilePin.observeField("buttonSelected", "onProfilePinKeyboard")
    m.top.findNode("profileUnlock").observeField("buttonSelected", "onProfileUnlock")
    m.top.findNode("profileBack").observeField("buttonSelected", "onProfileBack")
    m.profileList.observeField("rowItemSelected", "onProfileSelected")
    m.catalog.observeField("rowItemSelected", "onItemSelected")
    m.video.observeField("state", "onVideoState")
    m.top.findNode("homeMenu").observeField("buttonSelected", "onHomeMenu")
    m.top.findNode("moviesMenu").observeField("buttonSelected", "onMoviesMenu")
    m.top.findNode("seriesMenu").observeField("buttonSelected", "onSeriesMenu")
    m.top.findNode("channelsMenu").observeField("buttonSelected", "onChannelsMenu")
    m.top.findNode("sessionTimer").observeField("fire", "onHeartbeat")
    m.deviceId = loadDeviceId()
    savedLogin = CreateObject("roRegistrySection", "EVOTV").Read("savedLogin")
    if savedLogin <> invalid and savedLogin <> "" then
        m.loginValue = savedLogin
        m.loginValueLabel.text = savedLogin
        m.loginValueLabel.color = "0xF7FAFFFF"
        m.rememberLogin = true
        m.rememberCheck.uri = "pkg:/images/checkbox-on.png"
    end if
    m.splashTimer.control = "start"
end sub

sub onSplashTick()
    m.splashStep = m.splashStep + 1
    pulse = m.splashStep mod 10
    if pulse > 5 then pulse = 10 - pulse
    m.splashLogo.opacity = 0.72 + (pulse * 0.055)
    dotCount = (m.splashStep mod 5) + 1
    dots = ""
    for index = 1 to 5
        if index = dotCount then
            dots = dots + "●  "
        else
            dots = dots + "•  "
        end if
    end for
    m.splashDots.text = dots
    if m.splashStep >= 18 and m.loadingMode = "startup" then
        m.splashTimer.control = "stop"
        m.loadingMode = ""
        m.top.findNode("splashGroup").visible = false
        m.loginCard.visible = true
        m.brand.visible = true
        m.loginGroup.visible = true
        m.loginFocusIndex = 0
        m.login.setFocus(true)
    end if
end sub

sub showLoginValidation()
    m.loadingMode = "validation"
    m.splashStep = 0
    m.splashMessage.text = "VALIDANDO ACESSO EVOTV"
    m.splashLogo.opacity = 0.72
    m.splashDots.text = "•   •   •   •   •"
    m.loginCard.visible = false
    m.brand.visible = false
    m.loginGroup.visible = false
    m.status.visible = false
    m.top.findNode("splashGroup").visible = true
    m.splashTimer.control = "start"
end sub

sub showLoginAfterValidation()
    m.splashTimer.control = "stop"
    m.loadingMode = ""
    m.top.findNode("splashGroup").visible = false
    m.loginCard.visible = true
    m.brand.visible = true
    m.loginGroup.visible = true
    m.status.visible = true
    focusLoginControl(0)
end sub

sub focusLoginControl(index as Integer)
    if index < 0 then index = 0
    if index > 4 then index = 4
    m.loginFocusIndex = index
    m.loginControls[index].setFocus(true)
end sub

sub onRememberLogin()
    m.rememberLogin = not m.rememberLogin
    if m.rememberLogin then
        m.rememberCheck.uri = "pkg:/images/checkbox-on.png"
        if trimText(m.loginValue) <> "" then CreateObject("roRegistrySection", "EVOTV").Write("savedLogin", trimText(m.loginValue))
    else
        m.rememberCheck.uri = "pkg:/images/checkbox-off.png"
        CreateObject("roRegistrySection", "EVOTV").Delete("savedLogin")
    end if
    CreateObject("roRegistrySection", "EVOTV").Flush()
end sub

function loadDeviceId() as String
    registry = CreateObject("roRegistrySection", "EVOTV")
    saved = registry.Read("deviceId")
    uuidPattern = CreateObject("roRegex", "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$", "i")
    if saved <> invalid and uuidPattern.IsMatch(saved) then return LCase(saved)
    chars = "0123456789abcdef"
    raw = ""
    for index = 1 to 32
        raw = raw + Mid(chars, Rnd(16), 1)
    end for
    raw = Left(raw, 12) + "4" + Mid(raw, 14, 3) + Mid("89ab", Rnd(4), 1) + Mid(raw, 18, 15)
    deviceId = Left(raw, 8) + "-" + Mid(raw, 9, 4) + "-" + Mid(raw, 13, 4) + "-" + Mid(raw, 17, 4) + "-" + Mid(raw, 21, 12)
    registry.Write("deviceId", deviceId)
    registry.Flush()
    return deviceId
end function

sub onLoginSubmit()
    login = LCase(trimText(m.loginValue))
    password = m.passwordValue
    if login = "" or password = "" then
        m.status.text = "Informe login e senha."
        return
    end if
    if m.rememberLogin then CreateObject("roRegistrySection", "EVOTV").Write("savedLogin", login)
    m.status.text = ""
    showLoginValidation()
    payload = "{""email"":" + FormatJson(login + "@evotv.com.br") + ",""password"":" + FormatJson(password) + ",""returnSecureToken"":true}"
    startTask("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + firebaseApiKey(), payload, "application/json", false, "login")
end sub

sub onLoginKeyboard()
    m.loginFocusIndex = 0
    openKeyboard("Login EVOTV", m.loginValue, "alphanumeric", "login")
end sub

sub onPasswordKeyboard()
    m.loginFocusIndex = 1
    openKeyboard("Senha EVOTV", m.passwordValue, "password", "password")
end sub

sub onPasswordVisibility()
    m.loginFocusIndex = 2
    if m.passwordValue = "" then return
    m.passwordVisible = not m.passwordVisible
    if m.passwordVisible then
        m.passwordValueLabel.text = m.passwordValue
        m.passwordVisibilityLabel.text = "Ocultar"
    else
        m.passwordValueLabel.text = "••••••••"
        m.passwordVisibilityLabel.text = "Exibir"
    end if
end sub

sub onProfilePinKeyboard()
    openKeyboard("PIN do perfil", m.profilePinValue, "numeric", "profilePin")
end sub

sub openKeyboard(title as String, value as String, domain as String, purpose as String)
    dialog = CreateObject("roSGNode", "StandardKeyboardDialog")
    dialog.title = title
    dialog.keyboardDomain = domain
    dialog.text = value
    dialog.buttons = ["OK", "Cancelar"]
    if domain = "password" then dialog.textEditBox.secureMode = true
    dialog.observeField("buttonSelected", "onKeyboardSelected")
    m.keyboardDialog = dialog
    m.keyboardPurpose = purpose
    m.top.dialog = dialog
end sub

sub onKeyboardSelected()
    dialog = m.keyboardDialog
    if dialog = invalid then return
    if dialog.buttonSelected = 0 then
        if m.keyboardPurpose = "login" then
            m.loginValue = dialog.text
            if m.loginValue = "" then
                m.loginValueLabel.text = "Digite seu login"
                m.loginValueLabel.color = "0x7F8B99FF"
            else
                m.loginValueLabel.text = m.loginValue
                m.loginValueLabel.color = "0xF7FAFFFF"
            end if
        else if m.keyboardPurpose = "password" then
            m.passwordValue = dialog.text
            m.passwordVisible = false
            if m.passwordValue = "" then
                m.passwordValueLabel.text = "Digite sua senha"
                m.passwordValueLabel.color = "0x7F8B99FF"
            else
                m.passwordValueLabel.text = "••••••••"
                m.passwordValueLabel.color = "0xF7FAFFFF"
            end if
            m.passwordVisibilityLabel.text = "Exibir"
        else if m.keyboardPurpose = "profilePin" then
            m.profilePinValue = dialog.text
            m.profilePin.text = "PIN informado"
        end if
    end if
    m.top.dialog = invalid
    m.keyboardDialog = invalid
    if m.keyboardPurpose = "login" then focusLoginControl(0)
    if m.keyboardPurpose = "password" then focusLoginControl(1)
    if m.keyboardPurpose = "profilePin" then m.profilePin.setFocus(true)
end sub

sub showProfiles()
    profiles = CreateObject("roSGNode", "ContentNode")
    row = profiles.CreateChild("ContentNode")
    row.title = "Escolha seu perfil"
    names = m.account.profileNames
    count = m.account.screens
    if count = invalid or count < 1 then count = 1
    m.top.findNode("profileAccount").text = Str(count).Trim() + " perfis disponíveis"
    for index = 0 to count - 1
        name = "Perfil " + Str(index + 1).Trim()
        if names <> invalid then
            if index < names.Count() then
                if names[index] <> invalid and names[index] <> "" then name = names[index]
            end if
        end if
        item = CreateObject("roSGNode", "ContentNode")
        item.title = name
        avatar = ""
        if m.account.profileAvatars <> invalid and index < m.account.profileAvatars.Count() then avatar = m.account.profileAvatars[index]
        item.addFields({ profileNumber: index + 1, profileName: name, avatarUrl: avatar })
        row.appendChild(item)
    end for
    m.profileList.content = profiles
    m.splashTimer.control = "stop"
    m.loadingMode = ""
    m.top.findNode("splashGroup").visible = false
    m.loginCard.visible = false
    m.loginGroup.visible = false
    m.profileGroup.visible = true
    m.brand.visible = false
    m.pinGroup.visible = false
    m.status.visible = false
    m.status.text = ""
    m.profileList.setFocus(true)
    m.profileBackFocused = false
end sub

sub onProfileBack()
    m.auth = invalid
    m.session = invalid
    m.profileGroup.visible = false
    m.loginCard.visible = true
    m.loginGroup.visible = true
    m.brand.visible = true
    m.status.visible = true
    m.status.text = ""
    focusLoginControl(0)
end sub

sub onProfileSelected()
    selection = m.profileList.rowItemSelected
    if selection = invalid or selection.Count() < 2 then return
    item = m.profileList.content.getChild(selection[0]).getChild(selection[1])
    m.pendingProfile = item.profileNumber
    m.top.findNode("profilePinTitle").text = "Entrar em " + item.profileName
    m.profilePinValue = ""
    m.profilePin.text = "Digite o PIN"
    m.profilePinError.text = ""
    m.pinGroup.visible = true
    m.profilePin.setFocus(true)
end sub

sub onProfileUnlock()
    if m.pendingProfile > 0 then
        m.profilePinError.text = "Validando perfil e dispositivo..."
        selectProfile(m.profilePinValue)
    end if
end sub

sub selectProfile(pin as String)
    m.status.text = "Validando dispositivo e perfil..."
    body = "{""profile"":" + Str(m.pendingProfile).Trim() + ",""force"":true,""pin"":" + FormatJson(pin) + ",""deviceId"":" + FormatJson(m.deviceId) + ",""deviceName"":""Roku TV""}"
    startBackendRequest("/api/profile", body, "profile")
end sub

sub startTask(url as String, body as Dynamic, contentType as String, authenticated as Boolean, action as String)
    task = CreateObject("roSGNode", "ApiTask")
    task.requestUrl = url
    task.requestMethod = "POST"
    if action = "account" or action = "home" then task.requestMethod = "GET"
    if contentType = "application/json" and action <> "login" and action <> "profile" then
        task.requestBody = FormatJson(body)
    else
        task.requestBody = body
    end if
    task.contentType = contentType
    task.authToken = ""
    task.sessionToken = ""
    task.profile = 0
    task.clientVersion = appVersion()
    task.clientVersionCode = appVersionCode()
    if authenticated then
        task.authToken = m.auth.idToken
        if m.session <> invalid then
            task.sessionToken = m.session.token
            task.profile = m.selectedProfile
        end if
    end if
    task.observeField("result", "onTaskResult")
    m.activeTask = task
    m.activeAction = action
    task.control = "RUN"
end sub

sub startBackendRequest(path as String, body as Dynamic, action as String)
    if m.auth = invalid then
        m.status.text = "Faça login novamente."
        return
    end if
    now = CreateObject("roDateTime").AsSeconds()
    if now >= m.auth.expiresAt then
        m.queuedRequest = { path: path, body: body, action: action }
        startTask("https://securetoken.googleapis.com/v1/token?key=" + firebaseApiKey(), m.auth.refreshToken, "application/x-www-form-urlencoded", false, "refresh")
        return
    end if
    startTask(backendUrl() + path, body, "application/json", true, action)
end sub

sub onTaskResult()
    task = m.activeTask
    if task = invalid then return
    result = task.result
    action = m.activeAction
    m.activeTask = invalid
    m.activeAction = ""
    statusCode = result.status
    data = result.data
    m.lastError = ""
    m.lastErrorCode = ""
    if result.error <> invalid then m.lastError = result.error
    if statusCode < 200 or statusCode >= 300 or data = invalid then
        if data <> invalid then
            if data.error <> invalid then
                if Type(data.error) = "roAssociativeArray" then
                    if data.error.message <> invalid then m.lastError = data.error.message
                    if data.error.code <> invalid then m.lastErrorCode = data.error.code
                else
                    m.lastError = data.error
                end if
            end if
            if data.code <> invalid then m.lastErrorCode = data.code
        end if
        if m.lastErrorCode = "INVALID_LOGIN_CREDENTIALS" or m.lastErrorCode = "EMAIL_NOT_FOUND" or m.lastErrorCode = "INVALID_PASSWORD" or m.lastError = "INVALID_LOGIN_CREDENTIALS" or m.lastError = "EMAIL_NOT_FOUND" or m.lastError = "INVALID_PASSWORD" then
            m.lastError = "Login ou senha inválidos. Confira os dados e tente novamente."
        end if
        if m.lastError = "" then m.lastError = "Falha de conexão com o servidor (" + Str(statusCode).Trim() + ")."
        handleRequestFailure(action)
        return
    end if
    if action = "login" then
        expiresIn = 3600
        if data.expiresIn <> invalid then
            if Type(data.expiresIn) = "roString" or Type(data.expiresIn) = "String" then
                expiresIn = Val(data.expiresIn)
            else
                expiresIn = data.expiresIn
            end if
            if expiresIn < 60 then expiresIn = 3600
        end if
        refreshToken = ""
        if data.refreshToken <> invalid then refreshToken = data.refreshToken
        if data.idToken = invalid or data.idToken = "" then
            showLoginAfterValidation()
            m.status.text = "O Firebase não retornou um token de acesso. Tente entrar novamente."
            return
        end if
        m.auth = { idToken: data.idToken, refreshToken: refreshToken, expiresAt: CreateObject("roDateTime").AsSeconds() + expiresIn - 60 }
        m.splashMessage.text = "VERIFICANDO LOGIN E CARREGANDO PERFIS"
        startBackendRequest("/api/account", {}, "account")
    else if action = "refresh" then
        m.auth.idToken = data.id_token
        if data.refresh_token <> invalid then m.auth.refreshToken = data.refresh_token
        m.auth.expiresAt = CreateObject("roDateTime").AsSeconds() + Val(data.expires_in) - 60
        queued = m.queuedRequest
        m.queuedRequest = invalid
        startBackendRequest(queued.path, queued.body, queued.action)
    else if action = "account" then
        m.account = data
        showProfiles()
    else if action = "profile" then
        m.session = { token: data.sessionToken }
        m.selectedProfile = m.pendingProfile
        m.pendingProfile = 0
        m.profileGroup.visible = false
        m.appGroup.visible = true
        m.status.text = "Perfil validado. Abrindo Home..."
        m.top.findNode("homeMenu").setFocus(true)
        timer = m.top.findNode("sessionTimer")
        timer.duration = 60
        timer.repeat = true
        timer.control = "start"
        if data.billingRestricted = true then
            m.status.text = "Pagamento pendente. Regularize a assinatura em outro app EVOTV."
        else
            loadHome()
        end if
    else if action = "home" or action = "catalog" then
        displayCatalog(data, action)
    else if action = "playback" then
        beginPlayback(data)
    else if action = "heartbeat" then
        m.status.text = "Sessão ativa — perfil " + Str(m.selectedProfile).Trim()
    end if
end sub

sub handleRequestFailure(action as String)
    if m.loadingMode = "validation" then showLoginAfterValidation()
    if action = "profile" then
        m.pinGroup.visible = true
        m.profilePinError.text = m.lastError
        m.profilePin.setFocus(true)
        return
    end if
    if m.lastErrorCode = "LOGIN_EXPIRED" or m.lastErrorCode = "AUTH_INVALID" then
        m.auth = invalid
        m.session = invalid
        m.appGroup.visible = false
        m.profileGroup.visible = false
        m.loginGroup.visible = true
        m.status.text = "Sua sessão terminou. Entre novamente."
        m.login.setFocus(true)
        return
    end if
    showRequestError("Não foi possível concluir a operação.")
end sub

sub showRequestError(fallback as String)
    message = fallback
    if m.lastError <> invalid and m.lastError <> "" then message = m.lastError
    m.status.text = message
end sub

sub onHomeMenu()
    loadHome()
end sub

sub onMoviesMenu()
    loadSection("movies", "Filmes")
end sub

sub onSeriesMenu()
    loadSection("series", "Séries")
end sub

sub onChannelsMenu()
    loadSection("channels", "Canais")
end sub

sub loadHome()
    m.status.text = "Carregando Home..."
    startBackendRequest("/api/home/data", {}, "home")
end sub

sub loadSection(section as String, title as String)
    m.activeTitle = title
    m.status.text = "Carregando " + title + "..."
    startBackendRequest("/api/catalog", { section: section, category: "all", page: 1, limit: 40, query: "", adult: false }, "catalog")
end sub

sub displayCatalog(data as Object, action as String)
    content = CreateObject("roSGNode", "ContentNode")
    if action = "home" then
        addHomeRow(content, "Mais assistidos: filmes", data.movies, "movie")
        addHomeRow(content, "Mais assistidos: séries", data.series, "series")
        addHomeRow(content, "Melhores avaliados: filmes", data.topRatedMovies, "movie")
        addHomeRow(content, "Melhores avaliados: séries", data.topRatedSeries, "series")
        m.status.text = "Home"
    else
        row = content.CreateChild("ContentNode")
        row.title = m.activeTitle
        if data.items <> invalid then
            for each entry in data.items
                item = CreateObject("roSGNode", "ContentNode")
                item.title = entry.name
                item.description = entry.plot
                item.hdPosterUrl = entry.stream_icon
                kind = "movie"
                if m.activeTitle = "S?ries" then kind = "series"
                if m.activeTitle = "Canais" then kind = "live"
                item.addFields({ mediaKind: kind, mediaId: entry.stream_id, extension: entry.container_extension })
                row.appendChild(item)
            end for
        end if
        m.status.text = m.activeTitle
    end if
    m.catalog.content = content
    m.catalog.setFocus(true)
end sub

sub addHomeRow(root as Object, title as String, items as Dynamic, kind as String)
    if items = invalid or items.Count() = 0 then return
    row = root.CreateChild("ContentNode")
    row.title = title
    for each entry in items
        item = CreateObject("roSGNode", "ContentNode")
        item.title = entry.title
        item.description = entry.synopsis
        item.hdPosterUrl = entry.poster
        item.addFields({ mediaKind: kind, mediaId: entry.id, extension: "mp4" })
        row.appendChild(item)
    end for
end sub




sub onItemSelected()
    selection = m.catalog.rowItemSelected
    if selection = invalid or selection.Count() < 2 then return
    item = m.catalog.content.getChild(selection[0]).getChild(selection[1])
    if item.mediaKind = "series" then
        m.status.text = "A abertura de séries precisa escolher um episódio."
        return
    end if
    m.pendingMedia = { id: item.mediaId, kind: item.mediaKind, extension: item.extension, title: item.title }
    m.status.text = "Autorizando reprodução..."
    body = { kind: item.mediaKind, id: item.mediaId, extension: item.extension, transport: "direct" }
    startBackendRequest("/api/stream-ticket", body, "playback")
end sub

sub beginPlayback(data as Object)
    if data.url = invalid then
        showRequestError("O backend não autorizou esta mídia.")
        return
    end if
    source = CreateObject("roSGNode", "ContentNode")
    source.url = data.url
    source.title = m.pendingMedia.title
    source.streamFormat = LCase(m.pendingMedia.extension)
    m.video.content = source
    m.video.visible = true
    m.video.control = "play"
    m.video.setFocus(true)
end sub

sub onHeartbeat()
    if m.session = invalid then return
    startBackendRequest("/api/session/heartbeat", {}, "heartbeat")
end sub


function onKeyEvent(key as String, press as Boolean) as Boolean
    if not press then return false
    if m.top.dialog = invalid and m.loginGroup.visible then
        if key = "down" then
            if m.loginFocusIndex < 4 then focusLoginControl(m.loginFocusIndex + 1)
            return true
        else if key = "up" then
            if m.loginFocusIndex > 0 then focusLoginControl(m.loginFocusIndex - 1)
            return true
        else if key = "right" and m.loginFocusIndex = 1 then
            focusLoginControl(2)
            return true
        else if key = "left" and m.loginFocusIndex = 2 then
            focusLoginControl(1)
            return true
        end if
    end if
    if m.top.dialog = invalid and m.profileGroup.visible and not m.pinGroup.visible then
        if key = "down" and not m.profileBackFocused then
            m.profileBackFocused = true
            m.top.findNode("profileBack").setFocus(true)
            return true
        else if key = "up" and m.profileBackFocused then
            m.profileBackFocused = false
            m.profileList.setFocus(true)
            return true
        end if
    end if
    if m.top.dialog = invalid and m.pinGroup.visible then
        if key = "right" then
            m.top.findNode("profileUnlock").setFocus(true)
            return true
        else if key = "left" then
            m.profilePin.setFocus(true)
            return true
        end if
    end if
    if key = "back" and press and m.video.visible then
        m.video.control = "stop"
        m.video.visible = false
        m.catalog.setFocus(true)
        return true
    end if
    return false
end function

sub onVideoState()
    if m.video.state = "finished" or m.video.state = "error" then
        m.video.control = "stop"
        m.video.visible = false
        m.catalog.setFocus(true)
        if m.video.state = "error" then m.status.text = "Falha ao reproduzir. Selecione o conteúdo novamente."
    end if
end sub
