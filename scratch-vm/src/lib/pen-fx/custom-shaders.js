import EventEmitter from 'events';
import ArgumentType from '../../extension-support/argument-type';
import BlockType from '../../extension-support/block-type';

import {boolean, color, number} from './helpers';
import {BLEND_MODES} from 'scratch-render/src/pen-fx/constants';
import {markMovieProject} from '../project-format';
import {inferShaderInputs} from 'scratch-render/src/pen-fx/shader-uniforms';
import {resolveLocale} from '../movie-block-l10n';
import {getEvaluationTime} from '../object-animation';
import {
    CORE_PACKAGE_ID,
    CUSTOM_SHADER_FORMAT,
    CUSTOM_SHADER_VERSION,
    DEFAULT_SHADER_PACKAGE_ID,
    MAX_INPUTS,
    MAX_SHADER_CHARACTERS,
    assertString,
    cloneJSON,
    humanize,
    normalizeId,
    normalizePackage,
    parseShaderZip,
    slug
} from './shader-package';

// Shader packages bound to blocks of the Looks category: the core blend block, the packages of plugins, and the custom
// shaders saved in the project. The package format itself is in shader-package.js.

const CUSTOM_SHADER_PROJECT_KEY = 'penFXShaders';
// The blend mode block is part of the core Looks category; every effect honours it.
const CORE_PACKAGE = {
    format: CUSTOM_SHADER_FORMAT,
    version: CUSTOM_SHADER_VERSION,
    id: CORE_PACKAGE_ID,
    name: 'Blending',
    blocks: [{
        id: 'set-blend-mode',
        name: 'setBlendMode',
        text: 'use [TYPE] blending mode opacity: [OPACITY] %',
        opcode: 'setBlendMode',
        blockType: 'command',
        implementation: {type: 'penfx', opcode: 'setBlendMode'},
        inputs: [
            {id: 'TYPE', label: 'type', type: 'menu', items: BLEND_MODES.slice(), defaultValue: 'normal'},
            {id: 'OPACITY', label: 'opacity', type: 'number', defaultValue: 100}
        ]
    }]
};
const CORE_TRANSLATIONS = {
    ja: {
        'set-blend-mode': {
            name: 'ブレンド',
            text: 'ブレンド [TYPE] 不透明度: [OPACITY] %',
            labels: {TYPE: '種類', OPACITY: '不透明度'}
        }
    }
};

const localizeShaderBlock = (packageDescriptor, shaderBlock, locale) => {
    const translations = packageDescriptor.translations && packageDescriptor.translations[locale];
    const translation = translations && translations[shaderBlock.id];
    if (!translation) return shaderBlock;
    const localized = Object.assign({}, shaderBlock, {
        name: translation.name || shaderBlock.name,
        text: translation.text || shaderBlock.text,
        inputs: shaderBlock.inputs.map(input => Object.assign({}, input, {
            label: (translation.labels && translation.labels[input.id]) || input.label
        }))
    });
    if (shaderBlock.presets) {
        localized.presets = shaderBlock.presets.map(preset => Object.assign({}, preset, {
            name: (translation.presets && translation.presets[preset.id]) || preset.name
        }));
    }
    return localized;
};

const DEFAULT_SHADER_SOURCE = `precision highp float;

varying vec2 v_uv;
uniform sampler2D u_image;
uniform vec2 u_resolution;
uniform float u_time;
uniform int u_frame;

void main() {
    vec4 pixel = texture2D(u_image, v_uv);
    gl_FragColor = pixel;
}
`;

const argumentTypeForInput = input => {
    if (input.type === 'angle') return ArgumentType.ANGLE;
    if (input.type === 'boolean') return ArgumentType.BOOLEAN;
    if (input.type === 'color') return ArgumentType.COLOR;
    if (input.type === 'costume') return ArgumentType.COSTUME;
    if (input.type === 'string') return ArgumentType.STRING;
    return input.type === 'menu' ? ArgumentType.STRING : ArgumentType.NUMBER;
};

const programNameFor = (packageId, blockId) => `custom:${packageId}:${blockId}`;
const opcodeFor = (packageId, blockId, compatibilityOpcode) => compatibilityOpcode ||
    `shader_${packageId.replace(/-/g, '_')}_${blockId.replace(/-/g, '_')}`;
const blockOpcode = (packageDescriptor, shaderBlock) =>
    opcodeFor(packageDescriptor.id, shaderBlock.id, shaderBlock.opcode);
const deleteFunctionFor = packageId => `deleteShaderPackage_${packageId.replace(/-/g, '_')}`;
const programNameForDescriptor = (packageDescriptor, program) =>
    `custom:${packageDescriptor.id}:program:${program.id}`;
const menuNameFor = (packageId, blockId, inputId) => (
    `shader_${packageId.replace(/-/g, '_')}_${blockId.replace(/-/g, '_')}_${inputId.toLowerCase()}`
);

const readBlobAsArrayBuffer = blob => {
    if (blob && typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error || new Error('Could not read shader zip.'));
        reader.readAsArrayBuffer(blob);
    });
};

const readBlobAsText = blob => {
    if (blob && typeof blob.text === 'function') return blob.text();
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error || new Error('Could not read shader file.'));
        reader.readAsText(blob);
    });
};

const resolveLabel = (label, locale, fallback) => {
    if (typeof label === 'function') return String(label(locale) || fallback);
    if (label && typeof label === 'object') return String(label[locale] || label.en || fallback);
    return String(label || fallback);
};

