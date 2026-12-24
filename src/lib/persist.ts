/** Demande au navigateur de ne pas effacer les ventes quand le téléphone manque de place. Silencieux si refusé. */
export async function protectStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    return (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch {
    return false;
  }
}
