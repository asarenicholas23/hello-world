/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useEffect, useState } from 'react'
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth'
import { doc, getDoc } from 'firebase/firestore'
import { auth, db } from '../firebase/config'
import { requestPushPermission } from '../firebase/fcm'

const AuthContext = createContext(null)

// A staff member's `role` is their rank (what prints on sheets and shows on
// their profile). `extra_roles` grants other roles' access on top, without
// changing the rank — e.g. a Programme Assistant who also runs I.T and admin.
// Access checks across the app read the context's `role`, so it becomes the
// highest-access role the person holds; the rank stays in `staff.rank_role`.
const ACCESS_PRIORITY = ['director', 'admin']

function withAccess(data) {
  if (data.role) data.role = data.role.toLowerCase()
  const extra = (data.extra_roles ?? []).map((r) => String(r).toLowerCase())
  const all = [data.role, ...extra]
  data.rank_role = data.role
  data.role = ACCESS_PRIORITY.find((r) => all.includes(r)) ?? data.role
  data.is_it = all.includes('it')
  return data
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [staff, setStaff] = useState(null)
  const [loading, setLoading] = useState(true)
  const [staffError, setStaffError] = useState(null)

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) {
        setUser(null)
        setStaff(null)
        setStaffError(null)
        setLoading(false)
        return
      }

      setUser(firebaseUser)

      try {
        const staffSnap = await getDoc(doc(db, 'staff', firebaseUser.uid))
        if (staffSnap.exists()) {
          // Normalise role to lowercase so all comparisons are case-insensitive
          setStaff(withAccess(staffSnap.data()))
          setStaffError(null)
          requestPushPermission(firebaseUser.uid)
        } else {
          setStaff(null)
          setStaffError('Your account is not registered as staff. Contact an administrator.')
        }
      } catch {
        setStaff(null)
        setStaffError('Failed to load your staff profile. Check your connection and try again.')
      }

      setLoading(false)
    })

    return unsub
  }, [])

  async function login(email, password) {
    return signInWithEmailAndPassword(auth, email, password)
  }

  async function logout() {
    await signOut(auth)
    setUser(null)
    setStaff(null)
    setStaffError(null)
  }

  async function refreshStaff() {
    if (!auth.currentUser) return
    const snap = await getDoc(doc(db, 'staff', auth.currentUser.uid))
    if (snap.exists()) {
      setStaff(withAccess(snap.data()))
    }
  }

  const value = {
    user,
    staff,
    role:       staff?.role        ?? null,
    rankRole:   staff?.rank_role   ?? null,
    isIT:       staff?.is_it       ?? false,
    roleLevel:  staff?.role_level  ?? null,
    dataAccess: staff?.data_access ?? false,
    loading,
    staffError,
    login,
    logout,
    refreshStaff,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
