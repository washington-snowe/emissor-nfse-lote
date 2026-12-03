"use client";

import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { confirmSignupLink } from "@/app/auth/actions";
import { validSignupConfirmationToken } from "@/lib/signup-confirmation";

function ConfirmButton() {
  const { pending } = useFormStatus();
  return <button className="btn btn--primary auth-submit" type="submit" disabled={pending}>
    {pending ? "Confirmando seu e-mail…" : "Confirmar e-mail"}
  </button>;
}

export function ConfirmationForm() {
  const read = useRef(false);
  const [token, setToken] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (read.current) return;
    read.current = true;
    // A fragment stays in the browser: it does not reach HTTP access logs or prefetches.
    const values = new URLSearchParams(window.location.hash.slice(1)).getAll("token_hash");
    setToken(values.length === 1 && validSignupConfirmationToken(values[0]) ? values[0] : null);
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
  }, []);
  if (token === undefined) return <p role="status">Preparando a confirmação…</p>;
  if (token === null) return <p role="alert">Este link é inválido. Abra-o novamente ou solicite um novo abaixo.</p>;
  return <form action={confirmSignupLink} className="auth-form">
    <input type="hidden" name="token_hash" value={token} />
    <ConfirmButton />
  </form>;
}
