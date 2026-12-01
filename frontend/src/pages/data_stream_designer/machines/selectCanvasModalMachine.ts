import { setup, fromPromise, assign } from "xstate";
import { ReactFlowCanvas } from "@modelOS/schema";
import { defaultCanvas } from "../../../contexts/ReactFlowContextProvider";
import FileStorage from "../../../models/FileStorage";

const fileStorage = new FileStorage();

export const selectCanvasModalMachine = setup({
  types: {
    input: {} as { startCreating: boolean },
    context: {} as {
      startCreating: boolean;
      nameOfSelectedCanvas?: string;
      nameOfCanvasToDelete?: string;
      currentCanvas: ReactFlowCanvas;
      canvasesFetchedFromDB: ReactFlowCanvas[];
    },
    events: {} as
      | { type: "BACK" }
      | { type: "SUBMIT" }
      | { type: "RESET" }
      | { type: "SELECT_CANVAS"; value: string }
      | { type: "CREATE_CANVAS" }
      | { type: "FORK_CANVAS"; value: ReactFlowCanvas }
      | { type: "ADD_USER_INFO"; value: string }
      | { type: "DELETE_CANVAS"; value: string },
  },
  actions: {
    updateNameOfSelectedCanvas: assign({
      nameOfSelectedCanvas: ({ context, event }) => {
        if (event.type === "SELECT_CANVAS") {
          return event.value;
        }
        return context.nameOfSelectedCanvas;
      },
    }),
    updateNameOfCanvasToDelete: assign({
      nameOfCanvasToDelete: ({ context, event }) => {
        if (event.type === "DELETE_CANVAS") {
          return event.value;
        }
        return context.nameOfCanvasToDelete;
      },
    }),
    updateCurrentCanvasName: assign({
      currentCanvas: ({ context, event }) => {
        if (event.type === "ADD_USER_INFO" && context.currentCanvas)
          return { ...context.currentCanvas, name: event.value };

        return context.currentCanvas;
      },
    }),
  },
  actors: {
    deleteCanvasFromDB: fromPromise<unknown, { nameOfCanvasToDelete?: string }>(
      async ({ input }) => {
        if (!input.nameOfCanvasToDelete) {
          throw new Error("Canvas name is undefined");
        }

        const { error } = await fileStorage.DELETE({
          folder: "Canvas",
          filename: `${input.nameOfCanvasToDelete}.json`,
        });

        if (error) {
          throw new Error("Error deleting canvas");
        }
      },
    ),
    fetchCanvasFromDB: fromPromise<
      ReactFlowCanvas,
      { nameOfSelectedCanvas?: string }
    >(async ({ input }) => {
      if (!input.nameOfSelectedCanvas) {
        throw new Error("Canvas name is undefined");
      }

      const { result, error } = await fileStorage.READ<ReactFlowCanvas>({
        folder: "Canvas",
        filename: `${input.nameOfSelectedCanvas}.json`,
      });

      if (error || !result) {
        throw new Error("Error fetching canvas");
      }

      const selectedCanvas = Array.isArray(result) ? result[0] : result;

      if (!selectedCanvas) {
        throw new Error("Error fetching canvas");
      }

      return selectedCanvas;
    }),
    createCanvasInDB: fromPromise<
      ReactFlowCanvas,
      { canvasToCreate?: ReactFlowCanvas }
    >(async ({ input }) => {
      if (!input.canvasToCreate) {
        throw new Error("Canvas is undefined");
      }

      const { error } = await fileStorage.CREATE({
        resourcePath: "Canvas",
        resourceName: `${input.canvasToCreate.name}.json`,
        resourceContent: input.canvasToCreate,
      });

      if (error) {
        throw new Error("Error creating canvas");
      }

      return input.canvasToCreate;
    }),
    fetchCanvasesFromDB: fromPromise<ReactFlowCanvas[]>(async () => {
      const { result, error } = await fileStorage.READ<ReactFlowCanvas>({
        folder: "Canvas",
      });

      if (error || !result) {
        throw new Error("Error fetching canvases");
      }

      const fetchedCanvases = Array.isArray(result) ? result : [result];

      console.log("Fetched Canvases from DB", fetchedCanvases);
      return fetchedCanvases;
    }),
  },
  guards: {},
}).createMachine({
  /** @xstate-layout N4IgpgJg5mDOIC5SzAGzAYwC4GECGAdgG56wCyA9hHqgMQBKAogMqMAqA2gAwC6ioABwqwAllhEUC-EAA9EAWgDsATgB0ANmUBWdZuVdlAFgCMADgDMxgDQgAngvNd1qgEzqLW84c2KXy01oAvoE2KOjY+MSklNSoqgBmYFgYABaRJLC0EJJgqiLEFADWuYnJaYQZcABiAE4UALYAIgBC3HxIIEKi4pLScgjyxlxaNvYIpoqqQSEgYZi4FdFUNAlJqemktGA1dTWqAqh4WPEUNfWrZRsosLUNLW3SXWISUh398i7mpqqKI3aI5ksrmmoTQ8yuMRWpVS+SgWRyeQKxVUMAWUVgDw6Tx6r1A-V85h+hmJJnMRi0yl+owU6i4qnMii+Ti0hlM6i+7OCoPCaIykLi0JSsK2O1O+0Ox1O51RV0xgmEz16b0QxjJ31MXEMLi4AUMnlZ5mpA1pRMUFnUqtMhkUJi5szBEUW5GWcQgYPEBDh2QIuXyRCKuTd6CwYFlvEeCpxfUQymcWj8umMxj1phcLkU6iN8nM6Y0tMcOeUfjJLjtc0d6P5qiDSWF2124qOJzO1fdoadcs6kZe0YQxi0xmcsa4yd8Q1jiiNSecXHTgIsgJtmvMZYdvKWsWrIlgBzwtiucForAAMowcGwAPo4ACCADkAGrX5id7E95UIRx09TeLS-TwD0xlENf4Bn7QxVCLItjHJLwzWMRRVx5CEXS3HdDn3J1D0aRhTzYRgrzvR9n3DLFuyVPFEBcAJVGZRQhj1bQ01jLN02cRQuHYrgdQMG1Sxmct12dTcIG3XcMPRQ8cCYa88IIh8nxfMjcVkFVlDURQbS0NlUwtDMNKNItVC1K0uPMXQ5wCRDwSdKsMBqMAjmFb1fSRXIBOQzc7Icj0oAQP0KAwRzJDaRTujfCiEFjb59CA-sJkMRwrSNRkpl8EcNQpAJaT47lrMrFCvMcz0RQbXdJRbdybIK+yit8-zApxEKSPlMLyJUvsuPAwxKX0SwyQ4lw-jGYwXGMDRhm1LTLC04wrIrPkUPiPARHQCBaCkxgZPwm95OI9oWsVZT8RMVLBsZLStCcSwjTM1QrS0X9hk8dNiTmwSqxlJ1bzweowH5AB5AQwAIWhr0aRoLwAVVYegLwASVvKp-tCw7e0-PNflTAw3Amo0XGtKZEutYZdCLX43o8lZPvRb7foBoGQeYSHmjIOHOGarcWqOxAZogjU9T0WN1CGyi0xo9M2WXMyzRZCmqs3amMlpv6XUB4HaGaa8cAAaRRqN3zTFxXGglQ3CAhlhazXwIK1aCsfcQFzGmGYCCoOBpEq-LYgjLnew+NkfhFgYTC0VRBy4Sxsc+RdDDlr2oTWcp0R91H3w+Kipm0diB3g35lHgrN4LpUx4JGsktS+KK44WzdBVhFP9Yii0xoCbUNO0J33FMQv2Lu0uKW-Ac1Ie6uNxWDBUGEMAqilBvwvakaDCMiwzRMccrqzVkw4mIDhY4jNjNHoSVhrHy57a-oKUJLiLA4oDfyd7uQOzQd6Qj7Usuy4ZY-4tdKddUS6EDzwFIr7d86hJjkm-LoUwqZPDKBYvSDMuhNTwUpEmeMR9bI1TPqA1OEUc4aD1NNJMI1YwIJAhaPmGlPjJhHPGTUWDFrLVWufbmfZ8bOFpGpDSepiHWBAkMOkWk6LdRmsPYYTCFZJCuOO7CYW5shMG0A4SWThzA8U8FIExASAA */
  context: ({ input }) => ({
    startCreating: input.startCreating,
    currentCanvas: defaultCanvas,
    canvasesFetchedFromDB: [],
  }),
  id: "selectCanvasModal",
  initial: "opening",

  states: {
    opening: {
      always: [
        { guard: ({ context }) => context.startCreating, target: "getCanvasNameModalOpen" },
        { target: "fetchCanvas" },
      ],
    },
    fetchCanvas: {
      invoke: {
        src: "fetchCanvasesFromDB",
        id: "fetchCanvasesFromDB",
        onDone: {
          target: "displayCanvases",
          actions: assign({
            canvasesFetchedFromDB: ({ event }) => event.output,
          }),
        },
        onError: {
          target: "failed",
          reenter: true,
        },
      },
    },

    fetching: {
      invoke: {
        id: "getCanvas",
        input: ({ context }) => {
          return {
            nameOfSelectedCanvas: context.nameOfSelectedCanvas,
          };
        },
        onDone: {
          target: "closeForm",
          actions: assign({
            currentCanvas: ({ event }) => event.output,
          }),
        },
        onError: {
          target: "failed",
          reenter: true,
        },
        src: "fetchCanvasFromDB",
      },
    },

    closeForm: {
      type: "final",
    },

    deleting: {
      invoke: {
        src: "deleteCanvasFromDB",
        id: "deleteCanvas",
        onDone: "fetchCanvas",
        onError: {
          target: "failed",
          reenter: true,
        },
        input: ({ context }) => {
          return { nameOfCanvasToDelete: context.nameOfCanvasToDelete };
        },
      },
    },

    displayCanvases: {
      on: {
        SELECT_CANVAS: {
          target: "fetching",
          reenter: true,
          actions: "updateNameOfSelectedCanvas",
        },

        DELETE_CANVAS: {
          target: "deleting",
          actions: "updateNameOfCanvasToDelete",
          reenter: true,
        },

        CREATE_CANVAS: {
          target: "getCanvasNameModalOpen",
          reenter: true,
        },
        FORK_CANVAS: {
          target: "creating",
          actions: assign({
            currentCanvas: ({ context, event }) => {
              const source = event.value;
              const base = `${source.name}-forked`;
              const names = new Set(context.canvasesFetchedFromDB.map(canvas => canvas.name.toLowerCase()));
              let name = base;
              for (let suffix = 2; names.has(name.toLowerCase()); suffix++) name = `${base}-${suffix}`;
              return { ...source, name, workflow_id: crypto.randomUUID() };
            },
          }),
        },
      },
    },

    creating: {
      invoke: {
        src: "createCanvasInDB",
        onDone: "closeForm",
        onError: "failed",
        input: ({ context }) => {
          return { canvasToCreate: context.currentCanvas };
        },
      },
    },

    failed: {
      on: {
        CREATE_CANVAS: {
          target: "getCanvasNameModalOpen",
          reenter: true,
        },
      },
    },

    getCanvasNameModalOpen: {
      on: {
        ADD_USER_INFO: {
          target: "getCanvasNameModalOpen",
          actions: "updateCurrentCanvasName",
        },

        SUBMIT: "creating",
        BACK: {
          target: "fetchCanvas",
          reenter: true,
        },
      },
    },
  },

  on: {
    RESET: ".fetchCanvas",
  },
});
