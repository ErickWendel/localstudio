import type { ShareStatus } from '../../../services/contracts/interfaces';

export interface PublishedShareSelection {
  projectSignature: string;
  selectedRecordingId?: string | undefined;
  shareId: string;
}

export interface ShareRepublishState {
  /** The share as of the render that scheduled this check. Its status can be stale. */
  share: { shareId: string; status: ShareStatus };
  /** What the last finished publish uploaded. Updated as soon as a publish finishes. */
  lastPublished: PublishedShareSelection | undefined;
  mirrorHasCurrentProject: boolean;
  mirrorFailed: boolean;
  projectSignature: string;
  publishInFlight: boolean;
  selectedRecordingId: string | undefined;
}

export type ShareRepublishAction =
  | { type: 'none' }
  | { type: 'mark'; status: 'syncing' | 'sync-failed' }
  | { type: 'restore-published' }
  | { type: 'publish' };

/**
 * Decides what the editor should do with an existing share after the deck, the mirror or the
 * share itself changed.
 *
 * Whether the current deck is already published is answered from `lastPublished`, never from
 * `share.status`. The status comes from a render, and the check can run after the publish that
 * render was waiting for has already finished. Trusting a stale "syncing" status republished
 * the same deck again and again (#236).
 */
export function getShareRepublishAction(state: ShareRepublishState): ShareRepublishAction {
  const { share } = state;
  if (!state.mirrorHasCurrentProject) {
    const status = state.mirrorFailed ? 'sync-failed' : 'syncing';
    return share.status === status ? { type: 'none' } : { type: 'mark', status };
  }

  const lastPublished = state.lastPublished;
  const currentDeckPublished =
    lastPublished?.shareId === share.shareId &&
    lastPublished.selectedRecordingId === state.selectedRecordingId &&
    lastPublished.projectSignature === state.projectSignature;
  if (currentDeckPublished) {
    // Nothing to upload. A "syncing" status left over from waiting on the mirror goes back to
    // published unless a publish is still running and will set it itself.
    return share.status === 'syncing' && !state.publishInFlight
      ? { type: 'restore-published' }
      : { type: 'none' };
  }

  if (state.publishInFlight) return { type: 'none' };
  return { type: 'publish' };
}
