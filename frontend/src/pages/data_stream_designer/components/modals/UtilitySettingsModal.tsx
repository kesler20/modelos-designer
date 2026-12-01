import type { UtilityFilePreview, UtilityMigrationPreview, UtilitySettings } from '../../../../models/WorkflowInterface'
import { DsdMenuFrame } from './DsdMenuPrimitives'

export default function UtilitySettingsModal(props: {
  open: boolean
  settings?: UtilitySettings
  file: string
  filePreview?: UtilityFilePreview
  migration?: UtilityMigrationPreview
  migrationNames: Record<string, string>
  migrationReviewed: boolean
  busy: boolean
  error: string
  onEventFile: (file: string) => void
  onEventPreviewFile: () => void
  onEventApplyFile: () => void
  onEventMigrationName: (id: string, name: string) => void
  onEventPreviewMigration: () => void
  onEventMigrate: () => void
  onEventClose: () => void
}) {
  return <DsdMenuFrame width={600} open={props.open} title="Utility settings" onEventClose={props.onEventClose}>
    <div className="p-3 flex flex-col gap-4">
      <h2>Utility settings</h2>
      <label>Utilities file<input value={props.file} onChange={event => props.onEventFile(event.target.value)} disabled={props.busy} /></label>
      <p className="text-sm">Keep helpers in this file or import packages installed in the modelOS Python environment.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="dsd-submit" disabled={props.busy || !props.file.trim()} onClick={props.onEventPreviewFile}>Preview file</button>
        <button type="button" className="dsd-submit" disabled={props.busy || !props.filePreview} onClick={props.onEventApplyFile}>Use this file</button>
      </div>
      {props.filePreview && <p role="status">{props.filePreview.unavailable.length
        ? 'Utilities that would become unavailable: ' + props.filePreview.unavailable.join(', ')
        : 'All current utilities remain available.'}</p>}
      {Object.entries(props.filePreview?.errors ?? props.settings?.errors ?? {}).map(([method, error]) =>
        <p key={method} role="alert" className="text-red-600 text-sm">{method}: {error}</p>)}
      {props.migration && <section className="flex flex-col gap-2">
        <h2>Migrate quick transformations</h2>
        {props.migration.candidates.length ? <>
          <p>Choose a unique method name for each node to migrate. Clear a name to skip it.</p>
          {props.migration.candidates.map(node => <label key={node.id}>{node.name}
            <input value={props.migrationNames[node.id] ?? ''} onChange={event => props.onEventMigrationName(node.id, event.target.value)} disabled={props.busy} />
          </label>)}
          {props.migration.issue && <p role="alert" className="text-red-600 text-sm">{props.migration.issue}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="dsd-submit" disabled={props.busy || !Object.values(props.migrationNames).some(name => name.trim())} onClick={props.onEventPreviewMigration}>Preview migration</button>
            <button type="button" className="dsd-submit" disabled={props.busy || !props.migrationReviewed || !!props.migration.issue} onClick={props.onEventMigrate}>Migrate reviewed nodes</button>
          </div>
        </> : <p>No standalone quick transformations to migrate.</p>}
      </section>}
      {props.error && <p role="alert" className="text-red-600 text-sm whitespace-pre-wrap">{props.error}</p>}
    </div>
  </DsdMenuFrame>
}
