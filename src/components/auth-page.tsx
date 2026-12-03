import Link from "next/link";
import { cookies } from "next/headers";
import Image from "next/image";
import { ArrowLeft } from "lucide-react";
import { Brand } from "@/components/brand";
import { AuthForm, type AuthMode } from "@/components/auth-form";
import { cadenceLabels, money, planPrice } from "@/lib/billing/catalog";
import type { PlanSelection } from "@/lib/billing/plan-selection";
import { rememberedEmailCookie, validateEmail } from "@/lib/auth-validation";

const copy = {
  login: { title: "Entre no RexNotas", description: "Suas notas, relatórios e emissões em um só lugar." },
  signup: { title: "Criar conta", description: "Use seu e-mail e telefone para criar sua conta." },
  resend: { title: "Reenviar confirmação", description: "Informe o e-mail que você usou para criar a conta." },
  recover: { title: "Recuperar senha", description: "Informe o e-mail que você usa para entrar no Rex." },
  reset: { title: "Redefinir senha", description: "Escolha uma nova senha para sua conta." },
};

export async function AuthPage({ mode, ready, status, referral, selection }: {
  mode: AuthMode; referral?: string; ready: boolean; status?: string; selection?: PlanSelection;
}) {
  const initialEmail = mode === "login" || mode === "signup"
    ? validateEmail((await cookies()).get(rememberedEmailCookie)?.value) ?? undefined
    : undefined;
  return <div className="entry-layout">
    <header className="site-masthead"><div className="site-width site-masthead-inner">
      <Brand />
      <Link href="/" className="page-back"><ArrowLeft size={16} aria-hidden="true" />Voltar ao início</Link>
    </div></header>
    <main id="conteudo" className="site-width entry-grid">
      <section className="entry-panel" aria-labelledby="entry-title">
        <div><h1 id="entry-title">{copy[mode].title}</h1><p>{copy[mode].description}</p></div>
        {selection && <div className="entry-plan">
          <p><strong>{selection.plan.name}</strong> · {cadenceLabels[selection.cadence]}</p>
          <p>{money(planPrice(selection.plan, selection.cadence))} por {selection.cadence === "annual" ? "ano" : "mês"}. Você confirma a contratação na próxima etapa.</p>
          <Link className="text-link" href="/#planos">Alterar plano</Link>
        </div>}
        {mode === "login" && status === "confirmation-error" && <p className="field-error" role="alert">Não foi possível confirmar o acesso. Se o link for antigo, abra-o no navegador em que você fez o cadastro ou <Link className="text-link" href="/reenviar-confirmacao">peça um novo link</Link>.</p>}
        {mode === "resend" && status === "link-invalido" && <p className="field-error" role="alert">Este link expirou, já foi usado ou é inválido. Solicite um novo abaixo.</p>}
        {mode === "login" && status === "password-reset" && <p className="form-success" role="status">Senha redefinida. Entre com a nova senha.</p>}
        {mode === "recover" && status === "link-invalido" && <p className="field-error" role="alert">O link é inválido ou expirou. Solicite outro e abra no mesmo navegador.</p>}
        {ready ? <AuthForm mode={mode} referral={referral} selection={selection} initialEmail={initialEmail} /> : <div role="status" className="save-notice">
          <strong>Acesso em preparação</strong><p>O serviço de acesso está indisponível. Tente mais tarde.</p>
        </div>}
      </section>
      <aside className="entry-art" aria-label="Sobre o RexNotas">
        <Image src="/brand/rex-mascote.png" width={360} height={360} sizes="310px" alt="" />
        <div><h2>Menos tarefas.<br />Mais tempo para você.</h2><p>Do relatório às suas <span className="nowrap">NFS-e</span>, com revisão antes de emitir.</p></div>
      </aside>
    </main>
  </div>;
}