const callWithLocale = (value, locale, fallback) => {
    if (typeof value === 'function') return value(locale) || fallback;
    return value || fallback;
};

// Uniform values for a block's arguments. Inputs that share a uniform fill the components of one vector.
const readUniforms = (inputs, args) => {
    const uniforms = {};
    const integerUniforms = new Set();
    for (const input of inputs) {
        const given = args[input.id];
        const value = typeof given === 'undefined' ? input.defaultValue : given;
        let uniformValue;
        if (input.type === 'color') {
            uniformValue = color(value);
            if (input.uniformType === 'vec4') uniformValue.push(1);
        } else if (input.type === 'boolean') {
            uniformValue = boolean(value) ? 1 : 0;
            integerUniforms.add(input.uniform);
        } else if (input.type === 'menu') {
            uniformValue = Math.max(0, input.items.indexOf(String(value)));
            if (input.uniformType !== 'float') integerUniforms.add(input.uniform);
        } else {
            uniformValue = (number(value) * input.scale) + input.offset;
            if (input.type === 'integer') {
                uniformValue = Math.round(uniformValue);
                integerUniforms.add(input.uniform);
            }
        }
        if (typeof input.component === 'undefined') {
            uniforms[input.uniform] = uniformValue;
        } else {
            if (!uniforms[input.uniform]) uniforms[input.uniform] = new Array(input.vectorSize).fill(0);
            uniforms[input.uniform][input.component] = uniformValue;
        }
    }
    return {uniforms, integerUniforms};
};

// A toolbox entry that belongs in the category of the plugin pluginId. Separators become XML entries, which can
// carry the plugin id.
const tagPluginEntry = (entry, pluginId) => {
    if (entry === '---') return {blockType: BlockType.XML, xml: '<sep gap="36"/>', shadingPlugin: pluginId};
    if (!entry || typeof entry !== 'object') return entry;
    return Object.assign({}, entry, {shadingPlugin: pluginId});
};

const compareSections = (a, b) => (a.order - b.order) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

class PenFXCustomShaderManager extends EventEmitter {
    constructor (vm, penFX) {
        super();
        this.vm = vm;
        this.penFX = penFX;
        // Every bound package: plugin packages first (in toolbox order), then the project's custom packages.
        this.packages = new Map();
        this.pluginPackages = new Map();
        this.contributions = new Map();
        // Project packages whose PenFX implementation comes from a plugin that is not installed. They are kept
        // verbatim so saving the project does not drop them, and bind as soon as the plugin is installed.
        this.unavailablePackages = [];
        this.knownOpcodes = new Set();
        this.deleteFunctionNames = new Set();
        this.opcodeWrappers = new WeakSet();
        this.programOverrideStates = new Map();
        this.serializationInstalled = false;
        this.refreshPromise = null;
        this.installSerializationHooks();
        this._registerCorePackage();
    }

    _registerCorePackage () {
        const descriptor = normalizePackage(CORE_PACKAGE, {trusted: true});
        Object.assign(descriptor, {
            isPlugin: true,
            isCore: true,
            order: Number.MAX_SAFE_INTEGER,
            menuNamespace: DEFAULT_SHADER_PACKAGE_ID,
            translations: CORE_TRANSLATIONS,
            legacyMenus: {}
        });
        this.pluginPackages.set(descriptor.id, descriptor);
        this._rebind();
    }

    installSerializationHooks () {
        if (this.serializationInstalled || !this.vm || typeof this.vm.toJSON !== 'function' ||
            typeof this.vm.deserializeProject !== 'function') return;
        this.serializationInstalled = true;
        const originalToJSON = this.vm.toJSON.bind(this.vm);
        this.vm.toJSON = (targetId, serializationOptions) => {
            const project = JSON.parse(originalToJSON(targetId, serializationOptions));
            const packages = this.serializePackages();
            if (packages.length) project[CUSTOM_SHADER_PROJECT_KEY] = packages;
            else delete project[CUSTOM_SHADER_PROJECT_KEY];
            return JSON.stringify(markMovieProject(project));
        };
        const originalDeserializeProject = this.vm.deserializeProject.bind(this.vm);
        this.vm.deserializeProject = async (projectJSON, zip) => {
            await this.restorePackages(projectJSON && projectJSON[CUSTOM_SHADER_PROJECT_KEY]);
            this.emit('projectLoading');
            return originalDeserializeProject(projectJSON, zip);
        };
    }

    serializePackages () {
        return this._customPackages()
            .map(packageDescriptor => cloneJSON(packageDescriptor))
            .concat(this.unavailablePackages.map(cloneJSON));
    }

    _customPackages () {
        return Array.from(this.packages.values()).filter(packageDescriptor => !packageDescriptor.isPlugin);
    }

    _sortedPluginPackages () {
        return Array.from(this.pluginPackages.values()).sort(compareSections);
    }

    _implementationFor (implementationOpcode) {
        // Plugins install implementations on the PenFX prototype; opcode wrappers live on the instance and may
        // share the implementation's name (compatibility opcodes), so they are never treated as implementations.
        const prototype = Object.getPrototypeOf(this.penFX);
        const inherited = prototype && prototype[implementationOpcode];
        if (typeof inherited === 'function' && !this.opcodeWrappers.has(inherited)) return inherited;
        const own = this.penFX[implementationOpcode];
        if (typeof own === 'function' && !this.opcodeWrappers.has(own)) return own;
        return null;
    }

