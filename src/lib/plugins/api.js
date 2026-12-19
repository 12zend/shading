import ArgumentType from '../../../scratch-vm/src/extension-support/argument-type';
import BlockType from '../../../scratch-vm/src/extension-support/block-type';
import Cast from '../../../scratch-vm/src/util/cast';
import createPenFXEngine, {
    registerEngineExtension,
    registerEngineProgram
} from 'scratch-render/src/pen-fx/engine';
import vertexShader from 'scratch-render/src/pen-fx/shaders/vertex';
import * as penFXHelpers from '../../../scratch-vm/src/lib/pen-fx/helpers';
import {BLEND_MODES} from 'scratch-render/src/pen-fx/constants';
import {localize, resolveLocale} from '../../../scratch-vm/src/lib/movie-block-l10n';
import {decodeText} from './archive';
import {createPresetPickerField, definePresetMenuBlock} from './ui/preset-picker';
import {setBlockInputs} from './ui/input-presets';
import {EffectPreviewRenderer} from './ui/preview-renderer';
import {createSampleSnapshot, isBlankSnapshot} from './ui/snapshots';
import {
    drawObjectConfiguration,
    getObjectInstanceId,
    getProjectFramerate,
    hashString,
    runBranchWithTransform
} from '../../../scratch-vm/src/lib/object-blocks';
import {
    createLocalTimeScope,
    getEvaluationTime,
    posterizeTime
} from '../../../scratch-vm/src/lib/object-animation';
import {getSimulationContext} from '../../../scratch-vm/src/lib/simulation-blocks';
import {calculateEasingProgress, calculateEasingValue} from '../../../scratch-vm/src/lib/movie-easing';
import useObjectRows from '../object-block-rows';
import {getTextFontOptions} from '../object-media';
import {defineFontMenuBlock} from '../object-media-picker';
import {measureTextWidth} from './text-metrics';
import {
    MAX_TIME_SAMPLES,
    normalizeTimeSamples,
    toPlainParams,
    validateTimeComposer
} from './time-sampling';

const API_VERSION = 1;

const MIME_TYPES = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    json: 'application/json',
    txt: 'text/plain',
    css: 'text/css',
    glsl: 'text/plain',
    wasm: 'application/wasm',
    woff: 'font/woff',
    woff2: 'font/woff2',
    ttf: 'font/ttf',
    otf: 'font/otf',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    mp4: 'video/mp4',
    webm: 'video/webm'
};

// Install-function style: `install({PenFX, vm})` assigns to `PenFX.prototype.name`. The host hands it a recording
// prototype so the methods can be tracked and removed when the plugin is disabled.
const recordMethods = (methodsOrInstall, key, extra) => {
    if (typeof methodsOrInstall === 'function') {
        const methods = {};
        methodsOrInstall(Object.assign({[key]: {prototype: methods}}, extra));
        return methods;
    }
    if (methodsOrInstall && typeof methodsOrInstall === 'object') return Object.assign({}, methodsOrInstall);
    throw new TypeError('Pass an object of methods or an install function.');
};

/**
 * Build the API object a plugin receives from require('shading') and activate(shading).
 * @param {object} manager ShadingPluginManager.
 * @param {object} record Installed plugin record.
 * @returns {{api: object, dispose: Function}} API and the function that undoes every registration.
 */
