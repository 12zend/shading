import {
    COSTUME_GROUP_SOURCE,
    DRAW_SOURCES,
    SOUND_SOURCE,
    decodeDrawAsset,
    encodeDrawAsset
} from '../../scratch-vm/src/lib/object-blocks';
import {DEFAULT_FONTS} from './default-fonts';
import log from './log';

// The media a draw block can show: listing it, storing the chosen one in the block, importing and deleting it.
// object-media-picker.js is the dropdown that presents it.

const IMPORT_VALUE = '__movie_import__';
// The draw block's media is a reporter-accepting menu input, so variables and other reporters can choose it.
const DRAW_MEDIA_MENU = 'objects_menu_media';
const SOURCE_LABELS = {
    costume: 'Costume',
    [COSTUME_GROUP_SOURCE]: 'Costume group',
    model: 'Model',
    [SOUND_SOURCE]: 'Sound',
    text: 'Font',
    video: 'Video'
};
const IMPORT_ACCEPT = [
    '.svg', '.png', '.bmp', '.jpg', '.jpeg', '.jfif', '.webp', '.gif', '.exr',
    '.mp4', '.webm', '.ogv', '.mov',
    '.ttf', '.otf', '.woff', '.woff2',
    '.wav', '.mp3', '.ogg', '.oga', '.flac', '.aac', '.m4a',
    '.glb', '.pmx', '.fbx', '.obj', '.mtl',
    '.spa', '.sph', '.tga', '.vmd', '.vpd'
].join(',');
const FONT_IMPORT_ACCEPT = '.ttf,.otf,.woff,.woff2';

const getFieldSourceBlock = field => {
    if (field && typeof field.getSourceBlock === 'function') return field.getSourceBlock();
    return field && field.sourceBlock_;
};

const getDrawBlock = block => {
    if (block && block.type === DRAW_MEDIA_MENU && typeof block.getParent === 'function') {
        return block.getParent() || block;
    }
    return block;
};

const getDrawAssetValue = block => {
    if (!block) return '';
    if (typeof block.getDrawAssetValue_ === 'function') return block.getDrawAssetValue_();
    return block.getFieldValue('ASSET');
};

/**
 * Fonts that text can be drawn with: the generic families, the bundled default fonts and the project's fonts.
 * @param {object} vm VM.
 * @returns {Array<object>} {name, value, family?, deletable?, index?}; value is what a draw stores.
 */
const getTextFontOptions = vm => {
    const fonts = [
        {name: 'Sans Serif', value: 'sans-serif'},
        {name: 'Serif', value: 'serif'},
        {name: 'Monospace', value: 'monospace'},
        ...DEFAULT_FONTS.map(font => ({name: font.name, value: font.name}))
    ];
    const fontManager = vm && vm.runtime && vm.runtime.fontManager;
    if (fontManager && typeof fontManager.getFonts === 'function') {
        fontManager.getFonts().forEach((font, index) => fonts.push({
            deletable: true,
            family: font.family || font.name,
            index,
            name: font.name,
            value: font.name
        }));
    }
    return fonts;
};

