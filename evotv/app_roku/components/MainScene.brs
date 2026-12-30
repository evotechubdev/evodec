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
    return "5a663c96bb454e02b95f43ec7ffe9fa50a3d913a359217cd90ee29e91f3a6dbf"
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
    m.appMessage = m.top.findNode("appMessage")
    m.pageTitle = m.top.findNode("pageTitle")
    m.appAvatar = m.top.findNode("appAvatar")
    m.avatarMenuGroup = m.top.findNode("avatarMenuGroup")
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
    m.requestSerial = 0
    m.queuedRequest = invalid
    m.rememberLogin = false
    m.rememberPin = false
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
    m.top.findNode("rememberPin").observeField("buttonSelected", "onRememberPin")
    m.top.findNode("profileBack").observeField("buttonSelected", "onProfileBack")
    m.profileList.observeField("rowItemSelected", "onProfileSelected")
    m.catalog.observeField("rowItemSelected", "onItemSelected")
    m.catalog.observeField("exitLeft", "onCatalogExitLeft")
    m.video.observeField("state", "onVideoState")
    m.top.findNode("homeMenu").observeField("buttonSelected", "onHomeMenu")
    m.top.findNode("moviesMenu").observeField("buttonSelected", "onMoviesMenu")
    m.top.findNode("seriesMenu").observeField("buttonSelected", "onSeriesMenu")
    m.top.findNode("channelsMenu").observeField("buttonSelected", "onChannelsMenu")
    m.top.findNode("showsMenu").observeField("buttonSelected", "onShowsMenu")
    m.top.findNode("extrasMenu").observeField("buttonSelected", "onExtrasMenu")
    m.top.findNode("adultMenu").observeField("buttonSelected", "onAdultMenu")
    m.top.findNode("avatarMenuButton").observeField("buttonSelected", "onAvatarMenu")
    m.top.findNode("switchProfileButton").observeField("buttonSelected", "onSwitchProfile")
    m.top.findNode("logoutButton").observeField("buttonSelected", "onAppLogout")
    m.appNav = [m.top.findNode("homeMenu"), m.top.findNode("channelsMenu"), m.top.findNode("moviesMenu"), m.top.findNode("seriesMenu"), m.top.findNode("showsMenu"), m.top.findNode("extrasMenu"), m.top.findNode("adultMenu")]
    m.appNavIndex = 0
    m.appFocusZone = "nav"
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
    savedPassword = CreateObject("roRegistrySection", "EVOTV").Read("savedPassword")
    if m.rememberLogin and savedPassword <> invalid and savedPassword <> "" then
        m.passwordValue = savedPassword
        m.passwordValueLabel.text = "••••••••"
        m.passwordValueLabel.color = "0xF7FAFFFF"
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
    m.splashMessage.text = "CARREGANDO..."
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

sub showProfileValidation()
    m.loadingMode = "profile"
    m.splashStep = 0
    m.splashMessage.text = "CARREGANDO..."
    m.splashLogo.opacity = 0.72
    m.profileGroup.visible = false
    m.top.findNode("splashGroup").visible = true
    m.splashTimer.control = "start"
end sub

sub showProfileAfterValidation()
    m.splashTimer.control = "stop"
    m.loadingMode = ""
    m.top.findNode("splashGroup").visible = false
    m.profileGroup.visible = true
    m.pinGroup.visible = true
    m.profilePin.setFocus(true)
end sub

sub focusLoginControl(index as Integer)
    if index < 0 then index = 0
    if index > 4 then index = 4
    m.loginFocusIndex = index
    m.loginControls[index].setFocus(true)
end sub