const createPluginAPI = (manager, record) => {
    const vm = manager.vm;
    const disposers = [];
    const objectURLs = new Map();
    let disposed = false;
    const track = disposer => {
        if (disposed) {
            disposer();
            return () => {};
        }
        disposers.push(disposer);
        return disposer;
    };
    const assertActive = () => {
        if (disposed) throw new Error(`Plugin ${record.id} is no longer active.`);
    };
    const penFX = () => {
        const instance = vm.runtime.penFX;
        if (!instance) throw new Error('PenFX is not available.');
        return instance;
    };
    const readBytes = path => {
        const key = String(path).replace(/^\.?\//, '');
        const bytes = record.files.get(key);
        if (!bytes) throw new Error(`${record.id}: file not found: ${key}`);
        return bytes;
    };
    const getLocale = () => resolveLocale(null, vm);
    const displayName = locale => {
        const localized = record.manifest.locales && record.manifest.locales[locale];
        return (localized && localized.name) || record.manifest.name;
    };

    const api = {
        apiVersion: API_VERSION,
        plugin: Object.freeze({
            id: record.id,
            name: record.manifest.name,
            version: record.manifest.version,
            manifest: record.manifest
        }),
        vm,
        runtime: vm.runtime,
        get renderer () {
            return vm.runtime.renderer;
        },
        scratch: Object.freeze({ArgumentType, BlockType, Cast}),
        l10n: Object.freeze({
            getLocale,
            localize
        }),
        log: (...args) => console.log(`[plugin:${record.id}]`, ...args), // eslint-disable-line no-console
        warn: (...args) => console.warn(`[plugin:${record.id}]`, ...args), // eslint-disable-line no-console
        error: (...args) => console.error(`[plugin:${record.id}]`, ...args), // eslint-disable-line no-console

        onDispose: callback => {
            if (typeof callback !== 'function') throw new TypeError('onDispose needs a function.');
            track(() => callback());
        },

        // Start asynchronous work from a block without returning a promise to the VM (see AGENTS.md).
        runWithoutWaiting: promise => {
            const manager2 = vm.runtime.movieAssetManager;
            if (manager2 && typeof manager2.runWithoutWaiting === 'function') manager2.runWithoutWaiting(promise);
            else Promise.resolve(promise).catch(error => api.error(error));
        },

        files: Object.freeze({
            list: () => Array.from(record.files.keys()),
            has: path => record.files.has(String(path).replace(/^\.?\//, '')),
            bytes: path => readBytes(path).slice(),
            text: path => decodeText(readBytes(path)),
            json: path => JSON.parse(decodeText(readBytes(path))),
            // Blob URLs stay valid until the plugin is disabled.
            url: (path, type) => {
                const key = String(path).replace(/^\.?\//, '');
                if (!objectURLs.has(key)) {
                    const extension = key.split('.').pop()
                        .toLowerCase();
                    const blob = new Blob([readBytes(key)], {type: type || MIME_TYPES[extension] || ''});
                    objectURLs.set(key, URL.createObjectURL(blob));
                }
                return objectURLs.get(key);
            }
        }),

        plugins: Object.freeze({
            list: () => manager.getPlugins().map(plugin => ({
                id: plugin.id, name: plugin.name, version: plugin.version, state: plugin.state
            })),
            isActive: id => manager.isActive(id),
            // The module exports of another active plugin (for plugins that build on each other), or null.
            getExports: id => manager.getExports(id),
            // Resolves when that plugin finished activating (including asynchronous loading), or null.
            whenReady: id => manager.whenReady(id)
        }),

        penfx: Object.freeze({
            get instance () {
                return penFX();
            },
            helpers: Object.freeze(Object.assign({}, penFXHelpers)),
            BLEND_MODES: Object.freeze(BLEND_MODES.slice()),
            vertexShader,
            registerProgram: (name, source, options) => {
                assertActive();
                return track(registerEngineProgram(name, source, options));
            },
            extendEngine: (methodsOrInstall, options = {}) => {
                assertActive();
                const methods = recordMethods(methodsOrInstall, 'Engine', {});
                return track(registerEngineExtension({methods, onResize: options.onResize}));
            },
            extendPenFX: methodsOrInstall => {
                assertActive();
                const methods = recordMethods(methodsOrInstall, 'PenFX', {vm});
                return track(manager.extendPenFX(methods, record.id));
            },
            registerBlocks: (packageDescriptor, options = {}) => {
                assertActive();
                const manifest = packageDescriptor && typeof packageDescriptor === 'object' ? packageDescriptor : {};
                const blocks = (manifest.blocks || []).map(block => {
                    if (!block || typeof block.source !== 'undefined' || !block.file || block.implementation) {
                        return block;
                    }
                    return Object.assign({}, block, {source: decodeText(readBytes(block.file))});
                });
                const programs = (manifest.programs || []).map(program => (
                    program && typeof program.source === 'undefined' && program.file ?
                        Object.assign({}, program, {source: decodeText(readBytes(program.file))}) : program
                ));
                return track(penFX().customShaders.registerPluginPackage(Object.assign({}, manifest, {
                    format: manifest.format || 'shading.app/penfx-shader',
                    version: manifest.version || 2,
                    id: manifest.id || record.id,
                    name: manifest.name || record.manifest.name,
                    blocks,
                    programs
                }), Object.assign({
                    label: options.label || displayName
                }, options, {pluginId: record.id})));
            },
            addToolbox: contribution => {
                assertActive();
                return track(penFX().customShaders.addToolboxContribution(Object.assign({
                    label: displayName
                }, contribution, {pluginId: record.id})));
            },
            createEngineClass: (gl, rendererLike) => createPenFXEngine(gl, rendererLike),
            createPreviewRenderer: () => {
                const renderer = new EffectPreviewRenderer(penFX());
                track(() => renderer.dispose());
                return renderer;
            },
            refresh: () => penFX().customShaders._scheduleRefresh()
        }),

        extensions: Object.freeze({
            // Register a Scratch extension object ({getInfo(), ...methods}) as its own category.
            register: extensionObject => {
                assertActive();
                return track(manager.registerExtension(record.id, extensionObject));
            },
            refresh: extensionId => manager.refreshExtension(extensionId)
        }),

        objects: Object.freeze({
            // Add blocks to the Objects category: {blocks, menus, methods, toolboxXML}. Blocks and menus use the
            // getInfo() format (opcodes become objects_<opcode>), methods[opcode](args, util) runs each block, and
            // toolboxXML is placed after the shape blocks.
            addBlocks: contribution => {
                assertActive();
                return track(manager.addObjectBlocks(record.id, contribution || {}));
            },
            // Draw like the draw block ({source, asset, text, position, rotation, scale, size, width, height,
            // time, ...}), inside the calling block's transforms, time scopes, scenes and groupings.
            draw: (util, configuration) => drawObjectConfiguration(vm.runtime, configuration || {}, util),
            // The time (seconds) the calling block is evaluated at: its thread's time context (local time,
            // motion blur and echo samples, simulation time inside a simulation step).
            getTime: util => getEvaluationTime(vm.runtime, util),
            // Run the calling C block's substack with a transform, like the transform block:
            // {position, anchor, rotation (degrees, X then Y then Z), scale}.
            runWithTransform: (util, transform) => runBranchWithTransform(vm.runtime, util, transform),
            // Run the calling C block's substack at the local time of the time block (`time [MODE] [A] [B]`):
            // mode is offset, speed, posterize, freeze, loop, reverse or remap.
            runWithLocalTime: (util, mode, a, b) => {
                const objectBlocks = vm.runtime.objectBlocks;
                if (!objectBlocks || typeof objectBlocks.runWithTimeScope !== 'function') return;
                objectBlocks.runWithTimeScope(createLocalTimeScope(mode, a, b), util);
            },
            // Evaluate the calling C block's substack once per sample ({delta, weight, operation, order,
            // reference}) and combine the samples into one image, like motion blur and echo. options:
            // {composer: {name, params} (this plugin's registerTimeComposer), opacity}.
            runTimeSampling: (util, samples, options = {}) => {
                const objectBlocks = vm.runtime.objectBlocks;
                if (!objectBlocks || typeof objectBlocks.runTimeSampling !== 'function') return;
                const normalized = normalizeTimeSamples(samples);
                const sampling = {};
                const composer = options && options.composer;
                if (composer && typeof composer.name !== 'undefined') {
                    let params = {};
                    try {
                        params = toPlainParams(composer.params);
                    } catch (error) {
                        api.warn('Time composer params must be JSON data:', error);
                    }
                    // A plugin uses its own composers only.
                    sampling.composer = {key: `${record.id}/${String(composer.name)}`, params};
                }
                const opacity = Number(options && options.opacity);
                if (options && typeof options.opacity !== 'undefined' && Number.isFinite(opacity)) {
                    sampling.opacity = Math.max(0, Math.min(1, opacity));
                }
                objectBlocks.runTimeSampling(normalized.length ? normalized : [{
                    delta: 0, weight: 1, operation: 'add', order: 0, reference: true
                }], util, sampling);
            },
            // Combine a time-sampling node's layers with this plugin's own GLSL: {begin(ctx), layer(ctx),
            // end(ctx)}, all synchronous. See docs/PLUGINS.md.
            registerTimeComposer: (name, composer) => {
                assertActive();
                validateTimeComposer(name, composer);
                if (!(vm.runtime.timeComposers instanceof Map)) vm.runtime.timeComposers = new Map();
                const composers = vm.runtime.timeComposers;
                const key = `${record.id}/${name}`;
                if (composers.has(key)) throw new Error(`${record.id}: time composer "${name}" is already registered.`);
                const entry = Object.freeze({
                    begin: composer.begin ? ctx => composer.begin(ctx) : null,
                    layer: ctx => composer.layer(ctx),
                    end: composer.end ? ctx => composer.end(ctx) : null
                });
                composers.set(key, entry);
                return track(() => {
                    if (composers.get(key) === entry) composers.delete(key);
                });
            },
            MAX_TIME_SAMPLES,
            posterizeTime,
            getFramerate: () => getProjectFramerate(vm.runtime),
            // A stable id for the calling block instance (target and block).
            getInstanceId: util => getObjectInstanceId(util),
            hash: hashString,
            // Fonts text can be drawn with ({name, value}); value is what `draw` takes as the text asset.
            getFonts: () => getTextFontOptions(vm).map(font => ({name: font.name, value: font.value})),
            // Width of text drawn at size 100, in stage units (0 without a document).
            measureText: (font, text) => {
                const manager_ = vm.runtime.movieAssetManager;
                const resolved = manager_ && typeof manager_.getFont === 'function' ?
                    manager_.getFont(font) : {family: font};
                return measureTextWidth(resolved.family || font, text);
            },
            // Height of one line of text drawn at size 100, in stage units.
            TEXT_SIZE: 48
        }),

        simulation: Object.freeze({
            // A solver (a physics engine, for example) the simulation scripts can create worlds with:
            // {id, create, beforeStep, step, snapshot, restore, dispose, readPose}. See docs/SIMULATION.md.
            registerSolver: solver => {
                assertActive();
                const simulationRuntime = vm.runtime.simulationRuntime;
                if (!simulationRuntime) throw new Error('Simulations are not available.');
                return track(simulationRuntime.registerSolver(solver));
            },
            // Add blocks to the Simulation category: {blocks, menus, methods} like objects.addBlocks
            // (opcodes become simulation_<opcode>).
            addBlocks: contribution => {
                assertActive();
                return track(manager.addSimulationBlocks(record.id, contribution || {}));
            },
            // The simulation context inside a simulation script ({name, phase, stepIndex, time, dt, state,
            // random(seed), createWorld(solverId, settings), getWorld()}), or null elsewhere.
            getContext: util => getSimulationContext(util),
            // S(t) of a simulation's state key, interpolated between steps; time defaults to the calling block's
            // evaluation time. A time that is not computed yet returns the nearest computed value and makes the
            // frame evaluate again once it is computed.
            sample: (name, key, time, util = null) => {
                const simulationRuntime = vm.runtime.simulationRuntime;
                if (!simulationRuntime) return;
                const at = typeof time === 'number' ? time : getEvaluationTime(vm.runtime, util);
                return simulationRuntime.sample(String(name), String(key), at);
            },
            // Interpolated pose ({position: {x, y, z}, quaternion: {x, y, z, w}}) of a solver body, or null.
            readPose: (name, bodyName, time, util = null) => {
                const simulationRuntime = vm.runtime.simulationRuntime;
                if (!simulationRuntime) return null;
                const at = typeof time === 'number' ? time : getEvaluationTime(vm.runtime, util);
                return simulationRuntime.readPose(String(name), String(bodyName), at);
            }
        }),

        easing: Object.freeze({
            // The easing block's curve: progress (0-1) eased with type (PowerOut, ExpoOut, CircOut, ...).
            progress: calculateEasingProgress,
            // The easing block itself: {type, v0, v1, t0, t1, power, speed} at time.
            value: calculateEasingValue
        }),

        blocks: Object.freeze({
            // Run whenever the GUI (re)defines a category's blocks, e.g. to add custom fields.
            define: (categoryId, callback) => {
                assertActive();
                return track(manager.addBlockDefiner(categoryId, callback));
            },
            // Adjust a category's toolbox XML, e.g. to give a block richer default inputs.
            filterToolboxXML: (categoryId, callback) => {
                assertActive();
                return track(manager.addToolboxFilter(categoryId, callback));
            }
        }),

        gui: Object.freeze({
            // A tab next to Code / Costumes / ... . Either `component` (a React component rendered inside the editor
            // with {vm, locale}) or `mount(container, {vm, locale})`, which may return a cleanup function.
            addTab: tab => {
                assertActive();
                return track(manager.addTab(record.id, tab));
            },
            addStyle: cssText => {
                assertActive();
                if (typeof document === 'undefined') return () => {};
                const style = document.createElement('style');
                style.dataset.shadingPlugin = record.id;
                style.textContent = String(cssText);
                document.head.appendChild(style);
                return track(() => style.remove());
            },
            // An entry in the menu bar's Plugins menu.
            addMenuItem: item => {
                assertActive();
                return track(manager.addMenuItem(record.id, item));
            },
            notify: message => manager.notify(record.id, message),
            // The editor's own React and a few of its components ({React, ReactDOM, components: {AssetPanel},
            // icons: {fileUpload}, downloadBlob}), for plugins that build editor UI. Null without the editor.
            get react () {
                return manager.guiContext;
            }
        }),

        ui: Object.freeze({
            createPresetPickerField: (ScratchBlocks, source) => createPresetPickerField(
                ScratchBlocks, vm, getLocale(), source),
            definePresetMenuBlock: (ScratchBlocks, options) => definePresetMenuBlock(
                ScratchBlocks, vm, getLocale(), options),
            // Make a font menu ({menu, extensionId = 'objects', colours}) open the draw block's media picker with
            // only fonts. The menu keeps storing the font value, so saved projects are unchanged.
            defineFontMenuBlock: (ScratchBlocks, options) => defineFontMenuBlock(ScratchBlocks, vm, options),
            // Fill a Blockly block's inputs ({inputName: value}), e.g. from a preset picker's onSelect.
            setBlockInputs,
            // Lay a block out in rows, starting a new row at each named input (call from a block's init).
            useBlockRows: (ScratchBlocks, block, inputNames) => useObjectRows(ScratchBlocks, block, inputNames),
            createSampleSnapshot,
            isBlankSnapshot
        }),

        project: Object.freeze({
            // serialize() returns JSON data (or undefined to omit it); deserialize(data) may return a promise and
            // is awaited before the project's blocks load. Data is stored in the project under `key`.
            registerData: (key, handlers) => {
                assertActive();
                return track(manager.registerProjectData(record.id, key, handlers));
            },
            // Called (and awaited) before each project's blocks load.
            onLoad: callback => {
                assertActive();
                return track(manager.addLoadListener(callback));
            },
            markChanged: () => {
                if (typeof vm.runtime.emitProjectChanged === 'function') vm.runtime.emitProjectChanged();
            }
        })
    };

    const dispose = () => {
        if (disposed) return;
        disposed = true;
        for (const disposer of disposers.splice(0).reverse()) {
            try {
                disposer();
            } catch (error) {
                console.error(`[plugin:${record.id}] Cleanup failed:`, error); // eslint-disable-line no-console
            }
        }
        for (const url of objectURLs.values()) URL.revokeObjectURL(url);
        objectURLs.clear();
    };
    return {api: Object.freeze(api), dispose};
};

export {API_VERSION, createPluginAPI};
