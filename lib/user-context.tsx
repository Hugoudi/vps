'use client'

import React, { createContext, useContext, useEffect, useState } from 'react'

export type CurrentUser = {
  id: string
  name: string
  email: string
  role: 'ADMIN' | 'GERENTE' | 'USUARIO' | 'VISUALIZADOR'
  isActive: boolean
  organizationId: string | null
  emailVerifiedAt: string | null
  whatsappNumber: string | null
  organization: {
    id: string
    name: string
    slug: string
    plan: 'FREE' | 'PROFESSIONAL' | 'EMPRESARIAL' | 'PERSONALIZADO'
    status: 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'CANCELLED'
    trialEndsAt: string | null
    bfPromo?: boolean
  } | null
  canViewBids: boolean
  canCreateBids: boolean
  canEditBids: boolean
  canDeleteBids: boolean
  canViewProposals: boolean
  canCreateProposals: boolean
  canEditProposals: boolean
  canDeleteProposals: boolean
  canViewAtas: boolean
  canCreateAtas: boolean
  canEditAtas: boolean
  canDeleteAtas: boolean
  canViewCommitments: boolean
  canCreateCommitments: boolean
  canEditCommitments: boolean
  canDeleteCommitments: boolean
  canAccessConfig: boolean
  canManageUsers: boolean
  canViewHomeBids: boolean
  canViewHomeProposals: boolean
  canViewHomeAtas: boolean
  canViewHomeCommitments: boolean
  canViewHomeExpiredAtas: boolean
  canViewHomeExpiringSoonAtas: boolean
  canViewHomePinnedReports: boolean
  isSuperAdmin: boolean
}

type UserContextValue = {
  user: CurrentUser | null
  loaded: boolean
  /** Reload user data from /api/auth/me */
  refresh: () => void
}

const UserContext = createContext<UserContextValue>({ user: null, loaded: false, refresh: () => {} })

export function UserProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null>(null)
  const [loaded, setLoaded] = useState(false)

  function load() {
    fetch('/api/auth/me')
      .then(r => r.json())
      .then(data => {
        setUser(data.user ?? null)
        setLoaded(true)
      })
      .catch(() => setLoaded(true))
  }

  useEffect(() => { load() }, [])

  return (
    <UserContext.Provider value={{ user, loaded, refresh: load }}>
      {children}
    </UserContext.Provider>
  )
}

export function useUser() {
  return useContext(UserContext)
}

/**
 * Returns true if the user has the given permission flag,
 * or is ADMIN / a GERENTE checking a canView* permission.
 */
export function usePermission(permission: keyof CurrentUser): boolean {
  const { user } = useUser()
  if (!user) return false
  if (user.role === 'ADMIN') return true
  if (user.role === 'GERENTE' && String(permission).startsWith('canView')) return true
  return !!(user as Record<string, unknown>)[permission]
}