sub onRememberLogin()
    m.rememberLogin = not m.rememberLogin
    registry = CreateObject("roRegistrySection", "EVOTV")
    if m.rememberLogin then
        m.rememberCheck.uri = "pkg:/images/checkbox-on.png"
        if trimText(m.loginValue) <> "" then registry.Write("savedLogin", trimText(m.loginValue))
    else
        m.rememberCheck.uri = "pkg:/images/checkbox-off.png"
        registry.Delete("savedLogin")
        registry.Delete("savedPassword")
    end if
    registry.Flush()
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
    if m.rememberLogin then
        registry = CreateObject("roRegistrySection", "EVOTV")
        registry.Write("savedLogin", login)
        registry.Write("savedPassword", password)
        registry.Flush()
    end if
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
    visibleCount = count
    if visibleCount > 5 then visibleCount = 5
    profilesWidth = visibleCount * 276 + (visibleCount - 1) * 32
    m.profileList.translation = [(1920 - profilesWidth) / 2, 390]
    m.profileList.itemSize = [profilesWidth, 340]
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
    m.pendingProfileName = item.profileName
    m.pendingProfileAvatar = item.avatarUrl
    m.top.findNode("profilePinTitle").text = "Entrar em " + item.profileName
    m.profilePinValue = ""
    m.profilePin.text = "Digite o PIN"
    m.rememberPin = false
    savedPin = CreateObject("roRegistrySection", "EVOTV").Read(profilePinKey())
    if savedPin <> invalid and savedPin <> "" then
        m.profilePinValue = savedPin
        m.profilePin.text = "PIN salvo"
        m.rememberPin = true
    end if
    updateRememberPin()
    m.profilePinError.text = ""
    m.pinGroup.visible = true
    m.pinFocusIndex = 0
    m.profilePin.setFocus(true)
end sub

sub onProfileUnlock()
    if m.pendingProfile > 0 then
        m.pinFocusIndex = 2
        m.profilePinError.text = ""
        showProfileValidation()
        selectProfile(m.profilePinValue)
    end if
end sub

function profilePinKey() as String
    return "pin." + LCase(trimText(m.loginValue)) + "." + Str(m.pendingProfile).Trim()
end function

sub updateRememberPin()
    if m.rememberPin then
        m.top.findNode("rememberPinCheck").uri = "pkg:/images/checkbox-on.png"
    else
        m.top.findNode("rememberPinCheck").uri = "pkg:/images/checkbox-off.png"
    end if
end sub

sub onRememberPin()
    m.pinFocusIndex = 1
    m.rememberPin = not m.rememberPin
    updateRememberPin()
    if not m.rememberPin then
        registry = CreateObject("roRegistrySection", "EVOTV")
        registry.Delete(profilePinKey())
        registry.Flush()
    end if
end sub

sub selectProfile(pin as String)
    body = "{""profile"":" + Str(m.pendingProfile).Trim() + ",""force"":true,""pin"":" + FormatJson(pin) + ",""deviceId"":" + FormatJson(m.deviceId) + ",""deviceName"":""Roku TV""}"
    startBackendRequest("/api/profile", body, "profile")
end sub

sub startTask(url as String, body as Dynamic, contentType as String, authenticated as Boolean, action as String)
    task = CreateObject("roSGNode", "ApiTask")
    m.requestSerial = m.requestSerial + 1
    task.requestId = m.requestSerial
    task.requestUrl = url
    task.requestMethod = "POST"
    if action = "account" or action = "home" or action = "extras" or action = "extraEpisodes" then task.requestMethod = "GET"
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

