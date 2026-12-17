import BlockType from '../extension-support/block-type';
import Thread from '../engine/thread';

import {ANIMATION_EASING_TYPES} from './movie-easing';
import {
    FRAME_GRAPH_NODE_TYPES,
    applyObjectTransforms,
    getBakedLayerPlane
} from './movie-frame-graph';
import {
    LOCAL_TIME_MODES,
    calculateAnimationValue,
    createLocalTimeScope,
    calculateLoopValue,
    calculatePingPongValue,
    calculateWiggleValue,
    evaluateAngleCurve,
    evaluateBezierPath,
    evaluateColorCurve,
    evaluateNumberCurve,
    evaluateStepCurve,
    finiteNumber,
    getAnimationProgress,
    getObjectTime,
    hasContextTimeScopes,
    interpolateAngle,
    interpolateColor,
    isTimeWithin,
    mapTimerToContextTime,
    posterizeTime
} from './object-animation';
import {localize, resolveLocale} from './movie-block-l10n';
import {
    BLEND_MODES,
    ECHO_MODES,
    MATTE_MODES,
    SHAPE_TYPES,
    TIME_LOOP_MODES,
    VECTOR_COMPONENTS,
    getObjectBlockDefinitions,
    getObjectBlockMenus
} from './object-block-definitions';
import {isTimeInRange} from './time-range';

const EXTENSION_ID = 'objects';
const PRIMARY = '#4968D4';
const SECONDARY = '#3E59B8';
const TERTIARY = '#334A99';
const COSTUME_GROUP_SOURCE = 'costume-group';
// The layer block (opcode objects_draw) also plays sounds, so all media is chosen from one menu.
const SOUND_SOURCE = 'sound';
const DRAW_SOURCES = ['costume', COSTUME_GROUP_SOURCE, 'video', 'text', 'model', SOUND_SOURCE];
const MAX_TIME_SAMPLES = 64;
const MAX_REPEAT_COUNT = 512;
const OBJECT_REPORTER_OPCODES = new Set([
    'objects_timelineTime',
    'objects_keyframeTime',
    'objects_leftKeyframeTime',
    'objects_animate',
    'objects_loopValue',
    'objects_pingPongValue',
    'objects_wiggle',
    'objects_timeWithin',
    'objects_posterizeTime',
    'objects_interpolateColor',
    'objects_interpolateAngle',
    'objects_interpolateVector',
    'objects_pass',
    'objects_numberCurve',
    'objects_colorCurve',
    'objects_angleCurve',
    'objects_stepCurve',
    'objects_instanceId',
    'objects_instanceSeed'
]);
const REPORTER_STACK_CLICK_GUARD = '__movieObjectReporterStackClickGuard';
const PROCEDURE_PARAMETER_CONTEXT = '__movieObjectProcedureParameterContext';
const PROCEDURE_PARAMETER_CONTEXT_WRAPPED = '__movieObjectProcedureParameterContextWrapped';
const PROCEDURE_PARAMETER_CONTEXT_PATCH = '__movieObjectProcedureParameterContextPatch';
const GROUPING_STATE = '__movieObjectGroupingState';
const GROUPING_STACK = 'objectGroupingStack';

const encodeDrawAsset = (source, asset) => `${source}:${asset}`;

const decodeDrawAsset = (value, fallbackSource = 'costume') => {
    const stringValue = String(value || '');
    const separator = stringValue.indexOf(':');
    const source = separator > 0 ? stringValue.slice(0, separator) : '';

    if (DRAW_SOURCES.includes(source)) {
        return {
            asset: stringValue.slice(separator + 1),
            source
        };
    }

    return {
        asset: stringValue,
        source: String(fallbackSource || 'costume').toLowerCase()
    };
};

const normalizeShapeType = value => {
    const shape = String(value || '').toLowerCase();
    return SHAPE_TYPES.includes(shape) ? shape : SHAPE_TYPES[0];
};

const normalizeBlendMode = value => {
    const mode = String(value || '').toLowerCase();
    return BLEND_MODES.includes(mode) ? mode : BLEND_MODES[0];
};

const normalizeVectorComponent = value => {
    const component = String(value || '').toLowerCase();
    return VECTOR_COMPONENTS.includes(component) ? component : VECTOR_COMPONENTS[0];
};

const normalizePassName = value => String(value || '').trim() || 'pass';

// Percent to 0-1.
const normalizeOpacity = value => Math.max(0, Math.min(1, finiteNumber(value, 100) / 100));

const getThreadTimeOffset = util => finiteNumber(util && util.thread && util.thread.objectTimeOffset);

const applyTimeOffset = (time, util) => {
    if (!time) return time;
    const offset = getThreadTimeOffset(util);
    const offsetBoundary = value => (
        Number.isFinite(Number(value)) ? finiteNumber(value) + offset : value
    );
    return {
        start: offsetBoundary(time.start),
        end: offsetBoundary(time.end)
    };
};

const applyThreadComposition = (configuration, util, runtime) => {
    const thread = util && util.thread;
    const manager = runtime && runtime.movieAssetManager;
    const graphCollecting = manager && typeof manager.isCollectingFrameGraph === 'function' &&
        manager.isCollectingFrameGraph();
    const transformed = graphCollecting ? configuration :
        applyObjectTransforms(configuration, thread && thread.objectTransformStack);
    // Inside a local time or time-sampling block every draw carries its evaluation time (video frames, time windows
    // and model frames follow it even when the frame graph executes the draw later).
    if (hasContextTimeScopes(thread)) {
        const sampled = {...transformed, evaluationTime: getObjectTime(runtime, util, transformed)};
        if (thread.objectSuppressSound) sampled.suppressAudio = true;
        return sampled;
    }
    if (!transformed.time) return transformed;
    if (thread && Array.isArray(thread.objectTimeScopes) && thread.objectTimeScopes.length) {
        return {...transformed, evaluationTime: getObjectTime(runtime, util, transformed)};
    }
    return {...transformed, time: applyTimeOffset(transformed.time, util)};
};

const getObjectPlaybackId = util => {
    const thread = util && util.thread;
    const blockId = thread && typeof thread.peekStack === 'function' ? thread.peekStack() : '';
    const instancePath = thread && thread.objectInstancePath;
    return instancePath ? `${blockId}:${instancePath}` : blockId;
};

