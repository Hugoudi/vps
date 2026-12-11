'use client'

import { useEffect, useState, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'

function VerifyEmailContent() {
  const searchParams = useSearchParams()
  const token = searchParams.get('token')
  const [status, setStatus] = useState<'loading' | 'ready' | 'verifying' | 'success' | 'error'>('loading')
  const [message, setMessage] = useState('')

  // No load, só VALIDA o token (GET não executa ação — scanners prefetcham).
  // A verificação real exige o clique no botão → POST.
  useEffect(() => {
    if (!token) { setStatus('error'); setMessage('Token inválido.'); return }
    fetch(`/api/auth/verify-email?token=${token}`)
      .then(r => r.json())
      .then(data => {
        if (data.ok && data.valid) {
          setStatus('ready')
        } else {
          setStatus('error')
          setMessage(data.error || 'Token inválido ou já utilizado.')
        }
      })
      .catch(() => { setStatus('error'); setMessage('Erro ao validar o link.') })
  }, [token])

  const handleConfirm = () => {
    if (!token) return
    setStatus('verifying')
    fetch('/api/auth/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
      .then(r => r.json())
      .then(data => {
        if (data.ok) {
          setStatus('success')
          setMessage(data.alreadyVerified ? 'Email já verificado anteriormente.' : 'Email verificado com sucesso!')
        } else {
          setStatus('error')
          setMessage(data.error || 'Token inválido ou expirado.')
        }
      })
      .catch(() => { setStatus('error'); setMessage('Erro ao verificar email.') })
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="min-h-screen grid grid-cols-1 lg:grid-cols-2">
        {/* Painel lateral */}
        <div className="hidden lg:flex flex-col justify-between p-10 text-slate-900 bg-gradient-to-br from-blue-50 via-white to-slate-100 border-r border-slate-200">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-lg font-bold text-slate-700">CL</div>
            <div>
              <p className="text-sm text-slate-600">LiciteAgora</p>
              <h1 className="text-xl font-semibold">Verificação de conta</h1>
            </div>
          </div>
          <div className="space-y-3 text-slate-700">
            <p className="text-2xl font-semibold leading-tight">
              Gestão completa de licitações, propostas e atas em um só lugar.
            </p>
            <p className="text-sm text-slate-500">
              Confirme seu email para ativar sua conta e começar a usar o sistema.
            </p>
          </div>
          <div className="text-xs text-slate-500">© {new Date().getFullYear()} LiciteAgora</div>
        </div>

        {/* Conteúdo principal */}
        <div className="flex items-center justify-center px-6 py-12 bg-gradient-to-br from-white to-slate-100">
          <Card className="w-full max-w-md border-slate-200 bg-white shadow-sm">
            <CardHeader>
              <CardTitle className="text-slate-900">Verificação de email</CardTitle>
              <p className="text-sm text-slate-600">
                {status === 'ready' ? 'Clique no botão abaixo para confirmar seu endereço de email.' : 'Resultado da verificação do seu email.'}
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              {(status === 'loading' || status === 'verifying') && (
                <div className="flex items-center gap-3 rounded-md bg-slate-50 border border-slate-200 px-4 py-3">
                  <svg className="h-4 w-4 animate-spin text-slate-500" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4l3-3-3-3v4a8 8 0 00-8 8h4z" />
                  </svg>
                  <p className="text-sm text-slate-600">{status === 'loading' ? 'Validando link...' : 'Verificando...'}</p>
                </div>
              )}
              {status === 'ready' && (
                <Button className="w-full" onClick={handleConfirm}>Confirmar meu email</Button>
              )}
              {status === 'success' && (
                <>
                  <div className="rounded-md bg-green-50 border border-green-200 px-4 py-3 text-sm text-green-700">
                    {message}
                  </div>
                  <Link href="/"><Button className="w-full">Ir para o sistema</Button></Link>
                </>
              )}
              {status === 'error' && (
                <>
                  <div className="rounded-md bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
                    {message}
                  </div>
                  <Link href="/login"><Button variant="outline" className="w-full">Voltar para o login</Button></Link>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}

export default function VerifyEmailPage() {
  return <Suspense><VerifyEmailContent /></Suspense>
}
