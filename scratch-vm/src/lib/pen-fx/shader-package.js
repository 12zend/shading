import JSZip from '@turbowarp/jszip';
import {programSources as coreProgramSources} from 'scratch-render/src/pen-fx/shaders';
import {getRegisteredProgramNames} from 'scratch-render/src/pen-fx/engine';
import {boolean} from './helpers';
import {inferShaderInputs} from 'scratch-render/src/pen-fx/shader-uniforms';

// The shader package format: validation of package descriptors and reading of shader zips. custom-shaders.js binds
// valid packages to blocks. Nothing here touches the VM or the renderer.

const CUSTOM_SHADER_FORMAT = 'shading.app/penfx-shader';
const CUSTOM_SHADER_VERSION = 2;
// Effects that used to ship with the app kept their menus under this package id. Plugin packages that restore
// those blocks register with it as their menu namespace so saved projects keep their menu opcodes.
const DEFAULT_SHADER_PACKAGE_ID = 'penfx-builtins';
const CORE_PACKAGE_ID = 'penfx-core';
const MAX_ARCHIVE_BYTES = 10 * 1024 * 1024;
const MAX_ARCHIVE_FILES = 128;
const MAX_MANIFEST_CHARACTERS = 256 * 1024;
const MAX_SHADER_CHARACTERS = 512 * 1024;
const MAX_TOTAL_SHADER_CHARACTERS = 4 * 1024 * 1024;
const MAX_BLOCKS = 64;
const MAX_INPUTS = 24;
// Plugin packages come from code the user already chose to run, so they may be larger than an imported zip.
const MAX_PLUGIN_BLOCKS = 4096;
const MAX_PLUGIN_INPUTS = 128;
const MAX_PROGRAMS = 64;
const MAX_PRESETS = 64;
const MAX_PLUGIN_PRESETS = 256;
const STANDARD_UNIFORMS = new Set(['u_image', 'u_resolution', 'u_time', 'u_frame']);
const INPUT_TYPES = new Set(['angle', 'boolean', 'color', 'costume', 'integer', 'menu', 'number', 'string']);
const BLOCK_TYPES = new Set(['command', 'reporter']);
// Programs of the core and of plugins that a package may replace for its own blocks.
const bindableProgramNames = () => new Set(Object.keys(coreProgramSources).concat(getRegisteredProgramNames()));

const isMissing = value => value === null || typeof value === 'undefined';

const cloneJSON = value => JSON.parse(JSON.stringify(value));

