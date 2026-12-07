import * as React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ReactFlowProvider } from "reactflow";
import type { SchemaDesign, SchemaDesignSummary, SchemaDocument, SqlIdentifier } from "../../../../shared/relational.types";
import { quoteSqlName } from "../../../../shared/renderRelationalSql";
import Fab from "@mui/material/Fab";
import Dialog from "@mui/material/Dialog";
import { AiOutlineArrowDown, AiOutlineArrowUp } from "react-icons/ai";
import { FaEdit, FaSignOutAlt } from "react-icons/fa";
import { IoTrashBinSharp } from "react-icons/io5";
import { RiNodeTree } from "react-icons/ri";
import { LuDownload, LuList, LuPlus, LuUpload } from "react-icons/lu";
import { FaRegCirclePlay } from "react-icons/fa6";
import OptionSelectorButton from "../../components/buttons/OptionSelectorButton";
import SchemaPicker from "./SchemaPicker";
import { rememberSchemaView, schemaPickerPath } from "./schemaNavigation";
import { SchemaLibraryDrawer, SchemaSearchModal } from "./SchemaLibrary";
import Sidebar from "../../components/sidebar/Sidebar";
import { useKeyboardShortcuts } from "../../customHooks";
import DSDEmptyState from "../data_stream_designer/components/DSDEmptyState";
import SchemaInterface from "../../models/SchemaInterface";
import { useStudioCanvas } from "./StudioCanvas";
import { createDocument, exportDocument, openDocument } from "./relationalEditing";
import "./SqlSchemaDesignerPage.css";

// ============================================================ //
//                                                              //
//   SQL SCHEMA DESIGNER PAGE                                   //
//                                                              //
//   Owns the Studio canvas, saved designs and SQL preview.      //
//   The sidebar navigates between modelOS designers.           //
//                                                              //
// ============================================================ //

const api = new SchemaInterface();
const defaultName = "Untitled schema";
const activeSchemaKey = "modelos/active-schema";

function displayIdentifier(identifier: SqlIdentifier) {
  return identifier.quoted ? quoteSqlName(identifier) : identifier.name;
}

