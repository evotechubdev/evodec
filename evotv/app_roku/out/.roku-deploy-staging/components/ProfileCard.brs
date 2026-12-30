sub init()
    m.avatar = m.top.findNode("avatar")
    m.glyph = m.top.findNode("avatarGlyph")
    m.name = m.top.findNode("name")
    m.number = m.top.findNode("number")
    m.frame = m.top.findNode("avatarFrame")
end sub

sub onItemContentChanged()
    item = m.top.itemContent
    if item = invalid then return
    m.name.text = item.profileName
    m.number.text = "Perfil " + Str(item.profileNumber).Trim()
    if item.avatarUrl <> invalid and item.avatarUrl <> "" then
        m.avatar.uri = item.avatarUrl
        m.glyph.visible = false
    else
        m.avatar.uri = ""
        m.glyph.visible = true
    end if
end sub

sub onFocusChanged()
    focused = m.top.itemHasFocus or m.top.focusPercent > 0.5
    if focused then
        m.frame.color = "0x143D63FF"
        m.frame.width = 226
        m.frame.height = 226
    else
        m.frame.color = "0x101A29FF"
        m.frame.width = 220
        m.frame.height = 220
    end if
end sub