const humanize = value => String(value || '')
    .replace(/\.glsl$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const slug = value => humanize(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'shader';

const hashText = value => {
    let hash = 2166136261;
    const text = String(value || '');
    for (let index = 0; index < text.length; index++) {
        hash ^= text.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
};

const assertString = (value, label, maximum = 120) => {
    const text = String(value || '').trim();
    if (!text) throw new Error(`${label} is required.`);
    if (text.length > maximum) throw new Error(`${label} must be ${maximum} characters or fewer.`);
    return text;
};

const normalizeId = (value, label) => {
    const id = assertString(value, label, 48).toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) {
        throw new Error(`${label} must use lowercase letters, numbers, and hyphens.`);
    }
    return id;
};

const normalizePath = (value, label) => {
    const path = assertString(value, label, 240)
        .replace(/\\/g, '/')
        .replace(/^\.\//, '');
    const parts = path.split('/');
    if (path.startsWith('/') || parts.some(part => !part || part === '.' || part === '..')) {
        throw new Error(`${label} must be a relative path without dot segments.`);
    }
    return parts.join('/');
};

const dirname = path => {
    const index = path.lastIndexOf('/');
    return index < 0 ? '' : path.slice(0, index);
};

const joinPath = (root, relative) => (root ? `${root}/${relative}` : relative);

const normalizeNumber = (value, fallback, label) => {
    const result = typeof value === 'undefined' ? fallback : Number(value);
    if (!Number.isFinite(result)) throw new Error(`${label} must be a finite number.`);
    return result;
};

const normalizeInput = (rawInput, blockLabel, shaderInput = true, trusted = false) => {
    if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
        throw new Error(`${blockLabel} has an invalid input.`);
    }
    const id = assertString(rawInput.id, `${blockLabel} input id`, 32).toUpperCase();
    if (!/^[A-Z][A-Z0-9_]*$/.test(id)) {
        throw new Error(`${blockLabel} input id ${id} must use A-Z, 0-9, and underscores.`);
    }
    const type = String(rawInput.type || 'number').toLowerCase();
    if (!INPUT_TYPES.has(type)) throw new Error(`${blockLabel} input ${id} has unsupported type ${type}.`);
    if (shaderInput && (type === 'string' || type === 'costume')) {
        throw new Error(`${blockLabel} input ${id} type ${type} requires a PenFX implementation.`);
    }
    const label = assertString(rawInput.label || humanize(id), `${blockLabel} input ${id} label`, 48);
    const result = {
        id,
        label,
        type
    };
    if (shaderInput) {
        const uniform = assertString(
            rawInput.uniform || `u_${id.toLowerCase()}`,
            `${blockLabel} input ${id} uniform`,
            64
        );
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(uniform) || STANDARD_UNIFORMS.has(uniform)) {
            throw new Error(`${blockLabel} input ${id} has invalid or reserved uniform ${uniform}.`);
        }
        result.uniform = uniform;
        if (typeof rawInput.uniformType !== 'undefined') {
            result.uniformType = assertString(
                rawInput.uniformType,
                `${blockLabel} input ${id} uniform type`,
                16
            );
        }
        if (typeof rawInput.component !== 'undefined' || typeof rawInput.vectorSize !== 'undefined') {
            const component = Number(rawInput.component);
            const vectorSize = Number(rawInput.vectorSize);
            if (!Number.isInteger(vectorSize) || vectorSize < 2 || vectorSize > 4 ||
                !Number.isInteger(component) || component < 0 || component >= vectorSize) {
                throw new Error(`${blockLabel} input ${id} has invalid vector component metadata.`);
            }
            result.component = component;
            result.vectorSize = vectorSize;
        }
    }
    if (type === 'menu') {
        if (!Array.isArray(rawInput.items) || rawInput.items.length < 1 || rawInput.items.length > 32) {
            throw new Error(`${blockLabel} input ${id} must define 1 to 32 menu items.`);
        }
        result.items = rawInput.items.map((item, index) => assertString(
            item,
            `${blockLabel} input ${id} menu item ${index + 1}`,
            64
        ));
        if (new Set(result.items).size !== result.items.length) {
            throw new Error(`${blockLabel} input ${id} menu items must be unique.`);
        }
        result.defaultValue = typeof rawInput.defaultValue === 'undefined' ?
            result.items[0] : String(rawInput.defaultValue);
        if (!result.items.includes(result.defaultValue)) {
            throw new Error(`${blockLabel} input ${id} defaultValue must be one of its menu items.`);
        }
    } else if (type === 'color') {
        result.defaultValue = String(rawInput.defaultValue || '#ffffff');
        if (!/^#[0-9a-f]{6}$/i.test(result.defaultValue)) {
            throw new Error(`${blockLabel} input ${id} defaultValue must be a six-digit hex color.`);
        }
    } else if (type === 'boolean') {
        result.defaultValue = typeof rawInput.defaultValue === 'undefined' ? false : boolean(rawInput.defaultValue);
    } else if (type === 'string' || type === 'costume') {
        result.defaultValue = typeof rawInput.defaultValue === 'undefined' ? '' : String(rawInput.defaultValue);
        // A plugin can attach one of its own dynamic menus (for example a list of project assets).
        if (trusted && type === 'string' && typeof rawInput.menu !== 'undefined') {
            const menu = assertString(rawInput.menu, `${blockLabel} input ${id} menu`, 64);
            if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(menu)) throw new Error(`${blockLabel} input ${id} menu is invalid.`);
            result.menu = menu;
        }
    } else {
        result.defaultValue = normalizeNumber(rawInput.defaultValue, 0, `${blockLabel} input ${id} defaultValue`);
        if (shaderInput) {
            result.scale = normalizeNumber(rawInput.scale, 1, `${blockLabel} input ${id} scale`);
            result.offset = normalizeNumber(rawInput.offset, 0, `${blockLabel} input ${id} offset`);
        }
    }
    return result;
};

// Presets fill several inputs of a block at once from a menu in the editor. They only change the inputs they list;
// the block itself always runs on its inputs, so a preset never has to be saved with the project.
const normalizePresetValue = (input, value, label) => {
    if (input.type === 'menu') {
        const item = String(value);
        if (!input.items.includes(item)) throw new Error(`${label} must be one of the input's menu items.`);
        return item;
    }
    if (input.type === 'color') {
        const hex = String(value);
        if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`${label} must be a six-digit hex color.`);
        return hex;
    }
    // Boolean inputs have no field to write into.
    if (input.type === 'boolean') throw new Error(`${label} cannot be set by a preset.`);
    if (input.type === 'string' || input.type === 'costume') return assertString(value, label, 1024);
    return normalizeNumber(value, NaN, label);
};

