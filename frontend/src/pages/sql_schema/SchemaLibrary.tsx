import * as React from "react";
import { FiArrowRight } from "react-icons/fi";
import { LuDatabase } from "react-icons/lu";
import type { SchemaDesignSummary } from "../../../../shared/relational.types";
import LeftDrawer from "../../components/sidebar/LeftDrawer";
import { getNamespaceColumns, type NamespaceFolder } from "../data_stream_designer/namespaceTree";
import { DsdCircle, DsdMenuFrame, DsdMenuPanel, DsdMenuRow } from "../data_stream_designer/components/modals/DsdMenuPrimitives";
import "../data_stream_designer/components/modals/SelectCardModal.css";

// ============================================================ //
//                                                              //
//   SCHEMA LIBRARY                                             //
//                                                              //
//   Shows saved schemas using the workflow drawer and search.  //
//   The schema page owns the folder path and search query.      //
//                                                              //
// ============================================================ //

type SchemaCatalogueProps = {
  open: boolean;
  schemas: SchemaDesignSummary[];
  onEventSelect: (id: string) => void;
  onEventClose: () => void;
};

function buildSchemaTree(schemas: SchemaDesignSummary[]): NamespaceFolder<SchemaDesignSummary> {
  const root: NamespaceFolder<SchemaDesignSummary> = { name: "Schema library", path: "", nodes: [], folders: [] };
  for (const schema of schemas) {
    let folder = root;
    for (const name of schema.namespace?.split("/").filter(Boolean) ?? []) {
      const path = [folder.path, name].filter(Boolean).join("/");
      let child = folder.folders.find(item => item.path === path);
      if (!child) {
        child = { name, path, namespace: path, nodes: [], folders: [] };
        folder.folders.push(child);
        folder.folders.sort((a, b) => a.name.localeCompare(b.name));
      }
      folder = child;
    }
    folder.nodes.push(schema);
  }
  return root;
}

export function SchemaLibraryDrawer(props: SchemaCatalogueProps & {
  path: string;
  onEventPath: (path: string) => void;
}) {
  const root = React.useMemo(() => buildSchemaTree(props.schemas), [props.schemas]);
  const columns = React.useMemo(() => getNamespaceColumns(root, props.path), [root, props.path]);
  return <LeftDrawer mode="schemas" open={props.open} columns={columns}
    onEventOpenFolder={props.onEventPath} onEventClose={props.onEventClose}
    onEventCloseFolder={index => index === 0 ? props.onEventClose() : props.onEventPath(columns[index - 1].path)}
    onEventSelectNode={schema => props.onEventSelect(schema.id)} />;
}

export function SchemaSearchModal(props: SchemaCatalogueProps & {
  query: string;
  onEventQueryChange: (value: string) => void;
}) {
  const query = props.query.trim().toLocaleLowerCase();
  const schemas = props.schemas.filter(schema => `${schema.name} ${schema.namespace ?? ""}`.toLocaleLowerCase().includes(query));
  return <DsdMenuFrame open={props.open} title="Search schemas" width={440} onEventClose={props.onEventClose}>
    <DsdMenuPanel active={props.open} primary>
      <label className="dsd-field">Search name or folder
        <input type="search" value={props.query} placeholder="Find a schema…" onChange={event => props.onEventQueryChange(event.target.value)} />
      </label>
      {schemas.map(schema => <DsdMenuRow key={schema.id} ariaLabel={`Open ${schema.name} from /${schema.namespace}`}
        leftIcon={<LuDatabase />} rightIcon={<DsdCircle><FiArrowRight /></DsdCircle>} onEventSelect={() => props.onEventSelect(schema.id)}>
        <span className="dsd-row-label">{schema.name}<small>/{schema.namespace}</small></span>
      </DsdMenuRow>)}
      {!schemas.length && <p className="dsd-message">No matching schemas</p>}
    </DsdMenuPanel>
  </DsdMenuFrame>;
}
