import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { LuSave } from "react-icons/lu";
import WorkflowInterface, { type SourceDocument, type SourceEdit, type TableCell, sourceReviewKey, workflowError } from "../../models/WorkflowInterface";

// ============================================================ //
//   NODE SOURCE PAGE                                           //
//   Owns the source draft, revision and table page.             //
// ============================================================ //

function cellText(value: unknown): string {
  return value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
}

function editedValue(text: string, previous: unknown): TableCell {
  if (text === "") return null;
  if (typeof previous === "string") return text;
  if (text === "true" || text === "false") return text === "true";
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(text) && Number.isFinite(Number(text))) return Number(text);
  return text;
}

export default function NodeSourcePage() {
  const { nodeId = "" } = useParams();
  const [query] = useSearchParams();
  const limit = Math.max(1, Math.min(1000, Math.floor(Number(query.get("limit")) || 100)));
  const api = useMemo(() => new WorkflowInterface(), []);
  const [source, setSource] = useState<SourceDocument>();
  const [offset, setOffset] = useState(0);
  const [code, setCode] = useState("");
  const [columns, setColumns] = useState<string[]>([]);
  const [cells, setCells] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const document = await api.nodeEditor(nodeId, limit, offset);
    if (document.kind === "code") localStorage.setItem(sourceReviewKey(nodeId), document.revision);
    setSource(document);
    setCode(document.kind === "code" ? document.content : "");
    setColumns(document.kind === "table" ? document.columns : []);
    setCells({});
  }, [api, nodeId, limit, offset]);

  useEffect(() => { void load().catch(reason => setError(workflowError(reason))); }, [load]);
  const dirty = source?.kind === "code" ? code !== source.content
    : source?.kind === "table" && (columns.some((name, index) => name !== source.columns[index]) ||
      Object.entries(cells).some(([key, text]) => {
        const [row, column] = key.split(":").map(Number);
        return text !== cellText(source.rows[row][column]);
      }));
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const handleEventSave = async () => {
    if (!source || !dirty || busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const edit: SourceEdit = source.kind === "code" ? { kind: "code", content: code } : {
        kind: "table", columns, cells: Object.entries(cells).flatMap(([key, text]) => {
          const [row, column] = key.split(":").map(Number);
          const original = source.rows[row][column];
          return text === cellText(original) ? [] : [{ row: offset + row, column, value: editedValue(text, original) }];
        }),
      };
      await api.saveNodeSource(nodeId, source.revision, edit);
      await load();
      setMessage("Saved. Sync canvas schemas to refresh ports.");
    } catch (reason) { setError(workflowError(reason)); }
    finally { setBusy(false); }
  };

  return <main className="h-screen flex flex-col bg-slate-50 text-slate-800" onKeyDown={event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void handleEventSave();
    }
  }}>
    <header className="flex flex-wrap justify-between items-center gap-3 bg-white border-b px-6 py-4">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold">{source?.name ?? "Node source"}</h1>
        <p className="text-sm break-all text-slate-500">{source?.filename}{source?.kind === "code" && source.symbol && " · " + source.symbol}</p>
      </div>
      <div className="flex gap-3">
        <button type="button" className="px-3 py-2" disabled={busy} onClick={() => {
          if (dirty && !window.confirm("Reload from disk and discard your edits?")) return;
          setError(""); setMessage(""); void load().catch(reason => setError(workflowError(reason)));
        }}>Reload</button>
        <button type="button" className="flex items-center gap-2 bg-cyan-700 text-white rounded px-4 py-2 disabled:opacity-40"
          disabled={!dirty || busy || (source?.kind === "table" && !source.editable)} onClick={handleEventSave}><LuSave />{busy ? "Saving…" : "Save"}</button>
      </div>
    </header>
    {message && <p role="status" className="px-6 py-2 text-sm text-teal-800">{message}</p>}
    {error && <pre role="alert" className="px-6 py-2 text-sm text-red-700 whitespace-pre-wrap">{error}</pre>}
    {source?.kind === "code" && <textarea aria-label="Python source" spellCheck={false} wrap="off"
      className="flex-1 resize-none m-4 p-4 bg-white border rounded font-mono text-sm leading-6 focus:outline-cyan-700"
      value={code} disabled={busy} onChange={event => setCode(event.target.value)} onKeyDown={event => {
        if (event.key !== "Tab" || event.shiftKey) return;
        event.preventDefault();
        const field = event.currentTarget;
        const start = field.selectionStart;
        setCode(code.slice(0, start) + "    " + code.slice(field.selectionEnd));
        requestAnimationFrame(() => field.setSelectionRange(start + 4, start + 4));
      }} />}
    {source?.kind === "table" && <>
      <div className="px-6 py-2 flex items-center gap-3 text-sm">
        <p>{source.rows.length ? offset + 1 : 0}–{offset + source.rows.length} of {source.total} rows. {source.editable ? "Edit cells or rename columns." : source.readOnlyReason}</p>
        <button type="button" className="rounded border px-2 py-1 disabled:opacity-40" disabled={!!dirty || busy || !offset} onClick={() => { setSource(undefined); setOffset(Math.max(0, offset - limit)); }}>Previous</button>
        <button type="button" className="rounded border px-2 py-1 disabled:opacity-40" disabled={!!dirty || busy || offset + limit >= source.total} onClick={() => { setSource(undefined); setOffset(offset + limit); }}>Next</button>
      </div>
      <div className="overflow-auto mx-4 mb-4 bg-white border rounded">
        <table className="border-collapse text-sm">
          <thead className="sticky top-0 bg-slate-100"><tr><th className="p-2">Row</th>{columns.map((name, index) =>
            <th key={index} className="border p-1"><input aria-label={`Column ${index + 1} name`} value={name} disabled={busy || !source.editable}
              className="px-2 py-1 bg-transparent" onChange={event => setColumns(previous => previous.map((current, column) => column === index ? event.target.value : current))} /></th>)}</tr></thead>
          <tbody>{source.rows.map((row, index) => <tr key={index}><th className="p-2 font-normal">{offset + index + 1}</th>{row.map((value, column) => {
            const key = index + ":" + column;
            return <td className="border p-1" key={column}><input aria-label={`Row ${offset + index + 1}, column ${column + 1}`}
              className="px-2 py-1" value={cells[key] ?? cellText(value)} disabled={busy || !source.editable || (value !== null && typeof value === "object")}
              onChange={event => setCells(previous => ({ ...previous, [key]: event.target.value }))} /></td>;
          })}</tr>)}</tbody>
        </table>
      </div>
    </>}
  </main>;
}
