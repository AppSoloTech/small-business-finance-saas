import { useEffect, useState, type ChangeEvent } from 'react';
import { api } from '../api/client.ts';
import type { DocumentRef } from '../api/types.ts';

export function DocumentManager({ expenseId, onChange }: { expenseId: string; onChange?: () => void }) {
  const [docs, setDocs] = useState<DocumentRef[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    setDocs(await api.listDocuments(expenseId));
  };

  useEffect(() => {
    refresh().catch(() => setError('Could not load documents'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expenseId]);

  const onUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await api.uploadDocument(expenseId, file);
      await refresh();
      onChange?.();
    } catch {
      setError('Upload failed');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const onDelete = async (id: string) => {
    await api.deleteDocument(id);
    await refresh();
    onChange?.();
  };

  return (
    <div className="documents">
      <strong>Documents</strong>
      <ul>
        {docs.map((d) => (
          <li key={d.id}>
            <span>{d.filename}</span>
            <button type="button" onClick={() => onDelete(d.id)} aria-label={`Delete ${d.filename}`}>
              ✕
            </button>
          </li>
        ))}
        {docs.length === 0 && <li className="muted">No documents yet</li>}
      </ul>
      <label className="upload">
        {busy ? 'Uploading…' : 'Attach a receipt/invoice'}
        <input type="file" onChange={onUpload} disabled={busy} aria-label="Upload document" />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
