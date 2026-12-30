sub init()
    m.frame = m.top.findNode("frame")
    m.poster = m.top.findNode("poster")
    m.fallback = m.top.findNode("fallback")
    m.title = m.top.findNode("title")
end sub

sub onItemContentChanged()
    item = m.top.itemContent
    if item = invalid then return
    m.title.text = item.title
    poster = item.hdPosterUrl
    if poster <> invalid and poster <> "" then
        m.poster.uri = poster
        m.fallback.visible = false
    else
        m.poster.uri = ""
        m.fallback.text = item.title
        m.fallback.visible = true
    end if
end sub

sub onFocusChanged()
    if m.top.itemHasFocus or m.top.focusPercent > 0.5 then
        m.frame.color = "0x0E8DEFFF"
    else
        m.frame.color = "0x192638FF"
    end if
end sub
