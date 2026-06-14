// Minimal RFC-4180-ish CSV serializer (no dependency). Quotes fields that
// contain a comma, quote, or newline, and doubles embedded quotes.
function escapeField(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function toCsv(headers: string[], rows: (string | number | null)[][]): string {
  const lines = [headers.map(escapeField).join(',')];
  for (const row of rows) {
    lines.push(row.map((cell) => escapeField(cell == null ? '' : String(cell))).join(','));
  }
  // CRLF line endings are the most spreadsheet-compatible.
  return lines.join('\r\n');
}
