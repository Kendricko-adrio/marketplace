/**
 * Pure helper pengurutan ukuran (size) untuk storefront PDP.
 * Mendukung ukuran numerik/desimal ("39", "40.5", "40,5"), pecahan ala Adidas
 * ("40 2/3", "41 1/3"), prefix wilayah ("EU 40", "US 9.5"), dan urutan standar
 * apparel ("XXS".."6XL", "All Size"/"One Size"/"OS").
 */

const APPAREL_SIZE_ORDER: Record<string, number> = {
  "3XS": 0,
  XXXS: 0,
  "2XS": 1,
  XXS: 1,
  XS: 2,
  S: 3,
  M: 4,
  L: 5,
  XL: 6,
  "2XL": 7,
  XXL: 7,
  "3XL": 8,
  XXXL: 8,
  "4XL": 9,
  XXXXL: 9,
  "5XL": 10,
  "6XL": 11,
  OS: 100,
  "ONE SIZE": 100,
  "ALL SIZE": 100,
  "FREE SIZE": 100,
};

const NUMERIC_SIZE_PATTERN =
  /^(?:(?:EU|US|UK|CM|JP)\s+)?(\d+)(?:[.,](\d+)|\s+(\d+)\s*\/\s*(\d+))?$/i;

function parseNumericSize(raw: string): number | null {
  const match = NUMERIC_SIZE_PATTERN.exec(raw);
  if (!match) return null;
  const whole = Number(match[1]);
  if (!Number.isFinite(whole)) return null;
  if (match[2] !== undefined) {
    const decimal = Number(`${match[1]}.${match[2]}`);
    return Number.isFinite(decimal) ? decimal : null;
  }
  if (match[3] !== undefined && match[4] !== undefined) {
    const num = Number(match[3]);
    const den = Number(match[4]);
    if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return null;
    return whole + num / den;
  }
  return whole;
}

function getApparelRank(raw: string): number | null {
  const key = raw.replace(/\s+/g, " ").toUpperCase();
  return key in APPAREL_SIZE_ORDER ? APPAREL_SIZE_ORDER[key] : null;
}

export function compareSizes(a: string, b: string): number {
  const cleanA = a.trim();
  const cleanB = b.trim();

  const numA = parseNumericSize(cleanA);
  const numB = parseNumericSize(cleanB);
  if (numA !== null && numB !== null) {
    if (numA !== numB) return numA - numB;
    return cleanA.localeCompare(cleanB, undefined, {
      numeric: true,
      sensitivity: "base",
    });
  }

  const rankA = getApparelRank(cleanA);
  const rankB = getApparelRank(cleanB);
  if (rankA !== null && rankB !== null) {
    if (rankA !== rankB) return rankA - rankB;
    return cleanA.localeCompare(cleanB, undefined, {
      numeric: true,
      sensitivity: "base",
    });
  }

  // Urutan kategori bila tercampur: numerik < apparel < teks lainnya.
  const catA = numA !== null ? 0 : rankA !== null ? 1 : 2;
  const catB = numB !== null ? 0 : rankB !== null ? 1 : 2;
  if (catA !== catB) return catA - catB;

  return cleanA.localeCompare(cleanB, undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

export function sortSizes(sizes: readonly string[]): string[] {
  return [...sizes].sort(compareSizes);
}
