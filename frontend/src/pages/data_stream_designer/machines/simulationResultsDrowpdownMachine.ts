import { ReactFlowCanvas } from "@modelOS/schema";
import { setup, assign } from "xstate";

export const simulationResultsDropdownMachine = setup({
  types: {
    context: {} as {
      canvas?: ReactFlowCanvas;
      cyclesDetected: string[][];
    },
    events: {} as
      | { type: "UPDATE_CANVAS"; value: ReactFlowCanvas }
      | { type: "RUN_SIMULATION" }
      | { type: "RESULTS_ARRIVED" }
      | { type: "CYCLE_DETECTED"; value: string[][] }
      | { type: "CYCLE_NOT_DETECTED" }
      | { type: "RE_RUN" }
      | { type: "ERROR_DETECTED" }
      | { type: "STOP_SIMULATION" }
      | { type: "RESUME" }
      | { type: "PAUSE_SIMULATION" },
  },
  actions: {
    updateCanvas: assign({
      canvas: ({ context, event }) => {
        if (event.type === "UPDATE_CANVAS") {
          return event.value;
        }
        return context.canvas;
      },
    }),
    updateCycleDetected: assign({
      cyclesDetected: ({ context, event }) => {
        if (event.type === "CYCLE_DETECTED") {
          return event.value;
        }
        return context.cyclesDetected;
      },
    }),
  },
  actors: {},
  guards: {
    canvasIsCyclic: function ({ context }) {
      return context.cyclesDetected.length > 0;
    },
  },
}).createMachine({
  /** @xstate-layout N4IgpgJg5mDOIC5SwJYFsCuAbAhgFxQHsA7AJTmz1gBEAnQgBwkIHdiBZHAYwAsViwAYgDKAFQDyABQD6wgJLsAqgBkAgqLniAcgG0ADAF1EoBoVQESxkAA9EAdgDMADgB0AFjd6ATE9+eArHYANCAAnoheei5ObgCcenZ2Xl4AjHqxDs4AvlkhqJi4FmQUWFR0jMxsnLz8YC6weDi0eMJ4tGA4aPxQwujY+ETEgqQAosIqosLSqqSkcgBqI9T6RkggpuaDVrYISQ4uKW4OPgBsZ0kp-k4h4QgOsbHRl7FuXg4J-u+xOXl9hYPkWCUGj0JisDjcPgCFwMHAYWCQYZjRTsEYrKwbFBFbaIFJefxeFx2PQpY5nE52NxnG6IE4OFIuAlODJeClJK7+H4gfL9IqA4HlMFVSG1Fy0DDEYjdQQjWbiUjSagjUQjADCKuWhgxZixWzWO1ilKJ-liJ3SFM+Ry8NIQPkJaScJLs-leZocJ05uW5fwGJH5pRBFXB1ShdXFkulikk1HUI2kqtUWnmqmE6LWmOx+sQThObhcZLc-iLvlNdJtJycDKc73ubmren8ekrXJ5-z9JTKoMqEJq0PDUuIUEEklUimEcfkSjUGm0aZMOszoB2eLS7kdxKOdgeXmCYUQHiil0bJy8cXNdbcLZ9fI7gaFPdDLggYDwYC4eFVoS4WDgglVAE1VWUOMlRVdUljndYFz1JdEE+OwXBeCsTViS4nCuWIbSpe1SUSOJ0JOWI3ivApfWKIEA0FbsQ1FZ9X3fT9v1-ACgLjLRxFERVlTVDVIIzGCbEQBxPAOBsHGJFIPSpJs3Bte5HkrE0ziOfwK1POwSN5AFbyo4MRWhLgcCwLheTAf08CRcZlEmaZZgWCCtXTaDLCzXYfHcSIK3El5XjrOT0iJOkkgeRtVLxTS23IgUuz03s6kM4zTPMmU5QVUCeIc1Z502FzYIQDx-CJTIXX8Q5khSU0bRSYlGXieIzjeB1hIisjzLvaj9LqBomhaNoOi6QdelIooUtIeUuLA3jHOy3VcsEhA0kufMjzNOsTR3BwsJNUS3gSZIjg8RIWpvCjOyDYU4qfFBYAYXBQkUJh8DAAAhDA8DwEgkWkUhFF0aaoJy4gcTuD1onpJtKzSLxML3BA6ROFwfD0OsytQpsNK5YhCGfeA1lbVqdJii7Q21QHgeh+0xIkqSzRiG0AFozncRsiOEzwXhSS5ju0072tix9uuaVp2k6bohq0ub+LmnZKQRqlYhiOwT32rDnXzPa7CcdknB8b4vXxk7ovOh9RTAWh6FoUnZqB1zOcSaJUmdVT6Wq3wbWh-ZJPOR1XhiElPV+YaeaN+8aOhWF4UgK3F3m0l3QOTwznrUkUjd2GXTzJIKXdF56U8BxufbXndOJ0VvzMKOnLJ1znUeB4PRJF3qp8G14miD1U48aqGweJxC6iyiiZNvsJQHKBo4Eg08SJNHmVC45obkwjAvE6HYlCk5Of7tqS+Huo6LfD8vx-XGZpjnZnAZJs9HktxJOq1TVcK94ki3CrnVSPv9evYPB+NsP4pGRMoUMyHYJ7SyEo4RklJSQ30WlDE4-lHjunEscaqbhNZ6BONvQm-9OpXRundB6EAnqvXepLZyNs8oYNcDmPQyNObvBPCFG0G5EZFiOO-K4uYC45CyEAA */
  context: {
    canvas: undefined,
    cyclesDetected: [],
  },

  id: "simulationResultsDropdownMachine",
  initial: "detectCycles",

  states: {
    startStreamingSimulation: {
      on: {
        RESULTS_ARRIVED: "running",
        ERROR_DETECTED: "error",
      },
    },

    error: {
      type: "final",
    },

    paused: {
      on: {
        RESUME: {
          target: "running",
          reenter: true,
        },
      },
    },

    closed: {
      type: "final",
    },

    running: {
      on: {
        ERROR_DETECTED: "error",

        UPDATE_CANVAS: {
          target: "displayUpdateButton",
          actions: "updateCanvas",
          reenter: true,
        },

        PAUSE_SIMULATION: {
          target: "paused",
          guard: "canvasIsCyclic",
          reenter: true,
        },
      },
    },

    detectCycles: {
      on: {
        CYCLE_DETECTED: {
          target: "startStreamingSimulation",
          actions: "updateCycleDetected",
        },
        CYCLE_NOT_DETECTED: "calculateResult",
      },
    },

    calculateResult: {
      on: {
        RESULTS_ARRIVED: "running",
        ERROR_DETECTED: "error",
      },
    },

    displayUpdateButton: {
      on: {
        RE_RUN: "detectCycles",
      },
    },
  },

  on: {
    STOP_SIMULATION: ".closed",
  },
});