    _missingImplementations (packageDescriptor) {
        return packageDescriptor.blocks
            .filter(block => block.implementation && !this._implementationFor(block.implementation.opcode))
            .map(block => block.implementation.opcode);
    }

    _assertImplementations (packageDescriptor) {
        const missing = this._missingImplementations(packageDescriptor);
        if (missing.length) {
            throw new Error(`PenFX implementation not found: ${missing.join(', ')}. ` +
                'Install the plugin that provides it.');
        }
    }

    // Bind plugin packages and every custom package whose implementations exist.
    _rebind (customPackages = this._customPackages()) {
        const available = [];
        const unavailable = [];
        for (const packageDescriptor of customPackages) {
            if (this._missingImplementations(packageDescriptor).length) unavailable.push(cloneJSON(packageDescriptor));
            else available.push(packageDescriptor);
        }
        for (const rawPackage of this.unavailablePackages) {
            try {
                const packageDescriptor = normalizePackage(rawPackage);
                if (this._missingImplementations(packageDescriptor).length) unavailable.push(rawPackage);
                else available.push(packageDescriptor);
            } catch (error) {
                unavailable.push(rawPackage);
            }
        }
        this.unavailablePackages = unavailable;
        this._replacePackages(this._sortedPluginPackages().concat(available));
    }

    /**
     * Add a PenFX block package provided by a plugin. Its blocks are Looks blocks shown in the plugin's own category
     * and are not saved into projects; projects only reference the blocks by opcode.
     * @param {object} rawPackage shading.app/penfx-shader package (implementation blocks may use compatibility
     * opcodes, and string inputs may name a plugin menu).
     * @param {object} [options] Registration options.
     * @param {string} [options.pluginId] Owning plugin.
     * @param {number} [options.order] Toolbox position; lower comes first.
     * @param {string|object|Function} [options.label] Toolbox label; defaults to the package name.
     * @param {string} [options.menuNamespace] Package id used for menu names (keeps legacy menu opcodes).
     * @param {object} [options.translations] {locale: {blockId: {name, text, labels, presets: {presetId: name}}}}.
     * @param {object} [options.legacyMenus] Extra static menus {name: items}.
     * @param {object|Function} [options.menus] Extra menus {name: menuInfo} or (locale) => menus.
     * @param {Array|Function} [options.before] Raw toolbox entries shown before the package blocks.
     * @param {Array|Function} [options.after] Raw toolbox entries shown after the package blocks.
     * @returns {Function} Disposer.
     */
    registerPluginPackage (rawPackage, options = {}) {
        const packageDescriptor = normalizePackage(rawPackage, {trusted: true});
        const id = packageDescriptor.id;
        if (this.pluginPackages.has(id) || this.contributions.has(id)) {
            throw new Error(`PenFX package ${id} is already registered.`);
        }
        if (this._customPackages().some(existing => existing.id === id)) {
            throw new Error(`PenFX package ${id} conflicts with a custom shader package in this project.`);
        }
        const namespace = options.menuNamespace ? normalizeId(options.menuNamespace, 'Menu namespace') : id;
        const opcodes = new Set(this._pluginOpcodes());
        for (const shaderBlock of packageDescriptor.blocks) {
            const opcode = opcodeFor(id, shaderBlock.id, shaderBlock.opcode);
            if (opcodes.has(opcode)) throw new Error(`PenFX opcode ${opcode} is already registered.`);
            opcodes.add(opcode);
        }
        Object.assign(packageDescriptor, {
            isPlugin: true,
            pluginId: options.pluginId || null,
            order: Number.isFinite(Number(options.order)) ? Number(options.order) : 1000,
            label: options.label || null,
            menuNamespace: namespace,
            translations: options.translations || {},
            legacyMenus: options.legacyMenus || {},
            menus: options.menus || null,
            before: options.before || null,
            after: options.after || null
        });
        this._assertImplementations(packageDescriptor);
        this.pluginPackages.set(id, packageDescriptor);
        this._rebind();
        this._scheduleRefresh();
        let disposed = false;
        return () => {
            if (disposed) return;
            disposed = true;
            if (this.pluginPackages.get(id) !== packageDescriptor) return;
            this.pluginPackages.delete(id);
            this._rebind();
            this._scheduleRefresh();
        };
    }

    /**
     * Add raw extension blocks to the Looks category (or, with a pluginId, to the plugin's category). Their functions
     * must exist on the PenFX instance.
     * @param {object} contribution Contribution.
     * @param {string} contribution.id Unique id.
     * @param {number} [contribution.order] Toolbox position.
     * @param {string|object|Function} [contribution.label] Section label.
     * @param {string} [contribution.pluginId] Owning plugin; its blocks are shown in the plugin's category.
     * @param {Array|Function} contribution.blocks Toolbox entries or (locale) => entries.
     * @param {object|Function} [contribution.menus] Menus or (locale) => menus.
     * @returns {Function} Disposer.
     */
    addToolboxContribution (contribution) {
        const id = normalizeId(contribution && contribution.id, 'Toolbox contribution id');
        if (this.contributions.has(id) || this.pluginPackages.has(id)) {
            throw new Error(`PenFX toolbox section ${id} is already registered.`);
        }
        const entry = {
            id,
            order: Number.isFinite(Number(contribution.order)) ? Number(contribution.order) : 1000,
            label: contribution.label || null,
            pluginId: contribution.pluginId || null,
            blocks: contribution.blocks || [],
            menus: contribution.menus || null
        };
        this.contributions.set(id, entry);
        this._scheduleRefresh();
        let disposed = false;
        return () => {
            if (disposed) return;
            disposed = true;
            if (this.contributions.get(id) !== entry) return;
            this.contributions.delete(id);
            this._scheduleRefresh();
        };
    }

