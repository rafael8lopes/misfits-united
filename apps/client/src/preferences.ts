/** Preferences are optional. Private browsing can block even reads. */
export function readPreference(key: string): string | null {
  try {
    return typeof window === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Callers validate individual fields against their own defaults. */
export function readSettings(key: string): Record<string, unknown> {
  const raw = readPreference(key);
  if (!raw) return {};
  try {
    const saved: unknown = JSON.parse(raw);
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) return saved as Record<string, unknown>;
  } catch {
    // Ignore a malformed value left by a previous session.
  }
  return {};
}

export function savePreference(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined') localStorage.setItem(key, value);
  } catch {
    // The in-memory settings still apply for this session.
  }
}
