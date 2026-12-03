import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "@/components/brand";
import { ConfirmationForm } from "./confirmation-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Confirmar cadastro", robots: { index: false, follow: false } };

export default function ConfirmSignUpPage() {
  return <div className="entry-layout">
    <header className="site-masthead"><div className="site-width site-masthead-inner"><Brand /></div></header>
    <main className="site-width entry-grid">
      <section className="entry-panel" aria-labelledby="entry-title">
        <div><h1 id="entry-title">Confirmar cadastro</h1><p>Confirme seu e-mail para acessar sua conta.</p></div>
        <ConfirmationForm/>
        <Link className="text-link" href="/reenviar-confirmacao" prefetch={false}>Reenviar confirmação</Link>
      </section>
    </main>
  </div>;
}
