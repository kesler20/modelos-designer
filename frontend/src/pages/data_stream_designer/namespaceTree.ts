/** Library categories contain namespaces derived from source-file folders. */
import { NodeConfig } from "@modelOS/entities";

export const libraryGroups = [
  { name: "Connectors", path: "connectors" },
  { name: "Data sets", path: "data-sets" },
  { name: "Transformation nodes", path: "transformation-nodes" },
  { name: "Utilities", path: "utilities" },
  { name: "Packages", path: "packages" },
] as const;
export type LibraryGroup = typeof libraryGroups[number]["path"];
export type NamespaceFolder<Entry = NodeConfig> = {
  name: string;
  path: string;
  namespace?: string;
  folders: NamespaceFolder<Entry>[];
  nodes: Entry[];
};
export const normalizeNamespace = (value: string) => value.split("/").map(part => part.trim()).filter(Boolean).join("/");

export function getLibraryGroup(node: NodeConfig, packageIds: ReadonlySet<string> = new Set()): LibraryGroup {
  const nodeType = String(node.node_type ?? "").toLowerCase().replace(/[^a-z]/g, "");
  if (nodeType === "package" || packageIds.has(node.id)) return "packages";
  if (nodeType === "utility") return "utilities";
  if (nodeType.includes("connector")) return "connectors";
  const sourcePath = node.src.replace(/:execute$/, "").toLowerCase();
  if (nodeType === "dataset" || /\.(csv|tsv|xlsx?|parquet|feather|json)$/.test(sourcePath)) return "data-sets";
  return "transformation-nodes";
}

export function buildNamespaceTree(nodes: NodeConfig[], packageIds?: ReadonlySet<string>): NamespaceFolder {
  const groups = libraryGroups.map(group => ({ ...group, namespace: "", folders: [], nodes: [] } as NamespaceFolder));
  const root: NamespaceFolder = { name: "Node library", path: "", folders: groups, nodes: [] };
  for (const node of nodes) {
    let folder = groups.find(group => group.path === getLibraryGroup(node, packageIds))!;
    for (const name of normalizeNamespace(node.namespace ?? "").split("/").filter(Boolean)) {
      const path = `${folder.path}/${name}`;
      let next = folder.folders.find(child => child.path === path);
      if (!next) {
        next = { name, path, namespace: [folder.namespace, name].filter(Boolean).join("/"), folders: [], nodes: [] };
        folder.folders.push(next);
      }
      folder = next;
    }
    folder.nodes.push(node);
  }
  const sortFolder = (folder: NamespaceFolder) => {
    folder.folders.sort((a, b) => a.name.localeCompare(b.name));
    folder.nodes.sort((a, b) => a.name.localeCompare(b.name));
    folder.folders.forEach(sortFolder);
  };
  groups.forEach(sortFolder);
  return root;
}

export function getNamespaceColumns<Entry>(root: NamespaceFolder<Entry>, path: string): NamespaceFolder<Entry>[] {
  const columns = [root];
  let folder = root;
  for (const name of path.split("/").filter(Boolean)) {
    const next = folder.folders.find(child => child.path === [folder.path, name].filter(Boolean).join("/"));
    if (!next) break;
    columns.push(next);
    folder = next;
  }
  return columns;
}
