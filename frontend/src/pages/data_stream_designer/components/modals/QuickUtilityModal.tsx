import { DsdMenuFrame } from './DsdMenuPrimitives'

export default function QuickUtilityModal(props: {
  open: boolean
  file?: string
  code: string
  busy: boolean
  error: string
  onEventCode: (value: string) => void
  onEventSave: () => void
  onEventReload: () => void
  onEventClose: () => void
}) {
  return <DsdMenuFrame width={600} open={props.open} title="Quick utility" onEventClose={props.onEventClose}>
    <form className="p-3 flex flex-col gap-3" onSubmit={event => { event.preventDefault(); props.onEventSave() }}>
      <h2>Quick utility</h2>
      <p className="text-xs break-words">Write a typed method for ModelOSUtilities with a NumPy docstring. Its signature defines the node ports.{props.file && <><br />{props.file}</>}</p>
      <label>Python code<textarea required aria-label="Python code" wrap="off" spellCheck={false} className="dsd-search-input font-mono min-h-60" disabled={props.busy} value={props.code} onChange={event => props.onEventCode(event.target.value)} /></label>
      {props.error && <p role="alert" className="text-red-600 text-sm whitespace-pre-wrap">{props.error}</p>}
      {props.error && <button type="button" className="dsd-submit" disabled={props.busy} onClick={props.onEventReload}>Reload utility source</button>}
      <button type="submit" className="dsd-submit" disabled={props.busy || !props.file || !props.code.trim()}>{props.busy ? 'Parsing and saving…' : 'Save utility'}</button>
    </form>
  </DsdMenuFrame>
}
