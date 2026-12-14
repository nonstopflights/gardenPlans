import type { Height, Seed } from '../../data/types'

/** What a seed packet says, read from its photo, its shop page or pasted text. */
export interface PacketFields {
  name: string
  variety: string
  family: string
  height?: Height
  /** Days to maturity (the first number of a range). */
  days?: number
  source?: string
  spacing?: string
  depth?: string
  /** "6-8 weeks before last frost". */
  startIndoors?: string
  sun?: 'full' | 'part' | 'shade'
}

export const FAMILIES = [
  'artichoke',
  'bean',
  'brassica',
  'flower',
  'greens',
  'herb',
  'lettuce',
  'melon',
  'onion',
  'pepper',
  'root',
  'squash',
  'tomato',
  'other',
] as const

interface Crop {
  /** Words that name the crop on a packet, lower-case. */
  words: string[]
  name: string
  family: string
  height: Height
}

// Checked in order: the first crop whose word appears wins, so specific words come first.
const CROPS: Crop[] = [
  { words: ['tomatillo'], name: 'Tomatillo', family: 'tomato', height: 'tall' },
  { words: ['tomato'], name: 'Tomato', family: 'tomato', height: 'tall' },
  { words: ['jalapeño', 'jalapeno', 'pepper', 'chili', 'chile', 'poblano', 'habanero'], name: 'Pepper', family: 'pepper', height: 'medium' },
  { words: ['zucchini', 'squash', 'pumpkin'], name: 'Squash', family: 'squash', height: 'short' },
  { words: ['cucumber'], name: 'Cucumber', family: 'squash', height: 'tall' },
  { words: ['watermelon', 'cantaloupe', 'melon'], name: 'Melon', family: 'melon', height: 'short' },
  { words: ['lima'], name: 'Lima bean', family: 'bean', height: 'tall' },
  { words: ['bean'], name: 'Bean', family: 'bean', height: 'short' },
  { words: ['snap pea', 'snow pea', 'pea'], name: 'Pea', family: 'bean', height: 'tall' },
  { words: ['lettuce'], name: 'Lettuce', family: 'lettuce', height: 'short' },
  { words: ['kale', 'collard', 'cabbage', 'broccolini', 'broccoli', 'cauliflower', 'brussels', 'kohlrabi'], name: '', family: 'brassica', height: 'medium' },
  { words: ['spinach', 'chard', 'arugula', 'mizuna', 'mustard', 'bok choy', 'pak choi'], name: '', family: 'greens', height: 'short' },
  { words: ['onion', 'leek', 'shallot', 'scallion', 'garlic'], name: '', family: 'onion', height: 'short' },
  { words: ['carrot', 'beet', 'radish', 'turnip', 'parsnip'], name: '', family: 'root', height: 'short' },
  { words: ['basil', 'parsley', 'cilantro', 'dill', 'thyme', 'oregano', 'sage', 'mint', 'rosemary', 'chive', 'cumin', 'fennel'], name: '', family: 'herb', height: 'short' },
  { words: ['sunflower'], name: 'Sunflower', family: 'flower', height: 'tall' },
  { words: ['zinnia', 'marigold', 'cosmos', 'nasturtium', 'yarrow', 'calendula', 'flower'], name: '', family: 'flower', height: 'short' },
  { words: ['artichoke'], name: 'Artichoke', family: 'artichoke', height: 'medium' },
  { words: ['corn', 'okra'], name: '', family: 'other', height: 'tall' },
  { words: ['eggplant'], name: 'Eggplant', family: 'other', height: 'medium' },
]

