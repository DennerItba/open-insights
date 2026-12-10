const POSTGRES_BIGINT_MAX = 9223372036854775807n;

export function normalizePositiveBigIntId(value, label = "Identificador") {
  let raw = "";

  if (typeof value === "bigint") {
    raw = value.toString();
  } else if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw new Error(`${label} inválido: informe um inteiro positivo dentro da faixa segura.`);
    }
    raw = String(value);
  } else if (typeof value === "string") {
    raw = value.trim();
  }

  if (!/^\d+$/.test(raw)) {
    throw new Error(`${label} inválido: "${String(value ?? "")}". Informe um identificador numérico inteiro positivo.`);
  }

  let parsed;
  try {
    parsed = BigInt(raw);
  } catch {
    throw new Error(`${label} inválido: "${String(value)}".`);
  }

  if (parsed <= 0n || parsed > POSTGRES_BIGINT_MAX) {
    throw new Error(`${label} inválido: valor fora da faixa BIGINT positiva do PostgreSQL.`);
  }

  return parsed.toString();
}

export function normalizeNullableBigIntId(value, label = "Identificador") {
  if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) {
    return null;
  }
  return normalizePositiveBigIntId(value, label);
}