const normalizePresets = (rawPresets, inputs, blockLabel, trusted) => {
    const maximum = trusted ? MAX_PLUGIN_PRESETS : MAX_PRESETS;
    if (!Array.isArray(rawPresets) || rawPresets.length > maximum) {
        throw new Error(`${blockLabel} must define no more than ${maximum} presets.`);
    }
    const inputsById = new Map(inputs.map(input => [input.id, input]));
    const usedIds = new Set();
    return rawPresets.map(rawPreset => {
        if (!rawPreset || typeof rawPreset !== 'object' || Array.isArray(rawPreset)) {
            throw new Error(`${blockLabel} has an invalid preset.`);
        }
        const id = normalizeId(rawPreset.id || slug(rawPreset.name), `${blockLabel} preset id`);
        if (usedIds.has(id)) throw new Error(`${blockLabel} has a duplicate preset id: ${id}.`);
        usedIds.add(id);
        const name = assertString(rawPreset.name || humanize(id), `${blockLabel} preset ${id} name`, 64);
        const rawValues = rawPreset.values;
        if (!rawValues || typeof rawValues !== 'object' || Array.isArray(rawValues) || !Object.keys(rawValues).length) {
            throw new Error(`${blockLabel} preset ${id} must set at least one input.`);
        }
        const values = {};
        for (const key of Object.keys(rawValues)) {
            const input = inputsById.get(key);
            if (!input) throw new Error(`${blockLabel} preset ${id} sets unknown input ${key}.`);
            values[key] = normalizePresetValue(input, rawValues[key], `${blockLabel} preset ${id} input ${key}`);
        }
        return {id, name, values};
    });
};