const getAssetItems = vm => {
    // Read the live VM each time the picker is opened so Costume tab edits are reflected here.
    const items = [];
    const addItems = (source, assets, makeItem = () => ({})) => {
        assets.forEach((asset, index) => {
            const name = typeof asset === 'string' ? asset : asset.name;
            if (!name) return;
            items.push(Object.assign({
                deletable: false,
                index,
                label: SOURCE_LABELS[source],
                name,
                source,
                value: encodeDrawAsset(source, name)
            }, makeItem(asset, index)));
        });
    };

    const target = vm.editingTarget;
    const manager = vm.runtime && vm.runtime.movieAssetManager;
    if (target && typeof target.getCostumes === 'function') {
        const costumes = target.getCostumes();
        addItems('costume', costumes, costume => {
            let previewUrl = '';
            try {
                if (costume.asset && typeof costume.asset.encodeDataURI === 'function') {
                    previewUrl = costume.asset.encodeDataURI();
                }
            } catch (error) { // A missing preview must not make the media itself unavailable.
                log.warn(error);
            }
            return {
                assetId: costume.assetId,
                costume,
                deletable: costumes.length > 1,
                details: costume.size ? `${Math.ceil(costume.size[0] / (costume.bitmapResolution || 1))} × ${
                    Math.ceil(costume.size[1] / (costume.bitmapResolution || 1))}` : '',
                previewType: 'image',
                previewUrl
            };
        });
        if (manager && typeof manager.getCostumeGroups === 'function') {
            const groups = manager.getCostumeGroups(target);
            addItems(COSTUME_GROUP_SOURCE, groups, group => {
                const groupCostumes = typeof manager.getCostumeGroupCostumes === 'function' ?
                    manager.getCostumeGroupCostumes(target, group) : [];
                const firstCostume = groupCostumes[0];
                let previewUrl = '';
                try {
                    if (firstCostume && firstCostume.asset &&
                        typeof firstCostume.asset.encodeDataURI === 'function') {
                        previewUrl = firstCostume.asset.encodeDataURI();
                    }
                } catch (error) { // A missing preview must not make the group unavailable.
                    log.warn(error);
                }
                return {
                    deletable: true,
                    details: `${groupCostumes.length || (group.costumeAssetIds || []).length} frames`,
                    group,
                    previewType: 'image',
                    previewUrl
                };
            });
        }
    }
    if (manager && target) {
        addItems('video', manager.getVideos(target), video => ({
            deletable: true,
            previewType: 'video',
            previewUrl: video.url
        }));
        addItems('model', manager.getModels(target), model => ({
            deletable: true,
            model,
            previewType: 'model'
        }));
    }
    if (target && typeof target.getSounds === 'function') {
        addItems(SOUND_SOURCE, target.getSounds(), sound => ({
            deletable: true,
            details: sound.sampleCount && sound.rate ? `${(sound.sampleCount / sound.rate).toFixed(1)} s` : '',
            previewType: 'sound'
        }));
    }

    getTextFontOptions(vm).forEach(font => items.push({
        family: font.family || font.value,
        label: SOURCE_LABELS.text,
        name: font.name,
        previewType: 'font',
        source: 'text',
        value: encodeDrawAsset('text', font.value),
        deletable: Boolean(font.deletable),
        index: font.index
    }));

    return items;
};

/**
 * Font picker items: the same font cards the draw picker shows, but a font menu stores the plain font value.
 * @param {object} vm VM.
 * @returns {Array<object>} Picker items.
 */
const getFontItems = vm => getTextFontOptions(vm).map(font => ({
    deletable: Boolean(font.deletable),
    family: font.family || font.value,
    index: font.index,
    label: SOURCE_LABELS.text,
    name: font.name,
    previewType: 'font',
    source: 'text',
    value: font.value
}));

const getAssetOptions = vm => [
    ['Import', IMPORT_VALUE],
    ...getAssetItems(vm).map(item => [`${item.label}: ${item.name}`, item.value])
];

const modelHasFrames = model => {
    if (!model) return false;
    return (Array.isArray(model.motions) &&
        model.motions.some(motion => Number(motion && motion.frameCount) > 0)) ||
        Number(model.animationCount) > 0;
};

const normalizeVideoMode = mode => (
    String(mode || '').toLowerCase() === 'video' ? 'video' : 'sequence'
);

const drawSelectionUsesFrame = (vm, source, asset, videoMode = 'sequence') => {
    if (source === COSTUME_GROUP_SOURCE) return true;
    if (source === 'video') return normalizeVideoMode(videoMode) === 'sequence';
    if (source !== 'model') return false;
    const manager = vm.runtime && vm.runtime.movieAssetManager;
    const target = vm.editingTarget;
    if (!manager || !target || typeof manager.getModels !== 'function') return false;
    return modelHasFrames(manager.getModels(target).find(model => model.name === asset));
};

const getDrawInputVisibility = (vm, source, asset, videoMode) => {
    const isVideo = source === 'video';
    const isSound = source === SOUND_SOURCE;
    const normalizedMode = normalizeVideoMode(videoMode);
    const playsVideo = isVideo && normalizedMode === 'video';
    return {
        frame: drawSelectionUsesFrame(vm, source, asset, normalizedMode),
        speed: playsVideo || isSound,
        text: source === 'text',
        // A sound has no picture, so its layer only keeps the speed, volume and time inputs.
        transform: !isSound,
        videoMode: isVideo,
        volume: playsVideo || isSound
    };
};

const isCostumeItem = item => item && (
    item.source === 'costume' || item.source === COSTUME_GROUP_SOURCE
);

const matchesFilter = (item, filter) => {
    if (filter === 'all') return true;
    return filter === 'costume' ? isCostumeItem(item) : item.source === filter;
};