/** Seed houses, as the library writes them. */
const SOURCES: [RegExp, string][] = [
  [/baker\s*creek|rareseeds/i, 'Baker Creek Heirloom Seeds'],
  [/johnny'?s|johnnyseeds/i, "Johnny's Selected Seeds"],
  [/seed\s*savers/i, 'Seed Savers Exchange'],
  [/botanical\s*interests/i, 'Botanical Interests'],
  [/burpee/i, 'Burpee'],
  [/territorial/i, 'Territorial Seed Company'],
  [/high\s*mowing/i, 'High Mowing Organic Seeds'],
  [/renee'?s\s*garden/i, "Renee's Garden"],
  [/hudson\s*valley/i, 'Hudson Valley Seed Company'],
  [/southern\s*exposure/i, 'Southern Exposure Seed Exchange'],
  [/park\s*seed/i, 'Park Seed'],
  [/ferry[-\s]*morse/i, 'Ferry-Morse'],
  [/fedco/i, 'Fedco Seeds'],
  [/eden\s*brothers/i, 'Eden Brothers'],
]

const title = (s: string) => s.replace(/\b([a-z])/g, c => c.toUpperCase())

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function findCrop(text: string): { crop: Crop; word: string } | null {
  const lower = text.toLowerCase()
  for (const crop of CROPS) {
    for (const word of crop.words) {
      if (new RegExp(`\\b${escape(word)}(e?s)?\\b`).test(lower)) return { crop, word }
    }
  }
  return null
}

/** The packet's title line with the seed house and shop words taken off. */
function titleLine(text: string): string {
  const first = text.split(/\n/).map(l => l.trim()).find(l => l !== '') ?? ''
  return first
    .split(/\s[|–—-]\s/)[0]
    .replace(/\b(organic|heirloom|seeds?|packet|open[-\s]pollinated|non[-\s]gmo)\b/gi, ' ')
    .replace(/\(.*?\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** The crop's own word, in the shape the library uses ("Tomato", "Kale"). */
function cropName(crop: Crop, word: string): string {
  return crop.name || title(word)
}

/** Name and variety from the title line: "Cherokee Purple Tomato" or "Tomato, Cherokee Purple". */
function nameAndVariety(line: string, found: { crop: Crop; word: string } | null): { name: string; variety: string } {
  if (!found) {
    const [a, ...rest] = line.split(/,\s*/)
    return rest.length > 0 ? { name: title(a), variety: rest.join(', ') } : { name: line, variety: '' }
  }
  const name = cropName(found.crop, found.word)
  const variety = line
    .replace(new RegExp(`\\b${escape(found.word)}(e?s)?\\b`, 'i'), ' ')
    .replace(/^[\s,:;-]+|[\s,:;-]+$/g, '')
    .replace(/\s*,\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return { name, variety }
}

function heightFrom(text: string, crop: Crop | undefined): Height | undefined {
  const lower = text.toLowerCase()
  if (/\b(pole|climbing|vining|indeterminate|trellis)\b/.test(lower)) return 'tall'
  if (/\b(bush|dwarf|compact|container)\b/.test(lower)) return crop?.height === 'tall' ? 'medium' : 'short'
  if (/\bdeterminate\b/.test(lower)) return 'medium'
  const feet = /(?:height|grows?(?: to)?|reaches)\D{0,12}(\d+(?:\.\d+)?)\s*(?:-\s*\d+\s*)?(?:ft|feet|')/i.exec(text)
  if (feet) {
    const ft = Number(feet[1])
    return ft >= 4 ? 'tall' : ft >= 2 ? 'medium' : 'short'
  }
  return crop?.height
}

/** Reads free packet text (a photo's words, a shop page, a paste) into fields to review. */
export function parsePacket(text: string): PacketFields {
  const line = titleLine(text)
  const found = findCrop(line) ?? findCrop(text)
  const { name, variety } = nameAndVariety(line, findCrop(line))
  const fields: PacketFields = {
    name: name || (found ? cropName(found.crop, found.word) : ''),
    variety: name ? variety : '',
    family: found?.crop.family ?? 'other',
  }
  const height = heightFrom(text, found?.crop)
  if (height) fields.height = height

  const days =
    /days?\s+to\s+(?:maturity|harvest|bloom)\D{0,6}(\d{2,3})/i.exec(text) ?? /(\d{2,3})\s*(?:-|–|to)?\s*(?:\d{2,3}\s*)?days\b/i.exec(text)
  if (days) fields.days = Number(days[1])

  for (const [re, source] of SOURCES) {
    if (re.test(text)) {
      fields.source = source
      break
    }
  }

  const unit = `(?:"|”|''|in(?:ch(?:es)?)?\\b|cm\\b|ft\\b|feet\\b|')`
  const amount = `\\d+(?:\\.\\d+)?(?:\\s*\\/\\s*\\d+)?(?:\\s*(?:-|–|to)\\s*\\d+(?:\\.\\d+)?)?`
  const spacing = new RegExp(`spac(?:ing|e)\\b[^\\d\\n]{0,24}(${amount}\\s*${unit})`, 'i').exec(text)
  if (spacing) fields.spacing = tidy(spacing[1])
  const depth =
    new RegExp(`depth\\b[^\\d\\n]{0,12}(${amount}\\s*${unit})`, 'i').exec(text) ??
    new RegExp(`(${amount}\\s*${unit})\\s*deep`, 'i').exec(text)
  if (depth) fields.depth = tidy(depth[1])

  const indoors = /start\s+(?:seeds?\s+)?indoors\D{0,12}(\d+\s*(?:-|–|to)\s*\d+|\d+)\s*weeks?(?:\s+before\s+(?:the\s+)?(?:last\s+)?(?:spring\s+)?frost)?/i.exec(text)
  if (indoors) fields.startIndoors = `${indoors[1].replace(/\s*(?:–|to)\s*/, '-').replace(/\s+/g, '')} weeks before last frost`

  if (/\bfull\s+sun\b/i.test(text)) fields.sun = 'full'
  else if (/\bpart(?:ial)?\s+(?:sun|shade)\b/i.test(text)) fields.sun = 'part'
  else if (/\b(?:full\s+)?shade\b/i.test(text)) fields.sun = 'shade'
  return fields
}

function tidy(s: string): string {
  return s
    .replace(/\s+/g, ' ')
    .replace(/\s*(?:–|to)\s*/, '-')
    .replace(/\s*(?:inches|inch|in)\b/i, ' in')
    .replace(/\s*(?:"|”|'')$/, ' in')
    .trim()
}

/** The packet facts written the way the library's notes already read. */
export function notesFor(f: PacketFields): string {
  const parts: string[] = []
  if (f.source) parts.push(`Source: ${f.source}`)
  if (f.days) parts.push(`${f.days} days to maturity`)
  if (f.startIndoors) parts.push(`start indoors ${f.startIndoors}`)
  if (f.spacing) parts.push(`spacing ${f.spacing}`)
  if (f.depth) parts.push(`sow ${f.depth} deep`)
  if (f.sun === 'part') parts.push('part sun')
  if (f.sun === 'shade') parts.push('shade')
  return parts.length === 0 ? '' : `${parts.join('; ')}.`
}

/** A seed already in the library with the same crop and variety, ignoring case and spacing. */
export function findDuplicate(seeds: Seed[], f: Pick<PacketFields, 'name' | 'variety'>): Seed | undefined {
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '')
  const variety = key(f.variety)
  const name = key(f.name)
  if (variety === '' && name === '') return undefined
  return seeds.find(s =>
    variety !== '' ? key(s.variety) === variety && (name === '' || key(s.name).includes(name) || name.includes(key(s.name))) : key(s.name) === name && key(s.variety) === '',
  )
}