const normalizeBlock = (rawBlock, source, usedIds, trusted = false) => {
    if (!rawBlock || typeof rawBlock !== 'object' || Array.isArray(rawBlock)) {
        throw new Error('Each shader block must be an object.');
    }
    const id = normalizeId(rawBlock.id, 'Shader block id');
    if (usedIds.has(id)) throw new Error(`Duplicate shader block id: ${id}.`);
    usedIds.add(id);
    const name = assertString(rawBlock.name || humanize(id), `Shader block ${id} name`, 64);
    let implementation = null;
    if (!isMissing(rawBlock.implementation)) {
        if (!rawBlock.implementation || typeof rawBlock.implementation !== 'object' ||
            Array.isArray(rawBlock.implementation) || rawBlock.implementation.type !== 'penfx') {
            throw new Error(`Shader block ${id} has an invalid implementation.`);
        }
        const implementationOpcode = assertString(
            rawBlock.implementation.opcode,
            `Shader block ${id} implementation opcode`,
            64
        );
        if (!/^[A-Za-z][A-Za-z0-9]*$/.test(implementationOpcode)) {
            throw new Error(`Shader block ${id} implementation opcode is invalid.`);
        }
        implementation = {type: 'penfx', opcode: implementationOpcode};
    }
    let file = null;
    if (!implementation || !isMissing(rawBlock.file)) {
        file = normalizePath(rawBlock.file || `${id}.glsl`, `Shader block ${id} file`);
        if (!/\.glsl$/i.test(file)) throw new Error(`Shader block ${id} file must end in .glsl.`);
    }
    const inputs = typeof rawBlock.inputs === 'undefined' ? [] : rawBlock.inputs;
    const maxInputs = trusted ? MAX_PLUGIN_INPUTS : MAX_INPUTS;
    if (!Array.isArray(inputs) || inputs.length > maxInputs) {
        throw new Error(`Shader block ${id} must define no more than ${maxInputs} inputs.`);
    }
    const normalizedInputs = inputs.map(input => normalizeInput(input, `Shader block ${id}`, !implementation, trusted));
    if (new Set(normalizedInputs.map(input => input.id)).size !== normalizedInputs.length) {
        throw new Error(`Shader block ${id} input ids must be unique.`);
    }
    if (!implementation) {
        const uniformInputs = new Map();
        for (const input of normalizedInputs) {
            const componentKey = typeof input.component === 'undefined' ? 'scalar' : String(input.component);
            if (!uniformInputs.has(input.uniform)) uniformInputs.set(input.uniform, new Set());
            const components = uniformInputs.get(input.uniform);
            if (components.has(componentKey) || (componentKey === 'scalar' && components.size) ||
                (componentKey !== 'scalar' && components.has('scalar'))) {
                throw new Error(`Shader block ${id} uniform inputs must be unique.`);
            }
            components.add(componentKey);
        }
    }
    const generatedText = [name].concat(normalizedInputs.map(input => `${input.label}: [${input.id}]`)).join(' ');
    const text = assertString(rawBlock.text || generatedText, `Shader block ${id} text`,
        trusted ? 8192 : 1024);
    const placeholders = [];
    const placeholderPattern = /\[([A-Z][A-Z0-9_]*)\]/g;
    let placeholderMatch = placeholderPattern.exec(text);
    while (placeholderMatch) {
        placeholders.push(placeholderMatch[1]);
        placeholderMatch = placeholderPattern.exec(text);
    }
    const inputIds = normalizedInputs.map(input => input.id);
    if (placeholders.some(placeholder => !inputIds.includes(placeholder)) ||
        inputIds.some(inputId => !placeholders.includes(inputId))) {
        throw new Error(`Shader block ${id} text placeholders must match its input ids.`);
    }
    let fragmentSource = null;
    if (!implementation || !isMissing(source)) {
        fragmentSource = assertString(source, `Shader block ${id} GLSL`, MAX_SHADER_CHARACTERS);
        if (fragmentSource.indexOf('\0') !== -1) throw new Error(`Shader block ${id} GLSL contains a null byte.`);
        if (!/\bvoid\s+main\s*\(/.test(fragmentSource)) {
            throw new Error(`Shader block ${id} GLSL must define void main().`);
        }
    }
    const blockType = String(rawBlock.blockType || 'command').toLowerCase();
    if (!BLOCK_TYPES.has(blockType) || (!implementation && blockType !== 'command')) {
        throw new Error(`Shader block ${id} has unsupported block type ${blockType}.`);
    }
    let groupEffectScope = null;
    if (typeof rawBlock.groupEffectScope !== 'undefined' && rawBlock.groupEffectScope !== null) {
        groupEffectScope = String(rawBlock.groupEffectScope).toLowerCase();
        if (groupEffectScope !== 'expanded') {
            throw new Error(`Shader block ${id} has unsupported groupEffectScope ${rawBlock.groupEffectScope}.`);
        }
    }
    const opcode = isMissing(rawBlock.opcode) ? null : assertString(rawBlock.opcode, `Shader block ${id} opcode`, 64);
    if (opcode && (!implementation || !/^[A-Za-z][A-Za-z0-9]*$/.test(opcode))) {
        throw new Error(`Shader block ${id} has an invalid compatibility opcode.`);
    }
    const normalizedBlock = {
        id,
        name,
        text,
        file,
        source: fragmentSource === null ? null : fragmentSource.replace(/\r\n?/g, '\n'),
        inputs: normalizedInputs,
        implementation,
        opcode,
        blockType,
        separatorBefore: rawBlock.separatorBefore === true,
        editorManaged: rawBlock.editorManaged === true,
        autoInputs: rawBlock.autoInputs === true
    };
    if (groupEffectScope) normalizedBlock.groupEffectScope = groupEffectScope;
    if (typeof rawBlock.presets !== 'undefined') {
        const presets = normalizePresets(rawBlock.presets, normalizedInputs, `Shader block ${id}`, trusted);
        if (presets.length) normalizedBlock.presets = presets;
    }
    return normalizedBlock;
};

const normalizeProgram = (rawProgram, source, usedIds) => {
    if (!rawProgram || typeof rawProgram !== 'object' || Array.isArray(rawProgram)) {
        throw new Error('Each shader program must be an object.');
    }
    const id = normalizeId(rawProgram.id, 'Shader program id');
    if (usedIds.has(id)) throw new Error(`Duplicate shader program id: ${id}.`);
    usedIds.add(id);
    const file = normalizePath(rawProgram.file || `${id}.glsl`, `Shader program ${id} file`);
    if (!/\.glsl$/i.test(file)) throw new Error(`Shader program ${id} file must end in .glsl.`);
    const fragmentSource = assertString(source, `Shader program ${id} GLSL`, MAX_SHADER_CHARACTERS);
    if (fragmentSource.indexOf('\0') !== -1 || !/\bvoid\s+main\s*\(/.test(fragmentSource)) {
        throw new Error(`Shader program ${id} must contain a valid fragment shader with void main().`);
    }
    let bind = null;
    if (!isMissing(rawProgram.bind)) {
        bind = assertString(rawProgram.bind, `Shader program ${id} bind`, 64);
        if (!/^[A-Za-z][A-Za-z0-9]*$/.test(bind) || !bindableProgramNames().has(bind)) {
            throw new Error(`Shader program ${id} cannot bind to ${bind}.`);
        }
    }
    return {id, file, source: fragmentSource.replace(/\r\n?/g, '\n'), bind};
};

/**
 * Validate a PenFX shader package.
 * @param {object} rawPackage Package descriptor (manifest with inline sources).
 * @param {object} [options] Options.
 * @param {boolean} [options.trusted] Package registered by an installed plugin: larger limits and compatibility
 * opcodes are allowed. Imported zips and project data are never trusted.
 * @returns {object} Normalized descriptor.
 */
const normalizePackage = (rawPackage, options = {}) => {
    const trusted = options.trusted === true;
    if (!rawPackage || typeof rawPackage !== 'object' || Array.isArray(rawPackage)) {
        throw new Error('Shader package descriptor must be an object.');
    }
    if (rawPackage.format !== CUSTOM_SHADER_FORMAT) {
        throw new Error(`Shader package format must be ${CUSTOM_SHADER_FORMAT}.`);
    }
    const version = Number(rawPackage.version);
    if (version !== 1 && version !== CUSTOM_SHADER_VERSION) {
        throw new Error(`Unsupported shader package version: ${rawPackage.version}.`);
    }
    const id = normalizeId(rawPackage.id, 'Shader package id');
    const name = assertString(rawPackage.name || humanize(id), 'Shader package name', 64);
    const maxBlocks = trusted ? MAX_PLUGIN_BLOCKS : MAX_BLOCKS;
    if (!Array.isArray(rawPackage.blocks) || rawPackage.blocks.length < 1 || rawPackage.blocks.length > maxBlocks) {
        throw new Error(`Shader package must define 1 to ${maxBlocks} blocks.`);
    }
    const usedIds = new Set();
    const blocks = rawPackage.blocks.map(rawBlock => normalizeBlock(rawBlock, rawBlock.source, usedIds, trusted));
    const rawPrograms = typeof rawPackage.programs === 'undefined' ? [] : rawPackage.programs;
    if (!Array.isArray(rawPrograms) || rawPrograms.length > MAX_PROGRAMS || (version === 1 && rawPrograms.length)) {
        throw new Error(`Shader package must define no more than ${MAX_PROGRAMS} programs.`);
    }
    const usedProgramIds = new Set();
    const programs = rawPrograms.map(rawProgram => normalizeProgram(
        rawProgram,
        rawProgram.source,
        usedProgramIds
    ));
    if (version === 1 && blocks.some(block => block.implementation)) {
        throw new Error('Shader package version 1 does not support implementations.');
    }
    // Implementations are provided by plugins; availability is checked when the package is bound.
    if (!trusted && blocks.some(block => block.opcode)) {
        throw new Error('Compatibility opcodes are reserved for packages registered by plugins.');
    }
    if (!trusted && (id === DEFAULT_SHADER_PACKAGE_ID || id === CORE_PACKAGE_ID)) {
        throw new Error(`${id} is reserved for shading.app.`);
    }
    const totalCharacters = blocks.reduce((total, block) => total + (block.source || '').length, 0) +
        programs.reduce((total, program) => total + program.source.length, 0);
    if (totalCharacters > MAX_TOTAL_SHADER_CHARACTERS) {
        throw new Error('Shader package GLSL is too large.');
    }
    return {
        format: CUSTOM_SHADER_FORMAT,
        version,
        id,
        name,
        programs,
        blocks
    };
};

const entryUncompressedSize = entry => {
    const size = entry && entry._data && entry._data.uncompressedSize;
    return Number.isFinite(size) ? size : 0;
};

const readEntryText = async (entry, maximum, label) => {
    if (entryUncompressedSize(entry) > maximum * 4) throw new Error(`${label} is too large.`);
    const text = await entry.async('string');
    if (text.length > maximum) throw new Error(`${label} is too large.`);
    return text;
};

const parseShaderZip = async (data, archiveName = 'shader.zip') => {
    const byteLength = data && (typeof data.byteLength === 'undefined' ? data.size : data.byteLength);
    if (Number.isFinite(byteLength) && byteLength > MAX_ARCHIVE_BYTES) {
        throw new Error('Shader zip must be 10 MB or smaller.');
    }
    const zip = await JSZip.loadAsync(data);
    const entries = Object.values(zip.files).filter(entry => !entry.dir && !/^__MACOSX\//.test(entry.name));
    if (entries.length > MAX_ARCHIVE_FILES) throw new Error('Shader zip contains too many files.');
    const declaredSize = entries.reduce((total, entry) => total + entryUncompressedSize(entry), 0);
    if (declaredSize > MAX_TOTAL_SHADER_CHARACTERS * 4) throw new Error('Shader zip expands to too much data.');
    const entryMap = new Map();
    entries.forEach(entry => {
        const path = normalizePath(entry.name, 'Zip entry path');
        entryMap.set(path, entry);
    });
    let totalCharacters = 0;
    const readShader = async (entry, label) => {
        const source = await readEntryText(entry, MAX_SHADER_CHARACTERS, label);
        totalCharacters += source.length;
        if (totalCharacters > MAX_TOTAL_SHADER_CHARACTERS) throw new Error('Shader package GLSL is too large.');
        return source;
    };
    const manifests = entries.filter(entry => /(^|\/)shading-shader\.json$/i.test(entry.name));
    if (manifests.length > 1) throw new Error('Shader zip must contain only one shading-shader.json.');

    if (!manifests.length) {
        const shaderEntries = entries.filter(entry => /\.glsl$/i.test(entry.name));
        if (!shaderEntries.length) throw new Error('Shader zip does not contain a .glsl file.');
        if (shaderEntries.length > MAX_BLOCKS) {
            throw new Error(`Shader zip contains more than ${MAX_BLOCKS} GLSL files.`);
        }
        const blocks = [];
        const usedIds = new Set();
        for (const entry of shaderEntries) {
            const source = await readShader(entry, entry.name);
            let id = slug(entry.name.replace(/\.glsl$/i, ''));
            if (usedIds.has(id)) id = `${id.slice(0, 39)}-${hashText(entry.name).slice(0, 8)}`;
            usedIds.add(id);
            blocks.push({
                id,
                name: humanize(entry.name.split('/').pop()),
                file: normalizePath(entry.name, 'GLSL file path'),
                source,
                inputs: inferShaderInputs(source, MAX_INPUTS),
                editorManaged: true,
                autoInputs: true
            });
        }
        const baseName = String(archiveName || 'shader.zip').replace(/\.zip$/i, '');
        return normalizePackage({
            format: CUSTOM_SHADER_FORMAT,
            version: CUSTOM_SHADER_VERSION,
            id: `${slug(baseName).slice(0, 39)}-${hashText(blocks.map(block => block.file).join('|')).slice(0, 8)}`,
            name: humanize(baseName) || 'Imported shaders',
            blocks
        });
    }

    const manifestPath = normalizePath(manifests[0].name, 'Manifest path');
    const manifestRoot = dirname(manifestPath);
    const manifestText = await readEntryText(manifests[0], MAX_MANIFEST_CHARACTERS, manifestPath);
    let manifest;
    try {
        manifest = JSON.parse(manifestText);
    } catch (error) {
        throw new Error(`Could not parse ${manifestPath}: ${error.message}`);
    }
    if (!manifest || !Array.isArray(manifest.blocks)) {
        throw new Error(`${manifestPath} must contain a blocks array.`);
    }
    // A block or program of the manifest with the GLSL its file holds.
    const withSource = async (item, label) => {
        const file = normalizePath(item && item.file, label);
        const entry = entryMap.get(joinPath(manifestRoot, file));
        if (!entry) throw new Error(`Shader file not found in zip: ${file}.`);
        return Object.assign({}, item, {file, source: await readShader(entry, file)});
    };
    const hydrated = Object.assign({}, manifest, {blocks: [], programs: []});
    for (const rawBlock of manifest.blocks) {
        if (rawBlock && rawBlock.implementation && typeof rawBlock.file === 'undefined') {
            hydrated.blocks.push(Object.assign({}, rawBlock));
        } else {
            hydrated.blocks.push(await withSource(rawBlock, 'Shader block file'));
        }
    }
    const manifestPrograms = typeof manifest.programs === 'undefined' ? [] : manifest.programs;
    if (!Array.isArray(manifestPrograms)) throw new Error(`${manifestPath} programs must be an array.`);
    for (const rawProgram of manifestPrograms) {
        hydrated.programs.push(await withSource(rawProgram, 'Shader program file'));
    }
    return normalizePackage(hydrated);
};

export {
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
};
