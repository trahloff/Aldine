-- What the slots of an 8-bit font mean, by the glyph names its encoding file or
-- its Type 1 file gives; for a virtual font, by the fonts it draws with.
local M = {}
local map, unicode

local EXTRA = {
  emptysetalt = 0x2205, varnothing = 0x2205, emptyset = 0x2205, negationslash = 0x338, mapsto = 0x21A6,
  arrowhookleft = 0x21AA, arrowhookright = 0x21A9, arrowhooktop = 0x21AA, arrowbothv = 0x2016,
  similarequal = 0x2243, squaresolid = 0x25A0, square = 0x25A1, lozenge = 0x25CA, perpendicular = 0x27C2,
  box = 0x25A1, diamond = 0x25C7, leadsto = 0x21DD, mho = 0x2127, Join = 0x22C8, visiblespace = 0x2423,
}
-- fonts without usable glyph names
local LASY = { [0x01] = 0x22B2, [0x02] = 0x22B4, [0x03] = 0x22B3, [0x04] = 0x22B5, [0x30] = 0x2127, [0x31] = 0x22C8,
  [0x32] = 0x25A1, [0x33] = 0x25C7, [0x3B] = 0x21DD, [0x3C] = 0x228F, [0x3D] = 0x2290 }
local UNNAMED = { lasy = LASY, wasy = LASY }

local function read(name, kind)
  local path = kpse.find_file(name, kind)
  local h = path and io.open(path, 'rb')
  if not h then return '' end
  local s = h:read 'a'
  h:close()
  return s
end

local function load()
  map, unicode = {}, {}
  for line in read('pdftex.map', 'map'):gmatch '[^\n]+' do
    local tfm = line:match '^(%S+)'
    if tfm and tfm ~= '%' then
      map[tfm] = { type1 = line:match '<<?%[?([%w_.+-]+%.pfb)', encoding = line:match '<%[?([%w_.+-]+%.enc)' }
    end
  end
  for n, u in read('glyphtounicode.tex', 'tex'):gmatch '\\pdfglyphtounicode{([^}]*)}{([%x ]+)}' do
    local one = u:match '^(%x+)$'
    if one then unicode[n] = tonumber(one, 16) end
  end
  for n, u in pairs(EXTRA) do unicode[n] = u end
end

local function byname(tfm, name)
  local base = name:match '^([^.]+)%.' or name
  local small = base:gsub('[bB]ig+[lr]?$', ''):gsub('[bB]ig[lr]?g?$', '')
  -- a number of the font's own says nothing: the calligraphic letters of STIX
  if base:match '^uniE' or base:match '^uniF[0-6]' then return nil end
  return unicode['tfm:' .. tfm .. '/' .. name] or unicode[name] or unicode[base] or unicode[small]
    or tonumber(name:match '^uni(%x%x%x%x)$' or base:match '^uni(%x%x%x%x)$' or base:match '^u(%x%x%x%x%x?)$' or 'z', 16)
end

local function ofname(tfm)
  if not map then load() end
  local fixed = UNNAMED[tfm:match '^%a+' or '']
  if fixed then return fixed end
  local m = map[tfm]
  if not m then return nil end
  local out = {}
  local function add(slot, name)
    local u = byname(tfm, name)
    if u and u ~= 0 then out[slot] = u end
  end
  if m.encoding then
    local i = 0
    for name in (read(m.encoding, 'enc files'):gsub('%%[^\n]*', ''):match '%[(.-)%]' or ''):gmatch '/(%S+)' do
      add(i, name)
      i = i + 1
    end
  elseif m.type1 then
    for c, name in read(m.type1, 'type1 fonts'):gmatch 'dup%s+(%d+)%s*/(%S+)%s+put' do add(tonumber(c), name) end
  end
  return next(out) and out or nil
end

-- accents drawn by themselves, as the ones that go on a letter
local ACCENTS = { [0x60] = 0x300, [0xB4] = 0x301, [0x2C6] = 0x302, [0x5E] = 0x302, [0x2DC] = 0x303, [0x7E] = 0x303, [0xAF] = 0x304,
  [0x2D8] = 0x306, [0x2D9] = 0x307, [0xA8] = 0x308, [0x2DA] = 0x30A, [0x2DD] = 0x30B, [0x2C7] = 0x30C, [0xB8] = 0x327, [0x2DB] = 0x328 }

-- what several pieces of one character mean together: ff, or an accent and its letter
local function together(list, stacked)
  if stacked and list[1] == list[2] then return list[1] end -- drawn twice to look bold
  if #list == 2 and (ACCENTS[list[1]] or ACCENTS[list[2]]) then
    local letter, accent = list[1], ACCENTS[list[2]]
    if not accent then letter, accent = list[2], ACCENTS[list[1]] end
    return utf8.char(letter, accent)
  end
  return utf8.char(table.unpack(list))
end

local function copy(id) return font.getfont(id) or font.fonts[id] or font.getcopy and font.getcopy(id) end

local LIGATURES = { FF = true, FI = true, FL = true, FFI = true, FFL = true }

-- Slot -> what it means. A virtual font TeX has read names the fonts it draws
-- with by their numbers, one that Lua made has a list of them.
function M.of(id, depth)
  depth = depth or 0
  local f = copy(id)
  if not f then return nil end
  local own = ofname((f.name or ''):match '[^/]*$')
  if own then return own end
  local v = font.getcopy and font.getcopy(id) or f
  if not (v.type == 'virtual' or v.fonts) or depth > 4 then return nil end
  local out = {}
  local known = {}
  local function of(i)
    if known[i] == nil then
      local sub = v.fonts and v.fonts[i] or not v.fonts and { id = i } or {}
      known[i] = sub.id and sub.id > 0 and sub.id ~= id and M.of(sub.id, depth + 1) or sub.name and ofname(sub.name) or false
    end
    return known[i]
  end
  for c, g in pairs(v.characters or {}) do
    local k = 1
    local list = {}
    local stacked = false
    for _, o in ipairs(g.commands or {}) do
      if o[1] == 'font' then k = o[2]
      elseif o[1] == 'push' then stacked = true
      elseif o[1] == 'char' or o[1] == 'slot' then
        local i, ch = k, o[2]
        if o[1] == 'slot' then i, ch = o[2], o[3] end
        local m = of(i)
        local u = m and m[ch]
        for _, one in utf8.codes(type(u) == 'string' and u or u and utf8.char(u) or '') do list[#list + 1] = one end
        if not u then list = {} break end
      end
    end
    -- small capitals made of capitals, as in the Times of ptmrc8t: in the place of a small letter
    if #list == 1 and list[1] == c - 32 and (c > 0x60 and c < 0x7B or c > 0xDF and c < 0xFF and c ~= 0xF7) then list[1] = c end
    -- and their fi, an F and an I
    if #list > 1 and #list < 4 and LIGATURES[utf8.char(table.unpack(list))] then for i, one in ipairs(list) do list[i] = one + 32 end end
    if #list == 1 then out[c] = list[1] elseif #list > 1 then out[c] = together(list, stacked) end
  end
  return next(out) and out or nil
end

-- What a glyph is called after, of the same glyph list: a.sc, hyphen.sc
function M.named(name)
  if not map then load() end
  local u = byname('', name)
  return u and utf8.char(u)
end

return M
