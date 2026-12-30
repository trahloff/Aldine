-- Notes what the engine does (events), what a formula holds (math lists) and, at
-- each shipout, the pieces of the page in the order the engine writes them.
-- Every piece carries the number of the last event before it, as an attribute.
-- record.js turns the file written here into the shared record.
local M = { levels = {} }

local MOMENT = luatexbase.new_attribute 'aldine_moment'
local PAINTED = luatexbase.new_attribute 'aldine_painted' -- how often a literal of a package paints, and one
local UNSET = -0x7FFFFFFF
local meanings = dofile(aldine_dir .. 'meanings.lua')

local out = {}
local function put(...) out[#out + 1] = string.format(...) end
-- one entry a line: control characters and DEL as \xHH
local function plain(s)
  return (s:gsub('[%c\127]', function(c) return string.format('\\x%02x', c:byte()) end))
end

local files = {}
local nfiles = 0
local function known(f)
  if not files[f] then nfiles = nfiles + 1 files[f] = nfiles put('N %d %s', nfiles, plain(f)) end
  return files[f]
end
-- The engine keeps with each character the line it was typed in, or that of the
-- end of the argument it stood in, and the number of the file: they are numbered
-- as they are opened. It writes no file of its own for that.
tex.set_synctex_mode(3)
local typedin = node.direct.get_synctex_fields
local direct = node.direct.todirect
local tagged = {} -- that number -> the name
local opened = tex.get_synctex_tag()
luatexbase.add_to_callback('start_file', function(kind, name)
  if kind == 1 then opened = opened + 1 tagged[opened] = name end
  -- what the engine prints itself without this
  texio.write((kind == 1 and '(' or kind == 2 and '{' or '<') .. name)
end, 'aldine files')
local function place()
  tagged[tex.get_synctex_tag()] = status.filename or ''
  return known(status.filename or ''), tex.inputlineno
end

-- A file of the project that makes nothing may still define the author's commands,
-- and a style of theirs loads packages: that one is there is seen from its file.
function M.file(dir, name)
  local f = kpse.find_file(dir == '' and name or dir .. '/' .. name, 'tex')
  if f then known(f) end
end

-- LuaTeX does not tell the column. That of \begin{name} is found in the file: the
-- first on its line for the first such environment there, and so on.
local texts_of = {}
local begun = {}
local function column(f, l, name)
  local lines = texts_of[f]
  if not lines then
    lines = {}
    local h = io.open(status.filename or '', 'rb')
    if h then for s in h:lines() do lines[#lines + 1] = s end h:close() end
    texts_of[f] = lines
  end
  local key = f .. ':' .. l .. ':' .. name
  begun[key] = (begun[key] or 0) + 1
  local at = 0
  for _ = 1, begun[key] do
    local _, e = (lines[l] or ''):find('\\begin%s*{%s*' .. name:gsub('%p', '%%%0') .. '%s*}', at + 1)
    if not e then break end
    at = e
  end
  return at
end

-- ---- events ----
local moment = 0
tex.setattribute('global', MOMENT, moment)
local levels = { [0] = 0 } -- moment -> the nesting level then
local open = {}      -- formulas not yet ended, innermost last
local inside = {}    -- moment -> the formula open then
local depth = {}     -- formula -> its nesting level
local late = {}      -- the moment an unannounced formula ended -> that formula
-- TeX's number of a language: that of the document, and at a moment another one
local home
local abroad = {}

local paragraphs = {} -- the nesting levels of those not yet ended

-- Set globally: a group that ends would bring an older moment back.
local function event(code, text, arg)
  moment = moment + 1
  local f, l = place()
  put('E %d %s %d %d %d %d %d %s', moment, code, arg or 0, f, l, code == 'V' and column(f, l, text) or 0, tex.nest.ptr, plain(text or ''))
  tex.setattribute('global', MOMENT, moment)
  levels[moment] = tex.nest.ptr
  if code == 'm' or code == 'd' then open[#open] = nil end
  inside[moment] = open[#open]
  if home and tex.language ~= home then abroad[moment] = tex.language end
end

-- A box that ends within a paragraph ends it too, and LaTeX runs no hook for that.
local function settle(least)
  while paragraphs[#paragraphs] and paragraphs[#paragraphs] >= least do
    paragraphs[#paragraphs] = nil
    event 'p'
  end
end

local drawn, drawing = {}, {} -- the moment a drawing began -> the one it ended; those not yet ended

local isdisplay = {}
local early = 0
-- The number of a formula is a formula in it, and TeX tells its end after that
-- of the whole.
function M.event(code, text, arg)
  if code == 'm' and early > 0 then early = early - 1 return end
  while code == 'd' and open[#open] and not isdisplay[open[#open]] do
    event 'm'
    early = early + 1
  end
  if code == 'P' then settle(tex.nest.ptr) paragraphs[#paragraphs + 1] = tex.nest.ptr
  elseif code == 'p' then
    settle(tex.nest.ptr + 1)
    if #paragraphs == 0 then return end
    paragraphs[#paragraphs] = nil
  end
  event(code, text, arg)
  if code == 'V' then drawing[#drawing + 1] = moment
  elseif code == 'v' and #drawing > 0 then drawn[table.remove(drawing)] = moment end
end

function M.math(code)
  local around = open[#open]
  -- a formula next to a displayed one's own level is that of \eqno: its number
  if code == 'M' and around and isdisplay[around] and tex.nest.ptr == depth[around] + 1 then event 'Q' end
  event(code)
  open[#open + 1] = moment
  inside[moment] = moment
  depth[moment] = tex.nest.ptr
  isdisplay[moment] = code == 'D'
end

-- authors have \displaystyle run \everydisplay again, for its spacing: one that
-- a formula has begun already begins no other. breqn runs it at the start of a
-- formula of the line, instead of \everymath
local MATH
for mode, name in pairs(tex.getmodevalues()) do if name == 'math' then MATH = mode end end
local function isinside()
  local around, at = open[#open], tex.nest.ptr
  return around and depth[around] == at or at > 0 and math.abs(tex.nest[at - 1].mode) == MATH
end
function M.display()
  if isinside() then return end
  M.math 'D'
  token.put_next(token.create 'aftergroup', token.create 'a@enddisplay')
end

-- Two commands that call each other may announce the same region twice.
local regions = {}
function M.region(name)
  local twice = false
  for _, r in ipairs(regions) do twice = twice or r == name end
  regions[#regions + 1] = not twice and name or false
  if not twice then event('Y', name) end
end
function M.close()
  if table.remove(regions) then event 'y' end
end

-- hyperref's command for a note calls LaTeX's, or is passed over
local notes = {}
local noted
function M.note(class)
  notes[#notes + 1] = noted ~= moment
  if noted ~= moment then event('I', nil, class) noted = moment end
end
function M.endnote()
  if table.remove(notes) then event 'i' end
end

function M.heading(name)
  M.region('H' .. (M.levels[name:match '^[^*-]*'] or 2))
end

local described, name, sheet
function M.describe(key) described = key end
-- pdfpages asks for each page of a file by its number
function M.sheet(key) sheet = key:match '^%s*%d+%s*$' and 'page=' .. key end
-- as the author wrote it; \detokenize puts a space after each command
function M.named(text) name = text:gsub('(\\%a+) (%A)', '%1%2') end
function M.picture(file)
  local options = sheet and described and sheet .. ',' .. described or sheet or described
  event('X', 'G ' .. (options and '[' .. options .. ']' or '') .. '{' .. (name or file) .. '}')
  described, name, sheet = nil, nil, nil
end

-- The engine packs each cell and each row of an alignment when it is complete.
-- The alignment's own end is not told; the box around it is, and what follows
-- the box is outside.
local PACKED = { align_set = 'c', fin_row = 'r' }
local aligned = false
local spanning -- the nesting level of a \multispan whose cell has not ended yet
luatexbase.add_to_callback('hpack_filter', function(_, group)
  if PACKED[group] then event(PACKED[group]) aligned = true spanning = nil end
  return true
end, 'aldine cells')
-- a cell with nothing in it, as before the line of a \cmidrule, is not told
local first = false -- the next \multispan is the first of two for one cell
function M.cline(from) first = from == 1 end
function M.span()
  if first then first = false return end
  if spanning == tex.nest.ptr then event 'c' end
  spanning = tex.nest.ptr
end
luatexbase.add_to_callback('vpack_filter', function(_, group)
  if group == 'vtop' or group == 'vbox' or group == 'vcenter' or group == 'insert' then settle(tex.nest.ptr + 1) end
  if aligned and (group == 'vtop' or group == 'vbox' or group == 'vcenter') then
    aligned = false
    event '-'
  end
  return true
end, 'aldine boxes')

-- ---- fonts ----
local GLYPH, HLIST, VLIST, RULE = node.id 'glyph', node.id 'hlist', node.id 'vlist', node.id 'rule'
local KERN, GLUE, DISC, MATH, WHATSIT = node.id 'kern', node.id 'glue', node.id 'disc', node.id 'math', node.id 'whatsit'
local MARGIN = node.id 'margin_kern'
local DIR = node.id 'dir'
local LITERAL = node.subtype 'pdf_literal'
local SPECIAL = node.subtype 'special'
local LINK, LINKED = node.subtype 'pdf_start_link', node.subtype 'pdf_end_link'
local LINE = 1 -- a box that holds a line of a paragraph
local fontinfo = {}
local told = {}
local texts = {}

local function virtual(t) return t and (t.type == 'virtual' or t.fonts) and t end

-- { wide: codes are glyph numbers, characters, slots: the font behind a virtual one }
local function info(id)
  local f = fontinfo[id]
  if f then return f end
  local t = font.getfont(id) or font.fonts[id] or {}
  f = { name = (t.name or '?'):match '[^/]*$', characters = t.characters or {} }
  f.wide = t.encodingbytes == 2 or t.format == 'opentype' or t.format == 'truetype'
  if not f.wide then f.virtual = virtual(t) or virtual(font.getcopy and font.getcopy(id)) end
  f.hb = t.hb and t.hb.shared and t.hb.shared.font
  if f.wide then f.name = t.psname or f.name else f.meanings = meanings.of(id) end
  fontinfo[id] = f
  put('F %d %s', id, plain(f.name))
  return f
end

-- the codes the PDF holds: the glyph number, or the slots of the fonts that draw;
-- a virtual character may draw several, as ff in the Times of ptmr8t
local function codes(id, c, out, depth)
  local f = info(id)
  local g = f.wide and f.characters[c]
  if g then out[#out + 1] = g.index or c return out end
  local commands = not f.wide and f.virtual and depth < 5 and ((f.virtual.characters or {})[c] or {}).commands
  local before, k = #out, 1
  for _, o in ipairs(commands or {}) do
    if o[1] == 'font' then k = o[2]
    elseif o[1] == 'slot' or o[1] == 'char' then
      local i, ch = k, o[2]
      if o[1] == 'slot' then i, ch = o[2], o[3] end
      local sub = f.virtual.fonts and f.virtual.fonts[i] or not f.virtual.fonts and { id = i }
      if sub and sub.id and sub.id > 0 and sub.id ~= id then codes(sub.id, ch, out, depth + 1) else out[#out + 1] = ch end
    end
  end
  if #out == before then out[#out + 1] = c end
  return out
end

local function hex(s) return (s:gsub('[%c\127\\ ]', function(c) return string.format('\\x%02x', c:byte()) end)) end
local function utf16(s)
  local t = {}
  local high
  for h in s:gmatch '%x%x%x%x' do
    local u = tonumber(h, 16)
    if u >= 0xD800 and u < 0xDC00 then high = u
    elseif high then t[#t + 1] = utf8.char(0x10000 + (high - 0xD800) * 1024 + u - 0xDC00) high = nil
    else t[#t + 1] = utf8.char(u) end
  end
  return table.concat(t)
end

-- the shapes of Arabic letters as the letters themselves, and so the small
-- capitals and old numbers older fonts have in the private area, 0xF700 further on
local compose = require 'lua-uni-normalize'.NFKC
local function letters(u)
  u = u:gsub('[\xEF][\x9C-\x9F][\x80-\xBF]', function(x)
    local c = utf8.codepoint(x) - 0xF700
    return c > 0x20 and c < 0x100 and utf8.char(c) or nil
  end)
  for _, c in utf8.codes(u, true) do
    if c >= 0xFB50 and c <= 0xFDFF or c >= 0xFE70 and c <= 0xFEFC then return compose(u) end
  end
  return u
end

-- ---- the forms of OpenType math fonts ----
-- fonts keep them in the private areas, one in plane 14
local function ordinary(c) return c < 0xE000 or c > 0xF8FF and c < 0xE0000 end
-- letters of two scripts that fonts draw with one glyph, as the plain letter
local LATIN = {}
for greek, latin in ('ΑAΒBΕEΖZΗHΙIΚKΜMΝNΟOΡPΤTΥYΧXοo'):gmatch '([\xCE\xCF][\x80-\xBF])(%a)' do LATIN[greek] = latin end
local function shape(c) local s = compose(utf8.char(c)) return LATIN[s] or s end

-- glyph number -> the character it is by itself; the code of a larger form or of a piece -> the one it is of
local function formsOf(f, t)
  f.own, f.base = {}, {}
  local shared = t.shared and t.shared.rawdata
  for c, d in pairs(shared and shared.descriptions or {}) do
    if d.index and ordinary(c) and not (f.own[d.index] and f.own[d.index] < c) then f.own[d.index] = c end
  end
  local all = {}
  for c in pairs(f.characters) do if ordinary(c) then all[#all + 1] = c end end
  table.sort(all) -- a piece two signs share is of the first
  for _, c in ipairs(all) do
    local g = f.characters[c]
    local seen = {}
    while g and not seen[g] do
      seen[g] = true
      for _, parts in ipairs { g.vert_variants or {}, g.horiz_variants or {} } do
        for _, p in ipairs(parts) do f.base[p.glyph] = f.base[p.glyph] or c end
      end
      if g.next then f.base[g.next] = f.base[g.next] or c end
      g = f.characters[g.next]
    end
  end
  -- what a feature puts in a sign's place
  for _, lookup in ipairs(shared and shared.resources and shared.resources.sequences or {}) do
    if lookup.type == 'gsub_single' or lookup.type == 'gsub_alternate' then
      for _, step in ipairs(lookup.steps or {}) do
        for c, to in pairs(step.coverage or {}) do
          for _, g in ipairs(type(to) == 'table' and to or { to }) do
            if type(c) == 'number' and type(g) == 'number' and ordinary(c) and not ordinary(g) then f.base[g] = f.base[g] and math.min(f.base[g], c) or c end
          end
        end
      end
    end
  end
end

-- What a character of a math font means: a form of it without a code of its own
-- is the character still, whatever the glyph is called.
local function inMath(f, c)
  if not ordinary(c) then return f.base[c] end
  local own = f.characters[c] and f.own[f.characters[c].index]
  return own and own ~= c and shape(own) ~= shape(c) and own or c
end

-- `n`: a glyph node of it, which HarfBuzz gives the letters it was made of
local function tell(id, c, n)
  local key = id * 0x200000 + c
  if told[key] or n == nil and told[key] == false then return end
  told[key] = true
  local f = info(id)
  local u
  local alone -- known of this glyph, not of its font
  if f.wide then
    if f.base == nil then
      local t = font.getfont(id) or font.fonts[id] or {}
      f.base = false
      if t.MathConstants then formsOf(f, t) end
    end
    local g = f.characters[c]
    u = g and (g.tounicode or c >= 0xF0000 and g.unicode)
    if type(u) == 'table' then
      local t = {}
      for i, v in ipairs(u) do t[i] = type(v) == 'number' and utf8.char(v) or utf16(v) end
      u = table.concat(t)
    elseif type(u) == 'number' then u = utf8.char(u)
    elseif u then u = utf16(u) end
    -- a small capital some fonts give a number of their own: its glyph is called a.sc
    local own = u and u ~= '' and utf8.len(u) == 1 and utf8.codepoint(u) or c
    if own >= 0xE000 and own <= 0xF8FF and f.hb and g and g.index then
      local ok, name = pcall(f.hb.get_glyph_name, f.hb, g.index)
      u = ok and name and name:match '%.s[mc]' and meanings.named(name) or u
    end
    if f.base and (ordinary(c) or not u or u == '' or u == '\u{FFFD}' or not ordinary(utf8.codepoint(u))) then
      local x = inMath(f, c)
      u = x and utf8.char(x) or u
    end
    if u and u ~= '' then -- as the font says
    elseif c < 0xD800 or c > 0xF8FF and c < 0xF0000 then u = utf8.char(c)
    else
      local p = n and node.getproperty(n)
      u = p and p.glyph_info
      if u == '' then u = nil end
      alone = u
    end
  else
    u = f.meanings and f.meanings[c]
    u = type(u) == 'number' and utf8.char(u) or u
  end
  if u then
    u = letters(u)
    if alone then put('U %d %d %s =', id, c, hex(u)) return end
    texts[key] = u
    put('U %d %d %s', id, c, hex(u))
  else told[key] = false end -- unless a glyph tells it later
end

-- ---- saved boxes ----
local has = node.get_attribute
local INSERT, ADJUST = node.id 'ins', node.id 'adjust'
-- the moment before a box was begun, which the box carries -> { its last moment, the nesting level around it }
local saved = {}
function M.boxed(n)
  local box = tex.box[n]
  local from = box and has(box, MOMENT)
  if from then saved[from] = { moment, tex.nest.ptr } end
end
local filled = {}
function M.fill(n) filled[#filled + 1] = n end
function M.full()
  local n = table.remove(filled)
  if n then M.boxed(n) end
end

local function each(n, visit)
  while n do
    visit(n)
    local i = n.id
    if i == HLIST or i == VLIST or i == INSERT or i == ADJUST then each(n.head, visit)
    elseif i == DISC then each(n.pre, visit) each(n.post, visit) each(n.replace, visit)
    elseif i == GLUE and n.leader then each(n.leader, visit) end
    n = n.next
  end
end

-- \usebox shows a copy: what happened while the box was filled happens again
-- here. The moments are moved in the box itself, of which the next copy is made;
-- copies made before keep theirs.
function M.use(n)
  local box = tex.box[n]
  local from = box and has(box, MOMENT)
  if not from then return end
  local to, level = from, levels[from] or 0
  if saved[from] then to, level = saved[from][1], saved[from][2]
  else
    -- filled before the document began: a drawing in it ends after the last thing in it
    each(box.head, function(x) to = math.max(to, has(x, MOMENT) or 0) end)
    for m = from + 1, to do to = math.max(to, drawn[m] or 0) end
  end
  event('U', to .. ' ' .. tex.nest.ptr - level, from)
  local by = moment - from
  local function moved(m) return m and (m > from and m <= to and m + by or m) end
  for m = from + 1, to do
    -- what was in no formula of the box is in the one around it now
    local own = inside[m] and inside[m] > from and inside[m] <= to
    inside[m + by], late[m + by], levels[m + by] = own and inside[m] + by or open[#open], moved(late[m]), levels[moment]
    abroad[m + by] = abroad[m]
  end
  local function move(x)
    local m = has(x, MOMENT)
    if m and m >= from and m <= to then node.set_attribute(x, MOMENT, m + by) end
  end
  each(box.head, move)
  node.set_attribute(box, MOMENT, moment)
  saved[moment] = { to + by, tex.nest.ptr }
  moment = to + by
  tex.setattribute('global', MOMENT, moment)
end

-- \copy by itself shows a box again too: told for a drawing, not for letters,
-- which it often sets over each other, as \pmb does.
local asked -- the box \usebox was called with, whose \copy comes
function M.asked(n) asked = n M.use(n) end
function M.copy()
  local n = token.scan_int()
  local own = n ~= asked and n >= 0 and n < 65536
  local box, draws, says = own and tex.box[n], false, false
  asked = own and asked or nil
  if box then each(box.head, function(x)
    says = says or x.id == GLYPH
    draws = draws or (x.id == WHATSIT and x.subtype == LITERAL)
  end) end
  if draws and not says then M.use(n) end
  -- the number is read: the copy gets it back, whatever the letters mean here
  local again = { token.create 'aldinecopy' }
  for digit in tostring(n):gmatch '.' do again[#again + 1] = token.create(digit:byte(), 12) end
  again[#again + 1] = token.create(32, 10)
  token.put_next(again)
end

-- ---- formulas ----
local NOAD, ACCENT, RADICAL, FRACTION, FENCE = node.id 'noad', node.id 'accent', node.id 'radical', node.id 'fraction', node.id 'fence'
local STYLE, CHOICE = node.id 'style', node.id 'choice'
local CHAR, TEXTCHAR, SUBBOX, SUBMLIST, DELIM = node.id 'math_char', node.id 'math_text_char', node.id 'sub_box', node.id 'sub_mlist', node.id 'delim'
local KINDS = { [0] = 'ord', 'op', 'op', 'op', 'bin', 'rel', 'open', 'close', 'punct', 'inner', 'under', 'over', 'vc' }
local LIMITS = { 0, 1, 2 }
local list

local function letter(fam, c, large)
  local id = node.family_font(fam) or 0
  if id > 0 then tell(id, c) end
  if id == 0 or info(id).wide then return string.format('{"c":%d,"f":%d%s}', c, id, large or '') end
  return string.format('{"c":%d,"f":%d,"k":%d%s}', c, id, fam, large or '')
end

local function hyphen(n)
  if n.char ~= 45 and n.char ~= 127 and n.char ~= 173 and n.char ~= 0x2010 then return false end
  -- put there by the line break: last of its line, beside a break that is not one after a written hyphen
  local found = n.prev and n.prev.id == DISC and n.prev.subtype ~= 2
  local q = n.next
  while q do
    if q.id == GLYPH or q.id == HLIST then return false end
    if q.id == DISC then if q.subtype == 2 then return false end found = true end
    q = q.next
  end
  return found
end

local function field(n, style)
  if not n then return 'null' end
  if n.id == CHAR or n.id == TEXTCHAR then return letter(n.fam, n.char) end
  if n.id == SUBMLIST then return '{"m":' .. list(n.head, style) .. '}' end
  if n.id == SUBBOX then return '{"x":' .. list(n.head, style) .. '}' end
  return 'null'
end

local function delimiter(d)
  if not d or d.id ~= DELIM then return 'null' end
  if d.small_char ~= 0 or d.small_fam ~= 0 then return letter(d.small_fam, d.small_char) end
  if d.large_char ~= 0 or d.large_fam ~= 0 then return letter(d.large_fam, d.large_char, ',"L":1') end
  return 'null'
end

-- 0 display, 1 text, 2 script, 3 scriptscript
local STYLES = { display = 0, text = 1, script = 2, scriptscript = 3 }
local function smaller(s) return s < 2 and 2 or 3 end
local BRANCH = { [0] = 'display', 'text', 'script', 'scriptscript' }

local function scripts(n, style)
  local s = smaller(style)
  return string.format('"u":%s,"b":%s', field(n.sup, s), field(n.sub, s))
end

-- the formula a math node begins or ends; the node at its end knows
local function formula(n)
  local e = n
  while e and not (e.id == MATH and e.subtype == 1) do e = e.next end
  local m = node.get_attribute(e or n, MOMENT) or 0
  return late[m] or inside[m] or 0
end

function list(n, style)
  local t = {}
  local shown
  local function add(...) t[#t + 1] = string.format(...) end
  local function drawing(n) -- once a moment
    local m = has(n, MOMENT) or 0
    if m ~= shown then add('{"t":"lit","n":%d}', m) end
    shown = m
  end
  while n do
    local i = n.id
    if i == NOAD then
      add('{"t":"%s","s":%d,"n":%s,%s}', KINDS[n.subtype] or 'ord', LIMITS[n.subtype] or 0, field(n.nucleus, style), scripts(n, style))
    elseif i == ACCENT then
      local a = n.accent or n.bot_accent
      add('{"t":"acc","a":%s,"n":%s,%s}', a and field(a, style) or 'null', field(n.nucleus, style), scripts(n, style))
    elseif i == RADICAL then
      add('{"t":"rad","s":%s,"n":%s,"g":%s,%s}', delimiter(n.left), field(n.nucleus, style), field(n.degree, 3), scripts(n, style))
    elseif i == FRACTION then
      local s = style == 0 and 1 or smaller(style)
      add('{"t":"frac","w":%d,"n":%s,"d":%s,"L":%s,"R":%s}', n.width or 0, field(n.num, s), field(n.denom, s), delimiter(n.left), delimiter(n.right))
    elseif i == FENCE then
      add('{"t":"%s","n":%s}', n.subtype == 1 and 'left' or n.subtype == 2 and 'mid' or 'right', delimiter(n.delim))
    elseif i == STYLE then
      local s = STYLES[(n.style or ''):match '%a+' or '']
      style = s or style
      add('{"t":"style","s":%d}', style)
    elseif i == CHOICE then
      add('{"t":"ch","l":%s}', list(n[BRANCH[style]], style))
    elseif i == GLYPH then
      tell(n.font, n.char, n)
      add('{"c":%d,"f":%d%s}', n.char, n.font, hyphen(n) and ',"h":1' or '') -- in words of several lines
    elseif i == HLIST then add('{"t":"hb","l":%s}', list(n.head, style))
    elseif i == VLIST then add('{"t":"vb","l":%s}', list(n.head, style))
    elseif i == GLUE then add('{"t":"sp","s":%d,"w":%d}', n.subtype, n.width)
    elseif i == KERN then add('{"t":"kern","w":%d}', n.kern)
    elseif i == RULE then if n.subtype == 1 or n.subtype == 2 then drawing(n) elseif n.width ~= 0 then add '{"t":"rule"}' end -- a strut is no line
    elseif i == WHATSIT and n.subtype == LITERAL then drawing(n)
    elseif i == DISC then
      if n.replace then for g in node.traverse(n.replace) do if g.id == GLYPH then tell(g.font, g.char) add('{"c":%d,"f":%d}', g.char, g.font) end end end
    elseif i == MATH then
      add('{"t":"$","n":%d,"s":%d}', formula(n), n.subtype)
    end
    n = n.next
  end
  return '[' .. table.concat(t, ',') .. ']'
end

-- gives the signs of a formula another moment. They have several where a command
-- between them set a box to measure it, as \hat does
local SIGNS = { [ACCENT] = { 'accent', 'bot_accent' }, [RADICAL] = { 'left' }, [FRACTION] = { 'left', 'right' }, [FENCE] = { 'delim' } }
local PARTS = { [NOAD] = { 'nucleus', 'sup', 'sub' }, [ACCENT] = { 'nucleus', 'sup', 'sub' }, [RADICAL] = { 'nucleus', 'sup', 'sub' }, [FRACTION] = { 'num', 'denom' } }
local function move(n, around, to)
  local function one(x)
    local m = has(x, MOMENT)
    if m and m < to and inside[m] == around then node.set_attribute(x, MOMENT, to) end
  end
  while n do
    one(n)
    for _, key in ipairs(SIGNS[n.id] or {}) do if n[key] then one(n[key]) end end
    for _, key in ipairs(PARTS[n.id] or {}) do
      local f = n[key]
      if f then
        one(f)
        if f.id == SUBMLIST then move(f.head, around, to) end
      end
    end
    n = n.next
  end
end

luatexbase.add_to_callback('pre_mlist_to_hlist_filter', function(head, style)
  local at = #open
  while style == 'display' and at > 1 and not isdisplay[open[at]] do at = at - 1 end
  local id = open[at]
  local ok, s = pcall(list, head, STYLES[style:match '%a+'] or 1)
  if not ok then texio.write_nl('aldine: ' .. tostring(s)) return true end
  if not id or tex.nest.ptr > depth[id] then
    -- \everymath was set to something else, as \text does: known only now
    local around = inside[moment]
    event 'M'
    id = moment
    open[#open + 1] = id
    move(head, around, id)
    event 'm'
    late[moment] = id
  elseif late[moment] then
    event '.' -- a formula in its last words ended here too: what follows is this one's end
  end
  put('T %d %s', id, s)
  return true
end, 'aldine formulas', 1)

-- ---- pages ----
local effective = node.effective_glue
local PAINTS = { f = true, F = true, ['f*'] = true, B = true, ['B*'] = true, b = true, ['b*'] = true, S = true, s = true, sh = true }
local function painting(s)
  local times = 0
  if s:find '[fFbBsS]' then
    for w in s:gmatch '%S+' do if PAINTS[w] then times = times + 1 end end
  end
  return times
end

-- \a@paints{...}: TikZ or pict2e has just written this literal. A drawing may
-- have thousands, and \directlua reads its words as a program each time.
do
  local number = luatexbase.new_luafunction 'aldine_paints'
  lua.get_functions_table()[number] = function()
    local s = token.scan_argument(true)
    local n = tex.nest.top.tail
    if n and n.id == WHATSIT and n.subtype == LITERAL then node.set_attribute(n, PAINTED, painting(s) + 1) end
  end
  token.set_lua('a@paints', number, 'protected', 'global')
end

-- HarfBuzz turns some characters into some glyphs. The first glyph has their
-- text, the others '+'; nothing where a glyph is what the font says of it.
local function cluster(n)
  local p = node.getproperty(n)
  local s = p and p.glyph_info
  if not s then return '' end
  return s == '' and ' +' or s ~= texts[n.font * 0x200000 + n.char] and ' =' .. hex(s) or ''
end

-- where the last character was typed
local atfile, atline = 0, 0
local function typed(n)
  local tag, line = typedin(direct(n))
  local file = 0
  if tagged[tag] and line then file = known(tagged[tag]) else line = 0 end
  if file == atfile and line == atline then return end
  atfile, atline = file, line
  put('n %d %d', file, line)
end

local spoken -- TeX's number of the language of the last character
local heard = {}
function M.home() home = tex.language end

local function glyph(n)
  if not info(n.font).characters[n.char] then -- nothing is drawn
    put('m %d %d %d', has(n, MOMENT) or 0, n.font, n.char)
    return
  end
  tell(n.font, n.char)
  typed(n)
  local lang = n.lang
  -- the letters of a formula have none, which is the number of English: they are told as the text around them
  if lang == 0 and n.left == 0 and n.right == 0 then lang = abroad[has(n, MOMENT) or 0] or home or lang end
  if lang ~= spoken then
    spoken = lang
    heard[spoken] = true
    put('l %d', spoken == home and -1 or spoken)
  end
  for i, code in ipairs(codes(n.font, n.char, {}, 0)) do
    put('g %d %d %d %d %d%s', has(n, MOMENT) or 0, n.font, n.char, code, hyphen(n) and 1 or 0, i == 1 and cluster(n) or ' +')
  end
end

-- A dimension left open takes that of the box. The engine draws nothing without an area: struts.
local OPEN = -0x40000000
local function drawn(n, box)
  local w = n.width == OPEN and box.width or n.width
  local h = n.height == OPEN and box.height or n.height
  local d = n.depth == OPEN and box.depth or n.depth
  return w > 0 and h + d > 0
end

local horizontal, vertical
-- The space a line was broken at is gone from the list; the same place may be
-- inside a line of the finished PDF.
local function brokenatspace(line) -- the last character, or nil
  local n = node.tail(line.head)
  while n and n.id ~= GLYPH and n.id ~= HLIST and n.id ~= VLIST do
    if n.id == DISC then return nil end
    n = n.prev
  end
  return n and n.id == GLYPH and not hyphen(n) and n or nil
end

local function common(n, i, box)
  if i == HLIST then
    horizontal(n)
    local last = n.subtype == LINE and n.head and brokenatspace(n)
    if last then put('s %d', has(last, MOMENT) or 0) end
  elseif i == VLIST then vertical(n)
  elseif i == RULE then
    if n.subtype == 1 or n.subtype == 2 then put('w %d %d', has(n, MOMENT) or 0, n.subtype == 2 and 14 or 12)
    elseif n.subtype == 0 and drawn(n, box) then put('r %d', has(n, MOMENT) or 0) end
  elseif i == WHATSIT and n.subtype == LITERAL then
    -- what TeX itself wrote cannot be read here: the engine answers 'data'
    local s = tostring(n.data or '')
    local told = has(n, PAINTED)
    local paints = told and told - 1 or s == 'data' and -1 or painting(s)
    if told or paints ~= 0 then put('w %d 7 %d', has(n, MOMENT) or 0, paints) end
  elseif i == WHATSIT and n.subtype == SPECIAL then
    -- a link as XeTeX's driver is told of it
    -- PSTricks: XeTeX's driver has it drawn as a picture, LuaTeX draws nothing;
    -- \pstVerb, which mostly computes, writes PST
    local s = tostring(n.data or '')
    local link = s:match '^pdf:%s*([be])ann'
    if link then put('%s %d', link == 'b' and 'a' or 'z', has(n, MOMENT) or 0)
    elseif s:find '^pst:' or (s:find '^PST:' and (s:find '%f[%a]stroke%f[%A]' or s:find '%f[%a]fill%f[%A]')) then put('w %d 13', has(n, MOMENT) or 0) end
  elseif i == WHATSIT and (n.subtype == LINK or n.subtype == LINKED) then put('%s %d', n.subtype == LINK and 'a' or 'z', has(n, MOMENT) or 0)
  elseif i == GLUE and n.leader then
    -- shown as often as there is room
    local l = n.leader
    if l.id == RULE then put('r %d', has(l, MOMENT) or has(n, MOMENT) or 0)
    else put 'k' common(l, l.id, box) put 'K' end
  end
end

-- What runs from right to left stands between '<' and '>', in reading order,
-- and what runs from left to right in it between '(' and ')'.
local way = 'TLT'
local function begin(dir)
  local before = way
  way = dir
  if way ~= before then put(way == 'TRT' and '<' or '(') end
  return before
end
local function back(before)
  if way ~= before then put(way == 'TRT' and '>' or ')') end
  way = before
end

function horizontal(box)
  local open = { begin(box.dir == 'TRT' and 'TRT' or 'TLT') }
  local n = box.head
  while n do
    local i = n.id
    if i == GLYPH then glyph(n)
    elseif i == DIR then
      local sign, dir = tostring(n.dir):match '^([+-]?)(%u+)$'
      if sign == '-' or n.subtype == 1 then
        if #open > 1 then back(table.remove(open)) end
      elseif dir then open[#open + 1] = begin(dir == 'TRT' and 'TRT' or 'TLT') end
    elseif i == GLUE and not n.leader then
      if n.width >= 0 and effective(n, box) > 0 then put('s %d %d', has(n, MOMENT) or 0, (n.subtype == 13 or n.subtype == 14) and 1 or 0) end -- \hidewidth is no space
    elseif i == DISC then
      local d = n.replace
      while d do if d.id == GLYPH then glyph(d) end d = d.next end
    else common(n, i, box) end
    n = n.next
  end
  while #open > 0 do back(table.remove(open)) end
end

function vertical(box)
  local before = begin 'TLT'
  local n = box.head
  while n do common(n, n.id, box) n = n.next end
  back(before)
end

local pages = 0
luatexbase.add_to_callback('pre_shipout_filter', function(box)
  pages = pages + 1
  put('B %d', pages)
  local ok, e = pcall(box.id == HLIST and horizontal or vertical, box)
  if not ok then texio.write_nl('aldine: ' .. tostring(e)) end
  return true
end, 'aldine pages')

-- \l@german is the number of German
local function languages()
  for _, name in ipairs(tex.hashtokens()) do
    local called = name:match '^l@(%a+)$'
    local t = called and token.create(name)
    if t and heard[t.mode] and t.mode ~= home and t.cmdname:find 'given' then put('L %d %s', t.mode, called) end
  end
end

-- Some classes end the document their own way, so no hook of LaTeX is used here.
luatexbase.add_to_callback('finish_pdffile', function()
  local h = io.open((status.output_directory or '.') .. '/aldine-marks.txt', 'wb')
  if not h then return end
  pcall(languages)
  h:write('aldine-marks 1\n', table.concat(out, '\n'), '\nZ\n')
  h:close()
end, 'aldine end')

return M
