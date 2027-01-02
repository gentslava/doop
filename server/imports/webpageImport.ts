import type { Actor, Frame } from '../../shared/types.ts'
import { runImportWrite, type CreateImportedFrame } from '../canvas/canvasWrites.ts'
import { fromPage } from '../canvas/frames/importMarker.ts'
import { frameImportedFrom } from '../canvas/frames/storedText.ts'
import { importPage, normalizeImportUrl, type ImportedPage } from './importer.ts'

type ImportedHeightFitter = (frame: Frame, actor: Actor) => Promise<Frame>

interface WebpageImportDependencies {
  importPage: typeof importPage
  createFrame: CreateImportedFrame
  fitHeight?: ImportedHeightFitter
}

let fitImportedHeight: ImportedHeightFitter | undefined

/** Wire the post-import height fitter from `server/wiring.ts` so `imports/`
 *  does not depend up into `agents/`. */
export function fitImportedHeightThrough(hook: ImportedHeightFitter | undefined): void {
  fitImportedHeight = hook
}

/** Measure and apply `heightMode: "hug"` after landing a webpage snapshot.
 *  When unwired, unavailable, or rejected (e.g. a `100vh` shell), leave
 *  `heightMode` as fixed with the full captured height up to 16384px. */
export async function fitImportedWebpageFrameHeight(frame: Frame, actor: Actor): Promise<Frame> {
  return fitImportedHeight ? fitImportedHeight(frame, actor) : frame
}

const dependencies: WebpageImportDependencies = {
  importPage,
  createFrame: (canvasId, input, actor) =>
    runImportWrite('webpage import', canvasId, { type: 'create-frame', input, actor, stripUnextractableInline: true }),
  fitHeight: fitImportedWebpageFrameHeight,
}

export interface ImportedWebpageFrame {
  imported: ImportedPage
  frame: Frame | undefined
}

/** Find an earlier snapshot of the same requested URL. Resident pipeline
 *  stages use this to reuse source material instead of adding megabyte-scale
 *  duplicates on every stage or retry. */
export function findImportedWebpageFrame(frames: Frame[], rawUrl: string): Frame | undefined {
  const source = fromPage(normalizeImportUrl(rawUrl).href)
  return frames.find((frame) => frameImportedFrom(frame) === source)
}

/** Shared agent-facing wrapper around the browser/UI importer. Keeping the
 *  page-to-frame mapping here ensures resident and connected agents create the
 *  exact same editable source artifact. Dependencies are injectable for a
 *  bounded unit test without launching Chrome or writing to the store. */
export async function createImportedWebpageFrame(
  input: {
    canvasId: string
    url: string
    actor: Actor
    includePreview?: boolean
  },
  deps: WebpageImportDependencies = dependencies,
): Promise<ImportedWebpageFrame> {
  const imported = await deps.importPage(input.url, { includePreview: input.includePreview })
  const created = await deps.createFrame(
    input.canvasId,
    {
      name: imported.title.slice(0, 80),
      width: imported.width,
      height: imported.height,
      html: imported.html,
    },
    input.actor,
  )
  const frame = created && deps.fitHeight ? await deps.fitHeight(created, input.actor) : created
  return { imported, frame }
}
