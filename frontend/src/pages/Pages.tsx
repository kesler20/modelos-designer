import { Routes, Route, Navigate } from "react-router-dom";
import DataStreamDesignerPage from "./data_stream_designer/DataStreamDesignerPage";
import NodeSourcePage from "./data_stream_designer/NodeSourcePage";
import SqlSchemaDesignerPage from "./sql_schema/SqlSchemaDesignerPage";
import AutomationEnginePage from "./automation_engine/AutomationEnginePage";
import AppListPage from "./app_builder/AppListPage";
import AppGalleryPage from "./app_builder/AppGalleryPage";
import AppEditorPage from "./app_builder/AppEditorPage";
import PlotBuilderPage from "./app_builder/PlotBuilderPage";
// ============================================================ //
//                                                              //
//   PAGES
//                                                              //
//   Routes workflow URLs to the fullscreen workflow container.
//   Other URLs redirect to the root workflow page.
//                                                              //
// ============================================================ //

export type ValidPageNamesType = "Workflow Designer";
export default function Pages() {
  return <Routes>
    <Route path="/" element={<AppGalleryPage />} />
    <Route path="/gallery/preview" element={<Navigate to="/" replace />} />
    <Route path="/apps" element={<AppListPage />} />
    <Route path="/app/:appId" element={<AppEditorPage key="viewer" />} />
    <Route path="/apps/:appId" element={<AppEditorPage key="editor" editing />} />
    <Route path="/apps/:appId/plots/:plotId" element={<PlotBuilderPage />} />
    <Route path="/schema/*" element={<SqlSchemaDesignerPage />} />
    <Route path="/deployments/:deploymentId" element={<AutomationEnginePage />} />
    <Route path="/dsd" element={<DataStreamDesignerPage />} />
    <Route path="/dsd/source/:nodeId" element={<NodeSourcePage />} />
    <Route path="/dsd/package/:packageId" element={<DataStreamDesignerPage />} />
    <Route path="/dsd/:packageName" element={<DataStreamDesignerPage />} />
    <Route path="/dsd/canvas/:forkedCanvasName" element={<DataStreamDesignerPage />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>;
}
