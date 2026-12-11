'use client';

import Link from "next/link";
import Image from "next/image";
import { CheckCircle2, Mail } from "lucide-react";

export default function SignupSucessoPage() {
  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-10"
      style={{ background: "linear-gradient(180deg, #f7f9fc 0%, #eef4ff 100%)" }}>
      <div className="w-full max-w-md rounded-3xl border bg-white p-8 sm:p-10 shadow-[0_20px_60px_rgba(28,53,114,0.10)] text-center"
        style={{ borderColor: "#dbe4f0" }}>

        <div className="mb-6 flex justify-center">
          <Link href="/">
            <Image src="/logo_light.png" alt="Logo" width={180} height={60} className="h-12 w-auto object-contain" />
          </Link>
        </div>

        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
          <CheckCircle2 className="h-8 w-8 text-green-600" />
        </div>

        <h1 className="text-2xl font-bold text-slate-900 mb-3">Conta criada com sucesso!</h1>

        <div className="rounded-xl bg-blue-50 border border-blue-100 px-5 py-4 mb-6 text-left">
          <div className="flex items-start gap-3">
            <Mail className="h-5 w-5 text-blue-600 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-blue-900 mb-1">Verifique seu e-mail</p>
              <p className="text-sm text-blue-700">
                Enviamos um link para você <strong>definir sua senha</strong> e acessar o sistema.
                Pode levar alguns segundos para chegar.
              </p>
            </div>
          </div>
        </div>

        <ul className="text-sm text-slate-600 space-y-2 text-left mb-6">
          <li className="flex items-center gap-2">
            <span className="text-green-500 font-bold">✓</span>
            <span>7 dias para experimentar ativados</span>
          </li>
          <li className="flex items-center gap-2">
            <span className="text-green-500 font-bold">✓</span>
            <span>Acesso completo a todos os recursos</span>
          </li>
          <li className="flex items-center gap-2">
            <span className="text-green-500 font-bold">✓</span>
            <span>Sem cobrança durante o trial</span>
          </li>
        </ul>

        <p className="text-xs text-slate-400 mb-4">
          Não recebeu o email? Verifique a caixa de spam ou{" "}
          <Link href="/signup" className="underline text-orange-500 hover:opacity-80">tente novamente</Link>.
        </p>

        <Link
          href="/login"
          className="inline-flex items-center justify-center w-full h-11 rounded-xl text-sm font-semibold text-white bg-[#1c3572] hover:opacity-90 transition-opacity"
        >
          Ir para o login
        </Link>
      </div>
    </div>
  );
}
