// Synthetic boundary: no certificate, database, SEFIN request or email.
export async function verifyProduction() {
  await new Promise<void>(resolve => { window.navigationRace.release = resolve; });
  return { verified: true, message: "Verificação sintética concluída." };
}
declare global {
  interface Window { navigationRace: { release?: () => void; verified: number } }
}
