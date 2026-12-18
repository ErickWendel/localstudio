import { describe, expect, it } from 'vitest';
import {
  getShareRepublishAction,
  type ShareRepublishState,
} from '../../../../src/ui/editor/shell/getShareRepublishAction';

function createState(overrides: Partial<ShareRepublishState> = {}): ShareRepublishState {
  return {
    share: { shareId: 'share-1', status: 'published' },
    lastPublished: {
      shareId: 'share-1',
      projectSignature: 'project-1:v1',
      selectedRecordingId: undefined,
    },
    mirrorHasCurrentProject: true,
    mirrorFailed: false,
    projectSignature: 'project-1:v1',
    publishInFlight: false,
    selectedRecordingId: undefined,
    ...overrides,
  };
}

describe('getShareRepublishAction', () => {
  it('does nothing when the current deck is already published', () => {
    expect(getShareRepublishAction(createState())).toEqual({ type: 'none' });
    expect(
      getShareRepublishAction(createState({ share: { shareId: 'share-1', status: 'copied' } })),
    ).toEqual({ type: 'none' });
  });

  it('does not republish on a stale syncing status once the current deck is published (#236)', () => {
    // The check ran late: the publish it waited for already finished and recorded the deck.
    const action = getShareRepublishAction(
      createState({ share: { shareId: 'share-1', status: 'syncing' } }),
    );

    expect(action).toEqual({ type: 'restore-published' });
  });

  it('leaves a syncing status alone while a publish is still running', () => {
    expect(
      getShareRepublishAction(
        createState({ share: { shareId: 'share-1', status: 'syncing' }, publishInFlight: true }),
      ),
    ).toEqual({ type: 'none' });
  });

  it('publishes when the deck changed since the last publish', () => {
    expect(getShareRepublishAction(createState({ projectSignature: 'project-1:v2' }))).toEqual({
      type: 'publish',
    });
  });

  it('publishes when another recording is selected or nothing was published yet', () => {
    expect(getShareRepublishAction(createState({ selectedRecordingId: 'recording-2' }))).toEqual({
      type: 'publish',
    });
    expect(getShareRepublishAction(createState({ lastPublished: undefined }))).toEqual({
      type: 'publish',
    });
  });

  it('waits for a running publish instead of starting another one', () => {
    expect(
      getShareRepublishAction(
        createState({ projectSignature: 'project-1:v2', publishInFlight: true }),
      ),
    ).toEqual({ type: 'none' });
  });

  it('marks the share syncing or failed while the mirror is behind', () => {
    expect(getShareRepublishAction(createState({ mirrorHasCurrentProject: false }))).toEqual({
      type: 'mark',
      status: 'syncing',
    });
    expect(
      getShareRepublishAction(createState({ mirrorHasCurrentProject: false, mirrorFailed: true })),
    ).toEqual({ type: 'mark', status: 'sync-failed' });
    expect(
      getShareRepublishAction(
        createState({
          mirrorHasCurrentProject: false,
          share: { shareId: 'share-1', status: 'syncing' },
        }),
      ),
    ).toEqual({ type: 'none' });
  });
});
