export function normalizePhoneNumber(value) {
  return String(value ?? '')
    .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function isValidPhoneNumber(value) {
  const phone = normalizePhoneNumber(value)
  const digits = phone.replace(/\D/g, '')
  return phone.length <= 32 && /^[+\d ().-]+$/.test(phone) && digits.length >= 6 && digits.length <= 20
}
