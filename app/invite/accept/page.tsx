'use client'

import { useState, useEffect, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'

function InviteAcceptForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const token = searchParams.get('token')

  const [info, setInfo] = useState<{ email: string; orgName: string } | null>(null)
  const [loadingInfo, setLoadingInfo] = useState(true)
  const [tokenError, setTokenError] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!token) { setTokenError('Link inválido.'); setLoadingInfo(false); return }
    fetch(`/api/auth/invite/accept?token=${token}`)
      .then(r => r.json())
      .then(data => {
        if (data.ok) setInfo({ email: data.email, orgName: data.orgName })
        else setTokenError(data.error || 'Convite inválido ou expirado.')
      })
      .catch(() => setTokenError('Erro ao validar convite.'))
      .finally(() => setLoadingInfo(false))
  }, [token])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (password !== confirm) { setError('As senhas não coincidem.'); return }
    if (password.length < 8) { setError('Senha deve ter pelo menos 8 caracteres.'); return }
    setLoading(true)
    try {
      const res = await fetch('/api/auth/invite/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, name, password }),
      })
      const data = await res.json()
      if (!res.ok) { setError(data.error || 'Erro ao aceitar convite'); return }
      router.push(data.redirectTo ?? '/')
    } finally {
      setLoading(false)
    }
  }

  if (loadingInfo) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <p className="text-slate-500 text-sm">Validando convite...</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <div className="flex items-center gap-2 mb-2">
            <div className="h-8 w-8 rounded-xl bg-blue-600 flex items-center justify-center text-sm font-bold text-white">CL</div>
            <span className="text-sm text-slate-500">LiciteAgora</span>
          </div>
          <CardTitle>Aceitar convite</CardTitle>
        </CardHeader>
        <CardContent>
          {tokenError ? (
            <div className="space-y-3">
              <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md p-3">❌ {tokenError}</p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <p className="text-sm text-slate-600">
                Você foi convidado para <strong>{info?.orgName}</strong> com o email <strong>{info?.email}</strong>.
              </p>
              {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md p-2">{error}</p>}
              <Input
                placeholder="Seu nome completo"
                value={name}
                onChange={e => setName(e.target.value)}
                required
              />
              <Input
                type="password"
                placeholder="Criar senha (mín. 8 caracteres)"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
              />
              <Input
                type="password"
                placeholder="Confirmar senha"
                value={confirm}
                onChange={e => setConfirm(e.target.value)}
                required
              />
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? 'Ativando conta...' : 'Ativar conta e entrar'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

export default function InviteAcceptPage() {
  return <Suspense><InviteAcceptForm /></Suspense>
}