sub onTaskResult(event as Object)
    task = event.getRoSGNode()
    if task = invalid or m.activeTask = invalid then return
    if task.requestId <> m.requestSerial then return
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
        m.splashTimer.control = "stop"
        m.loadingMode = ""
        m.top.findNode("splashGroup").visible = false
        m.session = { token: data.sessionToken }
        m.selectedProfile = m.pendingProfile
        registry = CreateObject("roRegistrySection", "EVOTV")
        if m.rememberPin and m.profilePinValue <> "" then
            registry.Write(profilePinKey(), m.profilePinValue)
        else
            registry.Delete(profilePinKey())
        end if
        registry.Flush()
        m.pendingProfile = 0
        m.profileGroup.visible = false
        m.appGroup.visible = true
        m.top.findNode("adultMenu").visible = data.adultVisible = true
        m.appNav = [m.top.findNode("homeMenu"), m.top.findNode("channelsMenu"), m.top.findNode("moviesMenu"), m.top.findNode("seriesMenu"), m.top.findNode("showsMenu"), m.top.findNode("extrasMenu")]
        if data.adultVisible = true then m.appNav.Push(m.top.findNode("adultMenu"))
        m.top.findNode("avatarMenuButton").text = m.pendingProfileName
        m.top.findNode("avatarMenuName").text = m.pendingProfileName
        if m.pendingProfileAvatar <> invalid then m.appAvatar.uri = m.pendingProfileAvatar
        m.appMessage.text = ""
        m.appFocusZone = "nav"
        m.appNavIndex = 0
        m.top.findNode("homeMenu").setFocus(true)
        timer = m.top.findNode("sessionTimer")
        timer.duration = 60
        timer.repeat = true
        timer.control = "start"
        if data.billingRestricted = true then
            m.appMessage.text = "Pagamento pendente. Regularize a assinatura em outro app EVOTV."
        else
            loadHome()
        end if
    else if action = "home" or action = "catalog" or action = "extras" then
        displayCatalog(data, action)
    else if action = "seriesDetails" or action = "extraEpisodes" then
        displayEpisodes(data, action)
    else if action = "playback" then
        beginPlayback(data)
    else if action = "heartbeat" then
        m.status.text = "Sessão ativa — perfil " + Str(m.selectedProfile).Trim()
    end if
end sub

sub handleRequestFailure(action as String)
    if m.loadingMode = "validation" then showLoginAfterValidation()
    if action = "profile" then
        if m.loadingMode = "profile" then showProfileAfterValidation()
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
        showLoginAfterValidation()
        m.status.text = "Sua sessão terminou. Entre novamente."
        return
    end if
    showRequestError("Não foi possível concluir a operação.")
end sub

sub showRequestError(fallback as String)
    message = fallback
    if m.lastError <> invalid and m.lastError <> "" then message = m.lastError
    if m.appGroup.visible then
        m.appMessage.text = message
    else
        m.status.text = message
    end if
end sub

sub onHomeMenu()
    m.appNavIndex = 0
    loadHome()
end sub

sub onMoviesMenu()
    m.appNavIndex = 2
    loadSection("movies", "Filmes")
end sub

sub onSeriesMenu()
    m.appNavIndex = 3
    loadSection("series", "Séries")
end sub

sub onChannelsMenu()
    m.appNavIndex = 1
    loadSection("channels", "Canais")
end sub

sub onShowsMenu()
    m.appNavIndex = 4
    loadSection("shows", "Shows")
end sub

sub onExtrasMenu()
    m.appNavIndex = 5
    m.appFocusZone = "nav"
    m.previousCatalog = invalid
    m.activeTitle = "Conteúdo Extra"
    m.activeSection = "extras"
    m.pageTitle.text = m.activeTitle
    m.appMessage.text = "Carregando conteúdo extra..."
    startBackendRequest("/api/extras/catalog", {}, "extras")
end sub

sub onAdultMenu()
    m.appNavIndex = 6
    loadSection("movies", "Adulto 18+")
end sub

sub onAvatarMenu()
    m.avatarMenuGroup.visible = not m.avatarMenuGroup.visible
    if m.avatarMenuGroup.visible then
        m.appFocusZone = "avatar_menu"
        m.top.findNode("switchProfileButton").setFocus(true)
    else
        m.appFocusZone = "avatar"
        m.top.findNode("avatarMenuButton").setFocus(true)
    end if
end sub

sub onSwitchProfile()
    m.top.findNode("sessionTimer").control = "stop"
    m.session = invalid
    m.selectedProfile = 0
    m.avatarMenuGroup.visible = false
    m.appGroup.visible = false
    showProfiles()
end sub

sub onAppLogout()
    m.top.findNode("sessionTimer").control = "stop"
    m.auth = invalid
    m.session = invalid
    m.selectedProfile = 0
    m.avatarMenuGroup.visible = false
    m.appGroup.visible = false
    showLoginAfterValidation()
    m.status.text = ""
end sub

sub loadHome()
    m.appFocusZone = "nav"
    m.previousCatalog = invalid
    m.activeSection = "home"
    m.activeTitle = "Home"
    m.pageTitle.text = "Home"
    m.appMessage.text = "Carregando Home..."
    startBackendRequest("/api/home/data", {}, "home")
