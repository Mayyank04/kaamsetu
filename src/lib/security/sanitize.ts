/**
 * KAAMSETU — Input, PostgREST, JSON-LD & Filename Sanitization Utilities
 *
 * Defends against:
 * 1. PostgREST `.or()` / `.ilike()` filter grammar injection (commas, parens, quotes, wildcards)
 * 2. Stored/Reflected XSS via `</script>` breakout inside `<script type="application/ld+json">`
 * 3. Path traversal & HTTP response splitting in `Content-Disposition` download filenames
 */

/**
 * Sanitizes user search/filter terms before embedding into PostgREST `.or()` / `.ilike()` filters.
 * Strips PostgREST boolean filter operators (`,`, `(`, `)`, `{`, `}`, `"`, `'`, `\`, `\0`, CR/LF),
 * escapes SQL LIKE metacharacters (`%`, `_`), collapses whitespace, and enforces a max length.
 */
export function sanitizePostgrestFilterValue(raw: string, maxLength: number = 100): string {
  if (!raw || typeof raw !== "string") return "";
  return raw
    .replace(/[\r\n\0\t]/g, " ")
    // Strip PostgREST filter syntax delimiters and quotes
    .replace(/[,(){}"'\\;*]/g, " ")
    // Escape SQL LIKE wildcards
    .replace(/([%_])/g, "\\$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

/**
 * Safely serializes structured data for embedding inside `<script type="application/ld+json">`.
 * Escapes `<`, `>`, `&`, U+2028, and U+2029 so `</script>` breakouts and JS line-separator bugs
 * cannot occur even if dynamic strings enter structured data.
 */
export function serializeSafeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Sanitizes dynamic identifiers used inside `Content-Disposition` filenames or storage paths.
 * Eliminates path traversal (`..`, `/`, `\`), quotes, and CR/LF header-injection bytes.
 */
export function sanitizeDownloadFilename(raw: string, fallback: string = "export"): string {
  if (!raw || typeof raw !== "string") return fallback;
  const cleaned = raw
    .replace(/\.\./g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/^[_.-]+/, "")
    .slice(0, 80);
  return cleaned || fallback;
}