const deleteAsset = (vm, item) => {
    if (!item || !item.deletable) return false;
    const target = vm.editingTarget;
    const manager = vm.runtime && vm.runtime.movieAssetManager;
    if (item.source === 'costume') {
        if (!target || typeof target.getCostumes !== 'function' || target.getCostumes().length <= 1 ||
            typeof vm.deleteCostume !== 'function') return false;
        const deleted = Boolean(vm.deleteCostume(item.index));
        if (deleted && manager && typeof manager.removeCostumeFromGroups === 'function') {
            manager.removeCostumeFromGroups(target, item.assetId || item.name);
        }
        return deleted;
    }
    if (item.source === COSTUME_GROUP_SOURCE && manager && target &&
        typeof manager.deleteCostumeGroup === 'function') {
        return manager.deleteCostumeGroup(target.id, item.index);
    }
    if (item.source === 'video' && manager && target && typeof manager.deleteVideo === 'function') {
        manager.deleteVideo(target.id, item.index);
        return true;
    }
    if (item.source === 'model' && manager && target && typeof manager.deleteModel === 'function') {
        manager.deleteModel(target.id, item.index);
        return true;
    }
    if (item.source === SOUND_SOURCE && typeof vm.deleteSound === 'function') {
        vm.deleteSound(item.index);
        return true;
    }
    if (item.source === 'text' && manager && typeof manager.deleteFont === 'function') {
        manager.deleteFont(item.index);
        return true;
    }
    return false;
};

const getLiveBlock = (block, workspace = block && block.workspace) => {
    if (!block) return null;
    if (workspace && block.id && typeof workspace.getBlockById === 'function') {
        return workspace.getBlockById(block.id) || block;
    }
    return block;
};

const getImportedBlock = (ScratchBlocks, block, originalWorkspace) => {
    if (ScratchBlocks && typeof ScratchBlocks.getMainWorkspace === 'function' && block && block.id) {
        const mainWorkspace = ScratchBlocks.getMainWorkspace();
        if (mainWorkspace && typeof mainWorkspace.getBlockById === 'function') {
            const mainBlock = mainWorkspace.getBlockById(block.id);
            if (mainBlock) return mainBlock;
        }
    }
    return getLiveBlock(block, originalWorkspace);
};

const persistDrawAsset = (vm, block, source, asset) => {
    const value = encodeDrawAsset(source, asset);
    const target = vm.editingTarget;
    const blocks = target && target.blocks;
    const storedBlock = blocks && block && block.id && typeof blocks.getBlock === 'function' ?
        blocks.getBlock(block.id) : null;
    if (storedBlock && typeof blocks.changeBlock === 'function') {
        blocks.changeBlock({
            element: 'field',
            id: block.id,
            name: 'SOURCE',
            value: source
        });
        const mediaInput = storedBlock.inputs && storedBlock.inputs.ASSET;
        blocks.changeBlock({
            element: 'field',
            id: (mediaInput && mediaInput.shadow) || block.id,
            name: 'ASSET',
            value
        });
    }

    const liveBlock = getLiveBlock(block);
    if (liveBlock && typeof liveBlock.setDrawAsset_ === 'function') {
        liveBlock.objectDrawImportError_ = null;
        liveBlock.setDrawAsset_(source, asset);
    }
    return liveBlock;
};

const showImportError = (block, error) => {
    const message = error && error.message ? error.message : String(error);
    const liveBlock = getLiveBlock(block);
    if (liveBlock) {
        liveBlock.objectDrawImportError_ = message;
        if (typeof liveBlock.setWarningText === 'function') liveBlock.setWarningText(null);
    }
    log.error(error);
};

const importDrawFiles = (vm, block, ScratchBlocks, files) => {
    const manager = vm.runtime && vm.runtime.movieAssetManager;
    const target = vm.editingTarget;
    if (!manager || typeof manager.importFiles !== 'function' || !target) {
        showImportError(block, new Error('Select an object before importing an asset.'));
        return;
    }
    const importedFiles = Array.from(files || []);
    if (!importedFiles.length) return;

    const selection = decodeDrawAsset(
        getDrawAssetValue(block),
        block.getFieldValue('SOURCE') || block.objectDrawSource_
    );
    // Importing an asset refreshes Blockly before this promise resolves. Keep
    // the workspace reference so we can find the replacement block by its ID.
    const workspace = block.workspace;
    const currentBlock = getImportedBlock(ScratchBlocks, block, workspace);
    if (currentBlock) {
        currentBlock.objectDrawImportError_ = null;
        if (typeof currentBlock.setWarningText === 'function') currentBlock.setWarningText(null);
    }
    manager.importFiles(target.id, importedFiles, {
        modelName: selection.source === 'model' ? selection.asset : ''
    }).then(imported => {
        const drawable = imported.slice().reverse()
            .find(asset => DRAW_SOURCES.includes(asset.source));
        if (drawable) {
            persistDrawAsset(
                vm,
                getImportedBlock(ScratchBlocks, block, workspace),
                drawable.source,
                drawable.name
            );
        }
    }, error => showImportError(block, error));
};