end sub

sub loadSection(section as String, title as String)
    m.appFocusZone = "nav"
    m.previousCatalog = invalid
    m.activeSection = section
    m.activeTitle = title
    m.pageTitle.text = title
    m.appMessage.text = "Carregando " + title + "..."
    adult = title = "Adulto 18+"
    startBackendRequest("/api/catalog", { section: section, category: "all", page: 1, limit: 40, query: "", adult: adult }, "catalog")
end sub

sub displayCatalog(data as Object, action as String)
    content = CreateObject("roSGNode", "ContentNode")
    if action = "home" then
        addHomeRow(content, "Em destaque", data.priorities, "movie")
        addHomeRow(content, "Mais assistidos: filmes", data.movies, "movie")
        addHomeRow(content, "Mais assistidos: séries", data.series, "series")
        addHomeRow(content, "Melhores avaliados: filmes", data.topRatedMovies, "movie")
        addHomeRow(content, "Melhores avaliados: séries", data.topRatedSeries, "series")
        m.appMessage.text = ""
    else
        row = content.CreateChild("ContentNode")
        row.title = m.activeTitle
        entries = data.items
        if action = "extras" then entries = data.series
        if entries <> invalid then
            for each entry in entries
                item = CreateObject("roSGNode", "ContentNode")
                title = entry.name
                if title = invalid or title = "" then title = entry.title
                if title = invalid then title = "Conteúdo"
                item.title = title
                description = entry.plot
                if description = invalid then description = entry.synopsis
                if description <> invalid then item.description = description
                poster = entry.stream_icon
                if poster = invalid or poster = "" then poster = entry.poster
                if poster = invalid or poster = "" then poster = entry.imageUrl
                if poster = invalid or poster = "" then poster = entry.cover
                if poster <> invalid then item.hdPosterUrl = poster
                kind = "movie"
                if m.activeSection = "series" then kind = "series"
                if m.activeSection = "channels" then kind = "live"
                if m.activeSection = "shows" then
                    kind = entry.evo_show_kind
                    if kind = invalid or kind = "" then kind = "movie"
                end if
                if m.activeSection = "extras" then kind = "extra"
                mediaId = entry.stream_id
                if mediaId = invalid then mediaId = entry.series_id
                if mediaId = invalid then mediaId = entry.id
                extension = entry.container_extension
                if extension = invalid or extension = "" then
                    extension = "mp4"
                    if kind = "live" then extension = "m3u8"
                end if
                isExtraMovie = false
                if kind = "extra" and entry.contentKind = "movie" then isExtraMovie = true
                item.addFields({ mediaKind: kind, mediaId: mediaId, extension: extension, extraMovie: isExtraMovie })
                row.appendChild(item)
            end for
        end if
        m.appMessage.text = ""
    end if
    m.catalog.content = content
    if content.getChildCount() = 0 or content.getChild(0).getChildCount() = 0 then m.appMessage.text = "Nenhum conteúdo disponível nesta seção."
    if m.avatarMenuGroup.visible then
        m.top.findNode("switchProfileButton").setFocus(true)
    else if m.appFocusZone = "avatar" then
        m.top.findNode("avatarMenuButton").setFocus(true)
    else if m.appFocusZone = "catalog" then
        m.catalog.setFocus(true)
    else
        m.appFocusZone = "nav"
        m.appNav[m.appNavIndex].setFocus(true)
    end if
end sub

sub addHomeRow(root as Object, title as String, items as Dynamic, kind as String)
    if items = invalid or items.Count() = 0 then return
    row = root.CreateChild("ContentNode")
    row.title = title
    for each entry in items
        item = CreateObject("roSGNode", "ContentNode")
        titleValue = entry.title
        if titleValue = invalid then titleValue = "Conteúdo"
        item.title = titleValue
        if entry.synopsis <> invalid then item.description = entry.synopsis
        if entry.poster <> invalid then item.hdPosterUrl = entry.poster
        mediaKind = kind
        if entry.kind <> invalid then mediaKind = entry.kind
        item.addFields({ mediaKind: mediaKind, mediaId: entry.id, extension: "mp4", extraMovie: false })
        row.appendChild(item)
    end for
