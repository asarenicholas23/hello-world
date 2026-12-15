import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'

// Filters that survive leaving a list page and coming back (open a record, press
// Back): kept in sessionStorage for this browser tab, so they reset when the tab
// is closed. Each page uses its own key prefix, e.g. 'filters:field-reports'.

function read(key) {
  try {
    const raw = sessionStorage.getItem(key)
    return raw == null ? undefined : JSON.parse(raw)
  } catch {
    return undefined
  }
}

// True when this visit arrived with filters in the link (a dashboard drill-down)
// that have not been applied yet. Then the link's filters win and the others start
// empty; on later visits to the same history entry (Back), the saved filters win.
export function useDrillDown(scope) {
  const location = useLocation()
  const [fresh] = useState(() => {
    const state = location.state
    if (!state || typeof state !== 'object' || !Object.keys(state).length) return false
    const markKey = `${scope}:drill`
    if (read(markKey) === location.key) return false
    try { sessionStorage.setItem(markKey, JSON.stringify(location.key)) } catch { /* storage unavailable */ }
    return true
  })
  return fresh
}

// useState that remembers its value under `key`. With `drill` true, starts from
// `linkValue` (when the link set it) or `initial`, ignoring what was saved.
export function useSessionState(key, initial, { drill = false, linkValue } = {}) {
  const [value, setValue] = useState(() => {
    const init = typeof initial === 'function' ? initial() : initial
    if (drill) return linkValue !== undefined ? linkValue : init
    const saved = read(key)
    return saved !== undefined ? saved : init
  })
  useEffect(() => {
    try { sessionStorage.setItem(key, JSON.stringify(value)) } catch { /* storage unavailable */ }
  }, [key, value])
  return [value, setValue]
}

// For pages that load their filters in an effect (one component, several lists).
export function readSession(key) { return read(key) }
export function writeSession(key, value) {
  try { sessionStorage.setItem(key, JSON.stringify(value)) } catch { /* storage unavailable */ }
}
// Same test as useDrillDown, for use inside an effect: true the first time a
// history entry with link filters is seen.
export function claimDrill(scope, location) {
  const state = location.state
  if (!state || typeof state !== 'object' || !Object.keys(state).length) return false
  const markKey = `${scope}:drill`
  if (read(markKey) === location.key) return false
  writeSession(markKey, location.key)
  return true
}