    _pluginOpcodes () {
        const opcodes = [];
        for (const packageDescriptor of this.pluginPackages.values()) {
            for (const shaderBlock of packageDescriptor.blocks) {
                opcodes.push(blockOpcode(packageDescriptor, shaderBlock));
            }
        }
        return opcodes;
    }

    /**
     * Opcodes (without the `penfx_` prefix) currently provided by each plugin.
     * @returns {Map<string, Set<string>>} pluginId -> opcodes.
     */
    getPluginOpcodes () {
        const result = new Map();
        for (const packageDescriptor of this.pluginPackages.values()) {
            if (!packageDescriptor.pluginId) continue;
            if (!result.has(packageDescriptor.pluginId)) result.set(packageDescriptor.pluginId, new Set());
            const opcodes = result.get(packageDescriptor.pluginId);
            for (const shaderBlock of packageDescriptor.blocks) {
                opcodes.add(blockOpcode(packageDescriptor, shaderBlock));
            }
        }
        return result;
    }

    getShaders () {
        const shaders = [];
        for (const packageDescriptor of this._customPackages()) {
            for (const shaderBlock of packageDescriptor.blocks) {
                if (!shaderBlock.source || shaderBlock.implementation) continue;
                shaders.push({
                    key: `${packageDescriptor.id}:${shaderBlock.id}`,
                    packageId: packageDescriptor.id,
                    blockId: shaderBlock.id,
                    packageName: packageDescriptor.name,
                    name: shaderBlock.name,
                    file: shaderBlock.file,
                    source: shaderBlock.source,
                    inputs: cloneJSON(shaderBlock.inputs),
                    autoInputs: shaderBlock.autoInputs === true,
                    editorManaged: shaderBlock.editorManaged === true
                });
            }
        }
        return shaders;
    }

    getShader (key) {
        return this.getShaders().find(shader => shader.key === key) || null;
    }

    _findShaderBlock (packages, key) {
        const separator = String(key || '').indexOf(':');
        if (separator < 1) return null;
        const packageId = key.slice(0, separator);
        const blockId = key.slice(separator + 1);
        const packageIndex = packages.findIndex(packageDescriptor => packageDescriptor.id === packageId);
        if (packageIndex < 0) return null;
        const blockIndex = packages[packageIndex].blocks.findIndex(shaderBlock => shaderBlock.id === blockId);
        if (blockIndex < 0) return null;
        return {packageIndex, blockIndex};
    }

    _nextPackageId (name) {
        const base = slug(name);
        let id = base;
        let suffix = 2;
        const unavailableIds = this.unavailablePackages.map(descriptor => descriptor.id);
        while (this.packages.has(id) || this.pluginPackages.has(id) || unavailableIds.includes(id) ||
            id === DEFAULT_SHADER_PACKAGE_ID || id === CORE_PACKAGE_ID) {
            const suffixText = `-${suffix++}`;
            id = `${base.slice(0, 48 - suffixText.length)}${suffixText}`;
        }
        return id;
    }

    _nextShaderName (requestedName) {
        const base = assertString(requestedName, 'Shader name', 64);
        const existingNames = new Set(this.getShaders().map(shader => shader.name.toLowerCase()));
        if (!existingNames.has(base.toLowerCase())) return base;
        let suffix = 2;
        let candidate;
        do {
            const suffixText = ` ${suffix++}`;
            candidate = `${base.slice(0, 64 - suffixText.length)}${suffixText}`;
        } while (existingNames.has(candidate.toLowerCase()));
        return candidate;
    }

    async _commitCustomPackages (customPackages) {
        this._rebind(customPackages);
        await this._refreshBlocks();
        if (this.vm && this.vm.runtime && typeof this.vm.runtime.emitProjectChanged === 'function') {
            this.vm.runtime.emitProjectChanged();
        }
    }

    async createShader (options = {}) {
        const name = this._nextShaderName(options.name || 'Shader');
        const source = String(typeof options.source === 'undefined' ? DEFAULT_SHADER_SOURCE : options.source)
            .replace(/\r\n?/g, '\n');
        const packageId = this._nextPackageId(name);
        const blockId = 'main';
        const packageDescriptor = normalizePackage({
            format: CUSTOM_SHADER_FORMAT,
            version: CUSTOM_SHADER_VERSION,
            id: packageId,
            name,
            blocks: [{
                id: blockId,
                name,
                file: `${packageId}.glsl`,
                source,
                inputs: inferShaderInputs(source, MAX_INPUTS),
                editorManaged: true,
                autoInputs: true
            }]
        });
        const engine = this.penFX._getEngine();
        this._validatePackageShaders(engine, packageDescriptor);
        const packages = this._customPackages().map(cloneJSON);
        packages.push(packageDescriptor);
        await this._commitCustomPackages(packages.map(descriptor => normalizePackage(descriptor)));
        return this.getShader(`${packageId}:${blockId}`);
    }

