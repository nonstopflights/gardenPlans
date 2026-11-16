/** Lower-case, dashed, diacritic-free text: "Early Jalapeño" → "early-jalapeno". */
function slug(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** A plant id from name and variety that isn't in `taken`; adds -2, -3 … when it is. */
export function slugId(name: string, variety: string, taken: Set<string>): string {
  const base = slug(`${name} ${variety}`) || 'plant'
  if (!taken.has(base)) return base
  let n = 2
  while (taken.has(`${base}-${n}`)) n++
  return `${base}-${n}`
}
