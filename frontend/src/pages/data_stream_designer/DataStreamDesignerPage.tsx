import Sidebar from "../../components/sidebar/Sidebar";
import "./components/modals/SelectCardModal.css";
import { useEffect, useCallback, useState, useMemo, useRef, type ContextType } from "react";
import { PiCloudArrowDownThin } from "react-icons/pi";
import ReactFlow, {
  addEdge,
  Controls,
  Connection,
  Edge,
  Background,
  Node,
} from "reactflow";
import "reactflow/dist/style.css";
import { CardDetail, NodeConfigInput, ReactFlowCanvasInput } from "@modelOS/types";
import * as entities from "@modelOS/entities";
import {
  ReactFlowCanvas,
  ReactFlowCanvasSchema,
  ReactFlowNode,
} from "@modelOS/schema";
import { NodeConfigSchema } from "@modelOS/entities";
import SystemCard from "./components/cards/NodeCard";
import { NodeCardEvents } from "./components/cards/NodeCardEvents";
import { cardPortLabel } from "./components/cards/PortLabel";
import VariableCard from "./components/cards/VariableCard";
import VariablesCard from "./components/cards/VariablesCard";
import { VariablesCardEvents } from "./components/cards/VariablesCardEvents";
import { MAX_VARIABLE_ROWS } from "../../components/cards/VariablesCardComponent";
import EditCardModal from "./components/modals/EditCardModal";
import { TbMathFunction, TbMobiledata } from "react-icons/tb";
import { FaEdit, FaSignOutAlt } from "react-icons/fa";
import { RxContainer } from "react-icons/rx";
import CreateCardModal from "./components/modals/CreateCardModal";
import OutputCard from "./components/cards/OutputCard";
import SimulationResults, {
  SimulationResultsState,
} from "./components/SimulationResultsDropDown";
import OptionSelectorButton from "../../components/buttons/OptionSelectorButton";
import { HiVariable } from "react-icons/hi2";
import FileStorage from "../../models/FileStorage";
import {
  createNode,
  defaultCanvas,
  deleteNodeFromRegistry,
  useReactFlowContext,
} from "../../contexts/ReactFlowContextProvider";
import EditCanvasModal from "./components/modals/EditCanvasModal";
import {
  createResourceInCache,
  getResourceFromCache,
  useKeyboardShortcuts,
} from "../../customHooks";
import { useMachine } from "@xstate/react";
import { dataStreamDesignerMachine } from "./machines/dataStreamDesignerMachine";
import MUISpeedDial from "../../components/buttons/SpeedDial";
import { IoTrashBinSharp } from "react-icons/io5";
import DSDEmptyState from "./components/DSDEmptyState";
import { Dialog, DialogContent, DialogTitle } from "@mui/material";
import { FaRegCirclePlay } from "react-icons/fa6";
import { LuPlus, LuSave, LuWrench } from "react-icons/lu";
import { RiNodeTree } from "react-icons/ri";
import CreatePackageModal from "./components/modals/CreatePackageModal";
import CreateDeploymentModal from "./components/modals/CreateDeploymentModal";
import { defaultWorkPool, type DeploymentOptions, type DeploymentStatus } from "../../../../shared/deployment";
import SelectCanvasPage from "./SelectCanvasPage";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import toastFactory, { MessageSeverity } from "../../components/alerts/ToastMessage";
import { safeParseIO } from "@modelOS/utils";
import SelectCardModal from "./components/modals/SelectCardModal";
import SearchNodesModal from "./components/modals/SearchNodesModal";
import LeftDrawer from "../../components/sidebar/LeftDrawer";
import { buildNamespaceTree, getNamespaceColumns } from "./namespaceTree";

import WorkflowInterface, { type SourceStatus, type UtilityFilePreview, type UtilityMigrationPreview, type UtilitySettings, sourceReviewKey, sourceReviewPrefix, workflowError, workflowErrorCode } from "../../models/WorkflowInterface";
import { canvasToWorkflow, catalogueDefinition, inferShape, LegacyCanvas, workflowToCanvas } from "../../../../shared/canvas";
import { JsonSchema } from "../../../../shared/dsl";
import type { GenerationRequest, JsonValue, NodeDraft, PackageSource, ResolvedScope, RunState, Workflow } from "../../../../shared/dsl";
import { namedWorkflowSource } from "../../../../shared/naming";
import GenerateNodeModal from "./components/modals/GenerateNodeModal";
import QuickUtilityModal from "./components/modals/QuickUtilityModal";
import UtilitySettingsModal from "./components/modals/UtilitySettingsModal";
import { datasetOutputColumns } from "./datasetPorts";

// Setup the different node types
export const reactFlowCardTypes = {
  systemCard: SystemCard,
  outputCard: OutputCard,
  variableCard: VariableCard,
  variablesCard: VariablesCard,
};

export enum CardType {
  SystemCard = "systemCard",
  OutputCard = "outputCard",
  VariableCard = "variableCard",
  VariablesCard = "variablesCard",
}

// The different types of cards representations.
export const nodeIcons = {
  [CardDetail.Node]: <TbMathFunction color="rgb(200,200,200)" />,
  [CardDetail.Variable]: <HiVariable />,
  [CardDetail.Variables]: <HiVariable />,
  [CardDetail.Output]: <TbMobiledata color="rgb(200,200,200)" />,
  [CardDetail.Package]: <RxContainer />,
};

/**
 * This component uses the ReactFlow library to create a canvas
 * for the documentation @see https://reactflow.dev/examples
 * @returns Reactflow Canvas
 */
