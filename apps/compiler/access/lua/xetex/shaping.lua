-- XeTeX shapes with HarfBuzz; the glyphs are only the same when LuaTeX does too.
-- Without a script in the source it takes that of the text; luaotfload takes
-- none. So such characters get the same font with the script said.
local define = luaotfload.define_font
luatexbase.remove_from_callback('define_font', 'luaotfload.define_font')
-- XeTeX also finds a font file named without its ending
local function whole(file)
  if file:lower():find '%.[ot]t[fc]$' then return file end
  for _, kind in ipairs { { '.otf', 'opentype fonts' }, { '.ttf', 'truetype fonts' }, { '.ttc', 'truetype fonts' } } do
    if kpse.find_file(file .. kind[1], kind[2]) then return file .. kind[1] end
  end
  return file
end
luatexbase.add_to_callback('define_font', function(name, size, id)
  name = name:gsub('^%[([^%]:]+)%]', function(f) return '[' .. whole(f) .. ']' end):gsub('^file:([^:]+)', function(f) return 'file:' .. whole(f) end)
  if name:find 'mode=node' then
    name = name:gsub('mode=node', 'mode=harf'):gsub('script=latn;?', ''):gsub('script=dflt;?', '')
  end
  return define(name, size, id)
end, 'luaotfload.define_font')

local RANGES = {
  { 0x0370, 0x03FF, 'grek' }, { 0x0400, 0x052F, 'cyrl' }, { 0x0530, 0x058F, 'armn' }, { 0x0590, 0x05FF, 'hebr' },
  { 0x0600, 0x06FF, 'arab' }, { 0x0700, 0x074F, 'syrc' }, { 0x0750, 0x077F, 'arab' }, { 0x0780, 0x07BF, 'thaa' },
  { 0x08A0, 0x08FF, 'arab' }, { 0x0900, 0x097F, 'deva' }, { 0x0980, 0x09FF, 'beng' }, { 0x0A00, 0x0A7F, 'guru' },
  { 0x0A80, 0x0AFF, 'gujr' }, { 0x0B00, 0x0B7F, 'orya' }, { 0x0B80, 0x0BFF, 'taml' }, { 0x0C00, 0x0C7F, 'telu' },
  { 0x0C80, 0x0CFF, 'knda' }, { 0x0D00, 0x0D7F, 'mlym' }, { 0x0D80, 0x0DFF, 'sinh' }, { 0x0E00, 0x0E7F, 'thai' },
  { 0x0E80, 0x0EFF, 'lao ' }, { 0x0F00, 0x0FFF, 'tibt' }, { 0x1000, 0x109F, 'mymr' }, { 0x10A0, 0x10FF, 'geor' },
  { 0x1200, 0x139F, 'ethi' }, { 0x1780, 0x17FF, 'khmr' }, { 0x1800, 0x18AF, 'mong' }, { 0xFB1D, 0xFB4F, 'hebr' },
  { 0xFB50, 0xFDFF, 'arab' }, { 0xFE70, 0xFEFE, 'arab' },
}
local function script(c)
  if c < 0x370 then return nil end
  for _, r in ipairs(RANGES) do if c >= r[1] and c <= r[2] then return r[3] end end
  return nil
end

-- the second shaping model of the scripts of India and Burma, where the font has it
local SECOND = { deva = 'dev2', beng = 'bng2', guru = 'gur2', gujr = 'gjr2', orya = 'ory2', taml = 'tml2',
  telu = 'tel2', knda = 'knd2', mlym = 'mlm2', mymr = 'mym2' }
local hb = require 'luaharfbuzz'
local function tagfor(f, tag)
  local second = SECOND[tag]
  if not second then return tag end
  local face = f.hb and f.hb.shared and f.hb.shared.face
  for _, t in ipairs(face and face:ot_layout_get_script_tags(hb.Tag.new 'GSUB') or {}) do
    if tostring(t) == second then return second end
  end
  return tag
end

local fonts = {}
local function with(id, tag)
  local key = id .. tag
  if fonts[key] == nil then
    fonts[key] = false
    local f = font.getfont(id)
    local name = f and f.name or ''
    if name:find 'mode=harf' and not name:find 'script=' then
      local ok, new = pcall(define, name:gsub(';?$', ';script=' .. tagfor(f, tag) .. ';', 1), f.size)
      if ok and type(new) == 'number' then fonts[key] = new end
    end
  end
  return fonts[key]
end

-- signs that belong to any script stay with the text before them
local function common(c) return c >= 0x0300 and c <= 0x036F or c == 0x200C or c == 0x200D or c == 0x0964 or c == 0x0965 or c == 0x25CC end

local GLYPH = node.id 'glyph'
local function change(head)
  local last
  for n in node.traverse_id(GLYPH, head) do
    local tag = common(n.char) and last or script(n.char)
    last = tag
    local id = tag and with(n.font, tag)
    if id then n.font = id end
  end
  return true
end
for _, list in ipairs { 'pre_linebreak_filter', 'hpack_filter' } do
  luatexbase.add_to_callback(list, change, 'aldine scripts')
  luatexbase.declare_callback_rule(list, 'aldine scripts', 'before', 'luaotfload.node_processor')
end
