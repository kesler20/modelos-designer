import { assign, fromPromise } from "xstate";
import { z } from "zod";
import { CardDetail } from "@modelOS/types";
import { NodeConfig, NodeConfigSchema } from "@modelOS/entities";
import { ReactFlowCanvas, ReactFlowNode } from "@modelOS/schema";
import { setup } from "xstate";
import FileStorage from "../../../models/FileStorage";
import toastFactory, {
  MessageSeverity,
} from "../../../components/alerts/ToastMessage";
import { safeParseIO } from "@modelOS/utils";

const fileStorage = new FileStorage();

export const dataStreamDesignerMachine = setup({
  types: {
    context: {} as {
      cardSelectedToBeEdited?: ReactFlowNode;
      node_typeToBeCreated?: CardDetail;
      canvasToFork?: ReactFlowCanvas;
      nodesFromRegistry: NodeConfig[];
      packages: NodeConfig[];
    },
    events: {} as
      | { type: "CLICK_AWAY" }
      | { type: "CATALOGUE_NODE_UPDATED"; value: NodeConfig; folder: string }
      | { type: "CATALOGUE_REFRESHED"; value: NodeConfig[]; packages: NodeConfig[] }
      | { type: "DOUBLE_CLICK_CARD"; value: ReactFlowNode }
      | { type: "DOUBLE_CLICK_CANVAS" }
      | { type: "SELECT_FROM_REGISTRY" }
      | { type: "SELECT_FROM_PACKAGES" }
      | { type: "EDIT_CANVAS" }
      | { type: "START_SIMULATION_SESSION" }
      | { type: "CLOSE_SIMULATION_SESSION" }
      | { type: "ERROR_DETECTED" }
      | { type: "SEND_RESULTS" }
      | { type: "UPDATE_RESULTS" }
      | { type: "CONNECT_TO_GITHUB" }
      | { type: "CREATE_SYSTEM" }
      | { type: "CHANGE_CANVAS" }
      | { type: "SELECT_CANVAS" }
      | { type: "CREATE_CARD"; value: CardDetail }
      | { type: "FORK_CANVAS"; value: ReactFlowCanvas },
  },
  actions: {
    updateCardSelectedToBeEdited: assign({
      cardSelectedToBeEdited: ({ context, event }) =>
        event.type === "DOUBLE_CLICK_CARD"
          ? event.value
          : context.cardSelectedToBeEdited,
    }),
    updateCardDetailToBeCreated: assign({
      node_typeToBeCreated: ({ context, event }) =>
        event.type === "CREATE_CARD" ? event.value : context.node_typeToBeCreated,
    }),
    updateCanvasToFork: assign({
      canvasToFork: ({ context, event }) =>
        event.type === "FORK_CANVAS" ? event.value : context.canvasToFork,
    }),
  },
  actors: {
    forkCanvas: fromPromise<any, { canvasToFork?: ReactFlowCanvas }>(
      async ({ input }) => {
        if (!input.canvasToFork) throw new Error("Canvas name is undefined");
        const canvasToForkUpdated = {
          ...input.canvasToFork,
          name: `${input.canvasToFork.name}-forked`,
        };
        const { result, error } = await fileStorage.CREATE({
          resourceName: `${canvasToForkUpdated.name}.json`,
          resourcePath: "Canvas",
          resourceContent: canvasToForkUpdated,
        });
        if (error) throw new Error("Failed to fork canvas");
        return result;
      },
    ),
    getNodesAndPackagesFromDb: fromPromise<
      any,
      { nodes: NodeConfig[]; packages: NodeConfig[] }
    >(async () => {
      const { result: nodes } = await fileStorage.READ<NodeConfig[]>({
        folder: "node_registry",
      });
      if (!nodes) {
        toastFactory("Error fetching nodes from registry!", MessageSeverity.ERROR);
        throw new Error("No nodes found in registry");
      }

      console.log("Update the nodes from the registry", nodes);
      const finalNodes = nodes.map((node) =>
        safeParseIO<z.input<typeof NodeConfigSchema>, NodeConfig>(
          NodeConfigSchema as any,
          JSON.stringify(node),
        ),
      );

      const { result: packages } = await fileStorage.READ<NodeConfig[]>({
        folder: CardDetail.Package,
      });
      if (!packages) {
        toastFactory(
          "Error fetching packages from registry!",
          MessageSeverity.ERROR,
        );
        throw new Error("No packages found in registry");
      }

      const finalPackages = packages.map((pkg) =>
        safeParseIO<z.input<typeof NodeConfigSchema>, NodeConfig>(
          NodeConfigSchema as any,
          JSON.stringify(pkg),
        ),
      );

      return { nodes: finalNodes, packages: finalPackages };
    }),
  },
  guards: {},
}).createMachine({
  /** @xstate-layout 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-vo9ZteqmIEUCgbAuTXaO6Duc-fNzd08gCqjr8Lk9yfzjj1gbHSYmzMoaleolh+A2FXtAzetjCWdp0TudQ+4d14j+B5F6b8scmmVCIu-DsIXmGaKKTovRwgDGcKczte9+GuQ8aIx+IMFCJ4JF0iRRN9CaOrOpd0AJQSQlgDCVh7apbcNacfTNlmAURMLZESQrS9wCs9tQ-OwpQGSl5vG8yPD2nCPnd+JQ-Izx-T+cSN-IMfWNQbN+dMlc73ECTa+2dl9v2vMfsSAkgIesnhg4toBsWk0GXmBh7cEI-KSIFAkcGEcS3PGFYk3Rl6OPs25pgGN6rq7YefdO8zRHsPKhtWiAPJ8uk7h6zbVUIAA */
  context: {
    cardSelectedToBeEdited: undefined,
    node_typeToBeCreated: undefined,
    canvasToFork: undefined,
    nodesFromRegistry: [],
    packages: [],
  },
  id: "dataStreamDeisngerMachine",
  initial: "selectCanvasPage",
  on: {
    CATALOGUE_REFRESHED: {
      actions: assign({ nodesFromRegistry: ({ event }) => event.value, packages: ({ event }) => event.packages }),
    },
    CATALOGUE_NODE_UPDATED: {
      actions: assign({
        nodesFromRegistry: ({ context, event }) => event.folder === "node_registry" ? context.nodesFromRegistry.map(node => node.id === event.value.id ? event.value : node) : context.nodesFromRegistry,
        packages: ({ context, event }) => event.folder === CardDetail.Package ? context.packages.map(node => node.id === event.value.id ? event.value : node) : context.packages,
      }),
    },
  },
  states: {
    canvasWithoutModals: {
      on: {
        DOUBLE_CLICK_CARD: {
          target: "editCardModalOpen",
          actions: "updateCardSelectedToBeEdited",
        },

        DOUBLE_CLICK_CANVAS: { target: "selectCardModalOpen" },
        EDIT_CANVAS: "editCanvasModalOpen",
        START_SIMULATION_SESSION: "simulationResultsOpen",
        CONNECT_TO_GITHUB: "connectToGithubModalOpen",
        CREATE_SYSTEM: "createSystemModalOpen",
        CHANGE_CANVAS: "selectCanvasPage",
        FORK_CANVAS: { target: "forkingCanvas", actions: "updateCanvasToFork" },
        SELECT_FROM_REGISTRY: "selectCardFromDb",
        SELECT_FROM_PACKAGES: "selectPackageModalOpen",
      },

      invoke: {
        src: "getNodesAndPackagesFromDb",
        id: "getNodesAndPackagesFromDb",
        input: undefined,

        onDone: {
          actions: assign({
            nodesFromRegistry: ({ event }) => event.output.nodes,
            packages: ({ event }) => event.output.packages,
          }),
        },

        onError: "canvasWithoutModals",
      },
    },

    editCardModalOpen: {
      on: { CLICK_AWAY: { target: "canvasWithoutModals" } },
    },

    selectCardModalOpen: {
      on: {
        CLICK_AWAY: { target: "canvasWithoutModals", reenter: true },
        CREATE_CARD: {
          target: "createCardModalOpen",
          actions: "updateCardDetailToBeCreated",
          reenter: true,
        },
      },
    },

    editCanvasModalOpen: {
      on: { CLICK_AWAY: { target: "canvasWithoutModals" } },
    },

    simulationResultsOpen: {
      on: { CLOSE_SIMULATION_SESSION: "canvasWithoutModals", DOUBLE_CLICK_CARD: { target: "editCardModalOpen", actions: "updateCardSelectedToBeEdited" } },
      states: {
        calculateResult: {
          on: { ERROR_DETECTED: "error", SEND_RESULTS: "showResults" },
        },

        error: {},

        showResults: {
          on: {
            UPDATE_RESULTS: {
              target: "calculateResult",
              reenter: true,
            },
          },
        },
      },
      initial: "calculateResult",
    },

    createCardModalOpen: {
      on: { CLICK_AWAY: { target: "canvasWithoutModals", reenter: true } },
    },

    connectToGithubModalOpen: { on: { CLICK_AWAY: "canvasWithoutModals" } },
    createSystemModalOpen: { on: { CLICK_AWAY: "canvasWithoutModals" } },
    selectCanvasPage: { on: { SELECT_CANVAS: "canvasWithoutModals" } },

    forkingCanvas: {
      invoke: {
        src: "forkCanvas",
        input: ({ context }) => ({ canvasToFork: context.canvasToFork }),
        onDone: { target: "canvasWithoutModals" },
        onError: "canvasWithoutModals",
      },
    },

    selectCardFromDb: {
      on: {
        CLICK_AWAY: "canvasWithoutModals",
      },
    },

    selectPackageModalOpen: {
      on: {
        CLICK_AWAY: "canvasWithoutModals",
      },
    },
  },
});
