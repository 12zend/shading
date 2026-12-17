import createPenFXEngine from 'scratch-render/src/pen-fx/engine';
import PenFXCustomShaderManager from './custom-shaders';
import {BLEND_MODES} from 'scratch-render/src/pen-fx/constants';
import {mixAmount} from './helpers';
import {localize, resolveLocale} from '../movie-block-l10n';

// Block input previews (used by plugin pickers such as look thumbnails) are captured at most this often per block.
const PREVIEW_INTERVAL_MS = 250;
const MAX_CACHED_PREVIEWS = 24;

const createPenFXClass = vm => {
    const renderer = vm.runtime.renderer;
    const gl = renderer._gl || renderer.gl;
    const PenFXEngine = createPenFXEngine(gl, renderer);

    class PenFX {
        constructor () {
            this.engine = null;
            this.blendMode = 'normal';
            this.blendOpacity = 1;
            this.effectCaptureStack = [];
            this.groupEffectScope = null;
            this.shaderProgramOverrides = null;
            this.inputPreviewListeners = new Map();
            this.inputPreviews = new Map();
            this.inputPreviewTimes = new Map();
            vm.runtime.penFX = this;
            this.customShaders = new PenFXCustomShaderManager(vm, this);
            const movieAssetManager = vm.runtime.movieAssetManager;
            if (movieAssetManager && typeof movieAssetManager.attachFrameTransactions === 'function') {
                movieAssetManager.attachFrameTransactions(this);
            }
        }

        getInfo () {
            return {
                id: 'penfx',
                name: localize(resolveLocale(null, vm), 'Looks', 'エフェクト'),
                color1: '#6b56d9',
                color2: '#5945c2',
                color3: '#46359f',
                blocks: this.customShaders.getToolboxBlocks(),
                menus: this.customShaders.getMenus()
            };
        }

        _getEngine () {
            if (!this.engine) {
                this.engine = typeof renderer.createPenFXEngine === 'function' ?
                    renderer.createPenFXEngine() : new PenFXEngine();
                this.customShaders.installIntoEngine(this.engine);
            }
            return this.engine;
        }

        // Rendering errors are logged and must not stop the script or the frame that caused them.
        _runOnEngine (callback, fallback) {
            try {
                return callback(this._getEngine());
            } catch (error) {
                console.error('[Pen FX]', error);
                return fallback;
            }
        }

        importShaderPackage () {
            this.customShaders.openImportPicker();
        }

        // A picker subscribes while it is open. Captures run inside the render transaction, when the block's
        // input is current, and listeners are notified afterwards so UI code never runs inside the frame.
        requestInputPreview (blockId, listener) {
            const key = String(blockId || '');
            if (!this.inputPreviewListeners.has(key)) this.inputPreviewListeners.set(key, new Set());
            const listeners = this.inputPreviewListeners.get(key);
            listeners.add(listener);
            const cached = this.inputPreviews.get(key);
            if (cached) setTimeout(() => listeners.has(listener) && listener(cached), 0);
            return () => {
                listeners.delete(listener);
                if (!listeners.size) this.inputPreviewListeners.delete(key);
            };
        }

        hasInputPreviewListener (blockId) {
            const listeners = blockId && this.inputPreviewListeners.get(blockId);
            return Boolean(listeners && listeners.size);
        }

        // Call from an effect callback (inside _safe) before the effect draws, to record the block's input.
        captureInputPreview (engine, blockId) {
            const listeners = blockId && this.inputPreviewListeners.get(blockId);
            if (!listeners || !listeners.size || typeof engine.captureEffectInput !== 'function') return;
            const now = Date.now();
            if (now - (this.inputPreviewTimes.get(blockId) || 0) < PREVIEW_INTERVAL_MS) return;
            this.inputPreviewTimes.set(blockId, now);
            let snapshot = null;
            try {
                snapshot = engine.captureEffectInput();
            } catch (error) {
                console.error('[Pen FX]', error);
            }
            if (!snapshot) return;
            this.inputPreviews.delete(blockId);
            this.inputPreviews.set(blockId, snapshot);
            if (this.inputPreviews.size > MAX_CACHED_PREVIEWS) {
                this.inputPreviews.delete(this.inputPreviews.keys().next().value);
            }
            setTimeout(() => {
                for (const listener of Array.from(listeners)) listener(snapshot);
            }, 0);
        }

        captureCurrentPenLayer () {
            try {
                if (vm.runtime.renderer && typeof vm.runtime.renderer.getMovieBufferId === 'function') {
                    vm.runtime.renderer.getMovieBufferId();
                }
                return this._getEngine().captureEffectInput();
            } catch (error) {
                console.error('[Pen FX]', error);
                return null;
            }
        }

        _executeSafe (callback, blendMode, blendOpacity, renderContext = null, effect = null) {
            const previousBlendMode = this.blendMode;
            const previousBlendOpacity = this.blendOpacity;
            let engine;
            let previousGroupEffectScope;
            try {
                this.blendMode = blendMode;
                this.blendOpacity = blendOpacity;
                engine = this._getEngine();
                previousGroupEffectScope = engine.groupEffectScope;
                engine.groupEffectScope = effect && effect.groupEffectScope === 'expanded' ? 'expanded' : null;
                engine.blendOpacity = this.blendOpacity;
                callback(engine, renderContext);
            } catch (error) {
                console.error('[Pen FX]', error);
            } finally {
                // _prepare disables blending before compiling the selected program. If compilation or rendering fails,
                // leaving that state active makes the transparent Pen framebuffer cover the stage as opaque black.
                if (engine) {
                    engine.groupEffectScope = previousGroupEffectScope;
                    if (typeof engine._restoreGLState === 'function') engine._restoreGLState();
                }
                this.blendMode = previousBlendMode;
                this.blendOpacity = previousBlendOpacity;
            }
        }

        _getEffectRenderContext (effect) {
            const movieAssetManager = vm.runtime.movieAssetManager;
            const depth = movieAssetManager && typeof movieAssetManager.getDepthResource === 'function' ?
                movieAssetManager.getDepthResource(effect && effect.targetId) : null;
            return {
                resources: {depth},
                targetId: (effect && effect.targetId) || null
            };
        }

        _safe (callback, options = {}) {
            const programOverrides = this.shaderProgramOverrides;
            if (programOverrides) {
                const effectCallback = callback;
                callback = (engine, renderContext) => engine.withProgramOverrides(
                    programOverrides,
                    () => effectCallback(engine, renderContext)
                );
            }
            const effectData = {
                blendMode: this.blendMode,
                blendOpacity: this.blendOpacity,
                callback,
                targetId: (options.target && options.target.id) || null
            };
            if (options.groupEffectScope === 'expanded' || this.groupEffectScope === 'expanded') {
                effectData.groupEffectScope = 'expanded';
            }
            const effect = Object.freeze(effectData);
            if (this.effectCaptureStack.length) {
                this.effectCaptureStack[this.effectCaptureStack.length - 1].push(effect);
                return;
            }
            const movieAssetManager = vm.runtime.movieAssetManager;
            if (movieAssetManager && typeof movieAssetManager.enqueueFrameGraphEffect === 'function' &&
                movieAssetManager.enqueueFrameGraphEffect(effect)) return;
            this._executeSafe(
                effect.callback,
                effect.blendMode,
                effect.blendOpacity,
                this._getEffectRenderContext(effect),
                effect
            );
        }

        withShaderProgramOverrides (overrides, callback) {
            const previous = this.shaderProgramOverrides;
            this.shaderProgramOverrides = overrides;
            try {
                return callback();
            } finally {
                this.shaderProgramOverrides = previous;
            }
        }

        withGroupEffectScope (scope, callback) {
            const previous = this.groupEffectScope;
            this.groupEffectScope = scope === 'expanded' ? 'expanded' : null;
            try {
                return callback();
            } finally {
                this.groupEffectScope = previous;
            }
        }

        beginEffectCapture () {
            this.effectCaptureStack.push([]);
        }

        endEffectCapture () {
            return this.effectCaptureStack.pop() || [];
        }

        applyCapturedEffects (effects, renderContext = null) {
            for (const effect of effects || []) {
                this._executeSafe(
                    effect.callback,
                    effect.blendMode,
                    effect.blendOpacity,
                    renderContext || this._getEffectRenderContext(effect),
                    effect
                );
            }
        }

        beginGroup () {
            this._safe(engine => engine.beginGroup());
        }
        endGroup (options) {
            this._safe(engine => engine.endGroup(options));
        }
        drawRenderPass (name, options) {
            this._safe(engine => engine.drawRenderPass(name, options));
        }
        clearRenderPass (name) {
            if (!this.engine) return;
            this._safe(engine => engine.clearRenderPass(name));
        }
        clearRenderPasses () {
            if (!this.engine) return;
            this._safe(engine => engine.clearRenderPasses());
        }

        // Layers run immediately even inside an effect capture: they hold drawing, not an effect.
        beginLayer () {
            return this._runOnEngine(engine => engine.beginLayer(), false);
        }

        endLayer () {
            return this._runOnEngine(engine => engine.endLayer(), null);
        }

        releaseLayer (layer) {
            if (!this.engine || !layer) return;
            this._runOnEngine(engine => engine.releaseLayer(layer));
        }

        // Time sampling (motion blur, echo): samples are layers added into an accumulation buffer.
        beginAccumulation () {
            return this._runOnEngine(engine => engine.beginAccumulation(), false);
        }

        accumulateLayer (layer, weight, operation) {
            if (!this.engine || !layer) return false;
            return this._runOnEngine(engine => engine.accumulateLayer(layer, weight, operation), false);
        }

        endAccumulation (options) {
            if (!this.engine) return false;
            return this._runOnEngine(engine => engine.endAccumulation(options), false);
        }

        getAccumulationPrecision () {
            return this._runOnEngine(engine => engine.getAccumulationPrecision(), null);
        }

        beginMatte () {
            return this._runOnEngine(engine => engine.beginMatte(), false);
        }

        beginMatteMask () {
            return this._runOnEngine(engine => engine.beginMatteMask(), false);
        }

        endMatte (options) {
            return this._runOnEngine(engine => engine.endMatte(options), false);
        }

        beginFrame () {
            return this._runOnEngine(engine => engine.beginFrame(), false);
        }

        commitFrame () {
            return this._runOnEngine(engine => engine.commitFrame(), false);
        }

        cancelFrame () {
            return this._runOnEngine(engine => engine.cancelFrame(), false);
        }

        cancelGroups () {
            this.effectCaptureStack.length = 0;
            if (!this.engine) return;
            this._runOnEngine(engine => {
                engine.clearGroupStack();
                engine.clearMatteStack();
                engine.clearAccumulationStack();
                engine._restoreGLState();
            });
        }

        drawDefaultBackground (color4f) {
            if (vm.runtime.renderer) vm.runtime.renderer.getMovieBufferId();
            this._runOnEngine(engine => engine.drawDefaultBackground(color4f));
        }

        setBlendMode (args) {
            const mode = String(args.TYPE);
            this.blendMode = BLEND_MODES.includes(mode) ? mode : 'normal';
            this.blendOpacity = mixAmount(args.OPACITY);
        }
    }

    return PenFX;
};

const installPenFX = vm => {
    const extensionManager = vm.extensionManager;
    if (extensionManager.isExtensionLoaded('penfx')) return vm;

    const PenFX = createPenFXClass(vm);
    extensionManager.addBuiltinExtension('penfx', PenFX);
    extensionManager.loadExtensionIdSync('penfx');
    return vm;
};

export {createPenFXClass};
export default installPenFX;