const hashString = value => {
    let hash = 2166136261;
    const source = String(value || '');
    for (let index = 0; index < source.length; index++) {
        hash ^= source.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
};

const getObjectInstanceId = util => {
    const thread = util && util.thread;
    const targetId = util && util.target ? util.target.id : '';
    const blockId = thread && typeof thread.peekStack === 'function' ? thread.peekStack() : '';
    const path = thread && thread.objectInstancePath;
    return [targetId, path || blockId || 'instance'].filter(Boolean).join(':');
};

const removeProcedureParameterContext = (thread, context) => {
    const contexts = thread && thread[PROCEDURE_PARAMETER_CONTEXT];
    if (!Array.isArray(contexts)) return;
    const index = contexts.lastIndexOf(context);
    if (index >= 0) contexts.splice(index, 1);
};

const wrapCompiledProcedure = (thread, procedure, parameterNames) => function (...values) {
    const context = {names: parameterNames, values};
    if (!Array.isArray(thread[PROCEDURE_PARAMETER_CONTEXT])) {
        thread[PROCEDURE_PARAMETER_CONTEXT] = [];
    }
    thread[PROCEDURE_PARAMETER_CONTEXT].push(context);

    let result;
    try {
        result = procedure(...values);
    } catch (error) {
        removeProcedureParameterContext(thread, context);
        throw error;
    }

    if (result && typeof result.next === 'function') {
        return (function* () {
            try {
                return yield* result;
            } finally {
                removeProcedureParameterContext(thread, context);
            }
        }());
    }

    removeProcedureParameterContext(thread, context);
    return result;
};

const getProcedureParameterContext = parentThread => {
    const compiledContexts = parentThread && parentThread[PROCEDURE_PARAMETER_CONTEXT];
    if (Array.isArray(compiledContexts) && compiledContexts.length) {
        const current = compiledContexts[compiledContexts.length - 1];
        const params = {};
        current.names.forEach((name, index) => {
            params[name] = current.values[index];
        });
        return params;
    }

    const stackFrames = parentThread && parentThread.stackFrames;
    if (!Array.isArray(stackFrames)) return null;
    for (let index = stackFrames.length - 1; index >= 0; index--) {
        const frame = stackFrames[index];
        if (frame && frame.params !== null && typeof frame.params === 'object') {
            return {...frame.params};
        }
    }
    return null;
};

const installProcedureParameterFallback = (thread, procedureParams) => {
    if (!thread || !procedureParams || typeof thread.getParam !== 'function') return;

    const getParam = thread.getParam;
    thread.getParam = function (paramName) {
        const value = getParam.call(this, paramName);
        if (value !== null) return value;

        // Scratch reuses a stack frame when a sequential block advances, which clears its params. Keep the
        // grouping's procedure arguments available in that gap, but do not leak them into a nested procedure
        // whose own (possibly empty) parameter frame is active.
        const hasActiveProcedureFrame = Array.isArray(this.stackFrames) && this.stackFrames.some(frame => (
            frame && frame.params !== null
        ));
        if (hasActiveProcedureFrame) return value;
        return Object.prototype.hasOwnProperty.call(procedureParams, paramName) ?
            procedureParams[paramName] : value;
    };
};

const installProcedureParameterContext = () => {
    if (Thread.prototype[PROCEDURE_PARAMETER_CONTEXT_PATCH] ||
        typeof Thread.prototype.tryCompile !== 'function') return;

    const originalTryCompile = Thread.prototype.tryCompile;
    Thread.prototype.tryCompile = function (...args) {
        const result = originalTryCompile.apply(this, args);
        if (!this.isCompiled || this[PROCEDURE_PARAMETER_CONTEXT_WRAPPED]) return result;

        this[PROCEDURE_PARAMETER_CONTEXT] = [];
        const blocks = this.target && this.target.blocks;
        Object.keys(this.procedures || {}).forEach(procedureVariant => {
            const procedure = this.procedures[procedureVariant];
            if (typeof procedure !== 'function') return;
            const procedureCode = procedureVariant.substring(1);
            const metadata = blocks && typeof blocks.getProcedureParamNamesIdsAndDefaults === 'function' ?
                blocks.getProcedureParamNamesIdsAndDefaults(procedureCode) : null;
            const parameterNames = metadata && Array.isArray(metadata[0]) ? metadata[0].slice() : [];
            this.procedures[procedureVariant] = wrapCompiledProcedure(this, procedure, parameterNames);
        });
        this[PROCEDURE_PARAMETER_CONTEXT_WRAPPED] = true;
        return result;
    };
    Thread.prototype[PROCEDURE_PARAMETER_CONTEXT_PATCH] = true;
};

// Effects inside a grouping apply to what is already drawn in it. Once a draw in the grouping is still pending,
// later effects are held and applied after every pending draw lands. A frame graph node keeps effects in order itself.
const beginGroupingEffectCapture = state => {
    if (!state || state.effectCapture || state.node) return;
    const penFX = state.penFX;
    if (penFX && typeof penFX.beginEffectCapture === 'function' &&
        typeof penFX.endEffectCapture === 'function') {
        penFX.beginEffectCapture();
        state.effectCapture = true;
    }
};

const trackPendingDraw = (pendingDraw, util, manager) => {
    if (!pendingDraw || typeof pendingDraw.then !== 'function') return;
    if (!util || !util.thread) {
        if (manager && typeof manager.runWithoutWaiting === 'function') manager.runWithoutWaiting(pendingDraw);
        return;
    }
    const thread = util.thread;
    if (!Array.isArray(thread.objectPendingDraws)) thread.objectPendingDraws = [];
    thread.objectPendingDraws.push(pendingDraw);
    for (let grouping = thread[GROUPING_STACK]; grouping; grouping = grouping.parentGrouping) {
        if (!grouping.pendingDraws) grouping.pendingDraws = [];
        if (!grouping.pendingDraws.includes(pendingDraw)) grouping.pendingDraws.push(pendingDraw);
    }
    // Only the innermost grouping captures: PenFX captures nest, and an outer grouping starts its own capture when
    // the inner grouping hands it its pending completion.
    beginGroupingEffectCapture(thread[GROUPING_STACK]);
    const removePending = () => {
        const index = thread.objectPendingDraws.indexOf(pendingDraw);
        if (index >= 0) thread.objectPendingDraws.splice(index, 1);
    };
    pendingDraw.then(removePending, removePending);
    if (manager && typeof manager.runWithoutWaiting === 'function') manager.runWithoutWaiting(pendingDraw);
};

const pushGroupingState = (thread, state) => {
    state.parentGrouping = thread[GROUPING_STACK] || null;
    thread[GROUPING_STACK] = state;
};

const removeGroupingState = (thread, state) => {
    if (!thread) return;
    if (thread[GROUPING_STACK] === state) {
        if (state.parentGrouping) thread[GROUPING_STACK] = state.parentGrouping;
        else delete thread[GROUPING_STACK];
        return;
    }
    let grouping = thread[GROUPING_STACK];
    while (grouping && grouping.parentGrouping !== state) grouping = grouping.parentGrouping;
    if (grouping) grouping.parentGrouping = state.parentGrouping;
    if (!thread[GROUPING_STACK]) delete thread[GROUPING_STACK];
};

const getGroupingContext = util => {
    const parentThread = util && util.thread;
    const target = parentThread && parentThread.target;
    const blocks = parentThread && (parentThread.blockContainer || (target && target.blocks));
    const parentBlockId = parentThread && typeof parentThread.peekStack === 'function' ?
        parentThread.peekStack() : null;
    return {
        blocks,
        objectInstancePath: parentThread && parentThread.objectInstancePath,
        objectFrameGraphParent: parentThread && parentThread.objectFrameGraphParent,
        objectSceneCapture: parentThread && parentThread.objectSceneCapture,
        objectSimulationName: parentThread && parentThread.objectSimulationName,
        objectSuppressSound: parentThread && parentThread.objectSuppressSound,
        objectTimeOffset: parentThread && parentThread.objectTimeOffset,
        objectTimeScopes: parentThread && parentThread.objectTimeScopes,
        objectTransformStack: parentThread && parentThread.objectTransformStack,
        parentBlockId,
        procedureParams: getProcedureParameterContext(parentThread),
        target
    };
};

const runGroupingBranch = (runtime, context, branchNumber) => {
    // startBranch(..., true) re-enters a conditional block through the VM's loop path, which yields
    // after every branch in both the interpreter and compiler. Execute the branch as a child warp
    // thread instead so grouping remains atomic without returning a Promise to the parent thread.
    const {blocks, parentBlockId, target} = context;
    const sequencer = runtime && runtime.sequencer;
    const branchId = blocks && typeof blocks.getBranch === 'function' ?
        blocks.getBranch(parentBlockId, branchNumber) : null;
    if (!branchId || !target || !sequencer || typeof sequencer.stepThread !== 'function') return null;

    const branchThread = new Thread(branchId);
    branchThread.target = target;
    branchThread.blockContainer = blocks;
    branchThread.pushStack(branchId);
    branchThread.peekStackFrame().warpMode = true;
    if (context.procedureParams) {
        branchThread.peekStackFrame().params = {...context.procedureParams};
        installProcedureParameterFallback(branchThread, context.procedureParams);
    }
    if (context.groupingState) pushGroupingState(branchThread, context.groupingState);
    if (context.objectInstancePath) branchThread.objectInstancePath = context.objectInstancePath;
    if (context.objectFrameGraphParent) branchThread.objectFrameGraphParent = context.objectFrameGraphParent;
    if (context.objectSceneCapture) branchThread.objectSceneCapture = context.objectSceneCapture;
    if (context.objectSimulationName) branchThread.objectSimulationName = context.objectSimulationName;
    if (context.objectSuppressSound) branchThread.objectSuppressSound = true;
    if (context.objectTimeOffset) branchThread.objectTimeOffset = context.objectTimeOffset;
    if (Array.isArray(context.objectTimeScopes)) branchThread.objectTimeScopes = context.objectTimeScopes.slice();
    if (Array.isArray(context.objectTransformStack)) {
        branchThread.objectTransformStack = context.objectTransformStack.slice();
    }

    const activeThread = sequencer.activeThread;
    try {
        sequencer.activeThread = branchThread;
        const manager = runtime.movieAssetManager;
        if (context.objectFrameGraphParent && manager && typeof manager.withFrameGraphParent === 'function') {
            manager.withFrameGraphParent(context.objectFrameGraphParent, () => sequencer.stepThread(branchThread));
        } else {
            sequencer.stepThread(branchThread);
        }
    } finally {
        sequencer.activeThread = activeThread;
    }
    return branchThread;
};

// The asynchronous draws a branch started that have not landed.
const getPendingDraws = branchThread => (
    branchThread && branchThread.objectPendingDraws ? branchThread.objectPendingDraws.slice() : []
);

// Run a branch as part of the calling block: the block's own groupings wait for the draws the branch starts.
const runBranchOfBlock = (runtime, context, util, branchNumber = 1) => {
    const branchThread = runGroupingBranch(runtime, context, branchNumber);
    for (const pendingDraw of getPendingDraws(branchThread)) {
        trackPendingDraw(pendingDraw, util, runtime.movieAssetManager);
    }
};

const installReporterStackClickGuard = runtime => {
    if (!runtime || typeof runtime._pushThread !== 'function' || runtime[REPORTER_STACK_CLICK_GUARD]) return;
    const originalPushThread = runtime._pushThread;
    runtime._pushThread = function (id, target, options) {
        const blockContainer = target && target.blocks;
        const block = blockContainer && typeof blockContainer.getBlock === 'function' ?
            blockContainer.getBlock(id) : null;
        const isObjectReporterClick = Boolean(
            options && options.stackClick && (
                OBJECT_REPORTER_OPCODES.has(id) ||
                (block && OBJECT_REPORTER_OPCODES.has(block.opcode))
            )
        );
        if (!isObjectReporterClick || !this.compilerOptions || !this.compilerOptions.enabled) {
            return originalPushThread.call(this, id, target, options);
        }

        // TurboWarp's compiler currently treats a stack-clicked extension reporter as a command compatibility
        // node, then rejects its `reporter` block type. Let this one clicked reporter use the interpreter so it
        // can show its value bubble; connected reporters remain compiled compatibility-layer inputs.
        this.compilerOptions.enabled = false;
        try {
            return originalPushThread.call(this, id, target, options);
        } finally {
            this.compilerOptions.enabled = true;
        }
    };
    runtime[REPORTER_STACK_CLICK_GUARD] = true;
};

// Projects saved before the draw blocks had a time range have no T1 and T2.
const getTimeRange = args => ('T1' in args || 'T2' in args ? {start: args.T1, end: args.T2} : null);

// Send one draw through the thread's transforms, time scopes, scene capture and grouping with a method of the manager.
// Returns nothing; an asynchronous draw is tracked on the thread.
const submitDraw = (runtime, method, configuration, util) => {
    const thread = (util && util.thread) || {};
    const context = applyThreadComposition({playbackId: getObjectPlaybackId(util), ...configuration}, util, runtime);
    if (thread.objectSceneCapture) context.sceneCapture = thread.objectSceneCapture;
    if (!context.time) delete context.time;
    const manager = runtime.movieAssetManager;
    if (!manager || typeof manager[method] !== 'function') return;
    const pendingDraw = thread.objectFrameGraphParent ?
        manager[method](util.target, context, thread.objectFrameGraphParent) : manager[method](util.target, context);
    trackPendingDraw(pendingDraw, util, manager);
};

// Draw the configuration the layer block builds.
const drawObjectConfiguration = (runtime, configuration, util) => {
    submitDraw(runtime, 'drawObject', configuration, util);
};

/**
 * Run the calling C block's substack with a transform appended to the thread's transforms, exactly like the
 * transform block (position, anchor, rotation in degrees applied X then Y then Z, XYZ scale).
 * @param {Runtime} runtime The VM runtime.
 * @param {object} util Utility of the C block whose substack runs.
 * @param {object} transform {position, anchor, rotation, scale}; missing parts are identity.
 */
const runBranchWithTransform = (runtime, util, transform) => {
    const context = getGroupingContext(util);
    const inherited = Array.isArray(context.objectTransformStack) ? context.objectTransformStack : [];
    const part = (value, fallback) => ({
        x: value && typeof value.x !== 'undefined' ? value.x : fallback,
        y: value && typeof value.y !== 'undefined' ? value.y : fallback,
        z: value && typeof value.z !== 'undefined' ? value.z : fallback
    });
    const requested = transform || {};
    const normalized = {
        anchor: part(requested.anchor, 0),
        position: part(requested.position, 0),
        rotation: part(requested.rotation, 0),
        scale: part(requested.scale, 1)
    };
    context.objectTransformStack = inherited.concat([normalized]);
    const manager = runtime.movieAssetManager;
    const node = manager && typeof manager.createFrameGraphNode === 'function' ?
        manager.createFrameGraphNode(FRAME_GRAPH_NODE_TYPES.TRANSFORM, {transform: normalized},
            context.objectFrameGraphParent) : null;
    if (node) context.objectFrameGraphParent = node;
    runBranchOfBlock(runtime, context, util);
};

const DEFAULT_PROJECT_FRAMERATE = 30;

// Frames per second of the project timeline (the rendering framerate).
const getProjectFramerate = runtime => {
    const manager = runtime && runtime.movieAssetManager;
    const timelineRate = Number(manager && manager.timeline && manager.timeline.framerate);
    if (Number.isFinite(timelineRate) && timelineRate > 0) return timelineRate;
    const loopRate = Number(runtime && runtime.frameLoop && runtime.frameLoop.framerate);
    return Number.isFinite(loopRate) && loopRate > 0 ? loopRate : DEFAULT_PROJECT_FRAMERATE;
};

// Blocks that plugins add to the Objects category. Each contribution is {id, blocks, menus, methods}: blocks and
// menus use the getInfo() format, and methods[opcode](args, util) runs a block.
const getObjectBlockContributions = runtime => {
    if (!(runtime.objectBlockContributions instanceof Map)) runtime.objectBlockContributions = new Map();
    return runtime.objectBlockContributions;
};

const findObjectBlockContribution = (runtime, opcode) => {
    for (const contribution of getObjectBlockContributions(runtime).values()) {
        if (contribution.blocks.some(block => block.opcode === opcode)) return contribution;
    }
    return null;
};

const refreshObjectBlocks = vm => {
    const extensionManager = vm.extensionManager;
    if (!extensionManager || !extensionManager.isExtensionLoaded(EXTENSION_ID)) return Promise.resolve();
    return Promise.resolve(extensionManager.refreshBlocks(EXTENSION_ID)).catch(() => {});
};

/**
 * Add blocks to the Objects category.
 * @param {object} vm VM with the Objects extension.
 * @param {object} contribution {id, blocks, menus, methods}.
 * @returns {Function} Removes the blocks again.
 */
const registerObjectBlocks = (vm, contribution) => {
    if (!contribution || !Array.isArray(contribution.blocks)) throw new TypeError('Object blocks need a blocks list.');
    const id = String(contribution.id || '');
    if (!id) throw new TypeError('Object blocks need an id.');
    const contributions = getObjectBlockContributions(vm.runtime);
    if (contributions.has(id)) throw new Error(`Object blocks ${id} are already registered.`);
    const blocks = contribution.blocks.filter(block => block && typeof block === 'object');
    const methods = Object.assign({}, contribution.methods);
    for (const block of blocks) {
        if (!/^[a-z0-9_]+$/i.test(String(block.opcode || ''))) {
            throw new Error(`Invalid Objects block opcode: ${block.opcode}`);
        }
        if (findObjectBlockContribution(vm.runtime, block.opcode)) {
            throw new Error(`The Objects block ${block.opcode} is already registered.`);
        }
        if (typeof methods[block.opcode] !== 'function') {
            throw new TypeError(`Objects block ${block.opcode} needs a method.`);
        }
    }
    const entry = {id, blocks, menus: Object.assign({}, contribution.menus), methods};
    contributions.set(id, entry);
    refreshObjectBlocks(vm);
    return () => {
        if (contributions.get(id) !== entry) return;
        contributions.delete(id);
        refreshObjectBlocks(vm);
    };
};

const createObjectBlocksClass = vm => class ObjectBlocks {
    constructor () {
        this.runtime = vm.runtime;
        this.groupingGeneration = 0;
        this.pendingGrouping = null;
        this.runtime.objectBlocks = this;
        if (this.runtime && typeof this.runtime.on === 'function') {
            this.runtime.on('PROJECT_STOP_ALL', () => this.cancelPendingGroupings());
        }
    }

    cancelPendingGroupings () {
        this.groupingGeneration++;
        this.pendingGrouping = null;
        const manager = this.runtime.movieAssetManager;
        if (manager && typeof manager.discardFrameGraph === 'function') manager.discardFrameGraph();
        const penFX = this.runtime.penFX;
        if (penFX && typeof penFX.cancelGroups === 'function') penFX.cancelGroups();
    }

    createFrameGraphNode (type, properties, context) {
        const manager = this.runtime.movieAssetManager;
        if (!manager || typeof manager.createFrameGraphNode !== 'function') return null;
        return manager.createFrameGraphNode(type, properties, context && context.objectFrameGraphParent);
    }

    registerPendingGrouping (pendingGrouping, util) {
        this.pendingGrouping = pendingGrouping;
        const clearPendingGrouping = () => {
            if (this.pendingGrouping === pendingGrouping) this.pendingGrouping = null;
        };
        pendingGrouping.then(clearPendingGrouping, clearPendingGrouping);
        trackPendingDraw(pendingGrouping, util, this.runtime.movieAssetManager);
    }

    finishInlineGrouping (state, stackFrame, util) {
        const manager = this.runtime.movieAssetManager;
        const penFX = this.runtime.penFX;
        const generationIsCurrent = () => state.generation === this.groupingGeneration;
        const pendingDraws = state.pendingDraws ? state.pendingDraws.slice() : [];
        let effects = null;

        if (state.effectCapture) effects = penFX.endEffectCapture();

        removeGroupingState(state.thread, state);
        if (state.frameGraphParentPushed && manager && Array.isArray(manager.frameGraphCollectionParents)) {
            const parentIndex = manager.frameGraphCollectionParents.lastIndexOf(state.node);
            if (parentIndex >= 0) manager.frameGraphCollectionParents.splice(parentIndex, 1);
        }
        if (state.hadFrameGraphParent) {
            state.thread.objectFrameGraphParent = state.previousFrameGraphParent;
        } else {
            delete state.thread.objectFrameGraphParent;
        }
        delete stackFrame[GROUPING_STATE];

        if (state.node) return;

        const endGroup = () => {
            if (generationIsCurrent() && penFX && typeof penFX.endGroup === 'function') penFX.endGroup();
        };
        if (pendingDraws.length && state.effectCapture) {
            const finishGroup = Promise.all(pendingDraws)
                .then(() => {
                    if (generationIsCurrent() && typeof penFX.applyCapturedEffects === 'function') {
                        penFX.applyCapturedEffects(effects);
                    }
                })
                .finally(endGroup);
            this.registerPendingGrouping(finishGroup, util);
            return;
        }

        if (state.effectCapture && typeof penFX.applyCapturedEffects === 'function') {
            penFX.applyCapturedEffects(effects);
        }
        endGroup();
    }

    runInlineGrouping (util) {
        const thread = util && util.thread;
        const stackFrame = util && util.stackFrame;
        if (!thread || !stackFrame || typeof util.startBranch !== 'function') return false;

        const manager = this.runtime.movieAssetManager;
        const graphCollecting = manager && typeof manager.isCollectingFrameGraph === 'function' &&
            manager.isCollectingFrameGraph();
        const groupingStack = thread[GROUPING_STACK];
        const hasActiveGrouping = Boolean(groupingStack);
        // A previous asynchronous grouping on another thread still owns the Pen transaction. Keep the old
        // deferred path for this uncommon collision; nested grouping on the current thread remains inline.
        if (this.pendingGrouping && !hasActiveGrouping && !graphCollecting) return false;

        const blockId = typeof thread.peekStack === 'function' ? thread.peekStack() : null;
        let state = stackFrame[GROUPING_STATE];
        if (state && (state.thread !== thread || state.blockId !== blockId)) {
            delete stackFrame[GROUPING_STATE];
            state = null;
        }

        if (!state) {
            const previousFrameGraphParent = thread.objectFrameGraphParent;
            const hadFrameGraphParent = Object.prototype.hasOwnProperty.call(thread, 'objectFrameGraphParent');
            const penFX = this.runtime.penFX;
            const node = manager && typeof manager.createFrameGraphNode === 'function' ?
                manager.createFrameGraphNode(
                    FRAME_GRAPH_NODE_TYPES.COMPOSITE,
                    {effects: [], operation: 'effects'},
                    previousFrameGraphParent
                ) : null;
            state = {
                blockId,
                effectCapture: false,
                frameGraphParentPushed: false,
                generation: this.groupingGeneration,
                hadFrameGraphParent,
                node,
                pendingDraws: null,
                penFX,
                previousFrameGraphParent,
                thread
            };
            stackFrame[GROUPING_STATE] = state;
            pushGroupingState(thread, state);

            if (node) {
                thread.objectFrameGraphParent = node;
                if (manager && Array.isArray(manager.frameGraphCollectionParents)) {
                    manager.frameGraphCollectionParents.push(node);
                    state.frameGraphParentPushed = true;
                }
            } else if (penFX && typeof penFX.beginGroup === 'function') {
                penFX.beginGroup();
            }

            util.startBranch(1, true, true);
            return true;
        }

        this.finishInlineGrouping(state, stackFrame, util);
        return true;
    }

    getInfo () {
        const translate = (english, japanese) => localize(resolveLocale(null, vm), english, japanese);
        return this.addContributedBlocks({
            id: EXTENSION_ID,
            name: translate('Objects', 'レイヤー'),
            color1: PRIMARY,
            color2: SECONDARY,
            color3: TERTIARY,
            blocks: getObjectBlockDefinitions(translate),
            menus: getObjectBlockMenus()
        });
    }

    // Append the blocks and menus that plugins contributed (registerObjectBlocks) after the core ones.
    addContributedBlocks (info) {
        const coreOpcodes = new Set(info.blocks.map(block => block.opcode));
        for (const contribution of getObjectBlockContributions(this.runtime).values()) {
            for (const block of contribution.blocks) {
                if (coreOpcodes.has(block.opcode)) continue;
                const func = `contributed_${block.opcode}`;
                if (typeof this[func] !== 'function') {
                    // Commands must not hand a value (or Promise) back to the VM.
                    this[func] = (args, util) => {
                        const owner = findObjectBlockContribution(this.runtime, block.opcode);
                        if (!owner) return;
                        const ownBlock = owner.blocks.find(candidate => candidate.opcode === block.opcode);
                        if (!ownBlock.blockType || ownBlock.blockType === BlockType.COMMAND) {
                            owner.methods[block.opcode](args, util);
                            return;
                        }
                        return owner.methods[block.opcode](args, util);
                    };
                }
                info.blocks.push(Object.assign({}, block, {func}));
            }
            for (const name of Object.keys(contribution.menus)) {
                if (Object.prototype.hasOwnProperty.call(info.menus, name)) continue;
                const menu = contribution.menus[name];
                if (menu && typeof menu.items === 'function') {
                    const func = `contributedMenu_${name}`;
                    this[func] = (...menuArgs) => menu.items(...menuArgs);
                    info.menus[name] = Object.assign({}, menu, {items: func});
                } else {
                    info.menus[name] = menu;
                }
            }
        }
        return info;
    }

    clear () {
        vm.runtime.movieDrawing.clear();
    }

    drawSprite (args, util) {
        vm.runtime.movieDrawing.drawSprite(util.target);
    }

    draw (args, util) {
        const selection = decodeDrawAsset(args.ASSET, args.SOURCE);
        if (selection.source === SOUND_SOURCE) {
            // A sound layer plays like the ranged sound block: during T1 ~ T2 of the timeline.
            const manager = this.runtime.movieAssetManager;
            if (manager && typeof manager.playSoundAtTime === 'function') {
                manager.playSoundAtTime({
                    SOUND_MENU: selection.asset,
                    SPEED: Object.prototype.hasOwnProperty.call(args, 'SPEED') ? args.SPEED : 1,
                    T1: Object.prototype.hasOwnProperty.call(args, 'T1') ? args.T1 : 0,
                    T2: Object.prototype.hasOwnProperty.call(args, 'T2') ? args.T2 : Infinity,
                    VOLUME: Object.prototype.hasOwnProperty.call(args, 'VOLUME') ? args.VOLUME : 100
                }, util);
            }
            return;
        }
        drawObjectConfiguration(this.runtime, {
            asset: selection.asset,
            frame: args.FRAME,
            height: args.HEIGHT,
            position: {x: args.PX, y: args.PY, z: args.PZ},
            rotation: {x: args.RX, y: args.RY, z: args.RZ},
            scale: {x: args.SX, y: args.SY, z: args.SZ},
            size: args.SIZE,
            source: selection.source,
            speed: args.SPEED,
            text: args.TEXT,
            italic: args.ITALIC,
            color: args.COLOR,
            videoMode: args.VIDEO_MODE,
            volume: args.VOLUME,
            width: args.WIDTH,
            time: getTimeRange(args)
        }, util);
    }

    drawProceduralShape (shape, args, util, configuration) {
        submitDraw(this.runtime, 'drawShape', {
            shape,
            color: args.COLOR,
            opacity: args.OPACITY,
            time: getTimeRange(args),
            ...configuration
        }, util);
    }

    shape (args, util) {
        this.drawProceduralShape(normalizeShapeType(args.SHAPE), args, util, {
            height: args.HEIGHT,
            n: args.N,
            ratio: args.RATIO,
            position: {x: args.PX, y: args.PY, z: args.PZ},
            radius: {inner: args.INNER, outer: args.OUTER},
            rotation: {x: args.RX, y: args.RY, z: args.RZ},
            scale: {x: args.SX, y: args.SY, z: args.SZ},
            width: args.WIDTH
        });
    }

    arc (args, util) {
        this.drawProceduralShape('arc', args, util, {
            height: args.HEIGHT,
            position: {x: args.PX, y: args.PY, z: args.PZ},
            radius: {inner: args.INNER, outer: args.OUTER},
            rotation: {x: args.RX, y: args.RY, z: args.RZ},
            scale: {x: args.SX, y: args.SY, z: args.SZ},
            angle: {start: args.START, end: args.END},
            width: args.WIDTH
        });
    }

    circularSegment (args, util) {
        this.drawProceduralShape('circular segment', args, util, {
            height: args.HEIGHT,
            position: {x: args.PX, y: args.PY, z: args.PZ},
            size: args.OUTER,
            rotation: {x: args.RX, y: args.RY, z: args.RZ},
            scale: {x: args.SX, y: args.SY, z: args.SZ},
            angle: {start: args.START, end: args.END},
            width: args.WIDTH
        });
    }

    line (args, util) {
        this.drawProceduralShape('line', args, util, {
            height: 100,
            position1: {x: args.P1X, y: args.P1Y, z: args.P1Z},
            position2: {x: args.P2X, y: args.P2Y, z: args.P2Z},
            thickness: args.THICKNESS,
            width: 100
        });
    }

    group (args, util) {
        const context = getGroupingContext(util);
        const node = this.createFrameGraphNode(FRAME_GRAPH_NODE_TYPES.GROUP, {}, context);
        if (node) context.objectFrameGraphParent = node;
        runBranchOfBlock(this.runtime, context, util);
    }

    simulation (args, util) {
        const context = getGroupingContext(util);
        context.objectSimulationName = String(args.NAME || '').trim() || 'simulation';
        const node = this.createFrameGraphNode(FRAME_GRAPH_NODE_TYPES.GROUP, {
            simulation: context.objectSimulationName
        }, context);
        if (node) context.objectFrameGraphParent = node;
        runBranchOfBlock(this.runtime, context, util);
    }

    transform (args, util) {
        runBranchWithTransform(this.runtime, util, {
            anchor: {x: args.AX, y: args.AY, z: args.AZ},
            position: {x: args.PX, y: args.PY, z: args.PZ},
            rotation: {x: args.RX, y: args.RY, z: args.RZ},
            scale: {x: args.SX, y: args.SY, z: args.SZ}
        });
    }

    bake (args, util) {
        const context = getGroupingContext(util);
        const outerTransforms = Array.isArray(context.objectTransformStack) ? context.objectTransformStack : [];
        // The substack draws into one layer in its own space; transforms around the bake then move that layer as a
        // single draw, so effects applied inside the bake move with what they were applied to.
        const layerContext = {...context, objectSceneCapture: null, objectTransformStack: []};
        const node = this.createFrameGraphNode(FRAME_GRAPH_NODE_TYPES.COMPOSITE, {operation: 'bake'}, context);
        if (node) {
            layerContext.objectFrameGraphParent = node;
            runGroupingBranch(this.runtime, layerContext, 1);
            return;
        }
        const generation = this.groupingGeneration;
        const plane = getBakedLayerPlane(outerTransforms);
        const runBake = () => {
            if (generation !== this.groupingGeneration) return null;
            const manager = this.runtime.movieAssetManager;
            const penFX = this.runtime.penFX;
            if (!manager || typeof manager.drawBakedLayer !== 'function' ||
                !penFX || typeof penFX.beginLayer !== 'function' || penFX.beginLayer() === false) {
                runBranchOfBlock(this.runtime, context, util);
                return null;
            }
            const branchThread = runGroupingBranch(this.runtime, layerContext, 1);
            const pendingDraws = getPendingDraws(branchThread);
            const finish = () => {
                if (generation !== this.groupingGeneration) return;
                const layer = penFX.endLayer();
                if (!layer) return;
                manager.drawBakedLayer(layer, plane);
                penFX.releaseLayer(layer);
            };
            if (pendingDraws.length) return Promise.all(pendingDraws).finally(finish);
            finish();
            return null;
        };
        this.queueGroupingWork(runBake, util);
    }

    queueGroupingWork (runGrouping, util) {
        const pendingGrouping = this.pendingGrouping ?
            this.pendingGrouping.then(runGrouping, runGrouping) : runGrouping();
        if (!pendingGrouping || typeof pendingGrouping.then !== 'function') return;
        this.registerPendingGrouping(pendingGrouping, util);
    }

    composite (args, util) {
        const context = getGroupingContext(util);
        const generation = this.groupingGeneration;
        const blendMode = normalizeBlendMode(args.BLEND);
        const opacity = normalizeOpacity(args.OPACITY);
        const node = this.createFrameGraphNode(FRAME_GRAPH_NODE_TYPES.COMPOSITE, {
            blendMode,
            opacity,
            operation: 'blend'
        }, context);
        if (node) {
            context.objectFrameGraphParent = node;
            runGroupingBranch(this.runtime, context, 1);
            return;
        }
        const runGrouping = () => {
            if (generation !== this.groupingGeneration) return null;
            const penFX = this.runtime.penFX;
            if (penFX && typeof penFX.beginGroup === 'function') penFX.beginGroup();
            const branchThread = runGroupingBranch(this.runtime, context, 1);
            const pendingDraws = getPendingDraws(branchThread);
            const endGroup = () => {
                if (generation === this.groupingGeneration && penFX && typeof penFX.endGroup === 'function') {
                    penFX.endGroup({blendMode, opacity});
                }
            };
            if (pendingDraws.length) return Promise.all(pendingDraws).finally(endGroup);
            endGroup();
            return null;
        };
        this.queueGroupingWork(runGrouping, util);
    }

    matte (args, util) {
        const context = getGroupingContext(util);
        const generation = this.groupingGeneration;
        const requestedMode = String(args.MODE || '').toLowerCase();
        const mode = MATTE_MODES.includes(requestedMode) ? requestedMode : MATTE_MODES[0];
        const node = this.createFrameGraphNode(FRAME_GRAPH_NODE_TYPES.COMPOSITE, {
            mode,
            operation: 'matte'
        }, context);
        if (node) {
            const source = this.createFrameGraphNode(FRAME_GRAPH_NODE_TYPES.GROUP, {role: 'source'}, {
                objectFrameGraphParent: node
            });
            const mask = this.createFrameGraphNode(FRAME_GRAPH_NODE_TYPES.GROUP, {role: 'mask'}, {
                objectFrameGraphParent: node
            });
            context.objectFrameGraphParent = source;
            runGroupingBranch(this.runtime, context, 1);
            context.objectFrameGraphParent = mask;
            runGroupingBranch(this.runtime, context, 2);
            return;
        }
        const runMatte = () => {
            if (generation !== this.groupingGeneration) return null;
            const penFX = this.runtime.penFX;
            if (!penFX || typeof penFX.beginMatte !== 'function' ||
                typeof penFX.beginMatteMask !== 'function' || typeof penFX.endMatte !== 'function') {
                runBranchOfBlock(this.runtime, context, util);
                return null;
            }
            if (penFX.beginMatte() === false) return null;
            const sourceThread = runGroupingBranch(this.runtime, context, 1);
            const sourceDraws = getPendingDraws(sourceThread);
            const runMask = () => {
                if (generation !== this.groupingGeneration) return null;
                if (penFX.beginMatteMask() === false) {
                    penFX.endMatte({mode});
                    return null;
                }
                const maskThread = runGroupingBranch(this.runtime, context, 2);
                const maskDraws = getPendingDraws(maskThread);
                const finishMatte = () => {
                    if (generation === this.groupingGeneration) penFX.endMatte({mode});
                };
                if (maskDraws.length) return Promise.all(maskDraws).finally(finishMatte);
                finishMatte();
                return null;
            };
            return sourceDraws.length ? Promise.all(sourceDraws).then(runMask, runMask) : runMask();
        };
        this.queueGroupingWork(runMatte, util);
    }

    renderPass (args, util) {
        const context = getGroupingContext(util);
        const generation = this.groupingGeneration;
        const passName = normalizePassName(args.NAME);
        const node = this.createFrameGraphNode(FRAME_GRAPH_NODE_TYPES.COMPOSITE, {
            operation: 'render-pass',
            passName
        }, context);
        if (node) {
            context.objectFrameGraphParent = node;
            runGroupingBranch(this.runtime, context, 1);
            return;
        }
        const runPass = () => {
            if (generation !== this.groupingGeneration) return null;
            const penFX = this.runtime.penFX;
            if (!penFX || typeof penFX.beginGroup !== 'function' || typeof penFX.endGroup !== 'function') {
                runBranchOfBlock(this.runtime, context, util);
                return null;
            }
            penFX.beginGroup();
            const branchThread = runGroupingBranch(this.runtime, context, 1);
            const pendingDraws = getPendingDraws(branchThread);
            const finish = () => {
                if (generation === this.groupingGeneration) {
                    penFX.endGroup({composite: false, passName});
                }
            };
            if (pendingDraws.length) return Promise.all(pendingDraws).finally(finish);
            finish();
            return null;
        };
        this.queueGroupingWork(runPass, util);
    }

    drawPass (args) {
        const passName = normalizePassName(args.NAME);
        const options = {blendMode: normalizeBlendMode(args.BLEND), opacity: normalizeOpacity(args.OPACITY)};
        const manager = this.runtime.movieAssetManager;
        if (manager && typeof manager.enqueueFrameGraphDrawPass === 'function' &&
            manager.enqueueFrameGraphDrawPass(passName, options)) return;
        const penFX = this.runtime.penFX;
        if (penFX && typeof penFX.drawRenderPass === 'function') penFX.drawRenderPass(passName, options);
    }

    clearPass (args) {
        const passName = normalizePassName(args.NAME);
        const manager = this.runtime.movieAssetManager;
        if (manager && typeof manager.enqueueFrameGraphClearPass === 'function' &&
            manager.enqueueFrameGraphClearPass(passName)) return;
        const penFX = this.runtime.penFX;
        if (penFX && typeof penFX.clearRenderPass === 'function') penFX.clearRenderPass(passName);
    }

    repeat (args, util) {
        const count = Math.min(MAX_REPEAT_COUNT, Math.max(0, Math.floor(Math.abs(finiteNumber(args.COUNT)))));
        const angleOffset = finiteNumber(args.ANGLE);
        const timeOffset = finiteNumber(args.TIME);
        const baseContext = getGroupingContext(util);
        const inheritedTransforms = Array.isArray(baseContext.objectTransformStack) ?
            baseContext.objectTransformStack : [];
        const inheritedTimeOffset = finiteNumber(baseContext.objectTimeOffset);
        const inheritedPath = String(baseContext.objectInstancePath || '');
        for (let index = 0; index < count; index++) {
            const transform = {
                anchor: {x: 0, y: 0, z: 0},
                position: {x: 0, y: 0, z: 0},
                rotation: {x: 0, y: 0, z: angleOffset * index},
                scale: {x: 1, y: 1, z: 1}
            };
            const context = {
                ...baseContext,
                objectInstancePath: inheritedPath ? `${inheritedPath}.${index}` : String(index),
                objectTimeOffset: inheritedTimeOffset + (timeOffset * index),
                objectTransformStack: inheritedTransforms.concat([transform])
            };
            const node = this.createFrameGraphNode(FRAME_GRAPH_NODE_TYPES.TRANSFORM, {transform}, context);
            if (node) context.objectFrameGraphParent = node;
            runBranchOfBlock(this.runtime, context, util);
        }
    }

    timeOffset (args, util) {
        const context = getGroupingContext(util);
        context.objectTimeOffset = finiteNumber(context.objectTimeOffset) + finiteNumber(args.TIME);
        runBranchOfBlock(this.runtime, context, util);
    }

    // The hidden compatibility time blocks: their scopes are `legacy`, so easing and PenFX ignore them as before.
    runTimeScope (scope, util) {
        this.runWithTimeScope({...scope, legacy: true}, util);
    }

    runWithTimeScope (scope, util) {
        const context = getGroupingContext(util);
        const inherited = Array.isArray(context.objectTimeScopes) ? context.objectTimeScopes : [];
        context.objectTimeScopes = inherited.concat([scope]);
        runBranchOfBlock(this.runtime, context, util);
    }

    // Evaluate the substack at the local time t' of MODE (see createLocalTimeScope). Unlike the hidden time blocks,
    // the scope applies to every time reader in the substack: easing, PenFX, Objects, video and simulation reads.
    localTime (args, util) {
        this.runWithTimeScope(createLocalTimeScope(args.MODE, args.A, args.B), util);
    }

    /**
     * Evaluate the substack once per sample at the sample's time and combine the samples' layers into one.
     * @param {object[]} samples In evaluation order, the reference sample last: {delta (seconds from the block's
     *     time), weight, operation ('add' | 'over' | 'under' | 'max'), order (composite order), reference}.
     * @param {object} util Block utility.
     * @param {object} [options] {composer: {key: '<plugin id>/<name>', params} (a registered time composer that
     *     combines the sample layers instead of the operations), opacity (0-1, of the combined result)}.
     */
    runTimeSampling (samples, util, options = {}) {
        const context = getGroupingContext(util);
        const inherited = Array.isArray(context.objectTimeScopes) ? context.objectTimeScopes : [];
        // With several samples every sample carries its time (so each draw records it); a single sample at the
        // block's own time evaluates exactly like the substack without the block.
        const sampleContext = sample => ({
            ...context,
            objectTimeScopes: sample.delta || samples.length > 1 ?
                inherited.concat([{type: 'offset', offset: -sample.delta, legacy: false}]) : inherited,
            // Sounds (and video audio) belong to the reference sample, so they play once.
            objectSuppressSound: Boolean(context.objectSuppressSound || !sample.reference)
        });
        const reference = samples.find(sample => sample.reference) || samples[samples.length - 1];
        if (samples.length === 1) {
            runBranchOfBlock(this.runtime, sampleContext(reference), util);
            return;
        }
        // Node properties stay plain data (the frame graph is JSON): the composer is looked up by its key.
        const properties = {};
        if (options && options.composer && options.composer.key) {
            properties.composer = {key: String(options.composer.key), params: options.composer.params || {}};
        }
        if (options && typeof options.opacity === 'number' && Number.isFinite(options.opacity)) {
            properties.opacity = Math.max(0, Math.min(1, Number(options.opacity)));
        }
        const node = this.createFrameGraphNode(FRAME_GRAPH_NODE_TYPES.TIME_SAMPLE, properties, context);
        if (!node) {
            // Outside a frame (a clicked script) there is nothing to accumulate into: draw the reference sample.
            runBranchOfBlock(this.runtime, sampleContext(reference), util);
            return;
        }
        for (const sample of samples) {
            const sampleNode = this.createFrameGraphNode(FRAME_GRAPH_NODE_TYPES.GROUP, {
                sample: {
                    operation: sample.operation,
                    order: sample.order,
                    reference: sample === reference,
                    time: sample.delta,
                    weight: sample.weight
                }
            }, {objectFrameGraphParent: node});
            runGroupingBranch(this.runtime, {...sampleContext(sample), objectFrameGraphParent: sampleNode}, 1);
        }
    }

    // K samples across the shutter, like After Effects: shutter angle 360 is one frame, the phase moves the
    // shutter's opening from the frame's time. Only values read inside the block are blurred.
    motionBlur (args, util) {
        const count = Math.round(Math.min(MAX_TIME_SAMPLES, Math.max(1, finiteNumber(args.SAMPLES, 8))));
        const angle = finiteNumber(args.ANGLE, 180);
        const phase = finiteNumber(args.PHASE, -90);
        const framerate = getProjectFramerate(this.runtime);
        const center = (phase + (angle / 2)) / 360 / framerate;
        const samples = [];
        for (let index = 0; index < count; index++) {
            samples.push({
                delta: (phase + (angle * (index + 0.5) / count)) / 360 / framerate,
                operation: 'add',
                order: index,
                weight: 1 / count
            });
        }
        let reference = samples[0];
        for (const sample of samples) {
            if (Math.abs(sample.delta - center) < Math.abs(reference.delta - center) - 1e-12) reference = sample;
        }
        reference.reference = true;
        this.runTimeSampling(samples.filter(sample => sample !== reference).concat([reference]), util);
    }

    // COUNT copies at t + i * INTERVAL with opacity DECAY ^ i (i = 0 is now), combined like After Effects' Echo.
    echo (args, util) {
        const count = Math.round(Math.min(MAX_TIME_SAMPLES, Math.max(1, finiteNumber(args.COUNT, 4))));
        const interval = finiteNumber(args.INTERVAL, -0.05);
        const decay = Math.max(0, finiteNumber(args.DECAY, 0.5));
        const requested = String(args.MODE || '').toLowerCase();
        const mode = ECHO_MODES.includes(requested) ? requested : ECHO_MODES[0];
        const samples = [];
        for (let index = 0; index < count; index++) {
            samples.push({
                delta: index * interval,
                operation: mode === 'add' || mode === 'max' ? mode : 'over',
                // In back: the oldest copy is drawn first, so now is on top. In front: now is drawn first.
                order: mode === 'composite in back' ? count - 1 - index : index,
                reference: index === 0,
                weight: Math.pow(decay, index)
            });
        }
        this.runTimeSampling(samples.slice(1).concat([samples[0]]), util);
    }

    timeRange (args, util) {
        const start = finiteNumber(args.START);
        const end = finiteNumber(args.END);
        const minimum = Math.min(start, end);
        const maximum = Math.max(start, end);
        if (!isTimeInRange(getObjectTime(this.runtime, util), minimum, maximum)) return;
        this.runTimeScope({type: 'range', start: minimum, end: maximum}, util);
    }

    timeScale (args, util) {
        this.runTimeScope({type: 'scale', scale: finiteNumber(args.SCALE, 1)}, util);
    }

    timeLoop (args, util) {
        const mode = String(args.MODE || '').toLowerCase() === 'ping-pong' ? 'pingpong' : 'loop';
        this.runTimeScope({type: mode, duration: Math.abs(finiteNumber(args.DURATION))}, util);
    }

    timeFreeze (args, util) {
        this.runTimeScope({type: 'freeze', time: finiteNumber(args.TIME)}, util);
    }

    timeReverse (args, util) {
        this.runTimeScope({type: 'reverse', duration: Math.abs(finiteNumber(args.DURATION))}, util);
    }

    timeRemap (args, util) {
        this.runTimeScope({type: 'remap', map: args.MAP}, util);
    }

    timelineTime (args, util) {
        return getObjectTime(this.runtime, util);
    }

    keyframeTime (args) {
        const manager = this.runtime && this.runtime.movieAssetManager;
        return manager && typeof manager.getKeyframeTime === 'function' ? manager.getKeyframeTime(args.ID) : 0;
    }

    leftKeyframeTime (args) {
        const manager = this.runtime && this.runtime.movieAssetManager;
        return manager && typeof manager.getLeftKeyframeTime === 'function' ?
            manager.getLeftKeyframeTime(args.FIRST, args.SECOND) : 0;
    }

    animate (args, util) {
        return calculateAnimationValue({
            from: args.A,
            to: args.B,
            start: args.T1,
            end: args.T2,
            easing: args.EASING
        }, getObjectTime(this.runtime, util));
    }

    loopValue (args, util) {
        return calculateLoopValue(args.A, args.B, args.DURATION, getObjectTime(this.runtime, util));
    }

    pingPongValue (args, util) {
        return calculatePingPongValue(args.A, args.B, args.DURATION, getObjectTime(this.runtime, util));
    }

    wiggle (args, util) {
        return calculateWiggleValue(
            args.FREQUENCY,
            args.AMOUNT,
            args.SEED,
            getObjectTime(this.runtime, util)
        );
    }

    timeWithin (args, util) {
        return isTimeWithin(getObjectTime(this.runtime, util), args.T1, args.T2);
    }

    posterizeTime (args, util) {
        return posterizeTime(getObjectTime(this.runtime, util), args.FPS);
    }

    interpolateColor (args, util) {
        const progress = getAnimationProgress({
            start: args.T1,
            end: args.T2,
            easing: args.EASING
        }, getObjectTime(this.runtime, util));
        return interpolateColor(args.A, args.B, progress);
    }

    interpolateAngle (args, util) {
        const progress = getAnimationProgress({
            start: args.T1,
            end: args.T2,
            easing: args.EASING
        }, getObjectTime(this.runtime, util));
        return interpolateAngle(args.A, args.B, progress);
    }

    interpolateVector (args, util) {
        const component = normalizeVectorComponent(args.COMPONENT);
        const suffix = component.toUpperCase();
        return calculateAnimationValue({
            from: args[`${suffix}1`],
            to: args[`${suffix}2`],
            start: args.T1,
            end: args.T2,
            easing: args.EASING
        }, getObjectTime(this.runtime, util));
    }

    pass (args) {
        return evaluateBezierPath(args.POINTS, args.COMPONENT, args.TIME);
    }

    numberCurve (args, util) {
        return evaluateNumberCurve(args.CURVE, getObjectTime(this.runtime, util));
    }

    colorCurve (args, util) {
        return evaluateColorCurve(args.CURVE, getObjectTime(this.runtime, util));
    }

    angleCurve (args, util) {
        return evaluateAngleCurve(args.CURVE, getObjectTime(this.runtime, util));
    }

    stepCurve (args, util) {
        return evaluateStepCurve(args.CURVE, getObjectTime(this.runtime, util));
    }

    instanceId (args, util) {
        return getObjectInstanceId(util);
    }

    instanceSeed (args, util) {
        return (hashString(getObjectInstanceId(util)) ^ Math.trunc(finiteNumber(args.SEED))) >>> 0;
    }

    grouping (args, util) {
        if (this.runInlineGrouping(util)) return;

        const context = getGroupingContext(util);
        const generation = this.groupingGeneration;
        const node = this.createFrameGraphNode(FRAME_GRAPH_NODE_TYPES.COMPOSITE, {
            effects: [],
            operation: 'effects'
        }, context);
        if (node) {
            context.objectFrameGraphParent = node;
            runGroupingBranch(this.runtime, context, 1);
            return;
        }
        const runGrouping = () => {
            if (generation !== this.groupingGeneration) return null;
            const penFX = this.runtime.penFX;
            if (penFX && typeof penFX.beginGroup === 'function') penFX.beginGroup();
            const state = {effectCapture: false, node: null, pendingDraws: null, penFX};
            const objectThread = runGroupingBranch(this.runtime, {...context, groupingState: state}, 1);
            const pendingDraws = getPendingDraws(objectThread);
            const effects = state.effectCapture ? penFX.endEffectCapture() : null;
            const applyEffects = () => {
                if (effects && generation === this.groupingGeneration &&
                    typeof penFX.applyCapturedEffects === 'function') penFX.applyCapturedEffects(effects);
            };
            const endGroup = () => {
                if (generation === this.groupingGeneration && penFX && typeof penFX.endGroup === 'function') {
                    penFX.endGroup();
                }
            };
            if (pendingDraws.length) {
                return Promise.all(pendingDraws)
                    .then(applyEffects)
                    .finally(endGroup);
            }
            applyEffects();
            endGroup();
            return null;
        };
        // Propagate nested grouping completion to the branch that owns this grouping. Without this, an outer
        // grouping can apply its effects and close the Pen capture before an asynchronous inner video draw is stamped.
        this.queueGroupingWork(runGrouping, util);
    }

    scene (args, util) {
        const manager = this.runtime.movieAssetManager;
        if (!manager || typeof manager.createObjectSceneCapture !== 'function' ||
            typeof manager.renderObjectScene !== 'function') return;
        const context = getGroupingContext(util);
        const node = this.createFrameGraphNode(FRAME_GRAPH_NODE_TYPES.SCENE, {
            sceneKind: 'objects',
            target: context.target
        }, context);
        if (node) {
            context.objectFrameGraphParent = node;
            runGroupingBranch(this.runtime, context, 1);
            return;
        }
        const capture = manager.createObjectSceneCapture(context.target);
        if (!capture) return;
        context.objectSceneCapture = capture;
        runGroupingBranch(this.runtime, context, 1);
        trackPendingDraw(manager.renderObjectScene(context.target, capture), util, manager);
    }
};

const installObjectBlocks = vm => {
    const extensionManager = vm.extensionManager;
    installProcedureParameterContext();
    installReporterStackClickGuard(vm.runtime);
    vm.runtime.mapTimerToContextTime = mapTimerToContextTime;
    if (extensionManager.isExtensionLoaded(EXTENSION_ID)) return vm;

    const ObjectBlocks = createObjectBlocksClass(vm);
    extensionManager.addBuiltinExtension(EXTENSION_ID, ObjectBlocks);
    extensionManager.loadExtensionIdSync(EXTENSION_ID);
    return vm;
};

export {
    EXTENSION_ID,
    PRIMARY,
    SECONDARY,
    TERTIARY,
    ANIMATION_EASING_TYPES,
    BLEND_MODES,
    COSTUME_GROUP_SOURCE,
    DRAW_SOURCES,
    SOUND_SOURCE,
    ECHO_MODES,
    LOCAL_TIME_MODES,
    MATTE_MODES,
    MAX_TIME_SAMPLES,
    SHAPE_TYPES,
    TIME_LOOP_MODES,
    applyObjectTransforms,
    encodeDrawAsset,
    decodeDrawAsset,
    normalizeBlendMode,
    normalizeShapeType,
    createObjectBlocksClass,
    drawObjectConfiguration,
    getProjectFramerate,
    hashString,
    getObjectInstanceId,
    registerObjectBlocks,
    runBranchWithTransform,
    installObjectBlocks as default
};