    async updateShader (key, changes = {}) {
        const packages = this._customPackages().map(cloneJSON);
        const location = this._findShaderBlock(packages, key);
        if (!location) throw new Error('Shader not found.');
        const packageDescriptor = packages[location.packageIndex];
        const shaderBlock = packageDescriptor.blocks[location.blockIndex];
        if (shaderBlock.implementation || !shaderBlock.source) throw new Error('This shader cannot be edited.');
        const previousName = shaderBlock.name;
        if (typeof changes.name !== 'undefined') {
            shaderBlock.name = assertString(changes.name, 'Shader name', 64);
        }
        if (typeof changes.source !== 'undefined') {
            shaderBlock.source = String(changes.source).replace(/\r\n?/g, '\n');
        }
        if (shaderBlock.autoInputs || changes.autoInputs === true) {
            shaderBlock.inputs = inferShaderInputs(shaderBlock.source, MAX_INPUTS);
            shaderBlock.autoInputs = true;
            shaderBlock.editorManaged = true;
        }
        if (typeof changes.name !== 'undefined' || shaderBlock.autoInputs) delete shaderBlock.text;
        if (packageDescriptor.blocks.length === 1 &&
            (packageDescriptor.name === previousName || shaderBlock.editorManaged)) {
            packageDescriptor.name = shaderBlock.name;
        }
        const normalizedPackage = normalizePackage(packageDescriptor);
        const engine = this.penFX._getEngine();
        this._validatePackageShaders(engine, normalizedPackage);
        packages[location.packageIndex] = normalizedPackage;
        await this._commitCustomPackages(packages.map(descriptor => normalizePackage(descriptor)));
        return this.getShader(key);
    }

    async duplicateShader (key) {
        const shader = this.getShader(key);
        if (!shader) throw new Error('Shader not found.');
        const copy = await this.createShader({name: `${shader.name} copy`, source: shader.source});
        return copy;
    }

    async deleteShader (key) {
        const packages = this._customPackages().map(cloneJSON);
        const location = this._findShaderBlock(packages, key);
        if (!location) return false;
        const packageDescriptor = packages[location.packageIndex];
        if (packageDescriptor.blocks.length === 1) {
            packages.splice(location.packageIndex, 1);
        } else {
            packageDescriptor.blocks.splice(location.blockIndex, 1);
        }
        await this._commitCustomPackages(packages.map(descriptor => normalizePackage(descriptor)));
        return true;
    }

    async importFile (file) {
        const fileName = String((file && file.name) || 'shader.glsl');
        if (/\.zip$/i.test(fileName)) {
            return this.importZip(await readBlobAsArrayBuffer(file), fileName);
        }
        if (!/\.glsl$/i.test(fileName)) throw new Error('Choose a .glsl file or a shader package .zip.');
        if (file && Number.isFinite(file.size) && file.size > MAX_SHADER_CHARACTERS * 4) {
            throw new Error('Shader file is too large.');
        }
        const source = await readBlobAsText(file);
        if (source.length > MAX_SHADER_CHARACTERS) throw new Error('Shader file is too large.');
        return this.createShader({
            name: humanize(fileName) || 'Shader',
            source
        });
    }

    _captureInputPreview (util) {
        const penFX = this.penFX;
        const thread = util && util.thread;
        const blockId = thread && typeof thread.peekStack === 'function' ? thread.peekStack() : null;
        if (!blockId || !penFX.hasInputPreviewListener || !penFX.hasInputPreviewListener(blockId)) return;
        penFX._safe(engine => penFX.captureInputPreview(engine, blockId), {target: util && util.target});
    }

    /**
     * Presets of a bound block, localized, for the editor's preset menu.
     * @param {string} opcode Block opcode without the extension prefix.
     * @param {string} [locale] Locale.
     * @returns {?{name: string, inputs: Array<object>, presets: Array<object>}} The block's presets, or null.
     */
    getInputPresets (opcode, locale = resolveLocale(null, this.vm)) {
        for (const packageDescriptor of this.packages.values()) {
            for (const shaderBlock of packageDescriptor.blocks) {
                if (!shaderBlock.presets || blockOpcode(packageDescriptor, shaderBlock) !== opcode) {
                    continue;
                }
                const displayBlock = localizeShaderBlock(packageDescriptor, shaderBlock, locale);
                return {name: displayBlock.name, inputs: displayBlock.inputs, presets: displayBlock.presets};
            }
        }
        return null;
    }

    // Opcodes of every bound block that has presets.
    getPresetOpcodes () {
        const opcodes = [];
        for (const packageDescriptor of this.packages.values()) {
            for (const shaderBlock of packageDescriptor.blocks) {
                if (shaderBlock.presets) opcodes.push(blockOpcode(packageDescriptor, shaderBlock));
            }
        }
        return opcodes;
    }

    _packageToolboxBlocks (packageDescriptor, locale) {
        const blocks = [];
        const namespace = packageDescriptor.menuNamespace || packageDescriptor.id;
        for (const shaderBlock of packageDescriptor.blocks) {
            const displayBlock = localizeShaderBlock(packageDescriptor, shaderBlock, locale);
            if (displayBlock.separatorBefore) blocks.push('---');
            const argumentsInfo = {};
            for (const input of displayBlock.inputs) {
                argumentsInfo[input.id] = {
                    type: argumentTypeForInput(input),
                    defaultValue: input.defaultValue
                };
                if (input.menu) argumentsInfo[input.id].menu = input.menu;
                if (input.type === 'menu') {
                    argumentsInfo[input.id].menu = menuNameFor(namespace, displayBlock.id, input.id);
                }
            }
            const opcode = blockOpcode(packageDescriptor, displayBlock);
            blocks.push({
                opcode,
                func: opcode,
                blockType: displayBlock.blockType === 'reporter' ? BlockType.REPORTER : BlockType.COMMAND,
                text: displayBlock.text,
                arguments: argumentsInfo
            });
        }
        return blocks;
    }