function download(name: string, contents: string, extension: "json" | "sql") {
  const url = URL.createObjectURL(new Blob([contents], { type: extension === "json" ? "application/json" : "text/plain" }));
  const link = window.document.createElement("a");
  link.href = url;
  link.download = (name.trim().replace(/[^a-zA-Z0-9_-]+/g, "_").toLowerCase() || "schema") + "." + extension;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function SqlSchemaDesignerPage() {
  return <ReactFlowProvider><SchemaDesigner /></ReactFlowProvider>;
}

function SchemaDesigner() {
  // ====================== //
  //                        //
  //   STATE VARIABLES      //
  //                        //
  // ====================== //
  const navigate = useNavigate();
  const pickerOpen = useLocation().pathname === schemaPickerPath;
  const [design, setDesign] = React.useState(() => ({ name: defaultName, namespace: "", document: createDocument() }));
  const [baseline, setBaseline] = React.useState(() => JSON.stringify(design));
  const [designId, setDesignId] = React.useState<string>();
  const [canvasKey, setCanvasKey] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [lastOpenedId] = React.useState(() => localStorage.getItem(activeSchemaKey) ?? sessionStorage.getItem(activeSchemaKey));
  const [restoring, setRestoring] = React.useState(!!lastOpenedId);
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");
  const [savedDesigns, setSavedDesigns] = React.useState<SchemaDesignSummary[]>([]);
  const [libraryOpen, setLibraryOpen] = React.useState(false);
  const [folder, setFolder] = React.useState("");
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false);
  useKeyboardShortcuts([{ shortcut: ["Control", ","], callback: () => setShortcutsOpen(true) }]);
  const [query, setQuery] = React.useState("");
  const [panelOpen, setPanelOpen] = React.useState(false);
  const [nameEditor, setNameEditor] = React.useState<"inline" | "card">();
  const [nameDraft, setNameDraft] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const failedSave = React.useRef<string>();
  const [sql, setSql] = React.useState<string>();
  const importInput = React.useRef<HTMLInputElement>(null);
  const sqlRevision = React.useRef(0);
  const requestActive = React.useRef(false);

  // ====================== //
  //                        //
  //   OBSERVE STATE        //
  //                        //
  // ====================== //
  const snapshot = JSON.stringify(design);
  const dirty = snapshot !== baseline;

  // ====================== //
  //                        //
  //   SIDE EFFECTS         //
  //                        //
  // ====================== //
  React.useEffect(() => {
    if (!dirty) return;
    const confirmUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", confirmUnload);
    return () => window.removeEventListener("beforeunload", confirmUnload);
  }, [dirty]);

  React.useEffect(() => {
    if (!lastOpenedId) {
      if (!pickerOpen) navigate("/schema/select", { replace: true });
      return;
    }
    let active = true;
    void api.read(lastOpenedId).then(({ name, document, namespace }) => {
      if (active) handleEventReplace({ name, document, namespace }, lastOpenedId);
    }).catch(failure => {
      if (!active) return;
      const message = failure instanceof Error ? failure.message : String(failure);
      if (message === "Schema design not found") {
        localStorage.removeItem(activeSchemaKey);
        sessionStorage.removeItem(activeSchemaKey);
        navigate("/schema/select", { replace: true });
      }
      setError(message);
    }).finally(() => {
      if (active) setRestoring(false);
    });
    return () => { active = false; };
  }, []);

  React.useEffect(() => {
    if (!dirty || busy || saving || failedSave.current === snapshot) return;
    const timer = window.setTimeout(() => {
      setSaving(true);
      void api.save(design, designId).then(saved => {
        localStorage.setItem(activeSchemaKey, saved.id);
        sessionStorage.removeItem(activeSchemaKey);
        setDesignId(saved.id);
        setBaseline(JSON.stringify({ name: design.name, namespace: saved.namespace, document: design.document }));
        setDesign(current => current.namespace === saved.namespace ? current : { ...current, namespace: saved.namespace });
        setSavedDesigns(current => [
          ...current.filter(item => item.id !== saved.id),
          { id: saved.id, name: saved.name, namespace: saved.namespace },
        ].sort((a, b) => a.name.localeCompare(b.name)));
        failedSave.current = undefined;
      }).catch(failure => {
        failedSave.current = snapshot;
        setError(failure instanceof Error ? failure.message : String(failure));
      }).finally(() => setSaving(false));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [baseline, busy, design, designId, dirty, saving, snapshot]);


  // ====================== //
  //                        //
  //   UI EVENT HANDLERS    //
  //                        //
  // ====================== //
  const confirmDiscard = () => !saving && (!dirty || window.confirm("Discard unsaved schema changes?"));

  const handleEventEditName = (mode: "inline" | "card") => {
    setNameDraft(design.name);
    setNameEditor(mode);
  };
  const handleEventRename = () => {
    const name = nameDraft.trim();
    if (name) setDesign(current => current.name === name ? current : { ...current, name });
    setNameEditor(undefined);
  };

  const handleEventDocument = (document: SchemaDocument) => {
    if (document.namespaces !== design.document.namespaces || document.enums !== design.document.enums ||
      document.tables !== design.document.tables) {
      sqlRevision.current++;
      setSql(undefined);
      setError("");
    }
    setDesign(current => ({ ...current, document }));
    setNotice("");
  };

  const handleEventReplace = (next: Pick<SchemaDesign, "name" | "document"> & { namespace: string }, id?: string, imported = false) => {
    if (id) localStorage.setItem(activeSchemaKey, id);
    else localStorage.removeItem(activeSchemaKey);
    sessionStorage.removeItem(activeSchemaKey);
    setDesign(next);
    setDesignId(id);
    setPanelOpen(false);
    setNameEditor(undefined);
    failedSave.current = undefined;
    setBaseline(imported ? "" : JSON.stringify(next));
    setCanvasKey(current => current + 1);
    sqlRevision.current++;
    setSql(undefined);
    setError("");
    setNotice("");
  };

  const handleEventRequest = async (action: () => Promise<void>) => {
    if (requestActive.current) return;
    requestActive.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      requestActive.current = false;
      setBusy(false);
    }
  };

  const handleEventCatalogue = () => handleEventRequest(async () => setSavedDesigns(await api.list()));

  React.useEffect(() => {
    rememberSchemaView(pickerOpen);
    if (pickerOpen) void handleEventCatalogue();
  }, [pickerOpen]);

  const handleEventCreate = () => {
    if (!confirmDiscard()) return;
    handleEventReplace({ name: defaultName, namespace: "", document: createDocument() }, undefined, true);
    navigate("/schema");
  };

  const handleEventClear = () => {
    if (!window.confirm(`Clear the diagram for "${design.name}"?`)) return;
    handleEventDocument(createDocument());
    setCanvasKey(current => current + 1);
  };

  const handleEventFork = (id?: string) => {
    if (saving || (id && !confirmDiscard())) return;
    void handleEventRequest(async () => {
      const source = id ? await api.read(id) : design;
      const name = source.name.trim() || defaultName;
      const copy = await api.save({ name: name + " copy", document: source.document, namespace: source.namespace });
      handleEventReplace({ name: copy.name, document: copy.document, namespace: copy.namespace }, copy.id);
      navigate("/schema");
    });
  };

  const handleEventDelete = (id: string) => {
    if (saving) return;
    const name = savedDesigns.find(item => item.id === id)?.name;
    if (!window.confirm(`Delete "${name}"?`)) return;
    void handleEventRequest(async () => {
      await api.delete(id);
      setSavedDesigns(current => current.filter(item => item.id !== id));
      if (designId === id) handleEventReplace({ name: defaultName, namespace: "", document: createDocument() });
    });
  };

  const handleEventSelectDesign = (id: string) => {

    if (!confirmDiscard()) return;
    void handleEventRequest(async () => {
      const { name, document, namespace } = await api.read(id);
      handleEventReplace({ name, document, namespace }, id);
      setLibraryOpen(false);
      setSearchOpen(false);
      navigate("/schema");
    });
  };

  const handleEventImport = (file: File) => {
    void handleEventRequest(async () => {
      const document = openDocument(await file.text());
      if (!confirmDiscard()) return;
      handleEventReplace({ name: file.name.replace(/\.json$/i, "") || defaultName, namespace: "", document }, undefined, true);
    });
  };

  const handleEventCompile = () => handleEventRequest(async () => {
    studio.onEventCloseEditor();
    setSql(undefined);
    const revision = sqlRevision.current;
    const output = await api.compile(design.document, "postgresql");
    if (revision === sqlRevision.current) setSql(output);
  });

  const studio = useStudioCanvas({
    shortcutsEnabled: !pickerOpen && !busy && !restoring && !searchOpen && !shortcutsOpen && !nameEditor,
    canvasKey, document: design.document, onEventDocument: handleEventDocument, onEventError: setError,
    compileControl: <OptionSelectorButton primary={false} options={[{ name: "Compile SQL", icon: <FaRegCirclePlay />, sideEffect: handleEventCompile }]} />,
    speedDialActions: [
      { name: "Change schema", icon: <FaSignOutAlt />, sideEffect: () => navigate("/schema/select") },
      { name: "New schema", icon: <LuPlus />, sideEffect: handleEventCreate },
      { name: "Fork schema", icon: <RiNodeTree />, sideEffect: () => handleEventFork() },
      { name: "Edit schema", icon: <FaEdit />, sideEffect: () => handleEventEditName("card") },
      { name: "Clear schema", icon: <IoTrashBinSharp />, sideEffect: handleEventClear },
    ],
  });

  // ====================== //
  //                        //
  //   UI COMPONENTS        //
  //                        //
  // ====================== //
  return <div className="sql-schema-page flex w-full overflow-hidden">
    <Sidebar page="schema" libraryOpen={libraryOpen} disabled={busy || restoring}
      onEventExit={() => { if (!busy && confirmDiscard()) navigate("/dsd"); }}
      onEventToggleLibrary={() => { if (!libraryOpen) void handleEventCatalogue(); setLibraryOpen(!libraryOpen); }}
      onEventSearch={() => { setQuery(""); setSearchOpen(true); void handleEventCatalogue(); }}
      onEventShortcuts={() => setShortcutsOpen(true)} />
    <SchemaLibraryDrawer open={libraryOpen} schemas={savedDesigns} path={folder}
      onEventPath={setFolder} onEventSelect={handleEventSelectDesign} onEventClose={() => setLibraryOpen(false)} />
    <SchemaSearchModal open={searchOpen} schemas={savedDesigns} query={query}
      onEventQueryChange={setQuery} onEventSelect={handleEventSelectDesign} onEventClose={() => setSearchOpen(false)} />
    <main className="sql-schema-main">
      {error && <p className="sql-schema-error" role="alert">{error}</p>}
      {notice && <p className="sql-schema-notice" role="status">{notice}</p>}
      <input hidden ref={importInput} type="file" accept=".json,application/json" onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) handleEventImport(file);
      }} />
      <div hidden={pickerOpen} aria-busy={restoring || busy} className="sql-schema-canvas" ref={element => { if (element) element.inert = restoring || busy || pickerOpen; }}>
        {studio.view}
        {!restoring && !busy && !design.document.tables?.length && <DSDEmptyState schema />}
        <section className="schema-side-pane" aria-label="Schema details and SQL results"
          onKeyDown={event => { if (event.key === "Escape") studio.onEventCloseEditor(); }}>
          <div className="schema-pane-toolbar">
            <Fab color="primary" size="small" className="schema-pane-arrow"
              sx={{ boxShadow: "none", "&:hover, &:active, &.Mui-focusVisible": { boxShadow: "none" } }}
              aria-label={studio.editorElement ? "Close editor" : sql !== undefined ? "Close SQL preview" : "Toggle schema details"}
              aria-expanded={panelOpen || !!studio.editorElement || sql !== undefined}
              onClick={() => {
                if (studio.editorElement) studio.onEventCloseEditor();
                else if (sql !== undefined) setSql(undefined);
                else setPanelOpen(current => !current);
              }}>{panelOpen || studio.editorElement || sql !== undefined ? <AiOutlineArrowUp size={20} /> : <AiOutlineArrowDown size={20} />}</Fab>
            {nameEditor === "inline" ? <input autoFocus aria-label="Schema name" className="schema-pane-name schema-pane-name-input"
              value={nameDraft} onChange={event => setNameDraft(event.target.value)}
              onBlur={handleEventRename}
              onKeyDown={event => {
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape") setNameEditor(undefined);
              }} /> : <button type="button" className="schema-pane-name" title="Double-click to rename schema"
              onDoubleClick={() => handleEventEditName("inline")}
              onKeyDown={event => { if (event.key === "Enter" || event.key === "F2") handleEventEditName("inline"); }}>{design.name}</button>}
            <button type="button" title="Import JSON" aria-label="Import JSON" onClick={() => importInput.current?.click()}><LuUpload /></button>
            <button type="button" title="Export JSON" aria-label="Export JSON" onClick={() => void handleEventRequest(async () => {
              download(design.name, exportDocument(design.document), "json");
            })}><LuDownload /></button>
            <button type="button" title="Enums" aria-label="Enums" onClick={studio.onEventOpenEnums}><LuList /></button>
          </div>
          {studio.editorElement ? <div className="sql-schema-studio schema-editor-host">{studio.editorElement}</div>
            : sql !== undefined ? <div className="schema-pane-body">
              <div className="sql-schema-preview-header">
                <h2>PostgreSQL</h2>
                <button type="button" onClick={() => void handleEventRequest(async () => {
                  await navigator.clipboard.writeText(sql);
                  setNotice("SQL copied.");
                })}>Copy</button>
                <button type="button" onClick={() => download(design.name, sql, "sql")}>Download</button>
              </div>
              <pre tabIndex={0}>{sql}</pre>
            </div> : panelOpen && <div className="schema-pane-body schema-settings" role="region" aria-label="Schema details" tabIndex={0}>
              <span>Folder</span>
              <output>/{design.namespace}</output>
              {/* Columns in diagram order */}
              {!!design.document.tables?.length && <div className="schema-column-descriptions">
                <h2>Column descriptions</h2>
                {design.document.tables.map(table => {
                  const namespace = design.document.namespaces?.find(item => item.id === table.namespace_id);
                  const tableName = displayIdentifier(table.name);
                  return <div className="schema-description-table" key={table.id}>
                    <h3>{namespace ? `${displayIdentifier(namespace.name)}.${tableName}` : tableName}</h3>
                    <dl>
                      {table.columns.map(column => <div key={column.id}>
                        <dt>{displayIdentifier(column.name)}</dt>
                        <dd>{column.description?.trim() ? column.description : "No description"}</dd>
                      </div>)}
                    </dl>
                  </div>;
                })}
              </div>}
            </div>}
        </section>
      </div>
      {pickerOpen && <SchemaPicker schemas={savedDesigns} busy={busy || restoring} onEventCreate={handleEventCreate}
        onEventBack={() => navigate("/schema")} onEventSelect={handleEventSelectDesign}
        onEventFork={handleEventFork} onEventDelete={handleEventDelete} />}
    </main>
    <Dialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} aria-label="Keyboard shortcuts" maxWidth="md">
      <DSDEmptyState popup schema />
    </Dialog>
    <Dialog open={nameEditor === "card"} onClose={() => setNameEditor(undefined)} aria-labelledby="edit-schema-title">
      <form className="schema-edit-card" onSubmit={event => { event.preventDefault(); handleEventRename(); }}>
        <h2 id="edit-schema-title">Edit schema</h2>
        <label>Schema name<input autoFocus value={nameDraft} onChange={event => setNameDraft(event.target.value)} /></label>
        <button type="submit" disabled={!nameDraft.trim()}>Apply</button>
      </form>
    </Dialog>
  </div>;
}