const getClipboardFiles = clipboardData => {
    if (!clipboardData) return [];
    const files = Array.from(clipboardData.files || []);
    if (files.length) return files;
    return Array.from(clipboardData.items || [])
        .filter(item => item && item.kind === 'file' && typeof item.getAsFile === 'function')
        .map(item => item.getAsFile())
        .filter(Boolean);
};

const hasFileTransfer = dataTransfer => (
    Boolean(dataTransfer) && Array.from(dataTransfer.types || []).includes('Files')
);

const chooseFiles = (accept, onFiles) => {
    const input = document.createElement('input');
    input.accept = accept;
    input.multiple = true;
    input.type = 'file';
    input.style.display = 'none';
    const cleanup = () => {
        if (input.parentNode) input.parentNode.removeChild(input);
    };
    input.addEventListener('cancel', cleanup);
    input.addEventListener('change', () => {
        const selectedFiles = Array.from(input.files || []);
        cleanup();
        if (!selectedFiles.length) return;
        onFiles(selectedFiles);
    });
    document.body.appendChild(input);
    input.click();
};

const openImportPicker = (vm, block, ScratchBlocks, files = []) => {
    const importedFiles = Array.from(files || []);
    if (importedFiles.length) {
        importDrawFiles(vm, block, ScratchBlocks, importedFiles);
        return;
    }
    if (typeof document === 'undefined' || !document.body) return;
    const manager = vm.runtime && vm.runtime.movieAssetManager;
    const target = vm.editingTarget;
    if (!manager || typeof manager.importFiles !== 'function' || !target) {
        showImportError(block, new Error('Select an object before importing an asset.'));
        return;
    }

    chooseFiles(IMPORT_ACCEPT, selectedFiles => importDrawFiles(vm, block, ScratchBlocks, selectedFiles));
};

/**
 * Store a font menu's value in the VM and on the live block (which may be a replacement after an import refresh).
 * @param {object} vm VM.
 * @param {object} ScratchBlocks scratch-blocks.
 * @param {object} block Font menu block.
 * @param {string} fieldName Menu field name.
 * @param {string} value Font value.
 */
const persistFontValue = (vm, ScratchBlocks, block, fieldName, value) => {
    const target = vm.editingTarget;
    const blocks = target && target.blocks;
    if (blocks && block && block.id && typeof blocks.getBlock === 'function' && blocks.getBlock(block.id) &&
        typeof blocks.changeBlock === 'function') {
        blocks.changeBlock({element: 'field', id: block.id, name: fieldName, value});
    }
    const liveBlock = getImportedBlock(ScratchBlocks, block, block && block.workspace);
    if (liveBlock) {
        liveBlock.objectDrawImportError_ = null;
        if (typeof liveBlock.setFieldValue === 'function') liveBlock.setFieldValue(value, fieldName);
    }
};

const importFontFiles = (vm, ScratchBlocks, block, fieldName, files) => {
    const manager = vm.runtime && vm.runtime.movieAssetManager;
    const target = vm.editingTarget;
    if (!manager || typeof manager.importFiles !== 'function' || !target) {
        showImportError(block, new Error('Select an object before importing a font.'));
        return;
    }
    const importedFiles = Array.from(files || []);
    if (!importedFiles.length) return;
    if (block) block.objectDrawImportError_ = null;
    manager.importFiles(target.id, importedFiles).then(imported => {
        const font = imported.slice().reverse()
            .find(asset => asset.source === 'text');
        if (font) persistFontValue(vm, ScratchBlocks, block, fieldName, font.name);
    }, error => showImportError(block, error));
};

export {
    DRAW_MEDIA_MENU,
    FONT_IMPORT_ACCEPT,
    IMPORT_VALUE,
    chooseFiles,
    deleteAsset,
    drawSelectionUsesFrame,
    getAssetItems,
    getAssetOptions,
    getClipboardFiles,
    getDrawBlock,
    getDrawInputVisibility,
    getFieldSourceBlock,
    getFontItems,
    getLiveBlock,
    getTextFontOptions,
    hasFileTransfer,
    importFontFiles,
    matchesFilter,
    modelHasFrames,
    normalizeVideoMode,
    openImportPicker,
    persistDrawAsset,
    persistFontValue
};
