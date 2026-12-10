import crypto from 'node:crypto'

const PREFIX = 'v1'

function configurationError(message = 'Clé de chiffrement du connecteur CRM absente ou invalide.') {
  return Object.assign(new Error(message), { status: 503, code: 'CRM_CONNECTOR_CONFIG_REQUIRED' })
}

export function crmEncryptionKey(encoded = process.env.CRM_CONNECTOR_ENCRYPTION_KEY) {
  if (!encoded) throw configurationError()
  const value = String(encoded).trim()
  let key
  if (/^[\da-f]{64}$/i.test(value)) key = Buffer.from(value, 'hex')
  else {
    try { key = Buffer.from(value, 'base64') }
    catch { throw configurationError() }
  }
  if (key.length !== 32) throw configurationError()
  return key
}

export function encryptCrmSecret(value, encodedKey) {
  if (typeof value !== 'string' || !value) throw new TypeError('Le secret CRM doit être une chaîne non vide.')
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', crmEncryptionKey(encodedKey), iv)
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return [
    PREFIX,
    iv.toString('base64url'),
    cipher.getAuthTag().toString('base64url'),
    ciphertext.toString('base64url')
  ].join('.')
}

export function decryptCrmSecret(value, encodedKey) {
  const [version, ivText, tagText, ciphertextText, extra] = String(value || '').split('.')
  if (version !== PREFIX || !ivText || !tagText || !ciphertextText || extra) {
    throw configurationError('Secret CRM illisible. Régénérez la connexion dans Grimp.')
  }
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      crmEncryptionKey(encodedKey),
      Buffer.from(ivText, 'base64url')
    )
    decipher.setAuthTag(Buffer.from(tagText, 'base64url'))
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertextText, 'base64url')),
      decipher.final()
    ]).toString('utf8')
  } catch (error) {
    if (error.code === 'CRM_CONNECTOR_CONFIG_REQUIRED') throw error
    throw configurationError('Secret CRM illisible. Régénérez la connexion dans Grimp.')
  }
}