    getToolboxBlocks () {
        const locale = resolveLocale(null, this.vm);
        const blocks = [];
        const sections = [];
        for (const packageDescriptor of this.pluginPackages.values()) {
            if (packageDescriptor.isCore) continue;
            sections.push({id: packageDescriptor.id, order: packageDescriptor.order, packageDescriptor});
        }
        for (const contribution of this.contributions.values()) {
            sections.push({id: contribution.id, order: contribution.order, contribution});
        }
        sections.sort(compareSections);
        const sectionsPerPlugin = new Map();
        for (const section of sections) {
            const pluginId = (section.packageDescriptor || section.contribution).pluginId;
            if (pluginId) sectionsPerPlugin.set(pluginId, (sectionsPerPlugin.get(pluginId) || 0) + 1);
        }
        for (const section of sections) {
            const source = section.packageDescriptor || section.contribution;
            const label = {
                blockType: BlockType.LABEL,
                text: resolveLabel(source.label, locale, source.name || source.id)
            };
            let entries = [];
            try {
                if (section.packageDescriptor) {
                    entries.push(...callWithLocale(source.before, locale, []));
                    entries.push(...this._packageToolboxBlocks(source, locale));
                    entries.push(...callWithLocale(source.after, locale, []));
                } else {
                    entries.push(...callWithLocale(source.blocks, locale, []));
                }
            } catch (error) {
                console.error(`[Pen FX] Could not build toolbox section ${section.id}:`, error);
                entries = [];
            }
            if (source.pluginId) {
                // A plugin's blocks are shown in the plugin's own category (see runtime.getBlocksXML), which is
                // named after the plugin: a section label is only needed when the plugin has several sections.
                if (sectionsPerPlugin.get(source.pluginId) > 1) entries.unshift(label);
                blocks.push(...entries.map(entry => tagPluginEntry(entry, source.pluginId)));
            } else {
                blocks.push('---', label, ...entries);
            }
        }
        blocks.push('---');
        blocks.push({blockType: BlockType.LABEL, text: 'Custom Shaders'});
        blocks.push({blockType: BlockType.BUTTON, text: 'Import shader', func: 'importShaderPackage'});
        for (const packageDescriptor of this._customPackages()) {
            blocks.push('---');
            blocks.push({blockType: BlockType.LABEL, text: packageDescriptor.name});
            blocks.push({
                blockType: BlockType.BUTTON,
                text: 'Delete shader package',
                func: deleteFunctionFor(packageDescriptor.id)
            });
            blocks.push(...this._packageToolboxBlocks(packageDescriptor, locale));
        }
        const corePackage = this.pluginPackages.get(CORE_PACKAGE_ID);
        if (corePackage) {
            blocks.push('---');
            blocks.push(...this._packageToolboxBlocks(corePackage, locale));
        }
        blocks.push('---');
        return blocks;
    }

    getMenus () {
        const locale = resolveLocale(null, this.vm);
        const menus = {};
        const addStatic = (name, items) => {
            menus[name] = {acceptReporters: true, items: items.slice()};
        };
        const addMenus = (source, label) => {
            try {
                Object.assign(menus, callWithLocale(source, locale, {}));
            } catch (error) {
                console.error(`[Pen FX] Could not build menus for ${label}:`, error);
            }
        };
        for (const packageDescriptor of this.pluginPackages.values()) {
            for (const name of Object.keys(packageDescriptor.legacyMenus || {})) {
                addStatic(name, packageDescriptor.legacyMenus[name]);
            }
            if (packageDescriptor.menus) addMenus(packageDescriptor.menus, packageDescriptor.id);
        }
        for (const contribution of this.contributions.values()) {
            if (contribution.menus) addMenus(contribution.menus, contribution.id);
        }
        for (const packageDescriptor of this.packages.values()) {
            const namespace = packageDescriptor.menuNamespace || packageDescriptor.id;
            for (const shaderBlock of packageDescriptor.blocks) {
                for (const input of shaderBlock.inputs) {
                    if (input.type !== 'menu') continue;
                    menus[menuNameFor(namespace, shaderBlock.id, input.id)] = {
                        acceptReporters: true,
                        items: input.items.slice()
                    };
                }
            }
        }
        return menus;
    }

    installIntoEngine (engine) {
        for (const packageDescriptor of this.packages.values()) {
            for (const program of packageDescriptor.programs) {
                engine.registerCustomShader(programNameForDescriptor(packageDescriptor, program), program.source);
            }
            for (const shaderBlock of packageDescriptor.blocks) {
                if (!shaderBlock.source) continue;
                engine.registerCustomShader(
                    programNameFor(packageDescriptor.id, shaderBlock.id),
                    shaderBlock.source
                );
            }
        }
    }