end sub




sub onItemSelected()
    selection = m.catalog.rowItemSelected
    if selection = invalid or selection.Count() < 2 then return
    item = m.catalog.content.getChild(selection[0]).getChild(selection[1])
    if item.mediaKind = "series" then
        m.previousCatalog = m.catalog.content
        m.previousTitle = m.pageTitle.text
        m.pendingSeries = { id: item.mediaId, title: item.title, kind: "series" }
        m.appMessage.text = "Carregando episódios..."
        startBackendRequest("/api/tv", { action: "get_series_info", extra: { series_id: item.mediaId } }, "seriesDetails")
        return
    end if
    if item.mediaKind = "extra" then
        if item.extraMovie then
            m.pendingMedia = { id: item.mediaId + "-video", seriesId: item.mediaId, kind: "extra", extension: "mp4", title: item.title }
            requestPlayback()
            return
        end if
        m.previousCatalog = m.catalog.content
        m.previousTitle = m.pageTitle.text
        m.pendingSeries = { id: item.mediaId, title: item.title, kind: "extra" }
        m.appMessage.text = "Carregando episódios..."
        startBackendRequest("/api/extras/series/" + item.mediaId + "/episodes", {}, "extraEpisodes")
        return
    end if
    if item.mediaKind = "seriesEpisode" then
        m.pendingMedia = { id: item.mediaId, seriesId: item.seriesId, kind: "series", extension: item.extension, title: item.title }
    else if item.mediaKind = "extraEpisode" then
        m.pendingMedia = { id: item.mediaId, seriesId: item.seriesId, kind: "extra", extension: item.extension, title: item.title }
    else
        m.pendingMedia = { id: item.mediaId, kind: item.mediaKind, extension: item.extension, title: item.title }
    end if
    requestPlayback()
end sub

sub displayEpisodes(data as Object, action as String)
    root = CreateObject("roSGNode", "ContentNode")
    if action = "extraEpisodes" then
        row = root.CreateChild("ContentNode")
        row.title = "Episódios"
        if data.episodes <> invalid then
            for each episode in data.episodes
                addEpisode(row, episode, "extra")
            end for
        end if
    else if data.episodes <> invalid then
        for each season in data.episodes
            row = root.CreateChild("ContentNode")
            row.title = "Temporada " + season
            for each episode in data.episodes[season]
                addEpisode(row, episode, "series")
            end for
        end for
    end if
    if root.getChildCount() = 0 then
        m.appMessage.text = "Nenhum episódio disponível."
        return
    end if
    m.catalog.content = root
    m.pageTitle.text = m.pendingSeries.title
    m.appMessage.text = "Selecione um episódio para assistir. Use Voltar para retornar."
    m.catalog.setFocus(true)
end sub

sub addEpisode(row as Object, episode as Object, kind as String)
    item = CreateObject("roSGNode", "ContentNode")
    titleValue = episode.title
    if titleValue = invalid or titleValue = "" then titleValue = episode.name
    if titleValue = invalid or titleValue = "" then titleValue = "Episódio " + Str(row.getChildCount() + 1).Trim()
    item.title = titleValue
    poster = episode.imageUrl
    if poster = invalid and episode.info <> invalid then poster = episode.info.movie_image
    if poster <> invalid then item.hdPosterUrl = poster
    extension = episode.container_extension
    if extension = invalid then extension = episode.extension
    if extension = invalid or extension = "" then extension = "mp4"
    item.addFields({ mediaKind: kind + "Episode", mediaId: episode.id, extension: extension, seriesId: m.pendingSeries.id, extraMovie: false })
    row.appendChild(item)
end sub

sub requestPlayback()
    m.appMessage.text = "Autorizando reprodução..."
    if m.pendingMedia.kind = "extra" then
        startBackendRequest("/api/extras/stream-ticket", { id: m.pendingMedia.id, seriesId: m.pendingMedia.seriesId }, "playback")
    else
        body = { kind: m.pendingMedia.kind, id: m.pendingMedia.id, extension: m.pendingMedia.extension, transport: "direct" }
        if m.pendingMedia.seriesId <> invalid then body.seriesId = m.pendingMedia.seriesId
        startBackendRequest("/api/stream-ticket", body, "playback")
    end if