export default function DataStreamDesignerPage() {
  // ===================== //
  //                       //
  //   STATE VARIABLES     //
  //                       //
  // ===================== //
  // Get the nodes and edges from the context
  const { canvas, setCanvas, onNodesChange, onEdgesChange } = useReactFlowContext();
  const { packageName: legacyRoute, packageId } = useParams<{ packageName?: string; packageId?: string }>();
  const [packageQuery] = useSearchParams();
  const parentRunId = packageId ? packageQuery.get("run") : null;
  const parentScopeId = packageId ? packageQuery.get("scope") : null;
  const packageRouteName = packageId ?? legacyRoute;
  const [startCreatingCanvas, setStartCreatingCanvas] = useState(false);
  const designerStateKey = packageRouteName ? `dsd/state/package/${packageRouteName}` : "dsd/state";
  const dataStreamDesignerMachineState = getResourceFromCache(designerStateKey);
  const [state, send] = useMachine(dataStreamDesignerMachine, {
    state: dataStreamDesignerMachineState as any,
  });
  const { packageName, forkedCanvasName } = useParams<{
    packageName?: string;
    forkedCanvasName?: string;
  }>();

  const fileStorage = useMemo(() => new FileStorage(), []);
  const workflowApi = useMemo(() => new WorkflowInterface(), []);
  const navigate = useNavigate();
  const [deploymentDraft, setDeploymentDraft] = useState<DeploymentOptions>();
  const [deploymentBusy, setDeploymentBusy] = useState(false);
  const [deploymentError, setDeploymentError] = useState("");
  const [deploymentPools, setDeploymentPools] = useState([defaultWorkPool]);
  const [deploymentPoolsError, setDeploymentPoolsError] = useState("");
  const [previousDeployments, setPreviousDeployments] = useState<DeploymentStatus[]>([]);
  const [replacementId, setReplacementId] = useState("");
  const [previewCount, setPreviewCount] = useState(() => {
    const saved = Number(localStorage.getItem("modelos/preview-count"));
    return Number.isSafeInteger(saved) && saved > 0 ? saved : 100;
  });
  const handleEventPreviewCount = (count: number) => { setPreviewCount(count); localStorage.setItem("modelos/preview-count", String(count)); };
  const [tableColumnThreshold, setTableColumnThreshold] = useState(() => {
    const saved = Number(localStorage.getItem("modelos/table-column-threshold"));
    return Number.isSafeInteger(saved) && saved > 0 ? saved : 7;
  });
  const handleEventTableColumnThreshold = (count: number) => { setTableColumnThreshold(count); localStorage.setItem("modelos/table-column-threshold", String(count)); };
  const [logRowCount, setLogRowCount] = useState(() => {
    const saved = Number(localStorage.getItem("modelos/log-row-count"));
    return Number.isSafeInteger(saved) && saved > 0 ? saved : 100;
  });
  const handleEventLogRowCount = (count: number) => { setLogRowCount(count); localStorage.setItem("modelos/log-row-count", String(count)); };
  const [nodeGenerationOpen, setNodeGenerationOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickCode, setQuickCode] = useState(`def average(values: list[int]) -> float:
    """Calculate the arithmetic mean without modifying the input.

    Parameters
    ----------
    values : list of int
        Nonempty list of values to average.

    Returns
    -------
    float
        The arithmetic mean.

    Raises
    ------
    ValueError
        If the input is empty.
    """
    if not values:
        raise ValueError("At least one value is required")
    return sum(values) / len(values)
`);
  const [quickBusy, setQuickBusy] = useState(false);
  const [quickError, setQuickError] = useState("");
  const [utilitySettings, setUtilitySettings] = useState<UtilitySettings>();
  const [utilitySettingsOpen, setUtilitySettingsOpen] = useState(false);
  const [utilityFile, setUtilityFile] = useState("");
  const [configuredUtilitiesFile, setConfiguredUtilitiesFile] = useState<string>();
  const [utilityFilePreview, setUtilityFilePreview] = useState<UtilityFilePreview>();
  const [utilityMigration, setUtilityMigration] = useState<UtilityMigrationPreview>();
  const [utilityMigrationNames, setUtilityMigrationNames] = useState<Record<string, string>>({});
  const [utilityMigrationReviewed, setUtilityMigrationReviewed] = useState(false);
  const [utilitySettingsBusy, setUtilitySettingsBusy] = useState(false);
  const [utilitySettingsError, setUtilitySettingsError] = useState("");
  const utilityDiscoveryAlert = useRef("");
  const [sourceStatus, setSourceStatus] = useState<Record<string, { changed: boolean }>>({});
  const updateSourceLights = useCallback((status: SourceStatus) => {
    setSourceStatus(Object.fromEntries(Object.entries(status).map(([id, source]) => {
      const key = sourceReviewKey(id);
      const reviewed = localStorage.getItem(key);
      const baseline = reviewed ?? source.baseline ?? (!source.changed ? source.revision : undefined);
      if (!reviewed && baseline) localStorage.setItem(key, baseline);
      return [id, { changed: source.revision && baseline ? source.revision !== baseline : source.changed }];
    })));
  }, []);
  const [packageSource, setPackageSource] = useState<PackageSource>();
  const [packageDraft, setPackageDraft] = useState({ name: "", description: "", inputNodeIds: [] as string[], outputNodeIds: [] as string[] });
  const [packageBusy, setPackageBusy] = useState(false);
  const [packageError, setPackageError] = useState("");
  const [schemaSyncing, setSchemaSyncing] = useState(false);
  const [nodeDraft, setNodeDraft] = useState<NodeDraft>({ name: "", namespace: "", category: "transformation", prompt: "" });
  const [nodeRequest, setNodeRequest] = useState<GenerationRequest>();
  const [datasetProposal, setDatasetProposal] = useState<{ id: string; node: entities.NodeConfig }>();
  const [workflowRequest, setWorkflowRequest] = useState<GenerationRequest>();
  const [workflowCompiling, setWorkflowCompiling] = useState(false);
  const lastRunAlert = useRef("");
  const lastRunErrorAlert = useRef("");
  const [generationBusy, setGenerationBusy] = useState(false);
  const [generationError, setGenerationError] = useState("");
  const [activeRun, setActiveRun] = useState<RunState>();
  const [parentRun, setParentRun] = useState<RunState>();
  useEffect(() => {
    if (!localStorage.getItem("modelos/named-run-history")) {
      Object.keys(localStorage).filter(key => key.startsWith("modelos/run/")).forEach(key => localStorage.removeItem(key));
      localStorage.setItem("modelos/named-run-history", "1");
    }
    if (!parentRunId || !parentScopeId || !/^[a-f0-9-]{36}$/i.test(parentRunId)) return;
    let current = true;
    const refresh = async () => {
      try {
        const run = await workflowApi.readRun(parentRunId);
        if (current) setParentRun(run);
      } catch { if (current) setParentRun(undefined); }
    };
    void refresh();
    window.addEventListener("focus", refresh);
    return () => { current = false; window.removeEventListener("focus", refresh); };
  }, [parentRunId, parentScopeId, workflowApi]);
  const [runError, setRunError] = useState("");
  const [runBusy, setRunBusy] = useState(false);
  const [canvasMetadataReady, setCanvasMetadataReady] = useState(false);
  const [editCardDraft, setEditCardDraft] = useState<ReactFlowNode>();
  const [editVariablesTexts, setEditVariablesTexts] = useState<Record<string, string>>({});
  const [editVariablesErrors, setEditVariablesErrors] = useState<Record<string, string>>({});
  const [canvasTitleDraft, setCanvasTitleDraft] = useState<string>();
  const [canvasTitleSaving, setCanvasTitleSaving] = useState(false);
  const [variablesEditors, setVariablesEditors] = useState<NonNullable<ContextType<typeof VariablesCardEvents>>["editors"]>({});
  const currentCanvasId = useRef(canvas.workflow_id);
  currentCanvasId.current = canvas.workflow_id;
  const namedCanvasEdges = useMemo(() => {
    const nodes = new Map(canvas.nodes.map(node => [node.id, node.data]));
    return canvas.edges.map(edge => {
      const source = nodes.get(edge.source), target = nodes.get(edge.target);
      const from = source ? `${source.name} ${cardPortLabel(source, edge.sourceHandle ?? "", "outputs")}`.trim() : "missing source";
      const to = target ? target.node_type === CardDetail.Output ? target.name
        : `${target.name} ${cardPortLabel(target, edge.targetHandle ?? "", "inputs")}`.trim() : "missing destination";
      return { ...edge, ariaLabel: `Connection from ${from} to ${to}` };
    });
  }, [canvas.nodes, canvas.edges]);

  useEffect(() => { setCanvasTitleDraft(undefined); }, [canvas.workflow_id]);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let reported = false;
    const readStatus = async () => {
      try {
        const status = await workflowApi.readSourceStatus();
        if (active) updateSourceLights(status);
        reported = false;
      } catch (error) {
        if (active && !reported) toastFactory(`Could not check node sources. ${workflowError(error)}`, MessageSeverity.ERROR);
        reported = true;
      }
    };
    const refresh = async () => {
      await readStatus();
      if (active) timer = setTimeout(refresh, 2500);
    };
    const onReview = (event: StorageEvent) => {
      if (event.key?.startsWith(sourceReviewPrefix)) void readStatus();
    };
    window.addEventListener("storage", onReview);
    void refresh();
    return () => { active = false; clearTimeout(timer); window.removeEventListener("storage", onReview); };
  }, [workflowApi, workflowRequest?.status, nodeRequest?.status, updateSourceLights]);

  useEffect(() => {
    if (state.matches("editCardModalOpen")) {
      const selected = state.context.cardSelectedToBeEdited as ReactFlowNode;
      const columns = selected?.data.dataset_columns;
      const connected = canvas.edges.filter(edge => edge.source === selected?.id && edge.sourceHandle && Object.prototype.hasOwnProperty.call(columns ?? {}, edge.sourceHandle)).map(edge => edge.sourceHandle!);
      setEditCardDraft(columns ? { ...selected, data: { ...selected.data, dataset_output_columns: [...new Set([...datasetOutputColumns(selected.data, tableColumnThreshold), ...connected])] } } : selected);
      setEditVariablesTexts(Object.fromEntries(Object.entries(selected?.data.values ?? {}).map(([port, values]) => [port, JSON.stringify(values)])));
      setEditVariablesErrors({});
    }
  }, [state.matches("editCardModalOpen"), state.context.cardSelectedToBeEdited]);

  useEffect(() => {
    let active = true;
    const resolveIdentity = async () => {
      if (canvas.workflow_id) { if (active) setCanvasMetadataReady(true); return; }
      const { result, error } = await fileStorage.READ<ReactFlowCanvas>({ folder: "Canvas", filename: `${canvas.name}.json` });
      if (!active) return;
      if (error && (error as { response?: { status?: number } }).response?.status !== 404) {
        console.error("Could not resolve workflow identity", error);
        toastFactory(workflowError(error), MessageSeverity.ERROR);
        return;
      }
      const saved = result && !Array.isArray(result) ? result : undefined;
      setCanvas(previous => ({ ...previous, workflow_id: saved?.workflow_id ?? crypto.randomUUID() }));
      setCanvasMetadataReady(true);
    };
    resolveIdentity();
    return () => { active = false; };
  }, [canvas.workflow_id, canvas.name]);

  useEffect(() => {
    setActiveRun(undefined);
    setRunError("");
    if (!canvas.workflow_id) return;
    const runId = localStorage.getItem(`modelos/run/${canvas.workflow_id}`);
    if (!runId) return;
    let active = true;
    workflowApi.readRun(runId).then(run => {
      if (!active) return;
      lastRunAlert.current = `${run.id}:${run.status}`;
      lastRunErrorAlert.current = run.error ?? "";
      setActiveRun(run);
    }).catch(error => {
      if (!active) return;
      if (workflowError(error) === "This simulation is no longer in the run history") {
        localStorage.removeItem(`modelos/run/${canvas.workflow_id}`);
        setActiveRun(undefined);
      } else setRunError(workflowError(error));
    });
    return () => { active = false; };
  }, [canvas.workflow_id]);

  useEffect(() => {
    const requestId = localStorage.getItem("modelos/node-request");
    let active = true;
    const pending = requestId ? workflowApi.readRequest(requestId) : workflowApi.listNodeReviews().then(items => items.find(item => item.kind === "node" && item.status === "review"));
    pending.then(request => { if (active && request) setNodeRequest(request); }).catch(error => { if (active) setGenerationError(workflowError(error)); });
    return () => { active = false; };
  }, [nodeGenerationOpen]);

  useEffect(() => {
    const request = nodeRequest && ["queued", "generating"].includes(nodeRequest.status) ? nodeRequest
      : workflowRequest && ["queued", "generating"].includes(workflowRequest.status) ? workflowRequest : undefined;
    if (!request) return;
    let active = true;
    const timer = window.setInterval(() => {
      workflowApi.readRequest(request.id).then(updated => {
        if (!active) return;
        if (updated.kind === "node") setNodeRequest(updated);
        else {
          setWorkflowRequest(updated);
          if (updated.status === "ready") toastFactory("Workflow generated. You can simulate it now.", MessageSeverity.SUCCESS);
          if (updated.status === "failed") toastFactory(updated.error ?? "Workflow generation failed", MessageSeverity.ERROR);
        }
      }).catch(error => { if (active) setGenerationError(workflowError(error)); });
    }, 1000);
    return () => { active = false; window.clearInterval(timer); };
  }, [nodeRequest?.id, nodeRequest?.status, workflowRequest?.id, workflowRequest?.status]);

  useEffect(() => {
    if (!activeRun || !["pending", "running", "paused"].includes(activeRun.status)) return;
    let active = true;
    const timer = window.setInterval(() => {
      workflowApi.readRun(activeRun.id).then(updated => {
        if (!active) return;
        setActiveRun(updated);
        if (updated.status === "failed") { setRunError(updated.error ?? "Workflow failed"); send({ type: "ERROR_DETECTED" }); }
        else if (["completed", "paused"].includes(updated.status)) send({ type: "SEND_RESULTS" });
      }).catch(error => { if (active) { setRunError(workflowError(error)); send({ type: "ERROR_DETECTED" }); } });
    }, 750);
    return () => { active = false; window.clearInterval(timer); };
  }, [activeRun?.id, activeRun?.status]);

  const simulationResults = useMemo(() => {
    if (!activeRun?.snapshot.execution || activeRun.workflow_id !== canvas.workflow_id) return [];
    const outputNodes = activeRun.snapshot.workflow.nodes.filter(node => node.kind === "output");
    const names = outputNodes.length ? outputNodes.map(node => node.name) : Object.keys(activeRun.results);
    return names.flatMap(name => {
      const series: Record<string, number[]> = Object.create(null);
      const addSeries = (label: string, value: unknown) => {
        if (value && typeof value === "object" && !Array.isArray(value)) {
          for (const [field, item] of Object.entries(value)) addSeries(label ? `${label} - ${field}` : field, item);
          return;
        }
        const values = typeof value === "number" ? [value] : value;
        if (!Array.isArray(values) || !values.length || !values.every(item => typeof item === "number" && Number.isFinite(item))) return;
        let seriesName = label;
        for (let suffix = 2; seriesName in series; suffix++) seriesName = `${label} (${suffix})`;
        series[seriesName] = values;
      };
      const value = activeRun.results[name];
      const grouped = value && typeof value === "object" && !Array.isArray(value);
      addSeries(grouped ? "" : name, value);
      return Object.keys(series).length ? [{ name, series }] : [];
    });
  }, [activeRun, canvas.workflow_id]);

  const currentWorkflow = () => {
    const workflow = canvasToWorkflow(canvas as unknown as LegacyCanvas, canvas.workflow_id!);
    return { ...workflow, ui: { ...workflow.ui, log_preview_rows: logRowCount } };
  };
  useEffect(() => {
    let active = true;
    setPreviousDeployments([]);
    if (canvas.workflow_id) void workflowApi.listDeployments(canvas.workflow_id)
      .then(items => { if (active) setPreviousDeployments(items.filter(item => item.prefectDeploymentUrl && item.settings)); })
      .catch(error => { if (active) console.error("Could not load canvas deployments", error); });
    return () => { active = false; };
  }, [canvas.workflow_id, workflowApi]);

  const handleEventDeploymentSelection = (id: string) => {
    setReplacementId(id);
    const settings = previousDeployments.find(item => item.id === id)?.settings;
    const nodes = new Set(canvas.nodes.map(node => node.id));
    setDeploymentDraft(settings ? { ...settings,
      inputNodeIds: settings.inputNodeIds.filter(nodeId => nodes.has(nodeId)),
      outputNodeIds: settings.outputNodeIds.filter(nodeId => nodes.has(nodeId)),
    } : { name: canvas.name, inputNodeIds: [], outputNodeIds: [], workPool: defaultWorkPool, port: 8080, intervalSeconds: 300, outputPath: "" });
  };
  useEffect(() => {
    const key = `${activeRun?.id ?? ""}:${activeRun?.status ?? ""}`;
    if (lastRunAlert.current === key) return;
    lastRunAlert.current = key;
    if (activeRun?.status === "completed") toastFactory("Simulation completed", MessageSeverity.SUCCESS);
    else if (activeRun?.status === "paused") {
      const findPaused = (scope: NonNullable<RunState["snapshot"]["resolved"]>["root"], path: string[]): string[] | undefined => {
        const found = scope.workflow.nodes.find(node => (activeRun.snapshot.execution?.names[node.id] ?? node.id) === activeRun.paused_at);
        if (found) return [...path, found.name];
        for (const [id, child] of Object.entries(scope.children)) {
          const result = findPaused(child, [...path, scope.workflow.nodes.find(node => node.id === id)?.name ?? child.workflow.name]);
          if (result) return result;
        }
      };
      const location = activeRun.snapshot.resolved && findPaused(activeRun.snapshot.resolved.root, []);
      toastFactory(`Simulation paused${location ? ` at ${location.join(" / ")}` : " at a breakpoint"}. ${location && location.length > 1 ? "Release the node and save its package, then click Simulate here." : "Release the node and click Simulate to resume."}`, MessageSeverity.WARNING);
    }
    else if (activeRun?.status === "cancelled") toastFactory("Simulation stopped", MessageSeverity.INFO);
  }, [activeRun?.id, activeRun?.status]);
  const simulationError = runError || activeRun?.error;
  useEffect(() => {
    if (lastRunErrorAlert.current === (simulationError ?? "")) return;
    lastRunErrorAlert.current = simulationError ?? "";
    if (simulationError) toastFactory(simulationError, MessageSeverity.ERROR);
  }, [simulationError]);
  const compileWorkflow = async (workflow: Workflow) => {
    setWorkflowCompiling(true);
    try { setWorkflowRequest(await workflowApi.requestWorkflowGeneration(workflow)); }
    finally {
      try { await handleEventRefreshCatalogue(); }
      catch (error) { console.error("Could not refresh inspected node interfaces", error); toastFactory("Could not refresh node interfaces", MessageSeverity.ERROR); }
      finally { setWorkflowCompiling(false); }
    }
  };
  const startCompiledRun = async (workflow: Workflow) => {
    try { return await workflowApi.startRun(workflow); }
    catch (error) {
      if (workflowErrorCode(error) !== "WORKFLOW_COMPILATION_REQUIRED") throw error;
      await compileWorkflow(workflow);
      return workflowApi.startRun(workflow);
    }
  };
  const handleEventDeployCanvas = async () => {
    if (!deploymentDraft || deploymentBusy) return;
    setDeploymentBusy(true);
    setDeploymentError("");
    try {
      if (!canvas.workflow_id) throw new Error("Canvas is still loading");
      const modeOptions = deploymentDraft.inputNodeIds.length ? { intervalSeconds: 300 } : { port: 8080 };
      const draft = { ...deploymentDraft, ...modeOptions, workflow: currentWorkflow() };
      const deployment = replacementId ? await workflowApi.replaceDeployment(replacementId, draft) : await workflowApi.deploy(draft);
      navigate(`/deployments/${deployment.id}`);
    } catch (error) {
      setDeploymentError(workflowError(error));
    } finally { setDeploymentBusy(false); }
  };
  const handleEventSimulate = async () => {
    if (runBusy || workflowCompiling) return;
    if (activeRun && ["pending", "running"].includes(activeRun.status)) { send({ type: "START_SIMULATION_SESSION" }); return; }
    if (activeRun?.status !== "paused" && canvas.nodes.some(node => Object.values(variablesEditors[node.id]?.errors ?? {}).some(Boolean))) {
      toastFactory("Correct the Variables card values before simulating", MessageSeverity.ERROR); return;
    }
    setRunBusy(true); setRunError("");
    try {
      const run = activeRun?.status === "paused" ? await workflowApi.resumeRun(activeRun.id, {
        breakpoints: Object.fromEntries(activeRun.snapshot.workflow.nodes.map(node => [node.id, (canvas.nodes.find(current => current.id === node.id)?.data.switched_on === undefined ? node.breakpoint : canvas.nodes.find(current => current.id === node.id)?.data.switched_on === false)])),
      }) : await startCompiledRun(currentWorkflow());
      setActiveRun(run);
      if (run.breakpoint_warnings?.length) toastFactory(run.breakpoint_warnings.join("\n"), MessageSeverity.WARNING);
      toastFactory(activeRun?.status === "paused" ? "Simulation resumed" : "Simulation started", MessageSeverity.INFO);
      localStorage.setItem(`modelos/run/${run.workflow_id}`, run.id);
      send({ type: state.matches("simulationResultsOpen") ? "UPDATE_RESULTS" : "START_SIMULATION_SESSION" });
    } catch (error) { console.error("Simulation failed", error); toastFactory(workflowError(error), MessageSeverity.ERROR); }
    finally { setRunBusy(false); }
  };
  const handleEventStopRun = async () => {
    try {
      if (activeRun && (activeRun.pending_cancellation || ["pending", "running", "paused"].includes(activeRun.status))) setActiveRun(await workflowApi.cancelRun(activeRun.id));
      send({ type: "CLOSE_SIMULATION_SESSION" });
    } catch (error) { console.error("Could not stop workflow", error); toastFactory(workflowError(error), MessageSeverity.ERROR); }
  };
  const handleEventSaveCanvasDetails = async (next: ReactFlowCanvas): Promise<boolean> => {
    if (!next.workflow_id) { toastFactory("Canvas is still loading", MessageSeverity.WARNING); return false; }
    const name = next.name.trim();
    if (!name) { toastFactory("Enter a canvas name", MessageSeverity.ERROR); return false; }
    if (packageId) {
      setCanvas(previous => previous.workflow_id === next.workflow_id ? { ...previous, name } : previous);
      if (state.matches("editCanvasModalOpen")) send({ type: "CLICK_AWAY" });
      return true;
    }
    let script = next.workflow_script;
    if (name !== canvas.name && script === canvas.workflow_script) {
      try {
        if (!script || script === namedWorkflowSource(canvas.name)) script = namedWorkflowSource(name);
      } catch (error) { toastFactory(workflowError(error), MessageSeverity.ERROR); return false; }
    }
    const { error } = await fileStorage.UPDATE({ resourceName: `${name}.json`, resourcePath: "Canvas", resourceContent: { ...next, name, workflow_script: script } });
    if (error) { console.error("Could not save canvas details", error); toastFactory(workflowError(error), MessageSeverity.ERROR); return false; }
    setCanvas(previous => previous.workflow_id === next.workflow_id ? { ...previous, name, workflow_script: script } : previous);
    if (currentCanvasId.current === next.workflow_id && state.matches("editCanvasModalOpen")) send({ type: "CLICK_AWAY" });
    return true;
  };
  const handleEventSaveCanvasTitle = async () => {
    if (canvasTitleDraft === undefined || canvasTitleSaving) return;
    if (canvasTitleDraft.trim() === canvas.name) { setCanvasTitleDraft(undefined); return; }
    setCanvasTitleSaving(true);
    const workflowId = canvas.workflow_id;
    try { if (await handleEventSaveCanvasDetails({ ...canvas, name: canvasTitleDraft }) && currentCanvasId.current === workflowId) setCanvasTitleDraft(undefined); }
    finally { setCanvasTitleSaving(false); }
  };
  const handleEventGenerateNode = async () => {
    setGenerationBusy(true); setGenerationError("");
    try { const request = await workflowApi.requestNodeGeneration({ ...nodeDraft, namespace: "" }); setNodeRequest(request); localStorage.setItem("modelos/node-request", request.id); }
    catch (error) { console.error("Node generation failed", error); setGenerationError(workflowError(error)); }
    finally { setGenerationBusy(false); }
  };
  const handleEventLoadUtilitySource = async () => {
    setQuickError("");
    setUtilitySettings(undefined);
    setQuickBusy(true);
    try { setUtilitySettings(await workflowApi.utilitySettings()); }
    catch (error) { setQuickError(workflowError(error)); }
    finally { setQuickBusy(false); }
  };
  const handleEventOpenQuickUtility = () => {
    send({ type: "CLICK_AWAY" });
    setQuickOpen(true);
    void handleEventLoadUtilitySource();
  };
  const handleEventSaveQuickUtility = async () => {
    if (quickBusy || !utilitySettings) return;
    setQuickBusy(true); setQuickError("");
    try {
      const node = await workflowApi.appendUtility(quickCode, utilitySettings.revision);
      setQuickOpen(false);
      await handleCreateCardModalSubmit(NodeConfigSchema.parse(node));
      await handleEventRefreshCatalogue().catch(error => toastFactory(workflowError(error), MessageSeverity.ERROR));
    } catch (error) { setQuickError(workflowError(error)); }
    finally { setQuickBusy(false); }
  };
  const handleEventOpenUtilitySettings = async () => {
    send({ type: "CLICK_AWAY" });
    setUtilitySettingsOpen(true);
    setUtilityFilePreview(undefined);
    setUtilityMigrationReviewed(false);
    setUtilitySettingsBusy(true);
    setUtilitySettingsError("");
    try {
      const [settings, migration] = await Promise.all([workflowApi.utilitySettings(), workflowApi.previewUtilityMigration({})]);
      setUtilitySettings(settings);
      setUtilityFile(settings.file);
      setUtilityMigration(migration);
      setUtilityMigrationNames(Object.fromEntries(migration.candidates.map(node => [node.id, node.suggestedName])));
    } catch (error) { setUtilitySettingsError(workflowError(error)); }
    finally { setUtilitySettingsBusy(false); }
  };
  const handleEventUtilityFile = async (apply: boolean) => {
    setUtilitySettingsBusy(true);
    setUtilitySettingsError("");
    try {
      if (apply && utilityFilePreview) {
        setUtilitySettings(await workflowApi.setUtilityFile(utilityFile.trim(), utilityFilePreview.revision));
        setUtilityFilePreview(undefined);
        setUtilityMigrationReviewed(false);
        await handleEventRefreshCatalogue();
      } else {
        setUtilityFilePreview(await workflowApi.previewUtilityFile(utilityFile.trim()));
      }
    } catch (error) { setUtilitySettingsError(workflowError(error)); }
    finally { setUtilitySettingsBusy(false); }
  };
  const handleEventUtilityMigration = async (apply: boolean) => {
    const names = Object.fromEntries((utilityMigration?.candidates ?? []).flatMap(({ id }) => {
      const name = utilityMigrationNames[id]?.trim();
      return name ? [[id, name]] : [];
    }));
    setUtilitySettingsBusy(true);
    setUtilitySettingsError("");
    setUtilityMigrationReviewed(false);
    try {
      if (apply && utilityMigration) {
        await workflowApi.migrateUtilities(names, utilityMigration.revision);
        const remaining = await workflowApi.previewUtilityMigration({});
        setUtilityMigration(remaining);
        setUtilityMigrationNames(Object.fromEntries(remaining.candidates.map(node => [node.id, utilityMigrationNames[node.id] ?? node.suggestedName])));
        setUtilitySettings(await workflowApi.utilitySettings());
        await handleEventRefreshCatalogue();
        toastFactory("Quick transformations migrated to Utilities", MessageSeverity.SUCCESS);
      } else {
        const preview = await workflowApi.previewUtilityMigration(names);
        setUtilityMigration(preview);
        setUtilityMigrationReviewed(!preview.issue);
      }
    } catch (error) { setUtilitySettingsError(workflowError(error)); }
    finally { setUtilitySettingsBusy(false); }
  };
  const handleEventUploadNode = async (file: File) => {
    setGenerationBusy(true); setGenerationError("");
    try {
      const draft = { ...nodeDraft, name: nodeDraft.name.trim() || file.name.replace(/\.[^.]+$/, ""), namespace: "" };
      setNodeDraft(draft);
      if (/\.(csv|tsv|xlsx|xls|parquet|feather)$/i.test(file.name)) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = "";
        for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
        setDatasetProposal(await workflowApi.stageDataset({ ...draft, category: "dataset" }, { name: file.name, content: btoa(binary), encoding: "base64" }));
        setNodeRequest(undefined);
        return;
      }
      if (!/\.py$/i.test(file.name)) throw new Error("Select Python or a tabular dataset (CSV, TSV, XLSX, XLS, Parquet or Feather)");
      const request = await workflowApi.importNode(draft, { name: file.name, content: await file.text() });
      setNodeRequest(request);
      localStorage.setItem("modelos/node-request", request.id);
    } catch (error) { setGenerationError(workflowError(error)); }
    finally { setGenerationBusy(false); }
  };
  const runContext = () => {
    if (activeRun && activeRun.workflow_id === canvas.workflow_id) return { run: activeRun, scope: activeRun.snapshot.resolved?.root, scopeId: undefined };
    if (!parentScopeId || parentRun?.id !== parentRunId || !parentRun?.snapshot.resolved) return undefined;
    const findScope = (scope: ResolvedScope): ResolvedScope | undefined => {
      for (const [key, child] of Object.entries(scope.children)) {
        if ((parentRun.snapshot.execution?.names[key] ?? key) === parentScopeId) return child;
        const found = findScope(child);
        if (found) return found;
      }
    };
    const scope = findScope(parentRun.snapshot.resolved.root);
    if (scope?.packageId === packageId) return { run: parentRun, scope, scopeId: parentScopeId };
  };
  const childScopeId = (scope: ResolvedScope | undefined, id: string) =>
    Object.entries(scope?.children ?? {}).find(([, child]) => child.path.at(-1) === id)?.[0];

  const handleEventOpenPackageCanvas = (id: string, data: entities.NodeConfig) => {
    const definition = catalogue.find(item => item.id === (data.definition_id ?? data.id));
    const path = data.package_id ? `/dsd/package/${encodeURIComponent(data.package_id)}`
      : `/dsd/${encodeURIComponent(definition?.name ?? data.name)}`;
    const context = runContext();
    const child = childScopeId(context?.scope, id);
    const search = data.package_id && context && child ? "?" + new URLSearchParams({
      run: context.run.id, scope: context.run.snapshot.execution?.names[child] ?? child,
    }) : "";
    window.open(path + search, "_blank", "noopener,noreferrer");
  };
  const handleEventOpenNode = (id: string, data: entities.NodeConfig) => {
    const context = runContext();
    const run = context?.run;
    if (data.node_type === CardDetail.Package) {
      const child = childScopeId(context?.scope, id) ?? id;
      const childRunId = run?.prefect_children?.[run.snapshot.execution?.names[child] ?? child];
      if (!childRunId) {
        toastFactory("This package has no Prefect flow run in the latest simulation.", MessageSeverity.INFO);
        return;
      }
      window.open(workflowApi.packageFlowUrl(childRunId), "_blank", "noopener,noreferrer");
      return;
    }
    const scopedNode = context?.scope?.workflow.nodes.find(node => node.ui.id === id || node.id === id);
    const taskName = run?.snapshot.execution?.names[scopedNode?.id ?? id] ?? id;
    if (!run?.prefect_flow_run_id || (!context?.scopeId && (!run.snapshot.workflow.nodes.some(node => node.id === id)
      || (run.prefect_tasks && !run.prefect_tasks[taskName])))) {
      toastFactory("This node has no task run in the latest simulation.", MessageSeverity.INFO);
      return;
    }
    window.open(workflowApi.taskRunUrl(run.id, taskName, run.snapshot.execution ? undefined : context?.scopeId), "_blank", "noopener,noreferrer");
  };
  const handleEventToggleNode = (id: string) => setCanvas(previous => ({ ...previous, nodes: previous.nodes.map(node => node.id === id
    ? { ...node, data: { ...node.data, switched_on: node.data.switched_on === false } } : node) }));
  const handleEventRefreshCatalogue = async (canvasId = currentCanvasId.current) => {
    const [nodes, packages, utilities] = await Promise.all([
      fileStorage.READ<entities.NodeConfig>({ folder: "node_registry" }),
      fileStorage.READ<entities.NodeConfig>({ folder: "Package" }),
      workflowApi.utilitySettings(),
    ]);
    if (nodes.error || packages.error || !Array.isArray(nodes.result) || !Array.isArray(packages.result)) throw new Error("Catalogue refresh failed");
    const definitions = nodes.result.map(node => NodeConfigSchema.parse(node));
    setConfiguredUtilitiesFile(utilities.file);
    const issues = Object.entries(utilities.errors).map(([name, error]) => `${name}: ${error}`).join("\n");
    if (issues && utilityDiscoveryAlert.current !== issues) toastFactory(issues, MessageSeverity.ERROR);
    utilityDiscoveryAlert.current = issues;
    send({ type: "CATALOGUE_REFRESHED", value: definitions, packages: packages.result.map(node => NodeConfigSchema.parse(node)) });
    setCanvas(previous => previous.workflow_id !== canvasId ? previous : ({ ...previous, nodes: previous.nodes.map(node => {
      const definition = definitions.find(item => item.id === (node.data.definition_id ?? node.data.id));
      return definition ? { ...node, data: { ...node.data, ...(definition.node_type === "Utility" ? { node_type: definition.node_type } : {}), input_schema: definition.input_schema, output_schema: definition.output_schema, config_schema: definition.config_schema, src: definition.src,
        package_id: definition.package_id,
        package_labels: definition.package_labels,
        dataset_columns: definition.dataset_columns, dataset_column_order: definition.dataset_column_order, dataset_matrix_port: definition.dataset_matrix_port, dataset_rows: definition.dataset_rows } } : node;
    }) }));
  };
  const handleEventSyncSchemas = async () => {
    if (schemaSyncing) return;
    const canvasId = currentCanvasId.current;
    const ids = canvas.nodes.filter(node => (![CardDetail.Variable, CardDetail.Variables, CardDetail.Output, CardDetail.Package].includes(node.data.node_type) || !!node.data.package_id))
      .map(node => node.data.definition_id ?? node.data.id);
    setSchemaSyncing(true);
    try {
      const result = await workflowApi.syncNodes(ids);
      if (currentCanvasId.current !== canvasId) return;
      await handleEventRefreshCatalogue(canvasId);
      updateSourceLights(await workflowApi.readSourceStatus());
      if (result.errors.length) toastFactory(result.errors.map(item => `${catalogue.find(node => node.id === item.id)?.name ?? item.id}: ${item.error}`).join("\n"), MessageSeverity.ERROR);
      else toastFactory(result.nodes.length ? "Canvas node schemas synced" : "No source-backed nodes to sync", MessageSeverity.SUCCESS);
    } catch (error) { toastFactory(workflowError(error), MessageSeverity.ERROR); }
    finally { setSchemaSyncing(false); }
  };
  const handleEventDatasetColumnToggle = (column: string, enabled: boolean) => {
    setEditCardDraft(previous => {
      if (!previous) return previous;
      const selected = datasetOutputColumns(previous.data, tableColumnThreshold);
      return { ...previous, data: { ...previous.data, dataset_output_columns: enabled ? [...new Set([...selected, column])] : selected.filter(name => name !== column) } };
    });
  };
  const handleEventApproveNode = async () => {
    if (datasetProposal) {
      setGenerationBusy(true); setGenerationError("");
      try {
        const node = await workflowApi.approveDataset(datasetProposal.id);
        await handleEventRefreshCatalogue();
        await handleCreateCardModalSubmit(node);
        setDatasetProposal(undefined); setNodeGenerationOpen(false);
      } catch (error) { setGenerationError(workflowError(error)); }
      finally { setGenerationBusy(false); }
      return;
    }
    if (!nodeRequest) return;
    setGenerationBusy(true); setGenerationError("");
    try {
      const definition = await workflowApi.approveNode(nodeRequest.id);
      await handleEventRefreshCatalogue();
      handleCreateCardModalSubmit(NodeConfigSchema.parse(catalogueDefinition(definition)));
      setNodeRequest({ ...nodeRequest, status: "ready" }); setNodeGenerationOpen(false); toastFactory("Node approved and added to the library", MessageSeverity.SUCCESS);
    } catch (error) { console.error("Node approval failed", error); setGenerationError(workflowError(error)); }
    finally { setGenerationBusy(false); }
  };
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [namespacePath, setNamespacePath] = useState("");
  const [activeMenu, setActiveMenu] = useState("main");
  const [searchQuery, setSearchQuery] = useState("");
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [documentation, setDocumentation] = useState<{ name: string; id: string }>();
  const [docText, setDocText] = useState("");
  useEffect(() => {
    if (!documentation) return;
    let current = true;
    setDocText("Loading documentation…");
    workflowApi.nodeDocumentation(documentation.id).then(({ description }) => {
      if (current) setDocText(description || "This entrypoint has no docstring yet.");
    }).catch(error => { if (current) setDocText(workflowError(error)); });
    return () => { current = false; };
  }, [documentation, workflowApi]);
  const catalogue = useMemo(() => {
    const definitions = new Map(state.context.packages.map(node => [node.id, node]));
    state.context.nodesFromRegistry.forEach(node => definitions.set(node.id, node));
    return [...definitions.values()];
  }, [state.context.nodesFromRegistry, state.context.packages]);
  const packageIds = useMemo(() => new Set(state.context.packages.map(node => node.id)), [state.context.packages]);
  const namespaceTree = useMemo(() => buildNamespaceTree(catalogue, packageIds), [catalogue, packageIds]);
  const namespaceColumns = useMemo(() => getNamespaceColumns(namespaceTree, namespacePath), [namespaceTree, namespacePath]);


  useEffect(() => {
    createResourceInCache(designerStateKey, state);
  }, [state]);

  useEffect(() => {
    // A restored open modal must refresh its cached catalogue from the file API.
    if (!dataStreamDesignerMachineState || state.matches("selectCanvasPage") || state.matches("canvasWithoutModals")) return;
    let active = true;
    const refreshCatalogue = async () => {
      const [nodesResponse, packagesResponse] = await Promise.all([
        fileStorage.READ<entities.NodeConfig>({ folder: "node_registry" }),
        fileStorage.READ<entities.NodeConfig>({ folder: CardDetail.Package }),
      ]);
      if (!active) return;
      const nodes = NodeConfigSchema.array().safeParse(nodesResponse.result);
      const packages = NodeConfigSchema.array().safeParse(packagesResponse.result);
      if (nodesResponse.error || packagesResponse.error || !nodes.success || !packages.success) {
        console.log("Catalogue refresh failed or received an invalid definition");
        toastFactory("Could not refresh the node catalogue", MessageSeverity.ERROR);
        return;
      }
      send({ type: "CATALOGUE_REFRESHED", value: nodes.data, packages: packages.data });
    };
    void refreshCatalogue();
    return () => { active = false; };
  }, [fileStorage]);

  useEffect(() => {
    if (state.matches("selectCardModalOpen") || state.matches("selectPackageModalOpen")) setActiveMenu("main");
  }, [state.value]);

  // ==================== //
  //                      //
  //   OBSERVE STATE      //
  //                      //
  // ==================== //

  console.log("Current State", state.value);
  console.log("Current canvas", canvas);
  console.log("Current Context", state.context);

  // ================ //
  //                  //
  //   SIDE EFFECTS   //
  //                  //
  // ================ //

  useEffect(() => {
    // ==============================================//
    //                                               //
    //   CONTROL THE SIMULATION RESULTS PANEL        //
    //                                               //
    // ==============================================//

    const saveLatestChanges = async () => {
      if (!canvasMetadataReady || !canvas.workflow_id) return;

      const { error } = await fileStorage.UPDATE({
        resourceName: `${canvas.name}.json`,
        resourcePath: "Canvas",
        resourceContent: canvas,
      });
      if (error) {
        console.error("Workflow save failed", error);
        toastFactory(workflowError(error), MessageSeverity.ERROR);
      }
    };

    if (
      state.matches("canvasWithoutModals") ||
      state.matches("editCanvasModalOpen") ||
      state.matches("simulationResultsOpen") ||
      state.matches("connectToGithubModalOpen") ||
      state.matches("createSystemModalOpen")
    ) {
      if (packageName || packageId || packageBusy) return;

      if (canvas.nodes && canvas.edges) {
        saveLatestChanges();
      }
    }
  }, [state.value, canvas, canvasMetadataReady, packageName, packageId, packageBusy]);

  useEffect(() => {
    if (!packageId) return;
    let active = true;
    workflowApi.readPackage(packageId).then(source => {
      if (!active) return;
      setPackageSource(source);
      setCanvas(ReactFlowCanvasSchema.parse({ ...workflowToCanvas(source.workflow), workflow_id: source.workflow.id, workflow_script: source.workflow.src }));
      send({ type: "SELECT_CANVAS" });
      return handleEventRefreshCatalogue(source.workflow.id);
    }).catch(error => { if (active) toastFactory(workflowError(error), MessageSeverity.ERROR); });
    return () => { active = false; };
  }, [packageId]);

  useEffect(() => {
    // Check if this is an inner canvas and load it from the DB.
    if (packageName) {
      const updateCurrentCanvas = async () => {
        // load canvas from DB.
        const { result: systemAccessed } =
          await fileStorage.READ<entities.NodeConfig>({
            folder: CardDetail.Package,
            filename: `${packageName}.json`,
          });

        if (systemAccessed === undefined) {
          toastFactory("Canvas Not Found!", MessageSeverity.ERROR);
          return;
        } else {
          const packageNode = safeParseIO<NodeConfigInput, entities.NodeConfig>(
            NodeConfigSchema,
            JSON.stringify(systemAccessed),
          );
          const content = (systemAccessed as any).content ?? packageNode.src;
          const parsed = ReactFlowCanvasSchema.safeParse(typeof content === "string" ? JSON.parse(content) : content);
          if (!parsed.success) throw new Error("This package does not contain a valid saved canvas");
          setCanvas(parsed.data);
          send({ type: "SELECT_CANVAS" });
        }
      };

      updateCurrentCanvas().catch(error => toastFactory(workflowError(error), MessageSeverity.ERROR));
    }

    // Check if we are loading a canvas from the canvas page. and load it from the DB.
    if (forkedCanvasName) {
      const updateCurrentCanvas = async () => {
        // load canvas from DB.
        const { result: canvasAccessed } = await fileStorage.READ<ReactFlowCanvas>({
          folder: "Canvas",
          filename: `${forkedCanvasName}.json`,
        });

        if (canvasAccessed === undefined) {
          toastFactory("Canvas Not Found!", MessageSeverity.ERROR);
          return;
        } else {
          const parsedCanvas = safeParseIO<ReactFlowCanvasInput, ReactFlowCanvas>(
            ReactFlowCanvasSchema,
            JSON.stringify(canvasAccessed),
          );

          setCanvas(parsedCanvas);
        }
      };

      updateCurrentCanvas();
    }
  }, []);

  // ====================== //
  //                        //
  //   UTILS METHODS        //
  //                        //
  // ====================== //

  // ------------------------------------------------------ CREATE NODE UTILS
  const createVariableNode = (
    variableName: string,
    prevNodes: Node<entities.NodeConfig, string>[],
  ) => {
    return createNode(
      prevNodes,
      {},
      { [variableName]: null },
      variableName,
      CardType.VariableCard,
      CardDetail.Variable,
      { switched_on: true, configs: { min: 0, value: 0, max: 100, stepSize: 1 } },
    );
  };

  const createOutputNode = (
    outputName: string,
    prevNodes: Node<entities.NodeConfig, string>[],
  ) => {
    return createNode(
      prevNodes,
      { [outputName]: null },
      {},
      outputName,
      CardType.OutputCard,
      CardDetail.Output,
    );
  };

  // ------------------------------------------------------ VARIABLES COLLECTION
  const handleEventVariablesValues = (id: string, port: string, text: string) => {
    let values: unknown;
    let error = "";
    try {
      values = JSON.parse(text);
      if (!Array.isArray(values) || !JsonSchema.safeParse(values).success) error = "Enter a JSON list of finite values";
    } catch { error = "Enter a valid JSON list"; }
    setVariablesEditors(previous => ({ ...previous, [id]: { ...previous[id], drafts: { ...previous[id]?.drafts, [port]: text }, errors: { ...previous[id]?.errors, [port]: error } } }));
    if (error) return;
    const list = values as JsonValue[];
    setCanvas(previous => ({ ...previous, nodes: previous.nodes.map(node => node.id !== id ? node : { ...node, data: { ...node.data,
      values: { ...node.data.values, [port]: list }, output_schema: { ...node.data.output_schema, [port]: list.length ? inferShape(list) : node.data.output_schema?.[port] ?? ["json"] } } }) }));
  };
  const handleEventVariablesSelect = (id: string, port: string) => {
    setVariablesEditors(previous => ({ ...previous, [id]: { ...previous[id], active: port } }));
  };
  const handleEventVariablesFill = (id: string, port: string, value: number) => {
    const values = canvas.nodes.find(node => node.id === id)?.data.values?.[port] ?? [];
    handleEventVariablesValues(id, port, JSON.stringify(values.map(() => value)));
  };
  const handleEventVariablesLength = (id: string, port: string, length: number) => {
    if (!Number.isSafeInteger(length) || length < 0 || length > MAX_VARIABLE_ROWS) {
      setVariablesEditors(previous => ({ ...previous, [id]: { ...previous[id], errors: { ...previous[id]?.errors, [port]: `Length must be an integer from 0 to ${MAX_VARIABLE_ROWS}` } } }));
      return;
    }
    const values = canvas.nodes.find(node => node.id === id)?.data.values?.[port] ?? [];
    handleEventVariablesValues(id, port, JSON.stringify(Array.from({ length }, (_, index) => index < values.length ? values[index] : 0)));
  };
  const handleEventVariablesBounds = (id: string, port: string, bound: "min" | "max", value: number) => {
    if (!Number.isFinite(value)) return;
    setCanvas(previous => ({ ...previous, nodes: previous.nodes.map(node => node.id !== id ? node : { ...node, data: { ...node.data,
      configs: { ...node.data.configs, bounds: { ...node.data.configs?.bounds, [port]: { min: 0, max: 100, ...node.data.configs?.bounds?.[port], [bound]: value } } } } }) }));
  };
  const handleEventEditVariableValues = (port: string, text: string) => {
    setEditVariablesTexts(previous => ({ ...previous, [port]: text }));
    let parsed: unknown;
    let error = "";
    try {
      parsed = JSON.parse(text);
      if (!Array.isArray(parsed) || !JsonSchema.safeParse(parsed).success) error = "Enter a JSON list of finite values";
    } catch { error = "Enter a valid JSON list"; }
    setEditVariablesErrors(previous => ({ ...previous, [port]: error }));
    if (error) return;
    const values = parsed as JsonValue[];
    setEditCardDraft(previous => !previous ? previous : { ...previous, data: { ...previous.data,
      values: { ...previous.data.values, [port]: values }, output_schema: { ...previous.data.output_schema,
        [port]: values.length ? inferShape(values) : previous.data.output_schema?.[port] ?? ["json"] } } });
  };
  const handleEventEditVariableAdd = () => {
    if (!editCardDraft) return;
    const existing = new Set([...Object.keys(editCardDraft.data.values ?? {}), ...Object.keys(canvas.nodes.find(node => node.id === editCardDraft.id)?.data.values ?? {})]);
    let index = 1;
    while (existing.has(`variable_${index}`)) index += 1;
    const port = `variable_${index}`;
    setEditCardDraft(previous => !previous ? previous : { ...previous, data: { ...previous.data,
      values: { ...previous.data.values, [port]: [0, 0, 0] }, output_schema: { ...previous.data.output_schema, [port]: ["integer"] } } });
    setEditVariablesTexts(previous => ({ ...previous, [port]: "[0,0,0]" }));
  };
  const handleEventEditVariableRemove = (port: string) => {
    if (!editCardDraft || Object.keys(editCardDraft.data.values ?? {}).length <= 1) return;
    setEditVariablesTexts(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => key !== port)));
    setEditVariablesErrors(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => key !== port)));
    setEditCardDraft(previous => !previous ? previous : { ...previous, data: { ...previous.data,
      values: Object.fromEntries(Object.entries(previous.data.values ?? {}).filter(([key]) => key !== port)),
      output_schema: Object.fromEntries(Object.entries(previous.data.output_schema ?? {}).filter(([key]) => key !== port)),
      display_names: { ...previous.data.display_names, outputs: Object.fromEntries(Object.entries(previous.data.display_names?.outputs ?? {}).filter(([key]) => key !== port)) },
      configs: { ...previous.data.configs, bounds: Object.fromEntries(Object.entries(previous.data.configs?.bounds ?? {}).filter(([key]) => key !== port)) } } });
  };

  // ------------------------------------------------------ CARD SELECTION MODAL
  const getNewCardMenuCategories = () => {
    return [
      {
        icon: nodeIcons[CardDetail.Variable],
        categoryDisplayName: "Variable",
        menuItems: [
          {
            itemDisplayName: "New",
            itemID: "variable_new",
            addSideEffect: () => { handleAddCard(CardDetail.Variable); send({ type: "CLICK_AWAY" }); },
            removeSideEffect: () => {},
          },
        ],
      },
      {
        icon: nodeIcons[CardDetail.Variables], categoryDisplayName: "Variables",
        menuItems: [{ itemDisplayName: "New", itemID: "variables_new", addSideEffect: () => { handleAddCard(CardDetail.Variables); send({ type: "CLICK_AWAY" }); }, removeSideEffect: () => {} }],
      },
      {
        icon: nodeIcons[CardDetail.Output],
        categoryDisplayName: "Output",
        menuItems: [
          {
            itemDisplayName: "New",
            itemID: "output_new",
            addSideEffect: () => { handleAddCard(CardDetail.Output); send({ type: "CLICK_AWAY" }); },
            removeSideEffect: () => {},
          },
        ],
      },
      {
        icon: nodeIcons[CardDetail.Node],
        categoryDisplayName: "Node",
        menuItems: [
          {
            itemDisplayName: "Create node",
            itemID: "node_new",
            addSideEffect: () => { send({ type: "CLICK_AWAY" }); setGenerationError(""); setNodeGenerationOpen(true); },
            removeSideEffect: () => {},
          },
          {
            itemDisplayName: "Existing",
            itemID: "node_existing",
            addSideEffect: () => {
              handleEventOpenSearch();
            },
            removeSideEffect: () => {},
          },
        ],
      },
      {
        icon: <LuWrench />,
        categoryDisplayName: "Utilities",
        menuItems: [
          { itemDisplayName: "Quick utility", itemID: "utility_quick", addSideEffect: handleEventOpenQuickUtility, removeSideEffect: () => {} },
          { itemDisplayName: "Utility settings", itemID: "utility_settings", addSideEffect: handleEventOpenUtilitySettings, removeSideEffect: () => {} },
        ],
      },
    ];
  };

  const getPackageCardsMenuCategories = () => {
    return catalogue.filter(node => node.node_type === CardDetail.Package).map((packageNode) => {
      return {
        icon: nodeIcons[CardDetail.Package],
        categoryDisplayName: packageNode.name,
        menuItems: [
          {
            itemDisplayName: "Add Package",
            itemID: `add_package_${packageNode.name}`,
            addSideEffect: () => handleCreateCardModalSubmit(packageNode),
            removeSideEffect: () => {},
          },
        ],
      };
    });
  };

  // ------------------------------------------------------ GENERIC HELPERS
  const getSimulatioNResultsState = (): SimulationResultsState => {
    if (state.matches({ simulationResultsOpen: "calculateResult" })) {
      return "loading";
    } else if (state.matches({ simulationResultsOpen: "error" })) {
      return "error";
    } else if (
      state.matches("simulationResultsOpen") &&
      simulationResults.length === 0
    ) {
      return "empty";
    } else if (state.matches({ simulationResultsOpen: "showResults" })) {
      return "success";
    } else if (!state.matches("simulationResultsOpen")) {
      return "closed";
    } else {
      return "closed";
    }
  };

  useKeyboardShortcuts(
    [
      {
        shortcut: ["Control", ","],
        callback: () => setShortcutsOpen(true),
      },
      {
        shortcut: ["Control", "Shift", "V"],
        callback: () => handleAddCard(CardDetail.Variable),
      },
      {
        shortcut: ["Control", "Shift", "O"],
        callback: () => handleAddCard(CardDetail.Output),
      },
      {
        shortcut: ["Control", "Shift", "C"],
        callback: () => send({ type: "DOUBLE_CLICK_CANVAS" }),
      },
    ],
    [canvas.nodes],
  );

  // ==================//
  //                   //
  //   EVENT HANDLERS  //
  //                   //
  // ==================//

  // Open the right create card modal dictated by the card details passed.
  const handleAddCard = useCallback((node_type: CardDetail) => {
    if (node_type === CardDetail.Node) {
      send({ type: "CREATE_CARD", value: node_type });

      // Otherwise, create the card and add it to the canvas
    } else if (node_type === CardDetail.Variables) {
      setCanvas(previous => ({ ...previous, nodes: [...previous.nodes, createNode(previous.nodes as Node<entities.NodeConfig, string>[], {}, { variable_1: ["integer"] }, `Variables ${previous.nodes.length + 1}`, CardType.VariablesCard, CardDetail.Variables,
        { values: { variable_1: [0, 0, 0] }, switched_on: true })] }));
    } else if (node_type === CardDetail.Variable) {
      setCanvas((prevCanvas) => {
        return {
          ...prevCanvas,
          nodes: [
            ...prevCanvas.nodes,
            createVariableNode(
              `Variable ${prevCanvas.nodes.length + 1}`,
              prevCanvas.nodes as Node<entities.NodeConfig, string>[],
            ),
          ],
        };
      });
    } else if (node_type === CardDetail.Output) {
      setCanvas((prevCanvas) => {
        return {
          ...prevCanvas,
          nodes: [
            ...prevCanvas.nodes,
            createOutputNode(
              `Output ${prevCanvas.nodes.length + 1}`,
              prevCanvas.nodes as Node<entities.NodeConfig, string>[],
            ),
          ],
        };
      });
    }
  }, []);

  const handleEventOpenSearch = () => {
    setLibraryOpen(false);
    void handleEventRefreshCatalogue().catch(error => toastFactory(workflowError(error), MessageSeverity.ERROR));
    setSearchQuery("");
    send({ type: "CLICK_AWAY" });
    send({ type: "SELECT_FROM_REGISTRY" });
  };

  const handleEventCreateImportedNode = async (card: entities.NodeConfig) => {
    // File upload already created the definition. Read it again to preserve all backend metadata.
    const { result: definition, error: readError } = await fileStorage.READ<Record<string, unknown>>({
      folder: "node_registry", filename: `${card.id}.json`,
    });
    if (readError || !definition) {
      console.log("Imported node definition read failed", { nodeId: card.id });
      toastFactory("Upload a node file before creating the card", MessageSeverity.ERROR);
      return;
    }
    const updatedDefinition = { ...definition, name: card.name };
    const { error } = await fileStorage.UPDATE({
      resourceName: `${card.id}.json`, resourcePath: "node_registry", resourceContent: updatedDefinition,
    });
    if (error) {
      console.log("Imported node definition save failed", { nodeId: card.id });
      toastFactory("Could not save the node definition", MessageSeverity.ERROR);
      return;
    }
    handleCreateCardModalSubmit(NodeConfigSchema.parse(updatedDefinition));
  };

  // Handle the submit event of creating cards with I/O such as models and canvas
  const handleCreateCardModalSubmit = async (
    card: entities.NodeConfig | ReactFlowNode,
  ) => {
    send({ type: "CLICK_AWAY" });
    let currentCard = "data" in card ? card.data : card;
    const canvasId = currentCanvasId.current;
    try {
      if (currentCard.node_type === CardDetail.Package && !currentCard.package_id) {
        const { result, error } = await fileStorage.READ<entities.NodeConfig>({ folder: "Package", filename: `${currentCard.name}.json` });
        if (error || !result || Array.isArray(result)) throw new Error("Could not read the latest package definition");
        currentCard = NodeConfigSchema.parse(result);
      } else {
        currentCard = NodeConfigSchema.parse(await workflowApi.inspectNode(currentCard.definition_id ?? currentCard.id));
        send({ type: "CATALOGUE_NODE_UPDATED", value: currentCard, folder: "node_registry" });
      }
      if (currentCanvasId.current !== canvasId) return;
    } catch (error) { toastFactory(`Could not inspect node source. ${workflowError(error)}`, MessageSeverity.ERROR); return; }

    setCanvas((prevCanvas) => {
      // The retained executor keys tasks by name. Each instance needs its own name.
      let instanceNumber = 1;
      let instanceName = `${currentCard.name} ${instanceNumber}`;
      const reservedNames = new Set([...prevCanvas.nodes.map(node => node.data.name), ...catalogue.map(node => node.name)]);
      while (reservedNames.has(instanceName)) instanceName = `${currentCard.name} ${++instanceNumber}`;
      return {
        ...prevCanvas,
        nodes: [
          ...prevCanvas.nodes,
          createNode(
            prevCanvas.nodes as Node<entities.NodeConfig, string>[],
            currentCard.input_schema ?? {},
            currentCard.output_schema ?? {},
            instanceName,
            CardType.SystemCard,
            currentCard.node_type as CardDetail,
            structuredClone({ ...currentCard, name: instanceName, definition_id: currentCard.definition_id ?? currentCard.id, id: crypto.randomUUID() }),
          ),
        ],
      };
    });
  };

  // Display edits belong to the canvas instance, including legacy instances.
  const handleEditCardSubmit = async (card: ReactFlowNode) => {
    if (card.data.node_type === CardDetail.Variables && Object.values(editVariablesErrors).some(Boolean)) return;
    if (canvas.nodes.some(node => node.id !== card.id && node.data.name === card.data.name)) {
      toastFactory("That node name is already in use. Choose a unique name.", MessageSeverity.ERROR);
      return;
    }
    send({ type: "CLICK_AWAY" });

    setCanvas((prevCanvas) => {
      return {
        ...prevCanvas,
        nodes: prevCanvas.nodes.map((node) => {
          if (node.id !== card.id) {
            return node;
          }
          return {
            ...node,
            data: {
              ...node.data,
              ...card.data,
              config: (card.data as any).config ?? {},
            },
          };
        }),
        edges: card.data.node_type === CardDetail.Variables
          ? prevCanvas.edges.filter(edge => edge.source !== card.id || Object.prototype.hasOwnProperty.call(card.data.output_schema ?? {}, edge.sourceHandle ?? ""))
          : card.data.dataset_columns && card.data.dataset_output_columns
            ? prevCanvas.edges.filter(edge => edge.source !== card.id || edge.sourceHandle === card.data.dataset_matrix_port || card.data.dataset_output_columns!.includes(edge.sourceHandle ?? "")) : prevCanvas.edges,
      };
    });

    if (card.data.node_type === CardDetail.Variables) setVariablesEditors(previous => ({ ...previous, [card.id]: { active: previous[card.id]?.active, errors: {} } }));

    toastFactory("Card updated successfully", MessageSeverity.SUCCESS);
  };

  const handleDeleteCardSubmit = async (card: ReactFlowNode) => {
    send({ type: "CLICK_AWAY" });

    // Removing an independent instance keeps its reusable definition in the catalogue.
    if (card.data.definition_id || [CardDetail.Variable, CardDetail.Variables, CardDetail.Output].includes(card.data.node_type)) {
      setCanvas(previous => ({
        ...previous,
        nodes: previous.nodes.filter(node => node.id !== card.id),
        edges: previous.edges.filter(edge => edge.source !== card.id && edge.target !== card.id),
      }));
      return;
    }
    // Delete the node from the database
    deleteNodeFromRegistry(card.data)
      .then(() => {
        // Delete the node from the canvas
        setCanvas((prevCanvas) => {
          return {
            ...prevCanvas,
            nodes: prevCanvas.nodes.filter((node) => node.id !== card.id),
          };
        });

        // Delete the edges connected to the node
        setCanvas((prevCanvas) => {
          return {
            ...prevCanvas,
            edges: prevCanvas.edges.filter(
              (edge) => edge.source !== card.id && edge.target !== card.id,
            ),
          };
        });
      })
      .catch((e) => {
        console.log(e);
      });
  };

  // Handle the creation of a new canvas
  const legacyPackageOutputs = !!packageSource && !packageSource.workflow.nodes.some(node => node.kind === "output");
  const handleEventOpenPackage = () => {
    const outputCards = canvas.nodes.filter(node => node.data.node_type === CardDetail.Output);
    const selectedOutputs = packageSource?.outputNodeIds ?? [];
    const outputCandidates = legacyPackageOutputs && !outputCards.length ? canvas.nodes : outputCards;
    setPackageDraft({ name: packageId ? canvas.name : `${canvas.name} Package`, description: packageSource?.description ?? "",
      inputNodeIds: (packageSource?.inputNodeIds ?? []).filter(id => canvas.nodes.some(node => node.id === id)),
      outputNodeIds: selectedOutputs.filter(id => outputCandidates.some(node => node.id === id)) });
    setPackageError("");
    send({ type: "CREATE_SYSTEM" });
  };

  const handleCreatePackage = async () => {
    if (packageBusy) return;
    setPackageBusy(true);
    setPackageError("");
    const canvasId = canvas.workflow_id;
    try {
      const draft = { ...packageDraft, workflow: currentWorkflow() };
      if (packageId) {
        const source = await workflowApi.updatePackage(packageId, draft);
        setPackageSource(source);
        setCanvas(previous => previous.workflow_id === canvasId ? { ...previous, name: source.name } : previous);
      } else {
        const publication = await workflowApi.publishPackage(draft);
        const collapsed = ReactFlowCanvasSchema.parse(publication.canvas);
        setCanvas(previous => previous.workflow_id === canvasId ? collapsed : previous);
      }
      send({ type: "CLICK_AWAY" });
      await handleEventRefreshCatalogue(canvasId).catch(error => toastFactory(workflowError(error), MessageSeverity.ERROR));
      toastFactory(packageId ? "Package saved" : "Package created", MessageSeverity.SUCCESS);
    } catch (error) { setPackageError(workflowError(error)); }
    finally { setPackageBusy(false); }
  };

  // Setup side effects for connecting nodes
  const handleNodeConnection = useCallback(
    (params: Edge | Connection, nodes: Node<entities.NodeConfig, string>[]) => {
      // Get the source and target nodes
      const sourceNode = nodes.find((node) => node.id === params.source);
      const targetNode = nodes.find((node) => node.id === params.target);

      // If the source and target nodes are not found, then return
      if (!sourceNode || !targetNode) return;

      // If the the target node is an output
      if (targetNode.data.node_type === CardDetail.Output) {
        params.targetHandle = `${params.sourceHandle}`;
        // Use the outputParams name of the source node

        setCanvas((prevCanvas) => {
          return {
            ...prevCanvas,
            nodes: prevCanvas.nodes.map((node) => {
              if (node.id === targetNode.id) {
                const port = params.sourceHandle ?? node.data.name;
                const outputName = sourceNode.data.display_names?.outputs?.[port] || sourceNode.data.package_labels?.outputs?.[port]
                  || (port.startsWith("port-") ? sourceNode.data.name : port);
                return {
                  ...node,
                  data: {
                    ...node.data,
                    name: outputName,
                    input_schema: {
                      [port]: null,
                    },
                  },
                };
              }
              return node;
            }),
          };
        });
      }

      // Add the edge to the canvas
      setCanvas((prevCanvas) => {
        return {
          ...prevCanvas,
          nodes: prevCanvas.nodes.map(node => node.id === sourceNode.id && node.data.node_type === CardDetail.Variables && params.sourceHandle && params.targetHandle && targetNode.data.node_type !== CardDetail.Output
            ? { ...node, data: { ...node.data, display_names: { ...node.data.display_names, outputs: { ...node.data.display_names?.outputs,
              [params.sourceHandle]: targetNode.data.display_names?.inputs?.[params.targetHandle] || params.targetHandle } } } } : node),
          edges: addEdge(
            {
              ...params,
              type: "smoothstep",
              animated: true,
              style: { stroke: "black", strokeWidth: 3 },
            },
            prevCanvas.edges,
          ),
        } as ReactFlowCanvas;
      });
    },
    [setCanvas],
  );

  // ====================== //
  //                        //
  //   UI COMPONENTS        //
  //                        //
  // ====================== //

  return <div className="workflow-shell">
    <Sidebar libraryOpen={libraryOpen} disabled={state.matches("selectCanvasPage")}
      onEventToggleLibrary={() => {
        send({ type: "CLICK_AWAY" });
        if (!libraryOpen) void handleEventRefreshCatalogue().catch(error => toastFactory(workflowError(error), MessageSeverity.ERROR));
        setLibraryOpen(!libraryOpen);
      }}
      onEventSearch={handleEventOpenSearch} onEventShortcuts={() => setShortcutsOpen(true)} />
    <LeftDrawer open={libraryOpen} columns={namespaceColumns} utilitiesFile={configuredUtilitiesFile}
      onEventOpenFolder={setNamespacePath}
      onEventCloseFolder={index => {
        if (index === 0) setLibraryOpen(false);
        else setNamespacePath(namespaceColumns[index - 1].path);
      }}
      onEventSelectNode={node => { setLibraryOpen(false); handleCreateCardModalSubmit(node); }}
      onEventClose={() => setLibraryOpen(false)} />
    <main className="workflow-main">
    {state.matches("selectCanvasPage") ? (
    <SelectCanvasPage
      startCreating={startCreatingCanvas}
      onCanvasSelected={(canvasSelected) => {
        setCanvas(canvasSelected);
        send({ type: "SELECT_CANVAS" });
      }}
    />
  ) : (
    <div className="w-full h-full relative overflow-hidden">
      {/* Main React Flow Canvas Configuration */}
      <NodeCardEvents.Provider value={{ sourceStatus, tableColumnThreshold, connectedOutputs: Object.fromEntries(canvas.nodes.map(node => [node.id, canvas.edges.filter(edge => edge.source === node.id).map(edge => edge.sourceHandle ?? "")])),
        onEventOpen: (id, data) => {
          if (data.node_type === CardDetail.Package) {
            handleEventOpenPackageCanvas(id, data);
            return;
          }
          window.open(`/dsd/source/${encodeURIComponent(data.definition_id ?? data.id)}?limit=${previewCount}`, "_blank", "noopener,noreferrer");
        },
        onEventOpenRun: handleEventOpenNode, onEventDocumentation: data => setDocumentation({ name: data.name, id: data.definition_id ?? data.id }), onEventToggle: handleEventToggleNode }}>
      <VariablesCardEvents.Provider value={{ previewCount, editors: variablesEditors, onEventSelect: handleEventVariablesSelect,
        onEventFill: handleEventVariablesFill, onEventLengthChange: handleEventVariablesLength, onEventBoundsChange: handleEventVariablesBounds,
        }}>
      <ReactFlow
        key={canvas.workflow_id}
        nodes={canvas.nodes as Node<entities.NodeConfig, string>[]}
        edges={namedCanvasEdges}
        onNodesChange={onNodesChange}
        onPaneClick={(event: any) => {
          if (event.detail === 2) {
            send({ type: "DOUBLE_CLICK_CANVAS" });
          } else {
            send({ type: "CLICK_AWAY" });
          }
        }}
        onNodeDoubleClick={(_: any, node: any) => {
          if (node.data.node_type === CardDetail.Package) {
            handleEventOpenPackageCanvas(node.id, node.data);
          } else {
            send({ type: "DOUBLE_CLICK_CARD", value: node });
          }
        }}
        onEdgesChange={onEdgesChange}
        onConnect={(eds) =>
          handleNodeConnection(
            eds,
            canvas.nodes as Node<entities.NodeConfig, string>[],
          )
        }
        // style={{ background: primaryColorLight }}
        // connectionLineStyle={{ stroke: primaryColor }}
        defaultViewport={{ x: 0, y: 0, zoom: 0.7 }}
        deleteKeyCode={"Backspace"}
        nodeTypes={reactFlowCardTypes}
        zoomOnDoubleClick={false}
        fitView
        proOptions={{ hideAttribution: true }}
      >
        <Background />
        <Controls />
      </ReactFlow>
      </VariablesCardEvents.Provider>
      </NodeCardEvents.Provider>
      {/* ----------------------------- DEFAULT EMPTY CANVAS -------------------------*/}
      {/* When there is no card and no canvas is opened, show the empty state. */}
      {canvas.nodes?.length === 0 && <DSDEmptyState />}
      <Dialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} aria-label="Keyboard shortcuts" maxWidth="md">
        <DSDEmptyState popup />
      </Dialog>
      <Dialog open={!!documentation} onClose={() => setDocumentation(undefined)} aria-labelledby="node-documentation-title" maxWidth="sm" fullWidth>
        <DialogTitle id="node-documentation-title">{documentation?.name}</DialogTitle>
        <DialogContent><pre className="whitespace-pre-wrap text-sm leading-6">{docText}</pre></DialogContent>
      </Dialog>
      {/* ----------------------------- MAIN MODALS -------------------------*/}
      <QuickUtilityModal open={quickOpen} file={utilitySettings?.file} code={quickCode} busy={quickBusy} error={quickError}
        onEventCode={setQuickCode} onEventSave={handleEventSaveQuickUtility} onEventReload={handleEventLoadUtilitySource}
        onEventClose={() => { if (!quickBusy) setQuickOpen(false); }} />
      <UtilitySettingsModal open={utilitySettingsOpen} settings={utilitySettings} file={utilityFile}
        filePreview={utilityFilePreview} migration={utilityMigration} migrationNames={utilityMigrationNames}
        migrationReviewed={utilityMigrationReviewed} busy={utilitySettingsBusy} error={utilitySettingsError}
        onEventFile={file => { setUtilityFile(file); setUtilityFilePreview(undefined); }}
        onEventPreviewFile={() => handleEventUtilityFile(false)} onEventApplyFile={() => handleEventUtilityFile(true)}
        onEventMigrationName={(id, name) => { setUtilityMigrationNames(previous => ({ ...previous, [id]: name })); setUtilityMigrationReviewed(false); }}
        onEventPreviewMigration={() => handleEventUtilityMigration(false)} onEventMigrate={() => handleEventUtilityMigration(true)}
        onEventClose={() => { if (!utilitySettingsBusy) setUtilitySettingsOpen(false); }} />
      <GenerateNodeModal dataset={datasetProposal?.node} open={nodeGenerationOpen} draft={nodeDraft} request={nodeRequest} busy={generationBusy} error={generationError}
        onEventReset={async () => { if (nodeRequest?.status === "review") { try { await workflowApi.rejectNode(nodeRequest.id); } catch (error) { setGenerationError(workflowError(error)); return; } } setDatasetProposal(undefined); setNodeDraft(nodeRequest?.draft ?? nodeDraft); setNodeRequest(undefined); setGenerationError(""); localStorage.removeItem("modelos/node-request"); }} onEventDraftChange={setNodeDraft} onEventGenerate={handleEventGenerateNode} onEventApprove={handleEventApproveNode}
        onEventUpload={handleEventUploadNode} onEventClose={() => { if (!generationBusy) setNodeGenerationOpen(false); }} />
      {/* // The edit card modal is set to open when you doubleClick the card. */}
      <EditCardModal
        tableColumnThreshold={tableColumnThreshold} onEventDatasetColumnToggle={handleEventDatasetColumnToggle}
        cardSelectedToBeEdited={
          editCardDraft ?? state.context.cardSelectedToBeEdited as ReactFlowNode
        }
        onEditButtonClicked={handleEditCardSubmit}
        onDeleteButtonClicked={handleDeleteCardSubmit}
        onEventDraftChange={setEditCardDraft}
        variableTexts={editVariablesTexts}
        variableErrors={editVariablesErrors}
        onEventVariableValues={handleEventEditVariableValues}
        onEventVariableAdd={handleEventEditVariableAdd}
        onEventVariableRemove={handleEventEditVariableRemove}
        open={state.matches("editCardModalOpen")}
        onClose={() => {
          send({ type: "CLICK_AWAY" });
        }}
      />
      {/* The edit canvas modal is set to open when you click the Edit Canvas button. */}
      <EditCanvasModal
        onSubmit={async (newCanvas) => {
          await handleEventSaveCanvasDetails(newCanvas);
        }}
        onDeleteButtonClicked={async (canvasToDelete) => {
          if (canvasToDelete.name === canvas.name) {
            setCanvas(defaultCanvas);
          }
          await fileStorage.DELETE({
            folder: "Canvas",
            filename: `${canvas.name}.json`,
          });
          send({ type: "CLICK_AWAY" });
          toastFactory("Canvas Deleted Successfully!", MessageSeverity.SUCCESS);
        }}
        currentCanvas={canvas}
        open={state.matches("editCanvasModalOpen")}
        onClose={() => {
          send({ type: "CLICK_AWAY" });
        }}
      />
      {/* Copied DSD menus share the catalogue and insertion action. */}
      <SelectCardModal open={state.matches("selectCardModalOpen")} activeMenu={activeMenu}
        onEventMenuChange={setActiveMenu} onEventClose={() => send({ type: "CLICK_AWAY" })}
        cardCategories={getNewCardMenuCategories().map(category => ({
          icon: category.icon, name: category.categoryDisplayName,
          ...(["Variable", "Variables", "Output"].includes(category.categoryDisplayName) ? { onEventSelect: category.menuItems[0].addSideEffect } : {}),
          menuItems: [
            ...category.menuItems.map(item => ({ name: item.itemDisplayName, onEventSelect: item.addSideEffect })),
          ],
        }))} />
      <SearchNodesModal open={state.matches("selectCardFromDb")} nodes={catalogue} utilitiesFile={configuredUtilitiesFile}
        query={searchQuery}
        onEventQueryChange={setSearchQuery}
        onEventAdd={handleCreateCardModalSubmit}
        onEventClose={() => send({ type: "CLICK_AWAY" })} />
      <SelectCardModal open={state.matches("selectPackageModalOpen")} title="Add package" activeMenu={activeMenu}
        onEventMenuChange={setActiveMenu} onEventClose={() => send({ type: "CLICK_AWAY" })}
        cardCategories={getPackageCardsMenuCategories().map(category => ({
          icon: category.icon, name: category.categoryDisplayName,
          menuItems: category.menuItems.map(item => ({ name: item.itemDisplayName, onEventSelect: item.addSideEffect })),
        }))} />
      {/* // The Create card modal is set open when you click on the select card modal option's + icon */}
      <CreateCardModal
        currentCanvas={canvas}
        updateCanvas={setCanvas}
        onSubmit={handleEventCreateImportedNode}
        open={state.matches("createCardModalOpen")}
        node_type={state.context.node_typeToBeCreated as CardDetail}
        onClose={() => {
          send({ type: "CLICK_AWAY" });
        }}
      />
      {/* The Create System Modal is set open when you click on the package button */}
      {deploymentDraft && <CreateDeploymentModal open canvas={canvas} draft={deploymentDraft}
        workPools={[...new Set([...deploymentPools, deploymentDraft.workPool])]} workPoolsError={deploymentPoolsError}
        previousDeployments={previousDeployments} replacementId={replacementId} onEventReplacement={handleEventDeploymentSelection}
        busy={deploymentBusy} error={deploymentError} onEventChange={setDeploymentDraft}
        onEventClose={() => { if (!deploymentBusy) setDeploymentDraft(undefined); }}
        onEventSubmit={() => void handleEventDeployCanvas()} />}
      <CreatePackageModal
        onSubmit={handleCreatePackage}
        currentCanvas={canvas}
        draft={packageDraft}
        onEventDraftChange={setPackageDraft}
        editing={!!packageId}
        legacyOutputs={legacyPackageOutputs}
        busy={packageBusy}
        error={packageError}
        open={state.matches("createSystemModalOpen")}
        onClose={() => {
          send({ type: "CLICK_AWAY" });
        }}
      />
      {/* ----------------------------- SIMULATION PANE TO THE RIGHT -------------------------*/}
      {/* // Simulation Results are displayed when you click simulate button and toggled from the dropdown */}
      <SimulationResults
        tableColumnThreshold={tableColumnThreshold} onEventTableColumnThreshold={handleEventTableColumnThreshold}
        schemaSyncing={schemaSyncing} onEventSyncSchemas={handleEventSyncSchemas}
        logRowCount={logRowCount} onEventLogRowCount={handleEventLogRowCount}
        previewCount={previewCount} onEventPreviewCount={handleEventPreviewCount}
        prefectFlowRunId={activeRun && activeRun.workflow_id === canvas.workflow_id ? activeRun.prefect_flow_run_id : undefined}
        simulationResults={simulationResults}
        simulationState={activeRun && ["pending", "running"].includes(activeRun.status) ? "loading" : activeRun?.status === "paused" ? "paused" : activeRun?.status === "failed" ? "error" : activeRun?.status === "completed" ? simulationResults.length ? "success" : "empty" : getSimulatioNResultsState()}
        open={state.matches("simulationResultsOpen")}
        currentCanvas={canvas}
        canvasTitleDraft={canvasTitleDraft}
        canvasTitleSaving={canvasTitleSaving}
        onEventTitleEdit={() => setCanvasTitleDraft(canvas.name)}
        onEventTitleChange={setCanvasTitleDraft}
        onEventTitleCancel={() => setCanvasTitleDraft(undefined)}
        onEventTitleSave={handleEventSaveCanvasTitle}
        simulationBusy={runBusy}
        onClose={() => send({ type: "CLOSE_SIMULATION_SESSION" })}
        onCloseButtonClicked={handleEventStopRun}
        workflowCompiling={workflowCompiling}
      />
      {/* ----------------------------- BUTTON AT THE TOP LEFT OF NAVBAR -------------------------*/}
      {/* // Container for the first custom button at the top with an absolute positioning. */}
      <div className="absolute top-[25px] left-[30px]">
        <OptionSelectorButton
          primary={false}
          wide={!!packageId}
          options={[
            {
              name: packageId ? "Save package" : "Package",
              sideEffect: handleEventOpenPackage,
              icon: packageId ? <LuSave size={16} /> : nodeIcons[CardDetail.Package],
            },
          ]}
        />
      </div>
      {/* Container for the second custom button at the top with an absolute positioning. */}
      <div className="absolute top-[25px] left-[210px]">
        <OptionSelectorButton
          primary={false}
          options={[
            { name: "Simulate", sideEffect: handleEventSimulate, icon: <FaRegCirclePlay /> },
          ]}
        />
      </div>
      {/* Container for the second custom button at the top with an absolute positioning. */}
      <div className="absolute top-[25px] left-[390px]">
        <OptionSelectorButton
          primary={true}
          blue={previousDeployments.length > 0}
          options={[
            {
              name: previousDeployments.length ? "Re-deploy" : "Deploy",
              sideEffect: () => {
                setDeploymentError("");
                setDeploymentPoolsError("");
                setDeploymentPools([defaultWorkPool]);
                handleEventDeploymentSelection(previousDeployments[0]?.id ?? "");
                void workflowApi.deploymentWorkPools().then(setDeploymentPools)
                  .catch(error => setDeploymentPoolsError(workflowError(error)));
              },
              icon: <PiCloudArrowDownThin size={25} className="ml-4" />,
            },
          ]}
        />
      </div>
      {/* ----------------------------- SPEEDIAL AT THE BOTTOM RIGHT -------------------------*/}
      {!state.matches("simulationResultsOpen") && (
        <div className="absolute bottom-[15px] right-[30px]">
          <MUISpeedDial
            actions={[
              {
                name: "Change Canvas",
                sideEffect: () => {
                  setStartCreatingCanvas(false);
                  send({ type: "CHANGE_CANVAS" });
                },
                icon: <FaSignOutAlt />,
              },
              ...(!packageRouteName ? [{
                name: "New Canvas",
                icon: <LuPlus />,
                sideEffect: () => {
                  setStartCreatingCanvas(true);
                  send({ type: "CHANGE_CANVAS" });
                },
              }] : []),
              {
                name: "Fork Canvas",
                sideEffect: () => {
                  send({ type: "FORK_CANVAS", value: canvas });
                  window.open(
                    `/dsd/canvas/${canvas.name}-forked`,
                  );
                },
                icon: <RiNodeTree />,
              },
              {
                name: "Edit Canvas",
                sideEffect: () => send({ type: "EDIT_CANVAS" }),
                icon: <FaEdit />,
              },
              {
                name: "Clear Canvas",
                sideEffect: () => {
                  localStorage.removeItem(designerStateKey);
                  window.location.reload();
                },
                icon: <IoTrashBinSharp />,
              },
            ]}
          />
        </div>
      )}
    </div>
  )}
    </main>
  </div>;
}
