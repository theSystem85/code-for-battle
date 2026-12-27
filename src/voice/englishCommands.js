// Initial language pack. Action identifiers are independent of spoken phrases.
export const language = 'en-US'
const numbers = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ')
export const normalize = value => String(value).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim().split(/\s+/).map(word => numbers.includes(word) ? numbers.indexOf(word) : word).join(' ')
export function variants(pattern, plural = '') {
  const hasCount = pattern.includes('{number}')
  const quantities = hasCount ? Array.from({ length: 20 }, (_, i) => i + 1) : [1]
  return quantities.flatMap(quantity => {
    const phrase = pattern.replace('{number}', String(quantity))
    const result = [{ text: normalize(phrase), quantity }]
    if (hasCount && quantity === 1) {
      result.push({ text: normalize(pattern.replace('{number}', '')), quantity })
      if (plural && phrase.endsWith(plural)) {
        const singular = plural.endsWith('ies') ? plural.slice(0, -3) + 'y' : plural.replace(/s$/, '')
        result.push({ text: normalize(phrase.slice(0, -plural.length) + singular), quantity })
        result.push({ text: normalize(pattern.replace('{number}', '').slice(0, -plural.length) + singular), quantity })
      }
    }
    return result
  })
}