end sub

sub beginPlayback(data as Object)
    if data.url = invalid then
        showRequestError("O backend não autorizou esta mídia.")
        return
    end if
    source = CreateObject("roSGNode", "ContentNode")
    source.url = data.url
    source.title = m.pendingMedia.title
    streamFormat = LCase(m.pendingMedia.extension)
    if streamFormat = "m3u8" then streamFormat = "hls"
    source.streamFormat = streamFormat
    m.video.content = source
    m.video.visible = true
    m.video.control = "play"
    m.video.setFocus(true)
end sub

sub onHeartbeat()
    if m.session = invalid then return
    if m.activeTask <> invalid then return
    startBackendRequest("/api/session/heartbeat", {}, "heartbeat")
end sub

sub onCatalogExitLeft()
    if not m.appGroup.visible or m.video.visible then return
    m.appFocusZone = "nav"
    m.appNav[m.appNavIndex].setFocus(true)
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
        if key = "down" then
            if m.pinFocusIndex = 0 then
                m.pinFocusIndex = 1
                m.top.findNode("rememberPin").setFocus(true)
            else
                m.pinFocusIndex = 2
                m.top.findNode("profileUnlock").setFocus(true)
            end if
            return true
        else if key = "up" then
            if m.pinFocusIndex = 2 then
                m.pinFocusIndex = 1
                m.top.findNode("rememberPin").setFocus(true)
            else
                m.pinFocusIndex = 0
                m.profilePin.setFocus(true)
            end if
            return true
        else if key = "right" then
            m.pinFocusIndex = 2
            m.top.findNode("profileUnlock").setFocus(true)
            return true
        else if key = "left" then
            m.pinFocusIndex = 0
            m.profilePin.setFocus(true)
            return true
        end if
    end if
    if m.appGroup.visible and not m.video.visible then
        if m.avatarMenuGroup.visible then
            if key = "back" or key = "left" then
                m.avatarMenuGroup.visible = false
                m.appFocusZone = "avatar"
                m.top.findNode("avatarMenuButton").setFocus(true)
                return true
            else if key = "down" then
                m.top.findNode("logoutButton").setFocus(true)
                return true
            else if key = "up" then
                m.top.findNode("switchProfileButton").setFocus(true)
                return true
            end if
        else if m.appFocusZone = "nav" then
            if key = "down" then
                if m.appNavIndex < m.appNav.Count() - 1 then m.appNavIndex = m.appNavIndex + 1
                m.appNav[m.appNavIndex].setFocus(true)
                return true
            else if key = "up" then
                if m.appNavIndex > 0 then
                    m.appNavIndex = m.appNavIndex - 1
                    m.appNav[m.appNavIndex].setFocus(true)
                else
                    m.appFocusZone = "avatar"
                    m.top.findNode("avatarMenuButton").setFocus(true)
                end if
                return true
            else if key = "right" then
                m.appFocusZone = "catalog"
                m.catalog.setFocus(true)
                return true
            end if
        else if m.appFocusZone = "catalog" then
            if key = "back" and m.previousCatalog <> invalid then
                m.catalog.content = m.previousCatalog
                m.pageTitle.text = m.previousTitle
                m.previousCatalog = invalid
                m.pendingSeries = invalid
                m.appMessage.text = ""
                m.catalog.setFocus(true)
                return true
            else if key = "left" or key = "back" then
                m.appFocusZone = "nav"
                m.appNav[m.appNavIndex].setFocus(true)
                return true
            end if
        else if m.appFocusZone = "avatar" then
            if key = "down" or key = "left" then
                m.appFocusZone = "nav"
                m.appNav[m.appNavIndex].setFocus(true)
                return true
            end if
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
        if m.video.state = "error" then m.appMessage.text = "Falha ao reproduzir. Selecione o conteúdo novamente."
    end if
end sub
