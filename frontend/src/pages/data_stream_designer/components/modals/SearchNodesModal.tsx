import { FaPlus } from "react-icons/fa";
import { TbMathFunction } from "react-icons/tb";
import { LuWrench } from "react-icons/lu";
import { NodeConfig } from "@modelOS/entities";
import { DsdMenuFrame, DsdMenuRow, DsdMenuPanel, DsdCircle } from "./DsdMenuPrimitives";

// ============================================================ //
//                                                              //
//   SEARCH NODES MODAL
//                                                              //
//   Renders catalogue search and read-only folder locations.
//   The page supplies catalogue data and handles persistence.
//                                                              //
// ============================================================ //
export default function SearchNodesModal(props: {
  open: boolean;
  query: string;
  nodes: NodeConfig[];
  utilitiesFile?: string;
  onEventQueryChange: (value: string) => void;
  onEventAdd: (node: NodeConfig) => void;
  onEventClose: () => void;
}) {
  const query = props.query.trim().toLocaleLowerCase();
  const nodes = props.nodes.filter(node => `${node.name} ${node.namespace ?? ""}`.toLocaleLowerCase().includes(query));
  return <DsdMenuFrame open={props.open} title="Search custom nodes" width={440} onEventClose={props.onEventClose}>
    <DsdMenuPanel active={props.open} primary>
      <label className="dsd-field">Search name or namespace
        <input type="search" value={props.query} placeholder="Find a node…"
          onChange={event => props.onEventQueryChange(event.target.value)} />
      </label>
      {nodes.map(node => {
        const utility = node.node_type === "Utility";
        const location = utility ? props.utilitiesFile || "Utilities" : node.namespace || "/";
        return <DsdMenuRow key={node.id} ariaLabel={`Add ${node.name} from ${location}`}
          leftIcon={utility ? <LuWrench /> : <TbMathFunction />} rightIcon={<DsdCircle><FaPlus /></DsdCircle>}
          onEventSelect={() => props.onEventAdd(node)}>
          <span className="dsd-row-label">{node.name}<small>{location}</small></span>
        </DsdMenuRow>;
      })}
      {nodes.length === 0 && <p className="dsd-message">No matching nodes</p>}
    </DsdMenuPanel>
  </DsdMenuFrame>;
}