    _bindPackage (packageDescriptor) {
        if (!packageDescriptor.isPlugin) {
            const deleteFunction = deleteFunctionFor(packageDescriptor.id);
            this.deleteFunctionNames.add(deleteFunction);
            // Extension buttons do not receive arguments, so expose a package-specific
            // callback while keeping the actual deletion logic on the manager.
            this.penFX[deleteFunction] = () => {
                this.deleteShaderPackage(packageDescriptor.id);
            };
        }
        const programOverrides = {};
        for (const program of packageDescriptor.programs) {
            if (program.bind) {
                programOverrides[program.bind] = programNameForDescriptor(packageDescriptor, program);
            }
        }
        const hasProgramOverrides = Object.keys(programOverrides).length > 0;
        let programOverrideState = this.programOverrideStates.get(packageDescriptor.id);
        if (!programOverrideState) {
            programOverrideState = {overrides: null};
            this.programOverrideStates.set(packageDescriptor.id, programOverrideState);
        }
        programOverrideState.overrides = hasProgramOverrides ? programOverrides : null;
        for (const shaderBlock of packageDescriptor.blocks) {
            const opcode = blockOpcode(packageDescriptor, shaderBlock);
            const programName = programNameFor(packageDescriptor.id, shaderBlock.id);
            this.knownOpcodes.add(opcode);
            let wrapper;
            if (shaderBlock.implementation) {
                const implementationOpcode = shaderBlock.implementation.opcode;
                const implementation = this._implementationFor(implementationOpcode);
                if (!implementation) throw new Error(`PenFX implementation not found: ${implementationOpcode}.`);
                wrapper = (args, util) => {
                    // While a preset picker is open it previews the presets on this block's input.
                    if (shaderBlock.presets) this._captureInputPreview(util);
                    const runImplementation = () => implementation.call(this.penFX, args || {}, util);
                    const invoke = () => {
                        if (shaderBlock.groupEffectScope === 'expanded' &&
                            typeof this.penFX.withGroupEffectScope === 'function') {
                            return this.penFX.withGroupEffectScope('expanded', runImplementation);
                        }
                        return runImplementation();
                    };
                    if (programOverrideState.overrides &&
                        typeof this.penFX.withShaderProgramOverrides === 'function') {
                        return this.penFX.withShaderProgramOverrides(programOverrideState.overrides, invoke);
                    }
                    return invoke();
                };
            } else {
                wrapper = (args, util) => {
                    if (shaderBlock.presets) this._captureInputPreview(util);
                    // The time is read now, from the block's thread, and travels with the effect into the frame graph.
                    const time = this._timelineTime(util);
                    const {uniforms, integerUniforms} = readUniforms(shaderBlock.inputs, args || {});
                    uniforms.u_resolution = [0, 0];
                    uniforms.u_time = time;
                    uniforms.u_frame = this._timelineFrame(util, time);
                    this.penFX._safe(engine => engine.customShader(
                        programName,
                        uniforms,
                        ['u_frame', ...integerUniforms],
                        this.penFX.blendMode
                    ), {groupEffectScope: shaderBlock.groupEffectScope});
                };
            }
            this.opcodeWrappers.add(wrapper);
            this.penFX[opcode] = wrapper;
            if (this.penFX.engine && shaderBlock.source) {
                this.penFX.engine.registerCustomShader(programName, shaderBlock.source);
            }
        }
        if (this.penFX.engine) {
            for (const program of packageDescriptor.programs) {
                this.penFX.engine.registerCustomShader(
                    programNameForDescriptor(packageDescriptor, program), program.source);
            }
        }
    }

    _replacePackages (packages) {
        if (this.penFX.engine) {
            for (const packageDescriptor of this.packages.values()) {
                for (const program of packageDescriptor.programs) {
                    this.penFX.engine.unregisterCustomShader(programNameForDescriptor(packageDescriptor, program));
                }
                for (const shaderBlock of packageDescriptor.blocks) {
                    if (!shaderBlock.source) continue;
                    this.penFX.engine.unregisterCustomShader(programNameFor(packageDescriptor.id, shaderBlock.id));
                }
            }
        }
        // Opcodes of removed packages stay callable as no-ops: scripts that still contain them keep running.
        for (const opcode of this.knownOpcodes) {
            const noop = () => {};
            this.opcodeWrappers.add(noop);
            this.penFX[opcode] = noop;
        }
        for (const deleteFunction of this.deleteFunctionNames) this.penFX[deleteFunction] = () => {};
        this.deleteFunctionNames.clear();
        this.packages.clear();
        const packageIds = new Set(packages.map(packageDescriptor => packageDescriptor.id));
        for (const packageId of this.programOverrideStates.keys()) {
            if (!packageIds.has(packageId)) this.programOverrideStates.delete(packageId);
        }
        packages.forEach(packageDescriptor => {
            try {
                this._bindPackage(packageDescriptor);
                this.packages.set(packageDescriptor.id, packageDescriptor);
            } catch (error) {
                console.error(`[Pen FX] Could not bind package ${packageDescriptor.id}:`, error);
            }
        });
        this.emit('shadersChanged');
    }

    _validatePackageShaders (engine, packageDescriptor) {
        for (const program of packageDescriptor.programs) {
            try {
                engine.validateCustomShader(program.source);
            } catch (error) {
                throw new Error(`${program.file}: ${error.message}`);
            }
        }
        for (const shaderBlock of packageDescriptor.blocks) {
            if (!shaderBlock.source) continue;
            try {
                engine.validateCustomShader(shaderBlock.source);
            } catch (error) {
                throw new Error(`${shaderBlock.file}: ${error.message}`);
            }
        }
    }

