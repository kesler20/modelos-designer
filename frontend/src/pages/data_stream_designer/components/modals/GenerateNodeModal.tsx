import type * as React from 'react'
import { DsdMenuFrame } from './DsdMenuPrimitives'
import type { GenerationRequest, NodeDraft } from '../../../../../../shared/dsl'

// ============================================================ //
//                                                              //
//   GENERATE NODE MODAL                                        //
//                                                              //
//   Prompt and proposal review inside the accepted DSD frame.   //
//   Drafts and generation actions are owned by the workflow page. //
//                                                              //
// ============================================================ //

export default function GenerateNodeModal(props: {
  dataset?: import("@modelOS/entities").NodeConfig
  open: boolean
  draft: NodeDraft
  request?: GenerationRequest
  busy: boolean
  error: string
  onEventUpload: (file: File) => void
  onEventDraftChange: (draft: NodeDraft) => void
  onEventGenerate: () => void
  onEventReset: () => void
  onEventApprove: () => void
  onEventClose: () => void
}) {
  const proposal = props.request?.proposal
  const submit = (event: React.FormEvent) => { event.preventDefault(); props.onEventGenerate() }
  return <DsdMenuFrame open={props.open} title="Create node" onEventClose={props.onEventClose}>
    <form onSubmit={submit} className="p-3 flex flex-col gap-3">
      {!props.request && !props.dataset && <>
        <label>Name<input required disabled={props.busy} className="dsd-search-input" value={props.draft.name} onChange={event => props.onEventDraftChange({ ...props.draft, name: event.target.value })} /></label>
        <label>Category<select disabled={props.busy} className="dsd-search-input" value={props.draft.category} onChange={event => props.onEventDraftChange({ ...props.draft, category: event.target.value as NodeDraft['category'] })}>
          <option value="connector">Connector</option><option value="dataset">Data set</option><option value="transformation">Transformation node</option>
        </select></label>
        <label>Source file<input type="file" accept=".py,.csv,.tsv,.xlsx,.xls,.parquet,.feather" aria-label="Upload node file" disabled={props.busy} className="dsd-search-input" onChange={event => { const file = event.target.files?.[0]; if (file) props.onEventUpload(file); event.target.value = ''; }} /></label>
        <label>Prompt<textarea required disabled={props.busy} className="dsd-search-input" style={{ minHeight: 120 }} value={props.draft.prompt} onChange={event => props.onEventDraftChange({ ...props.draft, prompt: event.target.value })} /></label>
        <button type="submit" className="dsd-submit" disabled={props.busy}>Generate node</button>
      </>}
      {props.dataset && <>
        <p>{props.dataset.name}</p>
        <pre className="text-xs overflow-auto max-h-48">{JSON.stringify(props.dataset.output_schema, null, 2)}</pre>
        <button type="button" className="dsd-submit" disabled={props.busy} onClick={props.onEventReset}>Choose another file</button>
        <button type="button" className="dsd-submit" disabled={props.busy} onClick={props.onEventApprove}>Approve node</button>
      </>}
      {props.request && <p role="status">{props.request.status === 'review' ? 'Review the interface and source before approving.' : props.request.status === 'queued' ? 'Queued for your coding agent. Open this project in your agent and ask it to process the modelOS request.' : `Generation ${props.request.status}`}</p>}
      {props.request && ['ready', 'failed', 'review'].includes(props.request.status) && <button type="button" className="dsd-submit" disabled={props.busy} onClick={props.onEventReset}>{props.request.status === 'review' ? 'Revise prompt' : props.request.status === 'failed' ? 'Try again' : 'Create another node'}</button>}
      {proposal && 'definition' in proposal && <>
        <p>{proposal.definition.name}</p>
        <pre className="text-xs overflow-auto max-h-48" style={{ color: '#1D2644' }}>{JSON.stringify({ inputs: proposal.definition.inputs, config: proposal.definition.config, defaults: proposal.definition.defaults, outputs: proposal.definition.outputs }, null, 2)}</pre>
        {proposal.files.map(file => <details key={file.path}><summary>Python source</summary><pre className="text-xs overflow-auto max-h-64" style={{ color: '#1D2644' }}>{file.content}</pre></details>)}
        {props.request?.status === 'review' && <button type="button" className="dsd-submit" disabled={props.busy} onClick={props.onEventApprove}>Approve node</button>}
      </>}
      {(props.error || props.request?.error) && <p role="alert" className="text-red-600 whitespace-pre-wrap">{props.error || props.request?.error}</p>}
    </form>
  </DsdMenuFrame>
}
