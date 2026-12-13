export function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
    if (!raw) return fallback;
    // JSON.parse returns an untyped value; hold it as unknown, then make the
    // single justified cast to the caller-declared T (fixed by fallback's type).
    const parsed: unknown = JSON.parse(raw);
    return parsed as T;
  } catch {
    return fallback;
  }
}

export function saveJSON(key: string, value: unknown): void {
  try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ }
}

export function masteryLevel(
  score: number,
  attempts: number,
): "Not started" | "Verified" | "Proficient" | "Familiar" | "Attempted" {
  if (!attempts) return "Not started";
  if (score >= 1 && attempts >= 6) return "Verified";
  if (score >= 1) return "Proficient";
  if (score >= 0.7) return "Familiar";
  return "Attempted";
}

export function badgeClass(
  status: string,
):
  | "badge exact"
  | "badge numeric"
  | "badge formal"
  | "badge unavailable"
  | "badge unverified" {
  if (status === "exact_symbolic_verified") return "badge exact";
  if (status === "numerically_checked") return "badge numeric";
  if (status === "formal_proof_verified") return "badge formal";
  if (status === "unavailable") return "badge unavailable";
  return "badge unverified";
}

export function badgeLabel(
  status: string,
):
  | "exact symbolic verification"
  | "numerically checked (evidence, not a proof)"
  | "formal proof verified (Lean kernel)"
  | "unavailable"
  | "unverified" {
  switch (status) {
    case "exact_symbolic_verified":
      return "exact symbolic verification";
    case "numerically_checked":
      return "numerically checked (evidence, not a proof)";
    case "formal_proof_verified":
      return "formal proof verified (Lean kernel)";
    case "unavailable":
      return "unavailable";
    default:
      return "unverified";
  }
}

export function parseMatrix(text: string): string[][] {
  return text
    .trim()
    .split("\n")
    .map((line) => line.split(",").map((v) => v.trim()).filter((v) => v !== ""));
}
