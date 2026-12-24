/**
 * EMVCo QRIS (Quick Response Code Indonesian Standard) helpers.
 * Converts a static merchant QRIS payload string into a dynamic QRIS payload
 * with an embedded transaction amount and valid CRC16-CCITT checksum.
 */

interface TlvEntry {
  tag: string;
  value: string;
}

/**
 * Parse EMVCo TLV (Tag-Length-Value) sequence into ordered entries.
 */
function parseTlv(payload: string): TlvEntry[] | null {
  const entries: TlvEntry[] = [];
  let idx = 0;
  while (idx < payload.length) {
    if (idx + 4 > payload.length) return null;
    const tag = payload.slice(idx, idx + 2);
    const lenStr = payload.slice(idx + 2, idx + 4);
    if (!/^\d{2}$/.test(lenStr)) return null;
    const len = Number(lenStr);
    const valueStart = idx + 4;
    const valueEnd = valueStart + len;
    if (valueEnd > payload.length) return null;
    entries.push({ tag, value: payload.slice(valueStart, valueEnd) });
    idx = valueEnd;
  }
  return entries;
}

function serializeTlv(tag: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${tag}${len}${value}`;
}

/**
 * Standard CRC16-CCITT (False) checksum used by EMVCo QRIS (poly 0x1021, init 0xFFFF).
 */
export function computeCrc16Ccitt(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Validate basic QRIS EMVCo structure and CRC checksum.
 */
export function validateQrisPayload(raw: string): { valid: boolean; merchantName?: string; error?: string } {
  const clean = raw.trim();
  if (!clean) {
    return { valid: false, error: 'Payload QRIS kosong.' };
  }
  if (!clean.startsWith('000201')) {
    return { valid: false, error: 'Format QRIS tidak valid (harus diawali "000201").' };
  }
  if (clean.length < 24 || clean.length > 1024) {
    return { valid: false, error: 'Panjang payload QRIS tidak sesuai standar.' };
  }
  const entries = parseTlv(clean);
  if (!entries || entries.length === 0) {
    return { valid: false, error: 'Struktur TLV QRIS tidak dapat dibaca.' };
  }
  const crcEntry = entries[entries.length - 1];
  if (crcEntry.tag !== '63' || crcEntry.value.length !== 4) {
    return { valid: false, error: 'Checksum CRC (tag 63) tidak ditemukan di akhir payload.' };
  }
  const bodyWithoutCrc = clean.slice(0, -4);
  const expectedCrc = computeCrc16Ccitt(bodyWithoutCrc);
  if (crcEntry.value.toUpperCase() !== expectedCrc) {
    return { valid: false, error: `Checksum QRIS tidak cocok (seharusnya ${expectedCrc}). Pastikan seluruh teks QRIS disalin utuh.` };
  }
  const merchantName = entries.find((e) => e.tag === '59')?.value?.trim();
  return { valid: true, merchantName };
}

/**
 * Build a dynamic QRIS string with the exact integer IDR amount embedded in tag 54.
 * Falls back to the original payload if amount <= 0.
 */
export function buildDynamicQris(basePayload: string, amount: number): string | null {
  const clean = basePayload.trim();
  const entries = parseTlv(clean);
  if (!entries || entries.length === 0) return null;

  const intAmount = Math.round(amount);
  const withoutCrc = entries.filter((e) => e.tag !== '63');

  const updated: TlvEntry[] = [];
  let hasAmountTag = false;

  for (const entry of withoutCrc) {
    if (entry.tag === '01') {
      // 11 = static, 12 = dynamic
      updated.push({ tag: '01', value: intAmount > 0 ? '12' : entry.value });
      continue;
    }
    if (entry.tag === '54') {
      if (intAmount > 0) {
        updated.push({ tag: '54', value: String(intAmount) });
        hasAmountTag = true;
      }
      continue;
    }
    // Insert tag 54 right after tag 53 (Currency) if not already present
    updated.push(entry);
    if (entry.tag === '53' && intAmount > 0 && !hasAmountTag) {
      updated.push({ tag: '54', value: String(intAmount) });
      hasAmountTag = true;
    }
  }

  if (intAmount > 0 && !hasAmountTag) {
    updated.push({ tag: '54', value: String(intAmount) });
  }

  const body = updated.map((e) => serializeTlv(e.tag, e.value)).join('') + '6304';
  const crc = computeCrc16Ccitt(body);
  return `${body}${crc}`;
}

export function extractQrisMerchantName(payload?: string): string {
  if (!payload) return '';
  const entries = parseTlv(payload.trim());
  return entries?.find((e) => e.tag === '59')?.value?.trim() || '';
}

export function isSafeHttpsUrl(url?: string): boolean {
  if (!url || !url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