    // The evaluation time of the thread running the block: the timeline time, mapped through local time blocks
    // (not the legacy hidden time blocks, which never applied to PenFX).
    _timelineTime (util = null) {
        const time = getEvaluationTime(this.vm && this.vm.runtime, util, {reader: 'timeline'});
        return Number.isFinite(time) ? time : 0;
    }

    _timelineFrame (util = null, time = this._timelineTime(util)) {
        const timeline = this.vm && this.vm.runtime && this.vm.runtime.movieAssetManager &&
            this.vm.runtime.movieAssetManager.timeline;
        const frameRate = timeline && Number(timeline.framerate);
        return Math.round(time * (Number.isFinite(frameRate) ? frameRate : 30));
    }

    async _refreshBlocks () {
        const extensionManager = this.vm && this.vm.extensionManager;
        if (!extensionManager || typeof extensionManager.refreshBlocks !== 'function') return;
        if (typeof extensionManager.isExtensionLoaded === 'function' && !extensionManager.isExtensionLoaded('penfx')) {
            return;
        }
        await extensionManager.refreshBlocks('penfx');
    }

    // Plugins register several packages while they activate; rebuild the toolbox once afterwards.
    _scheduleRefresh () {
        if (this.refreshPromise) return this.refreshPromise;
        this.refreshPromise = Promise.resolve()
            .then(() => {
                this.refreshPromise = null;
                return this._refreshBlocks();
            })
            .catch(error => {
                this.refreshPromise = null;
                console.error('[Pen FX] Could not refresh blocks:', error);
            });
        return this.refreshPromise;
    }

    async restorePackages (serializedPackages) {
        const packages = [];
        this.unavailablePackages = [];
        if (Array.isArray(serializedPackages)) {
            for (const descriptor of serializedPackages) {
                try {
                    const normalized = normalizePackage(descriptor);
                    if (this.pluginPackages.has(normalized.id)) {
                        throw new Error(`Package id ${normalized.id} is used by an installed plugin.`);
                    }
                    packages.push(normalized);
                } catch (error) {
                    console.error('[Pen FX] Could not restore custom shader package:', error);
                }
            }
        }
        this._rebind(packages);
        if (this.unavailablePackages.length) {
            console.warn('[Pen FX] Some custom shader packages need a plugin that is not installed:',
                this.unavailablePackages.map(descriptor => descriptor.id).join(', '));
        }
        await this._refreshBlocks();
    }

    async importZip (data, archiveName) {
        const packageDescriptor = await parseShaderZip(data, archiveName);
        if (this.pluginPackages.has(packageDescriptor.id)) {
            throw new Error(`${packageDescriptor.id} is used by an installed plugin.`);
        }
        this._assertImplementations(packageDescriptor);
        const engine = this.penFX._getEngine();
        this._validatePackageShaders(engine, packageDescriptor);
        const packages = this._customPackages().filter(existing => existing.id !== packageDescriptor.id);
        packages.push(packageDescriptor);
        await this._commitCustomPackages(packages);
        return packageDescriptor;
    }

    deleteShaderPackage (packageId) {
        const packageDescriptor = this.packages.get(packageId);
        if (!packageDescriptor || packageDescriptor.isPlugin) return Promise.resolve(false);
        if (typeof window !== 'undefined' && typeof window.confirm === 'function' &&
            // eslint-disable-next-line no-alert
            !window.confirm(`Delete custom shader package "${packageDescriptor.name}"?`)) {
            return Promise.resolve(false);
        }

        const remaining = this._customPackages().filter(existing => existing.id !== packageDescriptor.id);
        const pendingRefresh = this._commitCustomPackages(remaining)
            .then(() => true)
            .catch(error => {
                console.error('[Pen FX] Could not delete custom shader package:', error);
                return false;
            });
        const movieAssetManager = this.vm && this.vm.runtime && this.vm.runtime.movieAssetManager;
        if (movieAssetManager && typeof movieAssetManager.runWithoutWaiting === 'function') {
            movieAssetManager.runWithoutWaiting(pendingRefresh);
        }
        return pendingRefresh;
    }

    openImportPicker () {
        if (typeof document === 'undefined' || !document.body) return;
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.zip,application/zip,application/x-zip-compressed';
        input.hidden = true;
        const cleanup = () => {
            if (input.parentNode) input.parentNode.removeChild(input);
        };
        input.addEventListener('change', () => {
            const file = input.files && input.files[0];
            cleanup();
            if (!file) return;
            readBlobAsArrayBuffer(file)
                .then(data => this.importZip(data, file.name))
                .catch(error => {
                    console.error('[Pen FX] Shader import failed:', error);
                    if (typeof window !== 'undefined' && typeof window.alert === 'function') {
                        // eslint-disable-next-line no-alert
                        window.alert(`Shader import failed.\n\n${error.message}`);
                    }
                });
        }, {once: true});
        document.body.appendChild(input);
        input.click();
        if (typeof window !== 'undefined') {
            window.addEventListener('focus', () => setTimeout(cleanup, 0), {once: true});
        }
    }
}

export {
    CUSTOM_SHADER_PROJECT_KEY,
    DEFAULT_SHADER_SOURCE,
    PenFXCustomShaderManager,
    menuNameFor,
    opcodeFor,
    programNameFor
};
export default PenFXCustomShaderManager;
