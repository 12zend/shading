/**
 * The state MovieAssetManager keeps besides its timeline, camera and VM references.
 * Every collection exists from the start, so the methods never check whether one is there. Tests that build a partial
 * manager assign this too.
 * @returns {object} initial values by property name.
 */
const createManagerState = () => ({
    // Assets of each target, by target id.
    costumeGroups: new Map(),
    models: new Map(),
    videos: new Map(),
    // What each target draws, by target id (see getTargetState).
    targetStates: new Map(),

    // Fonts.
    fontFaces: new Map(),
    fontLoadedCache: new Set(),
    fontLoadingPromises: new Map(),
    fontLookupCache: new Map(),

    // Loaded models and the planes and solids drawn with them.
    buildingMaterials: new Map(),
    buildingPrimitiveCache: new Map(),
    buildingTextures: new Map(),
    modelObjects: new Map(),
    objectImagePlanes: new Map(),

    // null selects the backwards-compatible studio lights; an array is the user-authored light scene.
    lights: null,

    // Camera and projection.
    cameraVersion: 0,
    defaultStageBackgroundColor: null,
    depthResourceGeneration: 0,
    flatDepthVersion: 0,
    projectionBatchDepth: 0,

    // Frame graph and frame transactions.
    frameGraphCameraSnapshot: null,
    frameGraphCameraSnapshotVersion: -1,
    frameGraphCollectionParents: [],
    frameGraphRenderPromise: null,
    frameGraphWarningKeys: new Set(),
    frameTransactionActive: false,
    frameTransactionsInstalled: false,
    lastFrameGraphWarnings: [],

    // Renders the current frame waits for.
    blockingVideoRenders: new Set(),

    // Frames and sound events of the last export, and those kept to be reused by the next one.
    previewRendererSize: null,
    renderCacheGeneration: 0,
    renderingFrameCache: new Map(),
    renderingFrameErrors: [],
    renderingFrameNumbers: [],
    renderingFrames: [],
    renderingFrameStore: null,
    renderingFrameWrite: null,
    renderingSoundEventCache: new Map(),
    renderingSoundEvents: [],

    // Sounds playing in the preview, and the sound blocks that have already started.
    objectVideoAudio: new Map(),
    objectVideoAudioSeen: new Set(),
    playedTimelineSoundBlocks: new Set(),
    timelineSoundPlaybacks: new Map(),
    timelineSoundPlaybacksSeen: new Set(),
    timelineSoundSources: new Set(),

    // Simulations.
    simulationErrorKeys: new Set(),
    simulationVariables: null
});

export default createManagerState;
