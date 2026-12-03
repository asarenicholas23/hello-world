// Turn Firestore values into plain JSON and back, so a backup file keeps
// timestamps, map coordinates and references exactly.
const { Timestamp, GeoPoint, DocumentReference, getFirestore } = require('firebase-admin/firestore')

function encode(v) {
  if (v === null || v === undefined) return v ?? null
  if (v instanceof Timestamp) return { __fs: 'ts', s: v.seconds, n: v.nanoseconds }
  if (v instanceof GeoPoint) return { __fs: 'geo', lat: v.latitude, lng: v.longitude }
  if (v instanceof DocumentReference) return { __fs: 'ref', path: v.path }
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return { __fs: 'bytes', b64: Buffer.from(v).toString('base64') }
  if (Array.isArray(v)) return v.map(encode)
  if (typeof v === 'object') {
    const out = {}
    for (const [k, x] of Object.entries(v)) out[k] = encode(x)
    return out
  }
  return v
}

function decode(v) {
  if (v === null || v === undefined) return v ?? null
  if (Array.isArray(v)) return v.map(decode)
  if (typeof v === 'object') {
    switch (v.__fs) {
      case 'ts':    return new Timestamp(v.s, v.n)
      case 'geo':   return new GeoPoint(v.lat, v.lng)
      case 'ref':   return getFirestore().doc(v.path)
      case 'bytes': return Buffer.from(v.b64, 'base64')
      default: {
        const out = {}
        for (const [k, x] of Object.entries(v)) out[k] = decode(x)
        return out
      }
    }
  }
  return v
}

module.exports = { encode, decode }
