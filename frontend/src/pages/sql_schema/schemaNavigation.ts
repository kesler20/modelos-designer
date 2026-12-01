const lastViewKey = "modelos/schema-view";

export const schemaCanvasPath = "/schema";
export const schemaPickerPath = "/schema/select";

export function rememberSchemaView(pickerOpen: boolean) {
  localStorage.setItem(lastViewKey, pickerOpen ? schemaPickerPath : schemaCanvasPath);
}

export function lastSchemaView() {
  return localStorage.getItem(lastViewKey) === schemaPickerPath ? schemaPickerPath : schemaCanvasPath;
}
