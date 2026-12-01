import React, { useCallback } from "react";
import {
  applyEdgeChanges,
  applyNodeChanges,
  Edge,
  EdgeChange,
  Node,
  NodeChange,
  OnEdgesChange,
  OnNodesChange,
} from "reactflow";
import { CardDetail } from "@modelOS/types";
import { ReactFlowCanvas } from "@modelOS/schema";
import { NodeConfig, NodeConfigSchema } from "@modelOS/entities";
import { generateRandomId, safeParseIO } from "@modelOS/utils";
import { useStoredValue } from "../customHooks";
import FileStorage from "@modelOS/models/FileStorage";

// define the type of the context value
interface IReactFlowContext {
  canvas: ReactFlowCanvas;
  setCanvas: React.Dispatch<React.SetStateAction<ReactFlowCanvas>>;
  onNodesChange: (nodes: NodeChange[]) => void;
  onEdgesChange: (edges: EdgeChange[]) => void;
}

// define the interface for the function providing the context (context provider)
interface IReactFlowContextProvider {
  children: React.ReactNode;
}

export const defaultCanvas: ReactFlowCanvas = {
  name: "Default Canvas Name",
  version: 1,
  nodes: [],
  edges: [],
};
const fileStorage = new FileStorage();

const ReactFlowContext = React.createContext<IReactFlowContext>({
  canvas: defaultCanvas,
  setCanvas: () => {},
  onNodesChange: () => {},
  onEdgesChange: () => {},
});

export const ReactFlowContextProvider: React.FC<IReactFlowContextProvider> = ({
  children,
}) => {
  const [canvas, setCanvas] = useStoredValue<ReactFlowCanvas>(
    defaultCanvas,
    /^\/dsd\/(?:package\/)?[^/]+$/.test(window.location.pathname) ? `dsd/canvas/package/${window.location.pathname}` : "dsd/canvas",
  );
  const onNodesChange: OnNodesChange = useCallback(
    (changes) =>
      setCanvas((prevCanvas) => ({
        ...prevCanvas,
        nodes: applyNodeChanges(
          changes,
          prevCanvas.nodes as Node<NodeConfig, string>[],
        ) as Node<NodeConfig, string>[],
      })),
    [setCanvas],
  );

  const onEdgesChange: OnEdgesChange = useCallback(
    (changes) =>
      setCanvas((prevCanvas: any) => ({
        ...prevCanvas,
        edges: applyEdgeChanges(changes, prevCanvas.edges as Edge[]),
      })),
    [setCanvas],
  );

  return (
    <ReactFlowContext.Provider
      value={{
        canvas,
        setCanvas,
        onNodesChange,
        onEdgesChange,
      }}
    >
      {children}
    </ReactFlowContext.Provider>
  );
};

export const useReactFlowContext = () => React.useContext(ReactFlowContext);

// Function used to create an object that can be saved as a node.
export const createNode = (
  currentCards: Node<any, string>[],
  input_schema: Record<any, any>,
  output_schema: Record<any, any>,
  name: string,
  cardType: string,
  node_type: CardDetail,
  optionalDataProps?: Record<string, unknown>,
): Node<any, string> => {
  // TODO: maybe set the defaults here instead of in the zod schema definition?
  return {
    id: generateRandomId(14),
    type: cardType,
    position: { x: 10 + currentCards.length * 2, y: 10 },
    data: safeParseIO<NodeConfig, any>(
      NodeConfigSchema,
      JSON.stringify({
        id: generateRandomId(14),
        name,
        src: "",
        switched_on: true,
        node_type,
        input_schema,
        output_schema,
        ...optionalDataProps,
      }),
    ),
  };
};

export const createNodeInRegistry = async (node: NodeConfig) => {
  if (!node.name) {
    return;
  }
  const { error } = await fileStorage.CREATE({
    resourceName: `${node.id}.json`,
    resourcePath: "node_registry",
    resourceContent: node,
  });
  if (error) {
    console.error(`Failed to save node ${node.name} to registry`);
    return;
  }
  console.log(`Node ${node.name} saved to registry`);
  return true;
};

export const deleteNodeFromRegistry = async (node: NodeConfig) => {
  if (!node.name) {
    return;
  }
  const { error } = await fileStorage.DELETE({
    folder: "node_registry",
    filename: `${node.id}.json`,
  });
  if (error) {
    console.error(`Failed to delete node ${node.name} from registry`);
    return;
  }
  console.log(`Node ${node.name} deleted from registry`);
  return true;
};

export const createEdge = (
  source: string,
  target: string,
  sourceHandle: string,
  targetHandle: string,
): Edge => {
  return {
    id: `reactflow__edge-${source}${sourceHandle}-${target}${targetHandle}`,
    source,
    target,
    sourceHandle,
    targetHandle,
    type: "smoothstep",
    animated: true,
    style: {
      stroke: "black",
    },
  };
};
