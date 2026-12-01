"use client";
import { useState } from "react";
import type { FiscalPerson } from "@/lib/nfse/dps";

export function PersonFields({ prefix, initial = {}, foreignForAll = false, foreignAmount = "", currency, onCountryChange }: {
  prefix: string; initial?: Partial<FiscalPerson>; foreignForAll?: boolean; currency?: string;
  onCountryChange?: (country: string) => void;
  foreignAmount?: string;
}) {
  const [country, setCountry] = useState(initial.country ?? "");
  const [kind, setKind] = useState(initial.kind ?? "");
  const [address, setAddress] = useState(Boolean(initial.address));
  const foreign = country !== "" && country !== "BR";
  const addressRequired = foreign && kind !== "no_nif";
  const includeAddress = address || addressRequired;
  const field = (name: string, label: string, value = "", required = false, max = 60) => <div className="field" key={name}>
    <label htmlFor={`${prefix}-${name}`}>{label}{required ? " *" : ""}</label><input id={`${prefix}-${name}`} name={`${prefix}.${name}`} defaultValue={value} required={required} maxLength={max} />
  </div>;
  return <>
    <div className="form-grid">
      <div className="field"><label htmlFor={`${prefix}-kind`}>Identificação *</label><select id={`${prefix}-kind`} name={`${prefix}.kind`} value={kind} onChange={e => setKind(e.target.value as typeof kind)} required>
        <option value="">Selecione</option><option value="cnpj">CNPJ</option><option value="cpf">CPF</option><option value="foreign">Identificação fiscal estrangeira</option><option value="no_nif">Motivo da ausência de NIF</option>
      </select></div>
      {kind === "no_nif" ? <div className="field"><label htmlFor={`${prefix}-document`}>Motivo da ausência de NIF *</label><select id={`${prefix}-document`} name={`${prefix}.document`} defaultValue={initial.kind === "no_nif" ? initial.document : ""} required>
        <option value="">Selecione</option><option value="0">Não informado na origem</option><option value="1">Dispensado do NIF</option><option value="2">NIF não exigido</option>
      </select></div> : field("document", kind === "cnpj" ? "CNPJ" : kind === "cpf" ? "CPF" : "Identificação fiscal estrangeira", initial.kind === "no_nif" ? "" : initial.document, true, 40)}
      {field("legalName", "Nome ou razão social", initial.legalName, true, 300)}
      <div className="field"><label htmlFor={`${prefix}-country`}>País · ISO de 2 letras *</label><input id={`${prefix}-country`} name={`${prefix}.country`} value={country} onChange={e => { const value = e.target.value.toUpperCase(); setCountry(value); onCountryChange?.(value); }} required maxLength={2} /></div>
      {field("email", "E-mail, se disponível", initial.email, false, 80)}
    </div>
    {country && <label className="fiscal-checkbox"><input type="checkbox" checked={includeAddress} disabled={addressRequired} onChange={e => setAddress(e.target.checked)} /> {foreign ? "Informar endereço no exterior" : "Informar endereço nacional"}</label>}
    {addressRequired ? <p className="field-hint">{kind === "foreign" ? "A SEFIN exige endereço quando o tomador é identificado por NIF." : "Confira a identificação e o endereço do tomador no exterior."}</p> : country && !includeAddress ? <p className="field-hint">Endereço não informado. A ausência deste grupo não bloqueia a prévia; os demais dados fiscais continuam sendo conferidos.</p> : <p className="field-hint">Se o endereço for opcional e você não tiver os dados completos, desmarque esta opção. Não preencha informações fictícias.</p>}
    {includeAddress && <div className="form-grid">
      {field("address.postalCode", foreign ? "Código postal" : "CEP · 8 dígitos", initial.address?.postalCode, true, foreign ? 11 : 8)}
      {foreign ? <>{field("address.city", "Cidade", initial.address?.city, true)}{field("address.province", "Estado, província ou região", initial.address?.province, true)}</> : field("address.municipalityCode", "Município · código IBGE", initial.address?.municipalityCode, true, 7)}
      {field("address.street", "Logradouro", initial.address?.street, true, 255)}
      {field("address.number", "Número", initial.address?.number, true)}
      {field("address.district", "Bairro ou distrito", initial.address?.district, true)}
      {field("address.complement", "Complemento", initial.address?.complement, false, 156)}
    </div>}
    {(foreign || foreignForAll) && prefix.startsWith("row-") && <>
      <p className="field-hint">Confira os parâmetros de comércio exterior do perfil fiscal. O valor abaixo é próprio desta linha.</p>
      {field("foreignAmount", `Valor na moeda informada${currency ? ` · código ${currency}` : ""}`, foreignAmount, true, 18)}
    </>}
  </>;
}

export function personFromForm(form: FormData, prefix: string) {
  const get = (field: string) => String(form.get(`${prefix}.${field}`) ?? "").trim();
  const address = get("address.street") || get("address.postalCode");
  return { kind: get("kind"), document: get("document"), country: get("country"), legalName: get("legalName"), email: get("email"),
    ...(address ? { address: { country: get("country"), ...Object.fromEntries(["postalCode", "municipalityCode", "city", "province", "street", "number", "district", "complement"].map(name => [name, get(`address.${name}`)])) } } : {}) };
}

